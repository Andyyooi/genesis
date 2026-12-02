import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarketResults } from "@/components/research/market-results";
import { toMarketResultRow, visibleFairRanges } from "@/market/result-props";
import type { MarketFilters } from "@/market/filters";

const { useHeldTickers } = vi.hoisted(() => ({ useHeldTickers: vi.fn(() => new Set<string>()) }));
vi.mock("@/components/holdings-store", () => ({ useHeldTickers }));

const rows = Array.from({ length: 60 }, (_, i) => ({
  ticker: `COMPANY${i + 1}`,
  name: `Company ${i + 1}`,
  eligible: true,
  researchScore: 70,
  valuationScore: 50,
  coreCoverageRatio: 0.75,
  availableFactors: 9,
  expectedFactors: 12,
  confidence: "MEDIUM",
  freshness: "FRESH",
}));

function render(
  requestedPage = "1",
  selectedRows: Record<string, unknown>[] = rows,
  belowFairRange = false,
  filters?: MarketFilters,
) {
  return renderToStaticMarkup(
    createElement(MarketResults, {
      rows: selectedRows.map(row => toMarketResultRow(row, null)),
      total: 60,
      query: "bank & trust",
      eligibility: "eligible",
      requestedPage,
      fairRanges: {},
      belowFairRange,
      filters,
    }),
  );
}

describe("market explorer results", () => {
  it("keeps the fair-range filter optional and preserves it through search and pagination", () => {
    const unfiltered = render();
    expect(unfiltered).toContain("Filter by below fair range");
    expect(unfiltered).not.toContain('name="fair" value="below"');
    expect(unfiltered).toContain("This is price context, not a forecast.");
    const html = render("1", rows, true);
    expect(html).toContain('name="fair" value="below"');
    expect(html).toContain("q=bank+%26+trust&amp;eligibility=eligible&amp;fair=below&amp;page=2#companies");
    expect(html).toContain("Below fair range · On");
  });
  it("paginates without dropping names and preserves filters in navigation", () => {
    const first = render();
    expect(first).toContain('href="/stock/COMPANY1"');
    expect(first).toContain('href="/stock/COMPANY25"');
    expect(first).not.toContain('href="/stock/COMPANY26"');
    expect(first).toContain(
      "q=bank+%26+trust&amp;eligibility=eligible&amp;page=2#companies",
    );
    const second = render("2");
    expect(second).toContain('href="/stock/COMPANY26"');
    expect(second).toContain('href="/stock/COMPANY50"');
    expect(second).not.toContain('href="/stock/COMPANY25"');
    const last = render("3");
    expect(last).toContain('href="/stock/COMPANY60"');
    expect(last).not.toContain('rel="next"');
  });

  it("prioritizes a holding from a later page after projecting the market data", () => {
    useHeldTickers.mockReturnValueOnce(new Set(["COMPANY60"]));
    const html = render();
    expect(html.indexOf('href="/stock/COMPANY60"')).toBeGreaterThan(-1);
    expect(html.indexOf('href="/stock/COMPANY60"')).toBeLessThan(html.indexOf('href="/stock/COMPANY1"'));
    expect(html).not.toContain('href="/stock/COMPANY25"');
    expect(html).toContain("My holding");
  });

  it("keeps the selected order and carries all URL filters through pagination and the fair-range toggle", () => {
    useHeldTickers.mockReturnValueOnce(new Set(["COMPANY60"]));
    const html = render("1", rows, true, { budget: 500, size: 2, type: "bank", yield: 4, sort: "yield" });
    expect(html).toContain('href="/stock/COMPANY1"');
    expect(html).not.toContain('href="/stock/COMPANY60"');
    expect(html).toContain("q=bank+%26+trust&amp;eligibility=eligible&amp;fair=below&amp;budget=500&amp;size=2&amp;type=bank&amp;yield=4&amp;sort=yield&amp;page=2#companies");
    expect(html).toContain('q=bank+%26+trust&amp;eligibility=eligible&amp;budget=500&amp;size=2&amp;type=bank&amp;yield=4&amp;sort=yield#companies"');
    expect(html).toContain('<option value="yield" selected="">Highest dividend yield</option>');
  });

  it("only sends display fields and available ranges for matching rows", () => {
    const row = toMarketResultRow({ ...rows[0], sector: "Technology", marketCap: 1e9 }, 75);
    expect(row).toMatchObject({ ticker: "COMPANY1", name: "Company 1", buyScore: 75, researchScore: 70 });
    expect(row).not.toHaveProperty("sector");
    expect(row).not.toHaveProperty("marketCap");
    const range = { available: true, position: "below", low: 1, high: 2 } as const;
    expect(visibleFairRanges([row, toMarketResultRow(rows[1], null)], {
      COMPANY1: range,
      COMPANY2: { available: false },
      COMPANY3: range,
    })).toEqual({ COMPANY1: range });
  });

  it("bounds invalid and out-of-range pages", () => {
    for (const page of [
      "0",
      "-1",
      "not-a-page",
      "1.5",
      "Infinity",
      "99999999999999999999",
    ]) {
      expect(render(page)).toContain('href="/stock/COMPANY1"');
    }
    expect(render("999")).toContain('href="/stock/COMPANY51"');
  });

  it("keeps unavailable values honest and exclusion evidence accessible", () => {
    const html = render("1", [
      {
        ticker: "THIN",
        name: "Thin Data",
        eligible: false,
        researchScore: null,
        valuationScore: Number.NaN,
        needsVerification: true,
        confidence: "VERY_LOW",
        freshness: "VERY_STALE",
        exclusionReasons: ["Core coverage too low.", "Accounts are stale."],
      },
    ]);
    expect(html).toContain("Unavailable");
    expect(html).not.toContain("NaN");
    expect(html).not.toContain("0%");
    expect(html).toContain("Needs verification");
    expect(html).toContain("VERY STALE");
    expect(html).toContain("Core coverage too low. Accounts are stale.");
    expect(html).toContain('aria-label="Review THIN: excluded"');
  });

  it("shows coverage with factor counts and handles an empty filter result", () => {
    expect(render()).toContain("75%");
    expect(render()).toContain("9 of 12");
    const empty = render("10", []);
    expect(empty).toContain("No companies match these filters");
    expect(empty).toContain("Clear filters");
    expect(empty).not.toContain('rel="next"');
    expect(empty).not.toContain('rel="prev"');
  });
});
