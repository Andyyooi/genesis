import { loadScoringConfig } from "@/config/load-scoring";
import { getSqlite } from "@/db/client";
import { loadDividendCoverage } from "@/db/dividends";
import { parseLineItemsJson } from "@/ingest/merge-line-items";
import { offsetDays, selectDividend } from "@/lib/dividend-yield";
import { usableAccounts } from "@/metrics/evidence";
import { freeCashFlow } from "@/metrics/free-cash-flow";

type AnnualCash = {
  fiscalYear: number;
  periodEnd: string;
  ocf: number | null;
  capex: number | null;
  cashDividendsPaid: number | null | undefined;
};

export function coveredDividendYears(annuals: readonly AnnualCash[], asOf: string) {
  const recent = [...annuals].filter(row => row.periodEnd <= asOf.slice(0, 10))
    .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd)).slice(0, 5);
  if (!recent.length || recent[0].periodEnd < offsetDays(asOf, -550)) return [];
  const years: { fiscalYear: number; coverage: number }[] = [];
  for (const [index, row] of recent.entries()) {
    const newer = recent[index - 1];
    if (newer && (newer.fiscalYear !== row.fiscalYear + 1 ||
      row.periodEnd < offsetDays(newer.periodEnd, -410) || row.periodEnd > offsetDays(newer.periodEnd, -320))) break;
    const fcf = freeCashFlow(row.ocf, row.capex);
    const paid = row.cashDividendsPaid;
    if (paid == null || !Number.isFinite(paid) || paid <= 0 || fcf === null || fcf < paid) break;
    years.push({ fiscalYear: row.fiscalYear, coverage: fcf / paid });
  }
  return years.length >= 3 ? years : [];
}

type AnnualRow = {
  id: number;
  ticker: string;
  name: string;
  fiscalYear: number | null;
  periodEnd: string;
  availableAt: string | null;
  actualOrEstimate: string;
  lineItemsJson: string | null;
};

export function loadSteadyDividends(asOf = new Date().toISOString(), limit = 5) {
  const db = getSqlite();
  const rows = db.prepare(`SELECT i.id, i.ticker, i.name, f.fiscal_year AS fiscalYear,
    f.period_end AS periodEnd, f.available_at AS availableAt, f.actual_or_estimate AS actualOrEstimate,
    f.line_items_json AS lineItemsJson
    FROM financial_periods f JOIN instruments i ON i.id = f.instrument_id
    WHERE f.statement_type = 'annual' AND f.period_end >= ?
      AND i.listing_status = 'listed' AND i.instrument_type IN ('COMMON_STOCK', 'REIT') AND i.currency = 'MYR'
    ORDER BY i.id, f.period_end DESC, f.source`).all(offsetDays(asOf, -6 * 366)) as AnnualRow[];
  const companies = new Map<number, { id: number; ticker: string; name: string; annuals: Map<string, AnnualCash> }>();
  const lagMonths = loadScoringConfig().reporting_lag_months;
  for (const row of rows) {
    if (row.actualOrEstimate === "estimate") continue;
    const { id, ticker, name, periodEnd } = row;
    const items = parseLineItemsJson(row.lineItemsJson);
    const yahoo = items.yahooDividendCashFlow;
    const filingUsable = usableAccounts([row], asOf, lagMonths).length > 0;
    const yahooUsable = yahoo && usableAccounts([{ periodEnd, availableAt: yahoo.availableAt }], asOf, lagMonths).length > 0;
    if (!filingUsable && !yahooUsable) continue;
    const cashFlow = yahooUsable && (!filingUsable || items.cashDividendsPaid == null) ? yahoo : items;
    const { ocf, capex, cashDividendsPaid } = cashFlow;
    const company = companies.get(id) ?? { id, ticker, name, annuals: new Map() };
    companies.set(id, company);
    const current = company.annuals.get(periodEnd);
    if (current && (current.cashDividendsPaid != null || cashDividendsPaid == null)) continue;
    company.annuals.set(periodEnd, {
      periodEnd, fiscalYear: row.fiscalYear ?? Number(periodEnd.slice(0, 4)), ocf, capex, cashDividendsPaid,
    });
  }
  const matches = [...companies.values()].flatMap(({ id, ticker, name, annuals }) => {
    const years = coveredDividendYears([...annuals.values()], asOf);
    return years.length ? [{ id, ticker, name, years }] : [];
  }).sort((a, b) => b.years.length - a.years.length || a.ticker.localeCompare(b.ticker));
  const lastBar = db.prepare(`SELECT bar_date AS date FROM price_bars
    WHERE instrument_id = ? AND bar_date <= ? AND close > 0 ORDER BY bar_date DESC LIMIT 1`);
  return {
    total: matches.length,
    entries: matches.slice(0, limit).map(({ id, ...company }) => {
      const bar = lastBar.get(id, asOf.slice(0, 10)) as { date: string } | undefined;
      const dividend = selectDividend(loadDividendCoverage(id), bar?.date, []);
      return { ...company, dividend };
    }),
  };
}
