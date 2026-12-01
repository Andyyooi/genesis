import { fairRangeSortValue, type ListFairRange } from "@/lib/fair-range-summary";

export const STRONG_RESEARCH_SCORE = 60;
const SAVED_PRICE_RELATIVE_TOLERANCE = 2 ** -23;

export type MarketFilters = {
  budget?: number;
  size?: number;
  type?: "stock" | "reit" | "bank";
  yield?: number;
  sort?: "research" | "yield" | "fair";
};

type MarketOptions = MarketFilters & {
  belowFairRange?: boolean;
  fairRanges?: Record<string, ListFairRange>;
};

function positiveParam(value: unknown) {
  if (typeof value !== "string" || !/^\d*\.?\d+(?:e[+-]?\d+)?$/i.test(value.trim())) return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function parseMarketFilters(params: Record<string, unknown>): MarketFilters {
  const { type, sort } = params;
  return {
    budget: positiveParam(params.budget),
    size: positiveParam(params.size),
    yield: positiveParam(params.yield),
    type: type === "stock" || type === "reit" || type === "bank" ? type : undefined,
    sort: sort === "research" || sort === "yield" || sort === "fair" ? sort : undefined,
  };
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function meetsMinimum(value: number | null, minimum: number) {
  return value !== null && value >= minimum * (1 - SAVED_PRICE_RELATIVE_TOLERANCE);
}

export function marketLotCost(value: unknown): number | null {
  const price = finite(value);
  return price !== null && price > 0 ? finite(Math.round(price * 10_000) / 100) : null;
}

export function marketCompanyType(row: Record<string, unknown>): MarketFilters["type"] {
  if (row.instrumentType === "REIT") return "reit";
  if (row.researchProfile === "BANK") return "bank";
  if (row.instrumentType === "COMMON_STOCK") return "stock";
}

export function filterMarketRows<T extends Record<string, unknown>>(rows: T[], query = "", eligibility = "", options: MarketOptions = {}) {
  const q = query.trim().toLowerCase();
  const { budget, size, type, yield: minYield, sort } = options;
  const matching = rows.filter((row) => {
    const range = options.fairRanges?.[String(row.ticker)];
    const lot = marketLotCost(row.price);
    const cap = finite(row.marketCap);
    const dividendYield = finite(row.dividendYield);
    return (!q || [row.ticker, row.name, row.sector].some((value) => String(value ?? "").toLowerCase().includes(q))) &&
      (eligibility === "eligible" ? row.eligible === true : eligibility === "excluded" ? row.eligible !== true : true) &&
      (budget === undefined || (lot !== null && lot <= budget)) &&
      (size === undefined || meetsMinimum(cap, size * 1_000_000_000)) &&
      (!type || marketCompanyType(row) === type) &&
      (minYield === undefined || meetsMinimum(dividendYield, minYield / 100)) &&
      (!options.belowFairRange || (row.eligible === true && row.insufficient !== true &&
        typeof row.researchScore === "number" && Number.isFinite(row.researchScore) && row.researchScore >= STRONG_RESEARCH_SCORE &&
        range?.available === true && range.position === "below"));
  });
  if (!sort) return matching;
  return matching.map(row => ({
    row,
    value: sort === "fair" ? finite(fairRangeSortValue(options.fairRanges?.[String(row.ticker)]))
      : finite(sort === "yield" ? row.dividendYield : row.researchScore),
  })).sort((a, b) =>
    (b.value ?? -Infinity) - (a.value ?? -Infinity) || String(a.row.ticker).localeCompare(String(b.row.ticker)),
  ).map(({ row }) => row);
}
