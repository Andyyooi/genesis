import { formatScore100 } from "@/lib/research-copy";
import { Badge } from "./badge";

export function StatBar({ label, value }: { label: string; value: number | null }) {
  const available = value !== null && Number.isFinite(value);
  return <div className="stat-bar">
    <div className="mb-2 flex items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      {available ? <span className="font-semibold tabular-nums">{formatScore100(value)}</span> : <Badge variant="secondary">Not enough data</Badge>}
    </div>
    <div className="stat-bar-track" role={available ? "meter" : undefined} aria-label={label} aria-valuenow={available ? value : undefined} aria-valuemin={available ? 0 : undefined} aria-valuemax={available ? 100 : undefined}>
      {available ? <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /> : null}
    </div>
  </div>;
}
