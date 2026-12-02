import type { ListFairRange } from "@/lib/fair-range-summary";
import { marketCompanyType, marketLotCost } from "@/market/filters";

export function toMarketResultRow(row: Record<string, unknown>, buyScore: number | null) {
  return {
    ticker: String(row.ticker),
    name: row.name,
    pn17: row.pn17,
    buyScore,
    researchScore: row.researchScore,
    valuationScore: row.valuationScore,
    needsVerification: row.needsVerification,
    confidence: row.confidence,
    coreCoverageRatio: row.coreCoverageRatio,
    coverage: row.coverage,
    eligible: row.eligible,
    instrumentType: row.instrumentType,
    researchProfile: row.researchProfile,
    companyType: marketCompanyType(row),
    lotCost: marketLotCost(row.price),
    sizeInBillions: typeof row.marketCap === "number" && Number.isFinite(row.marketCap) ? row.marketCap / 1e9 : null,
    dividendYield: typeof row.dividendYield === "number" && Number.isFinite(row.dividendYield) ? row.dividendYield : null,
    freshness: row.freshness,
    availableFactors: row.availableFactors,
    expectedFactors: row.expectedFactors,
    exclusionReasons: row.exclusionReasons,
  };
}

export type MarketResultRow = ReturnType<typeof toMarketResultRow>;

export function visibleFairRanges(rows: MarketResultRow[], fairRanges: Record<string, ListFairRange>) {
  return Object.fromEntries(rows.flatMap(({ ticker }) => {
    const range = fairRanges[ticker];
    return range?.available ? [[ticker, range] as const] : [];
  }));
}
