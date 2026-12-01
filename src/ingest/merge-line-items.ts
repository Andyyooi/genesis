import type { LineItems } from "@/ingest/types";

type StoredLineItems = LineItems & {
  yahooDividendCashFlow?: {
    cashDividendsPaid: number;
    ocf: number | null;
    capex: number | null;
    availableAt: string | null;
  };
};

const KEYS: (keyof LineItems)[] = [
  "grossProfit", "ebit", "currentAssets", "currentLiabilities", "longTermDebt",
  "revenue",
  "pat",
  "eps",
  "equity",
  "totalDebt",
  "cash",
  "ocf",
  "capex",
  "cashDividendsPaid",
  "shares",
  "dividendPerShare",
  "navPerShare",
  "totalAssets",
];

export function emptyLineItems(): LineItems {
  return {
    grossProfit: null, ebit: null, currentAssets: null, currentLiabilities: null, longTermDebt: null,
    revenue: null,
    pat: null,
    eps: null,
    equity: null,
    totalDebt: null,
    cash: null,
    ocf: null,
    capex: null,
    shares: null,
    dividendPerShare: null,
    navPerShare: null,
    totalAssets: null,
  };
}

/** Fill nulls only. Never replace a stored number, including an explicit 0. */
export function mergeLineItems(existing: LineItems, incoming: LineItems): LineItems {
  const next = { ...existing };
  for (const key of KEYS) {
    if (next[key] == null && incoming[key] !== null && incoming[key] !== undefined) {
      next[key] = incoming[key];
    }
  }
  return next;
}

export function parseLineItemsJson(raw: string | null | undefined): StoredLineItems {
  if (!raw) return emptyLineItems();
  try {
    return { ...emptyLineItems(), ...(JSON.parse(raw) as Partial<StoredLineItems>) };
  } catch {
    return emptyLineItems();
  }
}

export function latestAnnualHasCore(items: LineItems): boolean {
  return items.revenue !== null || items.pat !== null || items.equity !== null;
}

export function latestAnnualIsFull(items: LineItems): boolean {
  return items.revenue !== null && items.pat !== null && items.equity !== null;
}
