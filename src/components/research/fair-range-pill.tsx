import { fairRangeSummary, type ListFairRange } from "@/lib/fair-range-summary";

export function FairRangePill({ range }: { range?: ListFairRange }) {
  const { label, text, detail, position } = fairRangeSummary(range);
  return <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
    <span className="inline-block max-w-full rounded-full bg-muted px-2 py-1 font-medium text-muted-foreground" title={position && range?.available ? range.positionText ?? label : undefined}>{label}</span>
    {text && <span className="text-muted-foreground tabular-nums">{detail ? `${detail} · ` : ""}{text}</span>}
  </div>;
}
