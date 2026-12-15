import type { FairRangeHeadline } from "@/lib/fair-range";
import { formatFairEstimate, formatSharePrice } from "@/lib/format-myr";
import { Badge } from "./badge";

export function RangeBar({ range }: { range: FairRangeHeadline }) {
  if (!range.available) return <div className="range-empty">
    <Badge variant="secondary">Not enough data</Badge>
    <p className="mt-3 text-sm text-muted-foreground">{range.reason}</p>
  </div>;

  // Axis coordinates only: all displayed estimates come from the unchanged headline.
  const min = Math.min(range.low, range.middle, range.price ?? range.low);
  const max = Math.max(range.high, range.middle, range.price ?? range.high);
  const padding = Math.max((max - min) * 0.18, max * 0.025, 0.005);
  const start = Math.max(0, min - padding);
  const end = max + padding;
  const position = (value: number) => ((value - start) / (end - start)) * 100;
  return <div className="range-visual" aria-label="Estimated fair range compared with the last close">
    <div className="range-axis" aria-hidden="true">
      <span className="range-band" style={{ left: `${position(range.low)}%`, width: `${position(range.high) - position(range.low)}%` }} />
      <span className="range-mid" style={{ left: `${position(range.middle)}%` }} />
      {range.price !== null ? <span className="range-marker" style={{ left: `${position(range.price)}%` }}>
        <span>Last close <strong>{formatSharePrice(range.price)}</strong></span>
      </span> : null}
    </div>
    <dl className="range-values">
      <div><dt>Low estimate</dt><dd>{formatFairEstimate(range.low)}</dd></div>
      <div><dt>Middle estimate</dt><dd>{formatFairEstimate(range.middle)}</dd></div>
      <div><dt>High estimate</dt><dd>{formatFairEstimate(range.high)}</dd></div>
    </dl>
    {range.price === null ? <Badge variant="secondary">Last close · Not enough data</Badge> : null}
  </div>;
}
