import { describe, expect, it } from "vitest";
import { portfolioBalance } from "@/lib/portfolio-balance";

describe("portfolioBalance", () => {
  it("weights holdings and groups sectors by current market value", () => {
    const balance = portfolioBalance([
      { ticker: "A", sector: "Financial Services", value: 100 },
      { ticker: "B", sector: "Technology", value: 200 },
      { ticker: "C", sector: "Financial Services", value: 300 },
      { ticker: "D", sector: " ", value: 100 },
      { ticker: "E", sector: null, value: 100 },
    ]);
    expect([...balance.shares]).toEqual([["A", 12.5], ["B", 25], ["C", 37.5], ["D", 12.5], ["E", 12.5]]);
    expect(balance.sectors).toEqual([
      { name: "Financial Services", value: 400, percent: 50 },
      { name: "Other / unknown", value: 200, percent: 25 },
      { name: "Technology", value: 200, percent: 25 },
    ]);
    expect(balance.missing).toBe(0);
  });

  it("excludes missing and invalid values from the denominator", () => {
    const balance = portfolioBalance([
      { ticker: "A", sector: "Technology", value: 500 },
      { ticker: "B", sector: "Property", value: null },
      { ticker: "C", sector: "Property", value: Infinity },
      { ticker: "D", sector: "Property", value: -5 },
    ]);
    expect(balance.shares).toEqual(new Map([["A", 100]]));
    expect(balance.sectors).toEqual([{ name: "Technology", value: 500, percent: 100 }]);
    expect(balance.missing).toBe(3);
  });

  it("does not invent percentages for empty, unpriced or zero-value portfolios", () => {
    for (const [value, missing] of [[null, 1], [0, 0]] as const) {
      expect(portfolioBalance([{ ticker: "A", sector: null, value }])).toEqual({
        shares: new Map(), sectors: [], missing,
      });
    }
    expect(portfolioBalance([])).toEqual({ shares: new Map(), sectors: [], missing: 0 });
  });
});
