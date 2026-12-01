import { describe, expect, it } from "vitest";
import { filterMarketRows, marketLotCost, parseMarketFilters } from "@/market/filters";

const bank = { ticker: "BANK", sector: "Finance", eligible: true, instrumentType: "COMMON_STOCK", researchProfile: "BANK", price: 4.005, marketCap: 2e9, dividendYield: 0.04, researchScore: 70 };
const stock = { ...bank, ticker: "STOCK", researchProfile: "OTHER_FINANCIAL", dividendYield: 0, researchScore: 80 };
const reit = { ...bank, ticker: "REIT", instrumentType: "REIT", dividendYield: 0.06, researchScore: 70 };
const missing = { ticker: "MISSING", researchScore: NaN, dividendYield: null };

describe("Market Scan filters and sorts", () => {
  it("accepts positive thresholds and recognized choices from the URL", () => {
    expect(parseMarketFilters({ budget: "400.5", size: "2", type: "bank", yield: "4", sort: "yield" }))
      .toEqual({ budget: 400.5, size: 2, type: "bank", yield: 4, sort: "yield" });
    expect(Object.values(parseMarketFilters({ budget: "-1", size: "Infinity", type: ["bank"], yield: "RM4", sort: "random" })))
      .toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it("combines inclusive lot cost, size and yield with search, eligibility and the fair range preset", () => {
    const rows = [bank, { ...bank, ticker: "TOO_EXPENSIVE", price: 4.01 }, { ...bank, ticker: "TOO_SMALL", marketCap: 2e9 - 1 },
      { ...bank, ticker: "LOW_YIELD", dividendYield: 0.0399 }, { ...bank, ticker: "NO_CLOSE", price: null },
      { ...bank, ticker: "NO_CAP", marketCap: null }, { ...bank, ticker: "NO_YIELD", dividendYield: null },
      { ...bank, ticker: "NO_MATCH", sector: "Other" }, { ...bank, ticker: "EXCLUDED", eligible: false },
      { ...bank, ticker: "NO_RANGE" }];
    const fairRanges = Object.fromEntries(rows.filter(row => row.ticker !== "NO_RANGE").map(row =>
      [row.ticker, { available: true, position: "below", low: 5, high: 6 }] as const));
    expect(marketLotCost(bank.price)).toBe(400.5);
    expect(filterMarketRows(rows, "finance", "eligible", { budget: 400.5, size: 2, yield: 4, belowFairRange: true, fairRanges }))
      .toEqual([bank]);
  });

  it("uses instrument type for REITs and research profile for banks, with other common stocks separate", () => {
    const rows = [bank, reit, stock, missing];
    expect(filterMarketRows(rows, "", "", { type: "bank" })).toEqual([bank]);
    expect(filterMarketRows(rows, "", "", { type: "reit" })).toEqual([reit]);
    expect(filterMarketRows(rows, "", "", { type: "stock" })).toEqual([stock]);
    expect(filterMarketRows(rows)).toEqual(rows);
  });

  it("sorts research and yield highest first, with ticker ties and missing values last", () => {
    const rows = [missing, reit, bank, stock];
    expect(filterMarketRows(rows, "", "", { sort: "research" })).toEqual([stock, bank, reit, missing]);
    expect(filterMarketRows(rows, "", "", { sort: "yield" })).toEqual([reit, bank, stock, missing]);
    expect(rows).toEqual([missing, reit, bank, stock]);
  });

  it("sorts by position against the fair range, leaving unavailable comparisons at the bottom", () => {
    const fairRanges = {
      BANK: { available: true, position: "inside", low: 3, high: 5, price: 4.005 },
      REIT: { available: true, position: "below", low: 5, high: 6, price: 4.005 },
      STOCK: { available: true, position: "above", low: 2, high: 3, price: 4.005 },
      MISSING: { available: true, position: null, low: 2, high: 3 },
    } as const;
    expect(filterMarketRows([missing, stock, bank, reit], "", "", { sort: "fair", fairRanges })).toEqual([reit, bank, stock, missing]);
  });
});
