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
    const rows = [bank, { ...bank, ticker: "TOO_EXPENSIVE", price: 4.01 }, { ...bank, ticker: "TOO_SMALL", marketCap: 1.99e9 },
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

  it("includes thresholds that match displayed values despite saved-price rounding", () => {
    const feytech = { ticker: "FEYTECH", price: 0.15000000596046448, dividendYield: 0.03999999841054287 };
    const unique = { ticker: "UNIQUE", price: 0.4000000059604645, dividendYield: 0.03999999940395356 };
    const kopi = { ticker: "KOPI", marketCap: 2_019_999_980.9265137 };
    const rows = [feytech, unique, kopi, missing];
    expect(filterMarketRows(rows, "", "", { budget: 40, yield: 4 })).toEqual([feytech, unique]);
    expect(filterMarketRows(rows, "", "", { budget: 39.99, yield: 4 })).toEqual([feytech]);
    expect(filterMarketRows(rows, "", "", { size: 2.02 })).toEqual([kopi]);
    expect(filterMarketRows(rows, "", "", { size: 2.03 })).toEqual([]);
    expect(filterMarketRows(rows, "", "", parseMarketFilters({ budget: "0", size: "0", yield: "0" }))).toEqual(rows);
  });

  it("uses instrument type for REITs and research profile for banks, with other common stocks separate", () => {
    const rows = [bank, reit, stock, missing];
    expect(filterMarketRows(rows, "", "", { type: "bank" })).toEqual([bank]);
    expect(filterMarketRows(rows, "", "", { type: "reit" })).toEqual([reit]);
    expect(filterMarketRows(rows, "", "", { type: "stock" })).toEqual([stock]);
    expect(filterMarketRows(rows)).toEqual(rows);
  });

  it("honors thresholds with more decimal places than the displayed values", () => {
    const above = { ticker: "ABOVE", marketCap: 2.0045e9, dividendYield: 0.040045 };
    const belowSize = { ...above, ticker: "BELOW_SIZE", marketCap: 2.0035e9 };
    const belowYield = { ...above, ticker: "BELOW_YIELD", dividendYield: 0.040035 };
    expect(filterMarketRows([belowSize, belowYield, above], "", "", { size: 2.004, yield: 4.004 })).toEqual([above]);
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
