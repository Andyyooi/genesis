"use client";

import Link from "next/link";
import { useHeldTickers } from "@/components/holdings-store";
import { ArrowUpRight, ChevronDown, Search } from "lucide-react";
import { StatusLabel } from "./status-label";
import { dataConfidenceLabel, formatScore100 } from "@/lib/research-copy";
import { FairRangePill } from "./fair-range-pill";
import { formatBuyRank } from "@/lib/buy-score";
import { formatMyr } from "@/lib/format-myr";
import type { ListFairRange } from "@/lib/fair-range-summary";
import { STRONG_RESEARCH_SCORE, type MarketFilters } from "@/market/filters";
import type { MarketResultRow } from "@/market/result-props";

const PAGE_SIZE = 25;
const companyTypes = { stock: "Stock", reit: "REIT", bank: "Bank" };
const sizeFormat = new Intl.NumberFormat("en-MY", { maximumFractionDigits: 2 });
const yieldFormat = new Intl.NumberFormat("en-MY", { style: "percent", maximumFractionDigits: 2 });
const thresholdFields = [
  { name: "budget", label: "Max budget (RM / 100 shares)", placeholder: "Any budget" },
  { name: "size", label: "Min company size (RM bn)", placeholder: "Any size" },
  { name: "yield", label: "Min dividend yield (%)", placeholder: "Any yield" },
] as const;

export function MarketResults({
  rows,
  total,
  query,
  eligibility,
  requestedPage,
  fairRanges,
  belowFairRange,
  filters = {},
}: {
  rows: MarketResultRow[];
  total: number;
  query: string;
  eligibility: string;
  requestedPage: string;
  fairRanges: Record<string, ListFairRange>;
  belowFairRange: boolean;
  filters?: MarketFilters;
}) {
  const held = useHeldTickers();
  if (!filters.sort) rows = [...rows].sort((a, b) => Number(held.has(b.ticker)) - Number(held.has(a.ticker)));
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const parsed = /^\d+$/.test(requestedPage) ? Number(requestedPage) : 1;
  const page = Math.min(
    pages,
    Math.max(1, Number.isSafeInteger(parsed) ? parsed : 1),
  );
  const start = (page - 1) * PAGE_SIZE;
  const visible = rows.slice(start, start + PAGE_SIZE);
  const activeParams = new URLSearchParams();
  if (query) activeParams.set("q", query);
  if (eligibility) activeParams.set("eligibility", eligibility);
  if (belowFairRange) activeParams.set("fair", "below");
  for (const [name, value] of Object.entries(filters)) {
    if (value !== undefined) activeParams.set(name, String(value));
  }
  function pageHref(next: number) {
    const params = new URLSearchParams(activeParams);
    params.set("page", String(next));
    return `/market?${params}#companies`;
  }
  const toggleParams = new URLSearchParams(activeParams);
  if (belowFairRange) {
    toggleParams.delete("fair");
  } else {
    // The preset is eligible-only, so discard a previous "excluded" filter.
    if (eligibility === "excluded") toggleParams.delete("eligibility");
    toggleParams.set("fair", "below");
  }
  const toggleHref = `/market${toggleParams.size ? `?${toggleParams}` : ""}#companies`;

  return (
    <section
      id="companies"
      className="market-card scan-workspace"
      aria-labelledby="scan-results-title"
    >
      <div className="scan-workspace-heading">
        <div>
          <p className="section-kicker">THE WIDER MARKET</p>
          <h2
            id="scan-results-title"
            className="text-xl font-semibold tracking-tight"
          >
            Explore companies
          </h2>
        </div>
        <span className="scan-count">
          {rows.length.toLocaleString("en-MY")} of{" "}
          {total.toLocaleString("en-MY")} names
        </span>
      </div>
      <div className="px-4 pt-4 sm:px-5">
        <Link href={toggleHref}
          aria-current={belowFairRange ? "true" : undefined}
          className={`inline-flex rounded-lg border px-3 py-2 text-sm font-medium ${belowFairRange ? "border-primary bg-accent text-primary" : "hover:bg-muted"}`}>
          {belowFairRange ? "Below fair range · On" : "Below fair range"}
        </Link>
        <p className="mt-2 text-xs text-muted-foreground">One tap: eligible companies scoring {STRONG_RESEARCH_SCORE}/100 or more, with a saved price below their fair range. Stocks without a usable range are left out.</p>
      </div>
      {/* Remount uncontrolled fields when submitted filters change via a Link. */}
      <form
        key={activeParams.toString()}
        className="scan-filters"
        action="/market#companies"
      >
        {belowFairRange && <input type="hidden" name="fair" value="below" />}
        <label className="scan-search">
          <span className="sr-only">Search ticker, company or sector</span>
          <Search size={17} aria-hidden="true" />
          <input
            name="q"
            defaultValue={query}
            placeholder="Search ticker, company or sector"
          />
        </label>
        <label className="scan-filter">
          <span>Eligibility</span>
          <select
            name="eligibility"
            aria-label="Eligibility"
            defaultValue={eligibility}
          >
            <option value="">All names</option>
            <option value="eligible">Eligible only</option>
            <option value="excluded">Excluded only</option>
          </select>
        </label>
        <label className="scan-filter">
          <span>Company type</span>
          <select name="type" defaultValue={filters.type ?? ""}>
            <option value="">All types</option>
            <option value="stock">Stocks (not banks)</option>
            <option value="reit">REITs</option>
            <option value="bank">Banks</option>
          </select>
        </label>
        {thresholdFields.map(({ name, label, placeholder }) => (
          <label className="scan-filter" key={name}>
            <span>{label}</span>
            <input name={name} type="number" min="0" step="any" defaultValue={filters[name]} placeholder={placeholder} />
          </label>
        ))}
        <label className="scan-filter scan-sort">
          <span>Sort by</span>
          <select name="sort" defaultValue={filters.sort ?? ""}>
            <option value="">Default (holdings first)</option>
            <option value="research">Highest research score</option>
            <option value="yield">Highest dividend yield</option>
            <option value="fair">Cheapest vs fair range</option>
          </select>
        </label>
        <div className="scan-filter-actions">
          <button type="submit" className="scan-apply">Apply filters &amp; sort</button>
          {activeParams.size > 0 ? (
            <Link className="scan-reset" href="/market#companies">
              Clear filters
            </Link>
          ) : null}
        </div>
      </form>
      <p className="scan-list-note">
        Budget uses the saved close for 100 shares, before fees. Yield is based on past payments, not a forecast.
        Scores are out of 100. The Buy rank compares research scores across all stocks; it is not a buy signal.
        The coloured label compares the saved price with the fair range. Research, not a buy or sell instruction.
      </p>
      {visible.length ? (
        <table className="scan-table" role="table">
          <caption className="sr-only">
            Market scan companies with price against fair range, Buy rank, research and valuation scores, data
            confidence, coverage and eligibility review
          </caption>
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col">Company</th>
              <th scope="col">Research · Buy rank</th>
              <th scope="col">Valuation</th>
              <th scope="col">Confidence</th>
              <th scope="col">Coverage</th>
              <th scope="col">Review</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {visible.map((row) => {
              const { ticker } = row;
              const ratio =
                typeof row.coreCoverageRatio === "number"
                  ? row.coreCoverageRatio
                  : typeof row.coverage === "number"
                    ? row.coverage
                    : null;
              const coverage =
                ratio === null || !Number.isFinite(ratio)
                  ? null
                  : Math.round(ratio * 100);
              const needsVerification = row.needsVerification === true;
              return (
                <tr key={ticker} role="row">
                  <td className="scan-company" role="cell">
                    {held.has(ticker) && <span className="text-xs font-semibold text-primary">My holding · </span>}
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/stock/${ticker}`}
                        className="company-symbol"
                      >
                        {ticker}
                        <ArrowUpRight size={13} aria-hidden="true" />
                      </Link>
                      {row.pn17 ? (
                        <StatusLabel level="PN17">PN17</StatusLabel>
                      ) : null}
                    </div>
                    <span className="scan-company-name">
                      {String(row.name ?? ticker)}
                    </span>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {row.companyType ? `${companyTypes[row.companyType]} · ` : ""}
                      {row.lotCost === null ? "Lot cost unavailable" : `${formatMyr(row.lotCost)} / lot`}
                      {" · "}
                      {row.sizeInBillions === null ? "Size unavailable" : `RM${sizeFormat.format(row.sizeInBillions)}bn size`}
                      {" · "}
                      {row.dividendYield === null ? "Yield unavailable" : `${yieldFormat.format(row.dividendYield)} yield`}
                    </p>
                    <FairRangePill range={fairRanges[ticker]} />
                  </td>
                  <td role="cell">
                    <span className="scan-mobile-label" aria-hidden="true">
                      Research
                    </span>
                    <ScanScore
                      value={row.researchScore}
                      muted={needsVerification}
                    />
                    <span className="block text-xs text-muted-foreground">
                      Buy rank {formatBuyRank(typeof row.buyScore === "number" ? row.buyScore : null).toLowerCase()}
                    </span>
                  </td>
                  <td role="cell">
                    <span className="scan-mobile-label" aria-hidden="true">
                      Valuation
                    </span>
                    <ScanScore
                      value={row.valuationScore}
                      muted={needsVerification}
                    />
                  </td>
                  <td role="cell">
                    <span className="scan-mobile-label" aria-hidden="true">
                      Confidence
                    </span>
                    <StatusLabel level={String(row.confidence ?? "LOW")}>
                      {dataConfidenceLabel(String(row.confidence ?? "LOW"))}
                    </StatusLabel>
                    {needsVerification ? (
                      <span className="scan-verification">
                        Needs verification
                      </span>
                    ) : null}
                  </td>
                  <td role="cell">
                    <span className="scan-mobile-label" aria-hidden="true">
                      Coverage
                    </span>
                    <span className="scan-coverage">
                      {coverage === null ? "Unavailable" : `${coverage}%`}
                    </span>
                    {coverage !== null ? (
                      <span className="scan-coverage-track" aria-hidden="true">
                        <span
                          style={{
                            width: `${Math.max(0, Math.min(100, coverage))}%`,
                          }}
                        />
                      </span>
                    ) : null}
                  </td>
                  <td role="cell">
                    <details className="scan-row-details">
                      <summary
                        aria-label={`Review ${ticker}: ${row.eligible === true ? "eligible" : "excluded"}`}
                      >
                        <StatusLabel
                          level={
                            row.eligible === true ? "eligible" : "excluded"
                          }
                        >
                          {row.eligible === true ? "Eligible" : "Excluded"}
                        </StatusLabel>
                        <ChevronDown size={14} aria-hidden="true" />
                      </summary>
                      <div className="scan-review-content">
                        <p>
                          <strong>Type</strong>{" "}
                          {String(row.instrumentType ?? "Unknown")
                            .replaceAll("_", " ")
                            .toLowerCase()}
                        </p>
                        <p>
                          <strong>Profile</strong>{" "}
                          {String(row.researchProfile ?? "Unknown").replaceAll(
                            "_",
                            " ",
                          )}
                        </p>
                        <p>
                          <strong>Freshness</strong>{" "}
                          <StatusLabel level={String(row.freshness)}>
                            {String(row.freshness ?? "Unknown").replaceAll(
                              "_",
                              " ",
                            )}
                          </StatusLabel>
                        </p>
                        {typeof row.availableFactors === "number" &&
                        typeof row.expectedFactors === "number" ? (
                          <p>
                            <strong>Core factors</strong> {row.availableFactors}{" "}
                            of {row.expectedFactors}
                          </p>
                        ) : null}
                        {row.eligible !== true ? (
                          <p className="scan-exclusion">
                            {Array.isArray(row.exclusionReasons) &&
                            row.exclusionReasons.length
                              ? row.exclusionReasons.join(" ")
                              : "Not verified for recommendations."}
                          </p>
                        ) : (
                          <p>
                            Passes the current recommendation checks. This is
                            not a buy recommendation.
                          </p>
                        )}
                      </div>
                    </details>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <div className="scan-empty">
          <Search size={24} aria-hidden="true" />
          <h3>No companies match these filters</h3>
          <p>Try a different search or loosen your filters.</p>
          <Link href="/market#companies">Clear filters</Link>
        </div>
      )}
      <div className="scan-pagination">
        <p>
          {rows.length
            ? `${start + 1}–${Math.min(start + PAGE_SIZE, rows.length)} of ${rows.length.toLocaleString("en-MY")} names`
            : "0 names"}
          <span>Excluded names remain scored.</span>
        </p>
        <nav aria-label="Market scan pages">
          {page > 1 ? (
            <Link href={pageHref(page - 1)} rel="prev">
              Previous
            </Link>
          ) : (
            <span aria-disabled="true">Previous</span>
          )}
          <span className="scan-page-number">
            {page} / {pages}
          </span>
          {page < pages ? (
            <Link href={pageHref(page + 1)} rel="next">
              Next
            </Link>
          ) : (
            <span aria-disabled="true">Next</span>
          )}
        </nav>
      </div>
    </section>
  );
}

function ScanScore({ value, muted }: { value: unknown; muted: boolean }) {
  const score =
    typeof value === "number" && Number.isFinite(value) ? value : null;
  return (
    <span
      className={`scan-score${muted ? " score-muted" : ""}`}
      aria-label={formatScore100(score)}
    >
      {score === null ? (
        <span className="scan-unavailable">Unavailable</span>
      ) : (
        <>
          <strong>{score.toFixed(0)}</strong>
          <small>/100</small>
        </>
      )}
    </span>
  );
}
