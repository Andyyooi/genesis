import { fairRangeSummary, type ListFairRange } from "@/lib/fair-range-summary";

export function FairRangePill({ range }: { range?: ListFairRange }) {
  const { label, text, detail, position } = fairRangeSummary(range);
  return <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
    <span className={`status-label max-w-full ${position ? `position-${position}` : "status-neutral"}`} title={position && range?.available ? range.positionText ?? label : undefined}>{label}</span>
    {text && <span className="text-muted-foreground tabular-nums">{detail ? `${detail} · ` : ""}{text}</span>}
  </div>;
}
