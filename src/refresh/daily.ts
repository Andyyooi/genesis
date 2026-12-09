import { getDb } from "@/db/client";
import { instruments } from "@/db/schema";
import { UnavailableLiveBursaEventProvider } from "@/events/fixture-provider";
import type { EventSourceProvider } from "@/events/types";
import { importYahooPrices, PRICE_RETRY_PASS_DELAY_MS, type PriceIngestOptions } from "@/ingest/import-prices";
import { importCompanyCalendar } from "@/ingest/import-calendar";
import type { PricesImportReport } from "@/ingest/types";
import { refuseSnapshotWrites } from "@/lib/data-mode";
import {
  importYahooFundamentals,
  type YahooFundamentalsImportOptions,
  type YahooFundamentalsReport,
} from "@/market/ingest-fundamentals-yahoo";
import { rescoreListedMarket } from "@/market/scan";
import { loadAlertRefreshStatus, refreshPublishedAlertSafety } from "@/alerts/publication";
import { DAILY_FUNDAMENTALS_RECHECK_DAYS } from "@/refresh/fundamentals-freshness";
import {
  fairValueInputsReady,
  fairValueRefreshOutcome,
  refreshFairValueUniverse,
  type FairValueRefreshReport,
} from "@/refresh/fair-value";
import { persistDatasetRefresh } from "@/refresh/persist";
import { priceCoverageLines, runPriceCheck, type PriceCheckReport } from "@/refresh/price-check";
import {
  combineOverallStatus,
  malaysiaMarketDate,
  newRefreshRunId,
  type DailyRefreshSummary,
  type DatasetRefreshResult,
  type RefreshStatus,
} from "@/refresh/types";

export type DailyRefreshDeps = {
  importPrices?: (opts?: PriceIngestOptions) => Promise<PricesImportReport>;
  importFundamentals?: (
    options?: YahooFundamentalsImportOptions,
  ) => Promise<YahooFundamentalsReport>;
  eventsProvider?: EventSourceProvider | null;
  /** null / undefined → NO_SOURCE for news (no production news table yet). */
  newsAvailable?: boolean;
  importCalendar?: typeof importCompanyCalendar;
  rescore?: () => unknown;
  /** Set by `npm run refresh:daily -- --skip-rescore`. Does not call rescoreListedMarket. */
  skipRescore?: boolean;
  /** Pause before the second pass over failed price downloads (test seam). */
  priceRetryPassDelayMs?: number;
  /** Test seam. Production uses stored snapshots and persistFairValueRun. */
  persistFairValues?: (asOf: string) => FairValueRefreshReport;
  now?: () => Date;
};

function countListed(): number {
  return getDb()
    .select()
    .from(instruments)
    .all()
    .filter((row) => row.listingStatus !== "inactive").length;
}

async function refreshCalendar(
  runId: string,
  marketDate: string,
  now: () => Date,
  load: typeof importCompanyCalendar,
): Promise<DatasetRefreshResult> {
  const startedAt = now().toISOString();
  const report = await load(marketDate, startedAt).catch((error: unknown) => ({
    attempted: 0, updated: 0, failed: 0, unavailable: 0,
    error: error instanceof Error ? error.message : String(error),
  }));
  return persistDatasetRefresh(runId, {
    dataset: "calendar",
    source: "yahoo",
    status: report.error ? (report.updated ? "PARTIAL" : "SOURCE_FAILED")
      : report.updated ? (report.unavailable ? "PARTIAL" : "SUCCESS") : "NO_DATA",
    startedAt,
    completedAt: now().toISOString(),
    marketDate,
    attemptedCount: report.attempted,
    updatedCount: report.updated,
    unchangedCount: 0,
    failedCount: report.failed,
    unavailableCount: report.unavailable,
    lastSuccessfulAt: null,
    errorSummary: report.error,
  });
}

function pricesStatus(report: PricesImportReport): RefreshStatus {
  const attempted = report.succeeded.length + report.failed.length;
  if (attempted === 0) return "NO_DATA";
  if (report.failed.length === 0) {
    return report.barsUpserted > 0 ? "SUCCESS" : "UNCHANGED";
  }
  if (report.succeeded.length === 0) return "SOURCE_FAILED";
  return "PARTIAL";
}

function fundamentalsStatus(report: YahooFundamentalsReport): RefreshStatus {
  if (report.attempted === 0) return "NO_DATA";
  if (report.failed.length === report.attempted) return "SOURCE_FAILED";
  if (report.failed.length > 0) return "PARTIAL";
  if (report.instrumentsUpdated > 0 || report.upserted > 0) return "SUCCESS";
  return "UNCHANGED";
}

async function refreshPrices(
  runId: string,
  marketDate: string,
  deps: DailyRefreshDeps,
): Promise<DatasetRefreshResult> {
  const startedAt = (deps.now?.() ?? new Date()).toISOString();
  const importPrices = deps.importPrices ?? importYahooPrices;
  try {
    const report = await importPrices({
      listedOnly: true,
      skipAlerts: true,
      range: "auto",
      rateLimitMs: 100,
      refreshTrackRecordHistory: true,
      retryPassDelayMs: deps.priceRetryPassDelayMs ?? PRICE_RETRY_PASS_DELAY_MS,
    });
    const completedAt = (deps.now?.() ?? new Date()).toISOString();
    const status = pricesStatus(report);
    return persistDatasetRefresh(runId, {
      dataset: "prices",
      source: "yahoo",
      status,
      startedAt,
      completedAt,
      marketDate,
      attemptedCount: report.succeeded.length + report.failed.length,
      updatedCount: report.succeeded.length,
      unchangedCount: 0,
      failedCount: report.failed.length,
      unavailableCount: report.failed.length,
      lastSuccessfulAt: null,
      errorSummary:
        report.failed.length > 0
          ? `Yahoo price miss for ${report.failed.length} instruments (existing bars preserved).`
          : null,
      metadata: {
        requestsSucceeded: report.succeeded.length,
        barsUpserted: report.barsUpserted,
        failedSample: report.failed.slice(0, 10),
        failedTickers: report.failed.map((item) => item.ticker),
        retriedTickers: report.retried ?? [],
        recoveredOnRetry: report.recoveredOnRetry ?? [],
        partialBarsRemoved: report.partialBarsRemoved ?? 0,
        inProgressSession: report.inProgressSession ?? null,
      },
    });
  } catch (error) {
    const completedAt = (deps.now?.() ?? new Date()).toISOString();
    return persistDatasetRefresh(runId, {
      dataset: "prices",
      source: "yahoo",
      status: "SOURCE_FAILED",
      startedAt,
      completedAt,
      marketDate,
      attemptedCount: countListed(),
      updatedCount: 0,
      unchangedCount: 0,
      failedCount: countListed(),
      unavailableCount: countListed(),
      lastSuccessfulAt: null,
      errorSummary: error instanceof Error ? error.message : "Yahoo prices failed",
    });
  }
}

async function refreshFundamentals(
  runId: string,
  marketDate: string,
  deps: DailyRefreshDeps,
): Promise<DatasetRefreshResult> {
  const startedAt = (deps.now?.() ?? new Date()).toISOString();
  const importFundamentals = deps.importFundamentals ?? importYahooFundamentals;
  try {
    const report = await importFundamentals({
      freshnessGate: {
        asOf: deps.now?.() ?? new Date(),
        recheckAfterDays: DAILY_FUNDAMENTALS_RECHECK_DAYS,
      },
    });
    const completedAt = (deps.now?.() ?? new Date()).toISOString();
    return persistDatasetRefresh(runId, {
      dataset: "fundamentals",
      source: "yahoo",
      status: fundamentalsStatus(report),
      startedAt,
      completedAt,
      marketDate,
      attemptedCount: report.attempted,
      updatedCount: report.instrumentsUpdated,
      unchangedCount: report.instrumentsUnchanged,
      failedCount: report.failed.length,
      unavailableCount: report.failed.length,
      lastSuccessfulAt: null,
      errorSummary:
        report.failed.length > 0
          ? `Yahoo fundamentals issues for ${report.failed.length} instruments (prior periods preserved).`
          : null,
      metadata: {
        requestsSucceeded: report.instrumentsUpdated + report.instrumentsUnchanged - report.instrumentsSkippedFresh - report.skippedHadFilings,
        inserted: report.inserted,
        filled: report.filled,
        unchangedPeriods: report.unchanged,
        skippedOtherSource: report.skippedOtherSource,
        instrumentsSkippedFresh: report.instrumentsSkippedFresh,
        instrumentsFetched: report.instrumentsFetched,
        neverAvailableNoData: report.neverAvailableNoData ?? 0,
        symbolUnavailable: report.symbolUnavailable ?? 0,
        recheckAfterDays: DAILY_FUNDAMENTALS_RECHECK_DAYS,
      },
    });
  } catch (error) {
    const completedAt = (deps.now?.() ?? new Date()).toISOString();
    return persistDatasetRefresh(runId, {
      dataset: "fundamentals",
      source: "yahoo",
      status: "SOURCE_FAILED",
      startedAt,
      completedAt,
      marketDate,
      attemptedCount: countListed(),
      updatedCount: 0,
      unchangedCount: 0,
      failedCount: countListed(),
      unavailableCount: countListed(),
      lastSuccessfulAt: null,
      errorSummary: error instanceof Error ? error.message : "Yahoo fundamentals failed",
    });
  }
}

async function refreshEvents(
  runId: string,
  marketDate: string,
  deps: DailyRefreshDeps,
): Promise<DatasetRefreshResult> {
  const startedAt = (deps.now?.() ?? new Date()).toISOString();
  const provider = deps.eventsProvider ?? new UnavailableLiveBursaEventProvider();
  const universe = countListed();

  // Production daily path: live announcements unresolved (Phase 18). Do not wipe fixtures.
  if (provider.id === "bursa-live-unavailable" || deps.eventsProvider === null) {
    const completedAt = (deps.now?.() ?? new Date()).toISOString();
    return persistDatasetRefresh(runId, {
      dataset: "events",
      source: provider.id,
      status: "NO_SOURCE",
      startedAt,
      completedAt,
      marketDate,
      attemptedCount: universe,
      updatedCount: 0,
      unchangedCount: 0,
      failedCount: 0,
      unavailableCount: universe,
      lastSuccessfulAt: null,
      errorSummary:
        "No production structured-events provider enabled. Existing events preserved. See docs/phase18-source-strategy.md.",
    });
  }

  try {
    const drafts = await provider.list([]);
    const completedAt = (deps.now?.() ?? new Date()).toISOString();
    if (drafts.length === 0) {
      return persistDatasetRefresh(runId, {
        dataset: "events",
        source: provider.id,
        status: "NO_DATA",
        startedAt,
        completedAt,
        marketDate,
        attemptedCount: universe,
        updatedCount: 0,
        unchangedCount: 0,
        failedCount: 0,
        unavailableCount: universe,
        lastSuccessfulAt: null,
        errorSummary: "Events provider returned no rows (existing events preserved).",
      });
    }
    // Provider returned drafts — daily refresh still does not auto-upsert into production
    // until ToS/QA gate passes. Record as NO_SOURCE to avoid silent writes.
    return persistDatasetRefresh(runId, {
      dataset: "events",
      source: provider.id,
      status: "NO_SOURCE",
      startedAt,
      completedAt,
      marketDate,
      attemptedCount: drafts.length,
      updatedCount: 0,
      unchangedCount: 0,
      failedCount: 0,
      unavailableCount: drafts.length,
      lastSuccessfulAt: null,
      errorSummary:
        "Events provider is evaluation-only in Phase 18B; rows not written. Existing events preserved.",
      metadata: { draftCount: drafts.length },
    });
  } catch (error) {
    const completedAt = (deps.now?.() ?? new Date()).toISOString();
    return persistDatasetRefresh(runId, {
      dataset: "events",
      source: provider.id,
      status: "SOURCE_FAILED",
      startedAt,
      completedAt,
      marketDate,
      attemptedCount: universe,
      updatedCount: 0,
      unchangedCount: 0,
      failedCount: 1,
      unavailableCount: universe,
      lastSuccessfulAt: null,
      errorSummary: error instanceof Error ? error.message : "Events provider failed",
    });
  }
}

function refreshNews(
  runId: string,
  marketDate: string,
  deps: DailyRefreshDeps,
): DatasetRefreshResult {
  const startedAt = (deps.now?.() ?? new Date()).toISOString();
  const completedAt = startedAt;
  const universe = countListed();
  if (deps.newsAvailable) {
    return persistDatasetRefresh(runId, {
      dataset: "news",
      source: "unconfigured",
      status: "NO_SOURCE",
      startedAt,
      completedAt,
      marketDate,
      attemptedCount: universe,
      updatedCount: 0,
      unchangedCount: 0,
      failedCount: 0,
      unavailableCount: universe,
      lastSuccessfulAt: null,
      errorSummary: "News flag set but no production news store/provider is implemented yet.",
    });
  }
  return persistDatasetRefresh(runId, {
    dataset: "news",
    source: "none",
    status: "NO_SOURCE",
    startedAt,
    completedAt,
    marketDate,
    attemptedCount: universe,
    updatedCount: 0,
    unchangedCount: 0,
    failedCount: 0,
    unavailableCount: universe,
    lastSuccessfulAt: null,
    errorSummary:
      "No general-news provider configured. Absence of news is not neutral tone. Existing rows preserved.",
  });
}

function refreshScores(
  runId: string,
  marketDate: string,
  deps: DailyRefreshDeps,
  prior: DatasetRefreshResult[],
): DatasetRefreshResult {
  const startedAt = (deps.now?.() ?? new Date()).toISOString();
  if (deps.skipRescore) {
    const completedAt = (deps.now?.() ?? new Date()).toISOString();
    return persistDatasetRefresh(runId, {
      dataset: "scores",
      source: "rescore-skipped",
      status: "UNCHANGED",
      startedAt,
      completedAt,
      marketDate,
      attemptedCount: 0,
      updatedCount: 0,
      unchangedCount: 0,
      failedCount: 0,
      unavailableCount: 0,
      lastSuccessfulAt: null,
      errorSummary: "rescore skipped by --skip-rescore",
      metadata: { note: "rescore skipped by --skip-rescore" },
    });
  }
  const shouldRescore = prior.some(
    (r) =>
      (r.dataset === "prices" || r.dataset === "fundamentals") &&
      (r.status === "SUCCESS" || r.status === "PARTIAL" || r.status === "UNCHANGED"),
  );
  if (!shouldRescore) {
    const completedAt = (deps.now?.() ?? new Date()).toISOString();
    return persistDatasetRefresh(runId, {
      dataset: "scores",
      source: "rescore-skipped",
      status: "UNCHANGED",
      startedAt,
      completedAt,
      marketDate,
      attemptedCount: 0,
      updatedCount: 0,
      unchangedCount: 0,
      failedCount: 0,
      unavailableCount: 0,
      lastSuccessfulAt: null,
      errorSummary: "Skipped rescore because prices/fundamentals did not complete usefully.",
    });
  }
  try {
    const rescore = deps.rescore ?? rescoreListedMarket;
    const summary = rescore();
    const completedAt = (deps.now?.() ?? new Date()).toISOString();
    return persistDatasetRefresh(runId, {
      dataset: "scores",
      source: "scoreTicker",
      status: "SUCCESS",
      startedAt,
      completedAt,
      marketDate,
      attemptedCount: countListed(),
      updatedCount: countListed(),
      unchangedCount: 0,
      failedCount: 0,
      unavailableCount: 0,
      lastSuccessfulAt: null,
      errorSummary: null,
      metadata: {
        note: "Methodology unchanged; news/events still excluded from Research Score.",
        summaryKind: typeof summary === "object" && summary && "kind" in summary ? summary.kind : null,
      },
    });
  } catch (error) {
    const completedAt = (deps.now?.() ?? new Date()).toISOString();
    return persistDatasetRefresh(runId, {
      dataset: "scores",
      source: "scoreTicker",
      status: "SOURCE_FAILED",
      startedAt,
      completedAt,
      marketDate,
      attemptedCount: countListed(),
      updatedCount: 0,
      unchangedCount: 0,
      failedCount: 1,
      unavailableCount: 0,
      lastSuccessfulAt: null,
      errorSummary: error instanceof Error ? error.message : "Rescore failed",
    });
  }
}

function refreshFairValue(
  runId: string,
  marketDate: string | null,
  deps: DailyRefreshDeps,
  prior: DatasetRefreshResult[],
  asOf: string,
): DatasetRefreshResult {
  const nowFn = deps.now ?? (() => new Date());
  const startedAt = nowFn().toISOString();
  if (!fairValueInputsReady(prior)) {
    return persistDatasetRefresh(runId, {
      dataset: "fair_value",
      source: "fair-value-skipped",
      status: "UNCHANGED",
      startedAt,
      completedAt: nowFn().toISOString(),
      marketDate,
      attemptedCount: 0,
      updatedCount: 0,
      unchangedCount: 0,
      failedCount: 0,
      unavailableCount: 0,
      lastSuccessfulAt: null,
      errorSummary: "Skipped Fair Value because prices/fundamentals did not complete usefully.",
      metadata: { skipped: true },
    });
  }
  const report = (deps.persistFairValues ?? ((stamp: string) => refreshFairValueUniverse({ asOf: stamp })))(
    asOf,
  );
  const outcome = fairValueRefreshOutcome(report);
  return persistDatasetRefresh(runId, {
    dataset: "fair_value",
    source: "fair-value",
    status: outcome.status,
    startedAt,
    completedAt: nowFn().toISOString(),
    marketDate,
    attemptedCount: report.attempted,
    updatedCount: outcome.updatedCount,
    unchangedCount: outcome.unchangedCount,
    failedCount: outcome.failedCount,
    unavailableCount: outcome.unavailableCount,
    lastSuccessfulAt: null,
    errorSummary: outcome.errorSummary,
    metadata: outcome.metadata,
  });
}

/**
 * Manual daily batch refresh. Datasets are independent: events/news NO_SOURCE
 * must not block prices/fundamentals. Never overwrites valid rows with null on failure.
 */
export async function runDailyRefresh(
  deps: DailyRefreshDeps = {},
): Promise<DailyRefreshSummary> {
  if (refuseSnapshotWrites("daily refresh")) {
    throw new Error("Daily refresh refused: read-only snapshot mode");
  }
  const nowFn = deps.now ?? (() => new Date());
  const startedAt = nowFn().toISOString();
  const runId = newRefreshRunId(nowFn());
  const marketDate = malaysiaMarketDate(nowFn());
  const universeCount = countListed();
  const notes: string[] = [
    "News/events remain display-only and do not change Research Score.",
    "Failed retrievals preserve prior valid prices/fundamentals/events.",
    "Missing data is never stored as zero.",
  ];

  const prices = await refreshPrices(runId, marketDate, deps);
  const tickers = (value: unknown) =>
    Array.isArray(value) ? value.filter((t): t is string => typeof t === "string") : [];
  const priceCheck = runPriceCheck(runId, marketDate, {
    now: nowFn,
    failedThisRun: tickers(prices.metadata?.failedTickers),
    retried: tickers(prices.metadata?.retriedTickers),
    recoveredOnRetry: tickers(prices.metadata?.recoveredOnRetry),
  });
  const inProgressSession = prices.metadata?.inProgressSession;
  if (typeof inProgressSession === "string") {
    notes.push(`Bursa was still trading on ${inProgressSession}, so that day's prices were not saved; the next refresh after 5:30 PM saves them.`);
  }
  if (priceCheck.errorSummary) notes.push(priceCheck.errorSummary);
  const fundamentals = await refreshFundamentals(runId, marketDate, deps);
  const events = await refreshEvents(runId, marketDate, deps);
  const news = refreshNews(runId, marketDate, deps);
  const previousPublicationId = loadAlertRefreshStatus()?.runId ?? null;
  const scores = refreshScores(runId, marketDate, deps, [prices, fundamentals]);
  const publicationId = loadAlertRefreshStatus()?.runId;
  const fairValue = refreshFairValue(runId, marketDate, deps, [prices, fundamentals], startedAt);
  refreshPublishedAlertSafety(previousPublicationId, publicationId, nowFn().toISOString());
  if (fairValue.status === "PARTIAL" || fairValue.status === "SOURCE_FAILED") {
    notes.push(
      `Fair Value dataset ${fairValue.status}: ${fairValue.errorSummary ?? "see fair_value refresh metadata."}`,
    );
  }

  const datasets = [prices, priceCheck, fundamentals, events, news, scores, fairValue];
  if (deps.importCalendar) datasets.push(await refreshCalendar(runId, marketDate, nowFn, deps.importCalendar));
  const completedAt = nowFn().toISOString();
  return {
    kind: "daily-refresh",
    runId,
    startedAt,
    completedAt,
    marketDate,
    timezone: "Asia/Kuala_Lumpur",
    universeCount,
    overallStatus: combineOverallStatus(datasets),
    datasets,
    notes,
  };
}

function formatDatasetCounts(dataset: DatasetRefreshResult): string {
  const fetched = dataset.metadata?.instrumentsFetched;
  const skippedFresh = dataset.metadata?.instrumentsSkippedFresh;
  const showGate =
    dataset.dataset === "fundamentals" &&
    (typeof fetched === "number" || typeof skippedFresh === "number");
  const gate = showGate
    ? ` fetched=${typeof fetched === "number" ? fetched : 0} skipped_fresh=${typeof skippedFresh === "number" ? skippedFresh : 0}`
    : "";
  return `attempted=${dataset.attemptedCount}${gate} updated=${dataset.updatedCount} unchanged=${dataset.unchangedCount} failed=${dataset.failedCount} unavailable=${dataset.unavailableCount}`;
}

export function formatDailyRefreshSummary(summary: DailyRefreshSummary): string {
  const lines = [
    "Genesis Daily Refresh",
    "",
    `Run: ${summary.runId}`,
    `Market date (${summary.timezone}): ${summary.marketDate}`,
    `Universe: ${summary.universeCount} instruments`,
    `Overall: ${summary.overallStatus}`,
    "",
  ];
  for (const d of summary.datasets) {
    lines.push(d.dataset.toUpperCase());
    lines.push(`  source: ${d.source}`);
    lines.push(`  status: ${d.status}`);
    lines.push(`  ${formatDatasetCounts(d)}`);
    lines.push(`  last_successful_at: ${d.lastSuccessfulAt ?? "never"}`);
    if (d.errorSummary) lines.push(`  note: ${d.errorSummary}`);
    lines.push("");
  }
  const priceCheck = summary.datasets.find((d) => d.dataset === "price_check")?.metadata as PriceCheckReport | undefined;
  if (priceCheck?.kind === "price-check") {
    lines.push("PRICE COVERAGE");
    for (const line of priceCoverageLines(priceCheck)) lines.push(`  ${line}`);
    lines.push("");
  }
  for (const note of summary.notes) lines.push(`- ${note}`);
  return lines.join("\n");
}
