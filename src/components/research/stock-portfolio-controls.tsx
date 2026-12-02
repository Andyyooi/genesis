"use client";

import { Star } from "lucide-react";
import { useState } from "react";
import { refreshPortfolio, savePortfolio, usePortfolio } from "@/components/holdings-store";
import { formatMyr, formatSharePrice } from "@/lib/format-myr";
import { holdingValue } from "@/lib/holdings";
import { MAX_STARS } from "@/lib/portfolio";

export function StockPortfolioControls({ ticker, lastClose }: { ticker: string; lastClose: number | null }) {
  const saved = usePortfolio();
  const [error, setError] = useState("");
  const { holdings, starred, revision } = saved.portfolio;
  const ready = saved.mode === "server" || saved.mode === "browser";
  const isStarred = ready && starred.includes(ticker);
  const atLimit = ready && !isStarred && starred.length >= MAX_STARS;
  const held = ready ? holdings.find(h => h.ticker === ticker) : undefined;
  const value = held ? holdingValue(held, lastClose).value : null;

  async function toggleStar() {
    const next = isStarred ? starred.filter(item => item !== ticker) : [...starred, ticker];
    try {
      await savePortfolio({ kind: "starred", starred: next }, revision);
      setError("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save your stars.");
    }
  }

  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
    <button
      type="button"
      className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 font-medium hover:bg-muted disabled:opacity-50"
      aria-label="Star"
      aria-pressed={isStarred}
      disabled={!ready || saved.busy || atLimit}
      onClick={toggleStar}
    >
      <Star className="size-4" fill={isStarred ? "currentColor" : "none"} aria-hidden="true" />
      {isStarred ? "Starred" : "Star"}
    </button>
    {held && <p className="text-muted-foreground [overflow-wrap:anywhere]">
      You own {held.shares.toLocaleString("en-MY", { maximumFractionDigits: 8 })} shares · avg {formatSharePrice(held.averagePrice)} · {value === null || !Number.isFinite(value) ? "value at last close unavailable" : `worth ${formatMyr(value)} at last close`}
    </p>}
    {atLimit && <p className="text-muted-foreground">You can star up to {MAX_STARS} stocks.</p>}
    {saved.mode === "error" && <p role="alert">{saved.error} <button type="button" className="underline" onClick={() => void refreshPortfolio()}>Retry</button></p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
