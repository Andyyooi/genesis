import { describe, expect, it, vi } from "vitest";
import { emptyLineItems, mergeLineItems } from "@/ingest/merge-line-items";
import {
  classifyEmptyYahooResult,
  classifyHttpFailure,
  isUnsupportedYahooListing,
} from "@/providers/fundamental-failures";
import { parseYahooTimeseries, YahooFundamentalProvider } from "@/providers/yahoo-fundamentals";
import { yahooSymbolCandidates } from "@/providers/yahoo-symbol-map";

describe("yahoo symbol mapping", () => {
  it("prefers stored yahoo_ticker then Bursa code .KL", () => {
    expect(
      yahooSymbolCandidates({ yahooTicker: "1155.KL", bursaCode: "1155", ticker: "MAYBANK" }),
    ).toEqual(["1155.KL"]);
    expect(yahooSymbolCandidates({ yahooTicker: null, bursaCode: "0328", ticker: "3REN" })).toEqual([
      "0328.KL",
    ]);
  });
});

describe("line-item merge", () => {
  it("fills nulls and never overwrites a stored number", () => {
    const existing = { ...emptyLineItems(), revenue: 10, equity: null };
    const incoming = { ...emptyLineItems(), revenue: 99, equity: 5, pat: 1 };
    const merged = mergeLineItems(existing, incoming);
    expect(merged.revenue).toBe(10);
    expect(merged.equity).toBe(5);
    expect(merged.pat).toBe(1);
  });
});

describe("yahoo timeseries parse", () => {
  it("uses quote summary annual accounts when the timeseries only reports dividends", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("getcrumb")) return new Response("crumb");
      if (url.includes("/finance/timeseries/")) return Response.json({ timeseries: { result: [{
        annualCashDividendsPaid: [{ asOfDate: "2025-12-31", periodType: "12M", reportedValue: { raw: -25 } }],
      }] } });
      if (url.includes("/quoteSummary/")) return Response.json({ quoteSummary: { result: [{
        incomeStatementHistory: { incomeStatementHistory: [{
          endDate: Date.parse("2025-12-31") / 1000, totalRevenue: 100, netIncome: 30,
        }] },
      }] } });
      return new Response("");
    });
    try {
      const rows = await new YahooFundamentalProvider().annualPeriods("EXAMPLE.KL");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ periodEnd: "2025-12-31", source: "yahoo-quote-summary",
        lineItems: { revenue: 100, pat: 30, cashDividendsPaid: 25 } });
    } finally {
      fetch.mockRestore();
    }
  });

  it("stores annual cash payouts as positive amounts and preserves reported zero", () => {
    const payout = (asOfDate: string, raw: number, periodType = "12M") => ({
      asOfDate, periodType, reportedValue: { raw },
    });
    const rows = parseYahooTimeseries({ timeseries: { result: [{
      annualCashDividendsPaid: [payout("2023-12-31", -25), payout("2024-12-31", 0),
        payout("2025-03-31", -7, "3M")],
    }] } }, "yahoo-timeseries");
    expect(rows.map(row => row.lineItems.cashDividendsPaid)).toEqual([25, 0]);
    expect(mergeLineItems(emptyLineItems(), rows[0].lineItems).cashDividendsPaid).toBe(25);
  });

  it("maps annual 12M points and takes abs capex", () => {
    const periods = parseYahooTimeseries(
      {
        timeseries: {
          result: [
            {
              annualTotalRevenue: [
                { asOfDate: "2024-12-31", periodType: "12M", reportedValue: { raw: 100 } },
              ],
              annualCapitalExpenditure: [
                { asOfDate: "2024-12-31", periodType: "12M", reportedValue: { raw: -20 } },
              ],
              annualStockholdersEquity: [
                { asOfDate: "2024-12-31", periodType: "12M", reportedValue: { raw: 50 } },
              ],
            },
          ],
        },
      },
      "yahoo-timeseries",
    );
    expect(periods).toHaveLength(1);
    expect(periods[0]?.lineItems.revenue).toBe(100);
    expect(periods[0]?.lineItems.capex).toBe(20);
    expect(periods[0]?.lineItems.equity).toBe(50);
    expect(periods[0]?.availableAt).toBeNull();
  });
});

describe("failure codes", () => {
  it("classifies rate limits, empty results, and ETF names", () => {
    expect(classifyHttpFailure(429)).toBe("RATE_LIMIT");
    expect(classifyHttpFailure(404)).toBe("TICKER_MAPPING_ERROR");
    expect(isUnsupportedYahooListing("ABF Malaysia Bond Index")).toBe(true);
    expect(classifyEmptyYahooResult({ name: "3REN Berhad", mappingTried: ["0328.KL"] })).toBe("NO_DATA");
  });
});
