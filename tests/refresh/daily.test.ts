import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { loadScoringConfig } from "@/config/load-scoring";
import { getDb, getSqlite } from "@/db/client";
import { fairValueRuns, financialPeriods, instruments, priceBars, refreshRuns } from "@/db/schema";
import type { EventDraft, EventSourceProvider } from "@/events/types";
import type { PricesImportReport } from "@/ingest/types";
import type { YahooFundamentalsReport } from "@/market/ingest-fundamentals-yahoo";
import { formatDailyRefreshSummary, runDailyRefresh } from "@/refresh/daily";
import { dailyRefreshOptionsFromArgv } from "@/refresh/cli";
import { loadLastSuccessfulAt } from "@/refresh/persist";
import { advancesLastSuccessful, combineOverallStatus } from "@/refresh/types";
import { validateRefreshStages } from "@/refresh/validate-publication";

const PREV_PATH = process.env.BURSA_SQLITE_PATH;
let tempDir = "";

function resetDb() {
  const g = globalThis as { sqlite?: { close: () => void } };
  try {
    g.sqlite?.close();
  } catch {
    /* The singleton may already be closed. */
  }
  delete g.sqlite;
}

function seedInstrument(ticker: string) {
  const now = new Date().toISOString();
  getDb()
    .insert(instruments)
    .values({
      ticker,
      bursaCode: "1155",
      yahooTicker: `${ticker}.KL`,
      name: `${ticker} Test`,
      sector: "Financial Services",
      industry: "Banks",
      listingBoard: "MAIN",
      instrumentType: "COMMON_STOCK",
      researchProfile: "BANK",
      pn17: false,
      currency: "MYR",
      shariahCompliant: null,
      watchlist: true,
      listingStatus: "listed",
      universeSource: "test",
      universeSyncedAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

function seedPrice(ticker: string, barDate: string, close: number) {
  const instrument = getDb().select().from(instruments).where(eq(instruments.ticker, ticker)).get()!;
  getDb()
    .insert(priceBars)
    .values({
      instrumentId: instrument.id,
      barDate,
      open: close,
      high: close,
      low: close,
      close,
      volume: 1000,
      adjClose: close,
      asOf: `${barDate}T16:00:00+08:00`,
      source: "yahoo",
      adjusted: true,
      retrievedAt: "2026-09-23T10:00:00.000Z",
    })
    .run();
}

function seedFundamental(ticker: string) {
  const instrument = getDb().select().from(instruments).where(eq(instruments.ticker, ticker)).get()!;
  getDb()
    .insert(financialPeriods)
    .values({
      instrumentId: instrument.id,
      fiscalYear: 2024,
      fiscalQuarter: null,
      periodEnd: "2024-12-31",
      fiscalPeriod: "FY2024",
      availableAt: null,
      filingDate: null,
      availableAtSource: null,
      retrievedAt: "2026-09-23T10:00:00.000Z",
      statementType: "annual",
      source: "yahoo",
      actualOrEstimate: "actual",
      lineItemsJson: JSON.stringify({ revenue: 1e9, pat: 1e8, eps: 0.5 }),
    })
    .run();
}

function emptyFundReport(over: Partial<YahooFundamentalsReport> = {}): YahooFundamentalsReport {
  return {
    kind: "fundamentals-yahoo",
    startedAt: "2026-09-24T09:00:00.000Z",
    finishedAt: "2026-09-24T09:01:00.000Z",
    attempted: 1,
    upserted: 0,
    inserted: 0,
    filled: 0,
    unchanged: 1,
    skippedHadFilings: 0,
    skippedOtherSource: 0,
    instrumentsUpdated: 0,
    instrumentsUnchanged: 1,
    instrumentsSkippedFresh: 0,
    instrumentsFetched: 1,
    failed: [],
    ...over,
  };
}

describe("Phase 18B daily refresh", () => {
  it("never lets 990 freshness skips mask ten failed real requests", async () => {
    const failed = Array.from({ length: 10 }, (_, i) => ({ ticker: `MISS${i}`, yahooTicker: "0001.KL", mappingTried: ["0001.KL"], code: "UNKNOWN" as const, reason: "Yahoo unavailable" }));
    const summary = await runDailyRefresh({
      importPrices: async () => ({ kind: "prices", startedAt: "a", finishedAt: "b", succeeded: [], failed, barsUpserted: 0 }),
      importFundamentals: async () => emptyFundReport({ attempted: 1000, instrumentsUnchanged: 990, instrumentsSkippedFresh: 990, instrumentsFetched: 10, failed }),
      rescore: () => ({ kind: "ok" }),
      now: () => new Date("2026-09-24T10:00:00.000Z"),
    });
    const stages = getSqlite().prepare("SELECT dataset, status, failed_count, json_extract(metadata_json, '$.requestsSucceeded') AS requested_succeeded_count, json_extract(metadata_json, '$.neverAvailableNoData') AS never_available_count, started_at FROM refresh_runs WHERE run_id = ?").all(summary.runId) as Parameters<typeof validateRefreshStages>[0];
    expect(stages.find((r) => r.dataset === "fundamentals")).toMatchObject({ status: "PARTIAL", failed_count: 10, requested_succeeded_count: 0 });
    expect(stages.find((r) => r.dataset === "prices")).toMatchObject({ status: "SOURCE_FAILED", failed_count: 10, requested_succeeded_count: 0 });
    expect(() => validateRefreshStages(stages, summary.startedAt)).toThrow(/prices/);
    expect(() => validateRefreshStages(stages.map((r) => r.dataset === "prices" ? { ...r, status: "SUCCESS", failed_count: 0, requested_succeeded_count: 1 } : r), summary.startedAt)).toThrow(/fundamentals/);
  });
  it("publishes when the only fundamentals misses are stocks Yahoo has never had accounts for", async () => {
    const noData = ["SCBUILD", "SMTRACK"].map((ticker) => ({ ticker, yahooTicker: "0109.KL", mappingTried: ["0109.KL"], code: "NO_DATA" as const, reason: "Yahoo returned no annual statements (unavailable, not invented)" }));
    const ok = await runDailyRefresh({
      importPrices: async () => ({ kind: "prices", startedAt: "a", finishedAt: "b", succeeded: ["MAYBANK"], failed: [], barsUpserted: 1 }),
      importFundamentals: async () => emptyFundReport({ attempted: 1057, instrumentsUnchanged: 1055, instrumentsSkippedFresh: 1039, instrumentsFetched: 18, neverAvailableNoData: 2, failed: noData }),
      rescore: () => ({ kind: "ok" }),
      now: () => new Date("2026-09-24T10:00:00.000Z"),
    });
    const okStages = getSqlite().prepare("SELECT dataset, status, failed_count, json_extract(metadata_json, '$.requestsSucceeded') AS requested_succeeded_count, json_extract(metadata_json, '$.neverAvailableNoData') AS never_available_count, json_extract(metadata_json, '$.symbolUnavailable') AS symbol_unavailable_count, started_at FROM refresh_runs WHERE run_id = ?").all(ok.runId) as Parameters<typeof validateRefreshStages>[0];
    expect(okStages.find((r) => r.dataset === "fundamentals")).toMatchObject({ status: "PARTIAL", failed_count: 2, requested_succeeded_count: 16, never_available_count: 2, symbol_unavailable_count: 0 });
    expect(() => validateRefreshStages(okStages.filter((r) => r.dataset !== "fair_value").concat({ dataset: "fair_value", status: "SUCCESS", failed_count: 0, started_at: ok.startedAt }), ok.startedAt)).not.toThrow();
  });
  it("publishes when isolated delisted/no-data fundamentals misses occur alongside a fresh-skipped universe", async () => {
    const failed = [
      ...Array.from({ length: 11 }, (_, i) => ({ ticker: `NEW${i}`, yahooTicker: `00${i}.KL`, mappingTried: [`00${i}.KL`], code: "NO_DATA" as const, reason: "Yahoo returned no annual statements" })),
      { ticker: "AIZOPA", yahooTicker: "7219PA.KL", mappingTried: ["7219PA.KL"], code: "TICKER_MAPPING_ERROR" as const, reason: "Yahoo quoteSummary HTTP 404 for 7219PA.KL" },
      { ticker: "IMPACT", yahooTicker: "0483.KL", mappingTried: ["0483.KL"], code: "NO_DATA" as const, reason: "Yahoo returned no annual statements" },
    ];
    const ok = await runDailyRefresh({
      importPrices: async () => ({ kind: "prices", startedAt: "a", finishedAt: "b", succeeded: ["MAYBANK"], failed: [], barsUpserted: 1 }),
      importFundamentals: async () => emptyFundReport({ attempted: 1118, instrumentsUnchanged: 1105, instrumentsSkippedFresh: 1083, instrumentsFetched: 35, neverAvailableNoData: 11, symbolUnavailable: 2, failed }),
      rescore: () => ({ kind: "ok" }),
      now: () => new Date("2026-12-09T01:25:00.000Z"),
    });
    const okStages = getSqlite().prepare("SELECT dataset, status, failed_count, json_extract(metadata_json, '$.requestsSucceeded') AS requested_succeeded_count, json_extract(metadata_json, '$.neverAvailableNoData') AS never_available_count, json_extract(metadata_json, '$.symbolUnavailable') AS symbol_unavailable_count, started_at FROM refresh_runs WHERE run_id = ?").all(ok.runId) as Parameters<typeof validateRefreshStages>[0];
    expect(okStages.find((r) => r.dataset === "fundamentals")).toMatchObject({ status: "PARTIAL", failed_count: 13, requested_succeeded_count: 22, never_available_count: 11, symbol_unavailable_count: 2 });
    expect(() => validateRefreshStages(okStages.filter((r) => r.dataset !== "fair_value").concat({ dataset: "fair_value", status: "SUCCESS", failed_count: 0, started_at: ok.startedAt }), ok.startedAt)).not.toThrow();
  });
  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "genesis-refresh-"));
    process.env.BURSA_SQLITE_PATH = join(tempDir, "test.db");
    delete process.env.VERCEL;
    delete process.env.BURSA_SNAPSHOT_READONLY;
    resetDb();
    getDb();
    seedInstrument("MAYBANK");
    seedPrice("MAYBANK", "2026-09-23", 10.32);
    seedFundamental("MAYBANK");
  });

  afterEach(() => {
    resetDb();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
    if (PREV_PATH === undefined) delete process.env.BURSA_SQLITE_PATH;
    else process.env.BURSA_SQLITE_PATH = PREV_PATH;
  });

  it("records SUCCESS prices without wiping prior bars on later failure", async () => {
    const first = await runDailyRefresh({
      importPrices: async () =>
        ({
          kind: "prices",
          startedAt: "2026-09-24T09:00:00.000Z",
          finishedAt: "2026-09-24T09:01:00.000Z",
          succeeded: ["MAYBANK"],
          failed: [],
          barsUpserted: 2,
        }) satisfies PricesImportReport,
      importFundamentals: async () => emptyFundReport(),
      rescore: () => ({ kind: "ok" }),
      now: () => new Date("2026-09-24T10:00:00.000Z"),
    });
    expect(first.datasets.find((d) => d.dataset === "prices")?.status).toBe("SUCCESS");
    expect(first.datasets.find((d) => d.dataset === "prices")?.metadata).toMatchObject({ requestsSucceeded: 1 });
    expect(first.datasets.find((d) => d.dataset === "price_check")).toMatchObject({
      status: "SUCCESS",
      attemptedCount: 1,
      metadata: { kind: "price-check", newestDate: "2026-09-23", listed: 1 },
    });
    expect(loadLastSuccessfulAt("prices", "yahoo")).toBeTruthy();

    await runDailyRefresh({
      importPrices: async () => {
        throw new Error("Yahoo down");
      },
      importFundamentals: async () => emptyFundReport(),
      rescore: () => ({ kind: "ok" }),
      now: () => new Date("2026-09-25T10:00:00.000Z"),
    });

    const bar = getDb().select().from(priceBars).all()[0]!;
    expect(bar.close).toBe(10.32);
    expect(bar.barDate).toBe("2026-09-23");
    const lastFail = getDb()
      .select()
      .from(refreshRuns)
      .where(eq(refreshRuns.dataset, "prices"))
      .all()
      .at(-1)!;
    expect(lastFail.status).toBe("SOURCE_FAILED");
    expect(lastFail.lastSuccessfulAt).toBe(first.datasets.find((d) => d.dataset === "prices")!.completedAt);
  });

  it("marks events and news as NO_SOURCE without deleting existing rows", async () => {
    const summary = await runDailyRefresh({
      importPrices: async () =>
        ({
          kind: "prices",
          startedAt: "a",
          finishedAt: "b",
          succeeded: ["MAYBANK"],
          failed: [],
          barsUpserted: 1,
        }) satisfies PricesImportReport,
      importFundamentals: async () => emptyFundReport(),
      eventsProvider: null,
      newsAvailable: false,
      rescore: () => ({ kind: "ok" }),
    });
    expect(summary.datasets.find((d) => d.dataset === "events")?.status).toBe("NO_SOURCE");
    expect(summary.datasets.find((d) => d.dataset === "news")?.status).toBe("NO_SOURCE");
    expect(getDb().select().from(financialPeriods).all()).toHaveLength(1);
  });

  it("isolates dataset failures (partial overall)", async () => {
    const summary = await runDailyRefresh({
      importPrices: async () =>
        ({
          kind: "prices",
          startedAt: "a",
          finishedAt: "b",
          succeeded: ["MAYBANK"],
          failed: [],
          barsUpserted: 1,
        }) satisfies PricesImportReport,
      importFundamentals: async () => {
        throw new Error("fundamentals outage");
      },
      rescore: () => ({ kind: "ok" }),
    });
    expect(summary.datasets.find((d) => d.dataset === "prices")?.status).toBe("SUCCESS");
    expect(summary.datasets.find((d) => d.dataset === "fundamentals")?.status).toBe("SOURCE_FAILED");
    expect(summary.overallStatus).toBe("PARTIAL");
    expect(getDb().select().from(financialPeriods).all()[0]!.lineItemsJson).toContain("1000000000");
  });

  it("treats unchanged fundamentals as UNCHANGED and advances last_successful_at", async () => {
    const summary = await runDailyRefresh({
      importPrices: async () =>
        ({
          kind: "prices",
          startedAt: "a",
          finishedAt: "b",
          succeeded: ["MAYBANK"],
          failed: [],
          barsUpserted: 0,
        }) satisfies PricesImportReport,
      importFundamentals: async () => emptyFundReport(),
      rescore: () => ({ kind: "ok" }),
    });
    expect(summary.datasets.find((d) => d.dataset === "fundamentals")?.status).toBe("UNCHANGED");
    expect(advancesLastSuccessful("UNCHANGED")).toBe(true);
    expect(loadLastSuccessfulAt("fundamentals", "yahoo")).toBeTruthy();
  });

  it("records SOURCE_FAILED when an events provider throws, preserving data", async () => {
    const exploding: EventSourceProvider = {
      id: "explode",
      reliability: "UNKNOWN",
      async list(): Promise<EventDraft[]> {
        throw new Error("provider boom");
      },
    };
    const summary = await runDailyRefresh({
      importPrices: async () =>
        ({
          kind: "prices",
          startedAt: "a",
          finishedAt: "b",
          succeeded: ["MAYBANK"],
          failed: [],
          barsUpserted: 1,
        }) satisfies PricesImportReport,
      importFundamentals: async () => emptyFundReport(),
      eventsProvider: exploding,
      rescore: () => ({ kind: "ok" }),
    });
    expect(summary.datasets.find((d) => d.dataset === "events")?.status).toBe("SOURCE_FAILED");
  });

  it("keeps scoring concern penalties enabled and overall SUCCESS when prices/fundamentals ok", () => {
    const config = loadScoringConfig();
    expect(config.concerns.apply_score_penalty).toBe(true);
    expect(
      combineOverallStatus([
        {
          dataset: "prices",
          source: "yahoo",
          status: "SUCCESS",
          startedAt: "",
          completedAt: "",
          marketDate: null,
          attemptedCount: 1,
          updatedCount: 1,
          unchangedCount: 0,
          failedCount: 0,
          unavailableCount: 0,
          lastSuccessfulAt: null,
          errorSummary: null,
        },
        {
          dataset: "fundamentals",
          source: "yahoo",
          status: "UNCHANGED",
          startedAt: "",
          completedAt: "",
          marketDate: null,
          attemptedCount: 1,
          updatedCount: 0,
          unchangedCount: 1,
          failedCount: 0,
          unavailableCount: 0,
          lastSuccessfulAt: null,
          errorSummary: null,
        },
      ]),
    ).toBe("SUCCESS");
  });

  it("records --skip-rescore as UNCHANGED with updated_count 0 and still ingests prices and fundamentals", async () => {
    let pricesRan = false;
    let fundamentalsRan = false;
    let rescoreRan = false;
    const summary = await runDailyRefresh({
      ...dailyRefreshOptionsFromArgv(["node", "refresh:daily", "--skip-rescore"]),
      importPrices: async () => {
        pricesRan = true;
        return {
          kind: "prices",
          startedAt: "a",
          finishedAt: "b",
          succeeded: ["MAYBANK"],
          failed: [],
          barsUpserted: 1,
        } satisfies PricesImportReport;
      },
      importFundamentals: async () => {
        fundamentalsRan = true;
        return emptyFundReport();
      },
      rescore: () => {
        rescoreRan = true;
        return { kind: "market-scan" };
      },
    });
    const scores = summary.datasets.find((d) => d.dataset === "scores")!;
    expect(dailyRefreshOptionsFromArgv(["node", "refresh:daily"]).skipRescore).toBe(false);
    expect(pricesRan).toBe(true);
    expect(fundamentalsRan).toBe(true);
    expect(rescoreRan).toBe(false);
    expect(scores.status).toBe("UNCHANGED");
    expect(scores.updatedCount).toBe(0);
    expect(scores.source).toBe("rescore-skipped");
    expect(scores.errorSummary).toBe("rescore skipped by --skip-rescore");
    expect(scores.metadata?.note).toBe("rescore skipped by --skip-rescore");
  });

  it("records a normal daily refresh as a real rescore", async () => {
    let rescoreRan = false;
    const summary = await runDailyRefresh({
      ...dailyRefreshOptionsFromArgv(["node", "refresh:daily"]),
      importPrices: async () =>
        ({
          kind: "prices",
          startedAt: "a",
          finishedAt: "b",
          succeeded: ["MAYBANK"],
          failed: [],
          barsUpserted: 1,
        }) satisfies PricesImportReport,
      importFundamentals: async () => emptyFundReport(),
      rescore: () => {
        rescoreRan = true;
        return { kind: "market-scan" };
      },
    });
    const scores = summary.datasets.find((d) => d.dataset === "scores")!;
    expect(rescoreRan).toBe(true);
    expect(scores.status).toBe("SUCCESS");
    expect(scores.source).toBe("scoreTicker");
    expect(scores.updatedCount).toBe(1);
    expect(scores.errorSummary).toBeNull();
    const fairValue = summary.datasets.find((d) => d.dataset === "fair_value")!;
    expect(fairValue.source).toBe("fair-value");
    expect(fairValue.status).not.toBe("SOURCE_FAILED");
  });

  it("skips Fair Value when prices and fundamentals are not useful and leaves stored rows", async () => {
    const summary = await runDailyRefresh({
      importPrices: async () => {
        throw new Error("price outage");
      },
      importFundamentals: async () => {
        throw new Error("fundamentals outage");
      },
      rescore: () => ({ kind: "ok" }),
    });
    const fairValue = summary.datasets.find((d) => d.dataset === "fair_value")!;
    expect(fairValue.status).toBe("UNCHANGED");
    expect(fairValue.attemptedCount).toBe(0);
    expect(fairValue.updatedCount).toBe(0);
    expect(fairValue.source).toBe("fair-value-skipped");
    expect(fairValue.errorSummary).toBe(
      "Skipped Fair Value because prices/fundamentals did not complete usefully.",
    );
    expect(getDb().select().from(fairValueRuns).all()).toHaveLength(0);
    expect(summary.overallStatus).toBe("SOURCE_FAILED");
  });

  it("keeps overall status on prices and fundamentals when Fair Value fails", async () => {
    const summary = await runDailyRefresh({
      importPrices: async () =>
        ({
          kind: "prices",
          startedAt: "a",
          finishedAt: "b",
          succeeded: ["MAYBANK"],
          failed: [{ ticker: "OTHER", yahooTicker: "OTHER.KL", reason: "fixture" }],
          barsUpserted: 1,
        }) satisfies PricesImportReport,
      importFundamentals: async () => emptyFundReport(),
      rescore: () => ({ kind: "ok" }),
      persistFairValues: () => ({
        attempted: 1,
        inserted: 0,
        unchanged: 0,
        failed: [{ ticker: "MAYBANK", stage: "calculation", message: "fixture calc" }],
        unsupported: 0,
        noValue: 0,
        flagged: 0,
        caution: 0,
        withheld: 0,
        persistenceRefused: false,
      }),
    });
    const fairValue = summary.datasets.find((d) => d.dataset === "fair_value")!;
    expect(summary.datasets.find((d) => d.dataset === "prices")?.status).toBe("PARTIAL");
    expect(summary.overallStatus).toBe("PARTIAL");
    expect(fairValue.status).toBe("SOURCE_FAILED");
    expect(fairValue.source).toBe("fair-value");
    expect(fairValue.errorSummary).toContain("Stage: calculation");
    expect(fairValue.errorSummary).not.toContain("Yahoo");
    expect(fairValue.metadata?.failureStage).toBe("calculation");
    expect(summary.notes.some((note) => note.includes("Fair Value dataset SOURCE_FAILED"))).toBe(true);
  });

  it("refuses the daily refresh before Fair Value writes in snapshot mode", async () => {
    process.env.BURSA_SNAPSHOT_READONLY = "1";
    await expect(runDailyRefresh({ rescore: () => ({ kind: "ok" }) })).rejects.toThrow(
      /read-only snapshot/,
    );
    expect(getDb().select().from(fairValueRuns).all()).toHaveLength(0);
  });

  it("prints the price coverage report after the datasets", () => {
    const text = formatDailyRefreshSummary({
      kind: "daily-refresh", runId: "refresh-test", startedAt: "a", completedAt: "b", marketDate: "2026-11-27",
      timezone: "Asia/Kuala_Lumpur", universeCount: 3, overallStatus: "PARTIAL", notes: [],
      datasets: [{
        dataset: "price_check", source: "saved-prices", status: "PARTIAL", startedAt: "a", completedAt: "b", marketDate: "2026-11-27",
        attemptedCount: 3, updatedCount: 0, unchangedCount: 2, failedCount: 0, unavailableCount: 1, lastSuccessfulAt: null, errorSummary: null,
        metadata: { kind: "price-check", checkedAt: "a", marketDate: "2026-11-27", newestDate: "2026-11-26", newestDaysOld: 1, listed: 3, noPrice: [], stale: [{ ticker: "MKH", name: "MKH", lastDate: "2026-10-27" }], jumps: [], failedThisRun: ["AIZOPA"], previousDate: "2026-11-25", freshCount: 2, retried: ["AIZOPA"], recoveredOnRetry: [] },
      }],
    });
    expect(text).toContain("PRICE COVERAGE\n  2 of 3 listed stocks (66.7%) have closes for both 2026-11-26 and 2026-11-25.");
    expect(text).toContain("Retried 1 after a failed download; 0 recovered.");
    expect(text).toContain("MKH (2026-10-27)");
  });

  it("prints fundamentals fetched and skipped_fresh beside attempted", () => {
    const text = formatDailyRefreshSummary({
      kind: "daily-refresh",
      runId: "refresh-test",
      startedAt: "2026-09-26T12:20:15.488Z",
      completedAt: "2026-09-26T12:30:58.107Z",
      marketDate: "2026-09-26",
      timezone: "Asia/Kuala_Lumpur",
      universeCount: 1058,
      overallStatus: "PARTIAL",
      notes: [],
      datasets: [
        {
          dataset: "fundamentals",
          source: "yahoo",
          status: "PARTIAL",
          startedAt: "a",
          completedAt: "b",
          marketDate: "2026-09-26",
          attemptedCount: 1058,
          updatedCount: 0,
          unchangedCount: 1054,
          failedCount: 4,
          unavailableCount: 4,
          lastSuccessfulAt: "b",
          errorSummary: "Yahoo fundamentals issues for 4 instruments (prior periods preserved).",
          metadata: {
            instrumentsFetched: 32,
            instrumentsSkippedFresh: 1025,
          },
        },
      ],
    });
    expect(text).toContain(
      "attempted=1058 fetched=32 skipped_fresh=1025 updated=0 unchanged=1054 failed=4 unavailable=4",
    );
  });
});
