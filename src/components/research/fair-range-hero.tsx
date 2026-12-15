import type { FairRangeHeadline } from "@/lib/fair-range";
import type { FairValueRunRead } from "@/fair-value/load-run";
import { usesBroadGeneralPeers } from "@/fair-value/comparable-peers";
import { formatFairValueMultiple } from "@/lib/fair-value-presentation";
import { formatMyr, formatFairRangeBounds } from "@/lib/format-myr";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { RangeBar } from "@/components/ui/range-bar";

const approaches = [
  { label: "P/E · price vs earnings", peer: "earnings_peer_pe", history: "earnings_history_pe" },
  { label: "P/B · price vs net assets", peer: "book_peer_pb", history: "book_history_pb" },
  { label: "Dividend yield · cash payments", peer: "dividend_peer_yield", history: "dividend_history_yield" },
] as const;

export function FairRangeHero({ range, stored }: { range: FairRangeHeadline; stored: FairValueRunRead | null }) {
  const result = stored?.ok ? stored.run.result : null;
  const methods = result && !usesBroadGeneralPeers(result) ? result.methods : [];
  const showPointValues = stored?.ok && stored.run.quality.status === "CLEAR" && stored.run.quality.baseUse === "POINT_OK";
  const isReit = result?.researchProfile === "REIT";
  return <Card className="fair-range-hero">
    <CardHeader className="gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="section-kicker">VALUATION CONTEXT / MYR</p>
        {range.available && range.position ? <span className={`status-label position-${range.position}`}>
          {range.position === "inside" ? "In range" : range.position === "below" ? "Below range" : "Above range"}
        </span> : null}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="text-base font-medium text-muted-foreground">Estimated fair range</h2>
        {range.available ? <p className="range-headline">{formatFairRangeBounds(range)}</p> : null}
      </div>
    </CardHeader>
    <CardContent>
      <RangeBar range={range} />
      <p className="mt-3 text-xs text-muted-foreground">Research, not a buy or sell instruction. The range is background information, not an entry signal or a promise of future price.</p>
      {range.available && (range.wideSpread || range.caution) ? <p className="mt-2 text-xs text-amber-800 dark:text-amber-300">
        {range.wideSpread ? "The methods disagree; treat this range as rough. " : ""}{range.caution ? "Some valuation checks raised cautions." : ""}
      </p> : null}
      {range.available && range.peerNote ? <p className="mt-2 text-xs text-muted-foreground">{range.peerNote}</p> : null}
      <details className="range-methods mt-5 border-t pt-4">
        <summary className="cursor-pointer text-sm font-medium">How the range was built <span className="ml-2 text-xs font-normal text-muted-foreground">Peer & own-history medians</span></summary>
        <p className="my-3 text-xs text-muted-foreground">Available peer and own-history estimates are compared; flagged methods are left out of the headline range. Banks are compared only with banks. REITs are valued on P/B only. Missing evidence stays missing.</p>
        <div className="method-grid">
          {approaches.filter((approach) => !isReit || approach.peer === "book_peer_pb").map((approach) => <div key={approach.peer} className="method-card">
            <h3 className="mb-3 text-xs font-semibold">{approach.label}</h3>
            {[approach.peer, approach.history].map((id) => {
              const method = methods.find((item) => item.id === id);
              const quality = stored?.ok ? stored.run.quality.methods.find((item) => item.id === id) : null;
              return <div key={id} className="method-line">
                <p className="text-xs text-muted-foreground">{id === approach.peer ? "Peer median" : "Own-history median"}</p>
                {method?.available && method.medianMultiple !== null ? <p className="text-sm font-medium tabular-nums">{formatFairValueMultiple(method)} {showPointValues && quality?.state !== "FLAGGED" ? <span className="text-xs font-normal text-muted-foreground">→ {formatMyr(method.methodValue)}</span> : <Badge variant="secondary">Estimate withheld</Badge>}</p> : <Badge variant="secondary">Not enough data</Badge>}
                {quality?.state === "FLAGGED" ? <span className="block text-xs text-amber-800 dark:text-amber-300">Flagged · excluded from range</span> : null}
              </div>;
            })}
          </div>)}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">P/E compares price with earnings; P/B compares price with net assets. Dividend yield compares annual cash payments with price. The headline uses the middle half of usable estimates, or both when only two remain.</p>
      </details>
    </CardContent>
  </Card>;
}
