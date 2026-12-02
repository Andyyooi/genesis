import Link from "next/link";
import { formatMyr } from "@/lib/format-myr";
import { loadSteadyDividends } from "@/opportunities/steady-dividends";

export function SteadyDividends() {
  const { total, entries } = loadSteadyDividends();
  return (
    <section aria-labelledby="steady-dividends-title" className="market-card min-w-0 p-5">
      <h2 id="steady-dividends-title" className="text-lg font-semibold">Steady dividends</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Companies that paid dividends and covered them with cash left after business investment
        for at least 3 years in a row, looking back up to 5 financial years.
      </p>
      {entries.length ? (
        <ul className="mt-3 divide-y">
          {entries.map(({ ticker, name, years, dividend }) => (
            <li key={ticker} className="py-3">
              <details>
                <summary className="cursor-pointer text-sm [overflow-wrap:anywhere]">
                  <span className="font-semibold">{ticker}</span>{" "}
                  <span className="text-emerald-700 dark:text-emerald-300">· {years.length} years cash-covered</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{name}</span>
                </summary>
                <p className="mt-2 text-xs text-muted-foreground">Cash left after investment, compared with dividends paid:</p>
                <ul className="mt-1 space-y-1 text-sm">
                  {years.map(({ fiscalYear, coverage }) => <li key={fiscalYear}>FY{fiscalYear}: {coverage.toFixed(1)}× the payout</li>)}
                </ul>
                {dividend && <p className="mt-2 text-xs text-muted-foreground">
                  {formatMyr(dividend.perShare)} per share in the 12 months to {dividend.date} (by ex-dividend date).
                </p>}
                <Link href={`/stock/${encodeURIComponent(ticker)}`} className="mt-2 inline-block text-sm text-primary underline">Open company research</Link>
              </details>
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-sm text-muted-foreground">No companies verified yet. Matches can appear after the next data refresh adds enough dividend and cash-flow history.</p>}
      {total > entries.length && <p className="text-xs text-muted-foreground">Showing {entries.length} of {total} verified matches.</p>}
      <p className="mt-3 text-xs text-muted-foreground">Past payments can change. For research, not a buy or sell recommendation.</p>
    </section>
  );
}
