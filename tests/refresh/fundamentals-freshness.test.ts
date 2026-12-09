import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { loadScoringConfig } from "@/config/load-scoring";
import { getDb } from "@/db/client";
import { financialPeriods, instruments, priceBars } from "@/db/schema";
import { emptyLineItems } from "@/ingest/merge-line-items";
import { importYahooFundamentals } from "@/market/ingest-fundamentals-yahoo";
import { loadSteadyDividends } from "@/opportunities/steady-dividends";
import { FundamentalIngestError } from "@/providers/fundamental-failures";
import type { FundamentalPeriodDraft, FundamentalProvider } from "@/providers/types";
import { runDailyRefresh } from "@/refresh/daily";
import {
  DAILY_FUNDAMENTALS_RECHECK_DAYS,
  evaluateFundamentalsFreshness,
  utcCalendarDaysBetween,
} from "@/refresh/fundamentals-freshness";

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

function seedInstrument(ticker: string, over: Partial<{ name: string }> = {}) {
  const now = new Date().toISOString();
  getDb()
    .insert(instruments)
    .values({
      ticker,
      bursaCode: "1155",
      yahooTicker: `${ticker}.KL`,
      name: over.name ?? `${ticker} Test`,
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

function seedYahooAnnual(
  ticker: string,
  args: {
    periodEnd: string;
    retrievedAt: string;
    lineItems: Record<string, number | null>;
  },
) {
  const instrument = getDb().select().from(instruments).where(eq(instruments.ticker, ticker)).get()!;
  getDb()
    .insert(financialPeriods)
    .values({
      instrumentId: instrument.id,
      fiscalYear: Number(args.periodEnd.slice(0, 4)),
      fiscalQuarter: null,
      periodEnd: args.periodEnd,
      fiscalPeriod: `FY${args.periodEnd.slice(0, 4)}`,
      availableAt: null,
      filingDate: null,
      availableAtSource: null,
      retrievedAt: args.retrievedAt,
      statementType: "annual",
      source: "yahoo",
      actualOrEstimate: "actual",
      lineItemsJson: JSON.stringify({ ...emptyLineItems(), ...args.lineItems }),
    })
    .run();
}

function draftPeriod(periodEnd: string, over: Partial<FundamentalPeriodDraft> = {}): FundamentalPeriodDraft {
  return {
    periodEnd,
    fiscalYear: Number(periodEnd.slice(0, 4)),
    fiscalQuarter: null,
    fiscalPeriod: `FY${periodEnd.slice(0, 4)}`,
    statementType: "annual",
    source: "yahoo-timeseries",
    availableAt: null,
    filingDate: null,
    availableAtSource: null,
    actualOrEstimate: "actual",
    lineItems: {
      ...emptyLineItems(),
      revenue: 2e9,
      pat: 2e8,
      equity: 5e9,
      ...over.lineItems,
    },
    ...over,
  };
}

function countingProvider(periodsBySymbol: Record<string, FundamentalPeriodDraft[]>): FundamentalProvider & {
  calls: string[];
} {
  const calls: string[] = [];
  return {
    id: "test-counting",
    calls,
    async annualPeriods(yahooTicker: string) {
      calls.push(yahooTicker);
      return periodsBySymbol[yahooTicker] ?? periodsBySymbol["*"] ?? [];
    },
  };
}

describe("evaluateFundamentalsFreshness", () => {
  it("requires refresh when there are no Yahoo annuals", () => {
    const d = evaluateFundamentalsFreshness({
      yahooAnnuals: [],
      asOf: new Date("2026-09-26T00:00:00.000Z"),
    });
    expect(d.needsRefresh).toBe(true);
    expect(d.reason).toBe("no_yahoo_annuals");
  });

  it("requires refresh when latest annual is incomplete", () => {
    const d = evaluateFundamentalsFreshness({
      asOf: new Date("2026-09-26T00:00:00.000Z"),
      yahooAnnuals: [
        {
          periodEnd: "2024-12-31",
          retrievedAt: "2026-09-25T00:00:00.000Z",
          lineItemsJson: JSON.stringify({ revenue: 1, pat: null, equity: null }),
        },
      ],
    });
    expect(d.needsRefresh).toBe(true);
    expect(d.reason).toBe("incomplete_latest");
  });

  it("skips when complete and within recheck window", () => {
    const d = evaluateFundamentalsFreshness({
      asOf: new Date("2026-09-26T00:00:00.000Z"),
      recheckAfterDays: 14,
      yahooAnnuals: [
        {
          periodEnd: "2024-12-31",
          retrievedAt: "2026-09-20T12:00:00.000Z",
          lineItemsJson: JSON.stringify({ revenue: 1, pat: 1, equity: 1 }),
        },
      ],
    });
    expect(d.needsRefresh).toBe(false);
    expect(d.reason).toBe("fresh_complete");
    expect(d.daysSinceRetrieved).toBe(6);
  });

  it("requires refresh when retrieved_at is at/past the recheck threshold", () => {
    const d = evaluateFundamentalsFreshness({
      asOf: new Date("2026-09-26T00:00:00.000Z"),
      recheckAfterDays: 14,
      yahooAnnuals: [
        {
          periodEnd: "2024-12-31",
          retrievedAt: "2026-09-12T00:00:00.000Z",
          lineItemsJson: JSON.stringify({ revenue: 1, pat: 1, equity: 1 }),
        },
      ],
    });
    expect(d.needsRefresh).toBe(true);
    expect(d.reason).toBe("recheck_due");
    expect(utcCalendarDaysBetween("2026-09-12T00:00:00.000Z", new Date("2026-09-26T00:00:00.000Z"))).toBe(14);
    expect(DAILY_FUNDAMENTALS_RECHECK_DAYS).toBe(14);
  });
});

describe("importYahooFundamentals freshness gate", () => {
  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "genesis-fund-gate-"));
    process.env.BURSA_SQLITE_PATH = join(tempDir, "test.db");
    delete process.env.VERCEL;
    delete process.env.BURSA_SNAPSHOT_READONLY;
    resetDb();
    getDb();
    seedInstrument("MAYBANK");
  });

  afterEach(() => {
    resetDb();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
    if (PREV_PATH === undefined) delete process.env.BURSA_SQLITE_PATH;
    else process.env.BURSA_SQLITE_PATH = PREV_PATH;
  });

  it("retains same-year Yahoo dividend and cash-flow evidence without replacing filed accounts", async () => {
    const instrument = getDb().select().from(instruments).get()!;
    const years = ["2023-12-31", "2024-12-31", "2025-12-31"];
    for (const periodEnd of years) {
      const filing = draftPeriod(periodEnd, {
        source: "company report", availableAt: periodEnd,
        lineItems: { ...emptyLineItems(), revenue: 500, ocf: 20, capex: 10 },
      });
      getDb().insert(financialPeriods).values({
        ...filing, instrumentId: instrument.id, retrievedAt: periodEnd, lineItemsJson: JSON.stringify(filing.lineItems),
      }).run();
    }
    const provider = countingProvider({ "*": years.map(periodEnd => draftPeriod(periodEnd, {
      availableAt: periodEnd === "2025-12-31" ? "2026-03-01" : periodEnd,
      lineItems: { ...emptyLineItems(), revenue: 900, ocf: 100, capex: 20, cashDividendsPaid: 40 },
    })) });
    const report = await importYahooFundamentals(provider);
    expect(report).toMatchObject({ filled: 3, inserted: 0 });
    expect((await importYahooFundamentals(provider)).filled).toBe(0);
    const rows = getDb().select().from(financialPeriods).all();
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.source).toBe("company report");
      expect(JSON.parse(row.lineItemsJson!)).toMatchObject({
        revenue: 500, ocf: 20, capex: 10,
        yahooDividendCashFlow: { ocf: 100, capex: 20, cashDividendsPaid: 40 },
      });
    }
    expect(loadSteadyDividends("2026-02-01").total).toBe(0);
    expect(loadSteadyDividends("2026-08-01").entries[0]).toMatchObject({
      ticker: "MAYBANK", years: [2025, 2024, 2023].map(fiscalYear => ({ fiscalYear, coverage: 2 })),
    });
  });

  it("uses a published Yahoo dividend cut before the undated filing's reporting lag ends", async () => {
    for (const fiscalYear of [2022, 2023, 2024]) {
      seedYahooAnnual("MAYBANK", {
        periodEnd: `${fiscalYear}-12-31`, retrievedAt: "2026-01-01",
        lineItems: { ocf: 100, capex: 20, cashDividendsPaid: 40 },
      });
    }
    const instrument = getDb().select().from(instruments).get()!;
    const filing = draftPeriod("2025-12-31", { source: "company report" });
    getDb().insert(financialPeriods).values({
      ...filing, instrumentId: instrument.id, retrievedAt: "2026-01-01", lineItemsJson: JSON.stringify(filing.lineItems),
    }).run();
    await importYahooFundamentals(countingProvider({ "*": [draftPeriod("2025-12-31", {
      availableAt: "2026-02-01",
      lineItems: { ...emptyLineItems(), ocf: 100, capex: 20, cashDividendsPaid: 0 },
    })] }));
    expect(loadSteadyDividends("2026-01-31").total).toBe(1);
    expect(loadSteadyDividends("2026-02-01").total).toBe(0);
  });

  it("does not call Yahoo when fundamentals are fresh and complete", async () => {
    seedYahooAnnual("MAYBANK", {
      periodEnd: "2024-12-31",
      retrievedAt: "2026-09-24T10:00:00.000Z",
      lineItems: { revenue: 1e9, pat: 1e8, equity: 5e9 },
    });
    const provider = countingProvider({
      "*": [draftPeriod("2025-12-31")],
    });
    const before = getDb().select().from(financialPeriods).all();
    const report = await importYahooFundamentals(provider, {
      freshnessGate: { asOf: new Date("2026-09-26T00:00:00.000Z"), recheckAfterDays: 14 },
    });
    expect(provider.calls).toEqual([]);
    expect(report.instrumentsSkippedFresh).toBe(1);
    expect(report.instrumentsFetched).toBe(0);
    expect(report.instrumentsUnchanged).toBe(1);
    expect(getDb().select().from(financialPeriods).all()).toEqual(before);
  });

  it("calls Yahoo when fundamentals are past the refresh threshold", async () => {
    seedYahooAnnual("MAYBANK", {
      periodEnd: "2024-12-31",
      retrievedAt: "2026-09-01T10:00:00.000Z",
      lineItems: { revenue: 1e9, pat: 1e8, equity: 5e9 },
    });
    const provider = countingProvider({
      "MAYBANK.KL": [draftPeriod("2024-12-31")],
    });
    const report = await importYahooFundamentals(provider, {
      freshnessGate: { asOf: new Date("2026-09-26T00:00:00.000Z"), recheckAfterDays: 14 },
    });
    expect(provider.calls).toContain("MAYBANK.KL");
    expect(report.instrumentsSkippedFresh).toBe(0);
    expect(report.instrumentsFetched).toBe(1);
  });

  it("calls Yahoo when there are no existing fundamentals", async () => {
    const provider = countingProvider({
      "MAYBANK.KL": [draftPeriod("2024-12-31")],
    });
    const report = await importYahooFundamentals(provider, {
      freshnessGate: { asOf: new Date("2026-09-26T00:00:00.000Z") },
    });
    expect(provider.calls.length).toBeGreaterThan(0);
    expect(report.instrumentsUpdated).toBe(1);
    expect(report.inserted).toBe(1);
  });

  it("calls Yahoo when existing fundamentals are incomplete", async () => {
    seedYahooAnnual("MAYBANK", {
      periodEnd: "2024-12-31",
      retrievedAt: "2026-09-25T10:00:00.000Z",
      lineItems: { revenue: 1e9, pat: null, equity: null },
    });
    const provider = countingProvider({
      "MAYBANK.KL": [
        draftPeriod("2024-12-31", {
          lineItems: { ...emptyLineItems(), revenue: 1e9, pat: 1e8, equity: 5e9 },
        }),
      ],
    });
    const report = await importYahooFundamentals(provider, {
      freshnessGate: { asOf: new Date("2026-09-26T00:00:00.000Z") },
    });
    expect(provider.calls).toContain("MAYBANK.KL");
    expect(report.filled).toBeGreaterThan(0);
  });

  it("preserves existing data when Yahoo is unavailable", async () => {
    seedYahooAnnual("MAYBANK", {
      periodEnd: "2024-12-31",
      retrievedAt: "2026-09-01T10:00:00.000Z",
      lineItems: { revenue: 1e9, pat: 1e8, equity: 5e9 },
    });
    const before = getDb().select().from(financialPeriods).all()[0]!;
    const provider: FundamentalProvider = {
      id: "boom",
      async annualPeriods() {
        throw new Error("Yahoo down");
      },
    };
    const report = await importYahooFundamentals(provider, {
      freshnessGate: { asOf: new Date("2026-09-26T00:00:00.000Z") },
    });
    expect(report.failed).toHaveLength(1);
    const after = getDb().select().from(financialPeriods).all()[0]!;
    expect(after.lineItemsJson).toBe(before.lineItemsJson);
    expect(after.periodEnd).toBe(before.periodEnd);
    expect(after.retrievedAt).toBe(before.retrievedAt);
  });

  it("counts Yahoo having no accounts as never available only when none were ever stored, and tracks per-symbol unavailability separately", async () => {
    const empty = countingProvider({ "*": [] });
    const gate = { freshnessGate: { asOf: new Date("2026-09-26T00:00:00.000Z") } };
    const first = await importYahooFundamentals(empty, gate);
    expect(first.failed.map((f) => f.code)).toEqual(["NO_DATA"]);
    expect(first.neverAvailableNoData).toBe(1);
    expect(first.symbolUnavailable).toBe(0);
    seedYahooAnnual("MAYBANK", {
      periodEnd: "2024-12-31",
      retrievedAt: "2026-09-01T10:00:00.000Z",
      lineItems: { revenue: 1e9, pat: 1e8, equity: 5e9 },
    });
    const second = await importYahooFundamentals(countingProvider({ "*": [] }), gate);
    expect(second.failed).toHaveLength(1);
    expect(second.neverAvailableNoData).toBe(0);
    expect(second.symbolUnavailable).toBe(1);
    const notFound: FundamentalProvider = {
      id: "yahoo-test",
      async annualPeriods() {
        throw new FundamentalIngestError("TICKER_MAPPING_ERROR", "Yahoo quoteSummary HTTP 404", 404);
      },
    };
    const third = await importYahooFundamentals(notFound, gate);
    expect(third.failed.map((f) => f.code)).toEqual(["TICKER_MAPPING_ERROR"]);
    expect(third.neverAvailableNoData).toBe(0);
    expect(third.symbolUnavailable).toBe(1);
    const outage: FundamentalProvider = {
      id: "yahoo-test",
      async annualPeriods() {
        throw new FundamentalIngestError("PARSING_ERROR", "Unexpected Yahoo payload", 200);
      },
    };
    const fourth = await importYahooFundamentals(outage, gate);
    expect(fourth.failed.map((f) => f.code)).toEqual(["PARSING_ERROR"]);
    expect(fourth.neverAvailableNoData).toBe(0);
    expect(fourth.symbolUnavailable).toBe(0);
  });

  it("persists a new annual period when Yahoo returns one", async () => {
    seedYahooAnnual("MAYBANK", {
      periodEnd: "2023-12-31",
      retrievedAt: "2026-09-01T10:00:00.000Z",
      lineItems: { revenue: 1e9, pat: 1e8, equity: 5e9 },
    });
    const provider = countingProvider({
      "MAYBANK.KL": [
        draftPeriod("2023-12-31"),
        draftPeriod("2024-12-31", {
          lineItems: { ...emptyLineItems(), revenue: 1.1e9, pat: 1.1e8, equity: 5.5e9 },
        }),
      ],
    });
    const report = await importYahooFundamentals(provider, {
      freshnessGate: { asOf: new Date("2026-09-26T00:00:00.000Z") },
    });
    expect(report.inserted).toBe(1);
    const ends = getDb()
      .select()
      .from(financialPeriods)
      .all()
      .map((r) => r.periodEnd)
      .sort();
    expect(ends).toEqual(["2023-12-31", "2024-12-31"]);
  });

  it("leaves existing rows unchanged when Yahoo returns no new data", async () => {
    seedYahooAnnual("MAYBANK", {
      periodEnd: "2024-12-31",
      retrievedAt: "2026-09-01T10:00:00.000Z",
      lineItems: { revenue: 1e9, pat: 1e8, equity: 5e9 },
    });
    const before = getDb().select().from(financialPeriods).all()[0]!;
    const provider = countingProvider({
      "MAYBANK.KL": [
        draftPeriod("2024-12-31", {
          lineItems: { ...emptyLineItems(), revenue: 1e9, pat: 1e8, equity: 5e9 },
        }),
      ],
    });
    const report = await importYahooFundamentals(provider, {
      freshnessGate: { asOf: new Date("2026-09-26T00:00:00.000Z") },
    });
    expect(report.unchanged).toBe(1);
    expect(report.inserted).toBe(0);
    expect(report.filled).toBe(0);
    const after = getDb().select().from(financialPeriods).all()[0]!;
    expect(after.lineItemsJson).toBe(before.lineItemsJson);
    // retrieved_at advances so the daily gate will skip until the next recheck window
    expect(after.retrievedAt).not.toBe(before.retrievedAt);
  });

  it("without freshnessGate still fetches (manual/backfill path)", async () => {
    seedYahooAnnual("MAYBANK", {
      periodEnd: "2024-12-31",
      retrievedAt: "2026-09-25T10:00:00.000Z",
      lineItems: { revenue: 1e9, pat: 1e8, equity: 5e9 },
    });
    const provider = countingProvider({
      "MAYBANK.KL": [draftPeriod("2024-12-31")],
    });
    await importYahooFundamentals(provider);
    expect(provider.calls).toContain("MAYBANK.KL");
  });
});

describe("daily refresh wires freshness gate without changing prices/scoring rules", () => {
  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "genesis-daily-gate-"));
    process.env.BURSA_SQLITE_PATH = join(tempDir, "test.db");
    delete process.env.VERCEL;
    delete process.env.BURSA_SNAPSHOT_READONLY;
    resetDb();
    getDb();
    seedInstrument("MAYBANK");
    getDb()
      .insert(priceBars)
      .values({
        instrumentId: 1,
        barDate: "2026-09-23",
        open: 10,
        high: 10,
        low: 10,
        close: 10.32,
        volume: 1000,
        adjClose: 10.32,
        asOf: "2026-09-23T16:00:00+08:00",
        source: "yahoo",
        adjusted: true,
        retrievedAt: "2026-09-23T10:00:00.000Z",
      })
      .run();
    seedYahooAnnual("MAYBANK", {
      periodEnd: "2024-12-31",
      retrievedAt: "2026-09-24T10:00:00.000Z",
      lineItems: { revenue: 1e9, pat: 1e8, equity: 5e9 },
    });
  });

  afterEach(() => {
    resetDb();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
    if (PREV_PATH === undefined) delete process.env.BURSA_SQLITE_PATH;
    else process.env.BURSA_SQLITE_PATH = PREV_PATH;
  });

  it("passes freshnessGate to fundamentals and daily price 5d/100ms options", async () => {
    const priceOpts: unknown[] = [];
    const fundOpts: unknown[] = [];
    const summary = await runDailyRefresh({
      importPrices: async (opts) => {
        priceOpts.push(opts);
        return {
          kind: "prices",
          startedAt: "a",
          finishedAt: "b",
          succeeded: ["MAYBANK"],
          failed: [],
          barsUpserted: 1,
        };
      },
      importFundamentals: async (opts) => {
        fundOpts.push(opts);
        return {
          kind: "fundamentals-yahoo",
          startedAt: "a",
          finishedAt: "b",
          attempted: 1,
          upserted: 0,
          inserted: 0,
          filled: 0,
          unchanged: 0,
          skippedHadFilings: 0,
          skippedOtherSource: 0,
          instrumentsUpdated: 0,
          instrumentsUnchanged: 1,
          instrumentsSkippedFresh: 1,
          instrumentsFetched: 0,
          failed: [],
        };
      },
      rescore: () => ({ kind: "ok" }),
      now: () => new Date("2026-09-26T10:00:00.000Z"),
    });
    expect(priceOpts[0]).toMatchObject({
      listedOnly: true,
      skipAlerts: true,
      range: "auto",
      rateLimitMs: 100,
    });
    expect(fundOpts[0]).toMatchObject({
      freshnessGate: {
        recheckAfterDays: DAILY_FUNDAMENTALS_RECHECK_DAYS,
      },
    });
    expect(summary.datasets.find((d) => d.dataset === "fundamentals")?.metadata).toMatchObject({
      requestsSucceeded: 0,
      instrumentsSkippedFresh: 1,
      instrumentsFetched: 0,
      recheckAfterDays: 14,
    });
    expect(getDb().select().from(priceBars).all()[0]!.close).toBe(10.32);
  });

  it("keeps scoring concern penalties enabled", () => {
    const config = loadScoringConfig();
    expect(config.concerns.apply_score_penalty).toBe(true);
  });
});
