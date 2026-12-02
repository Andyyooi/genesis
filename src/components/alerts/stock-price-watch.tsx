import type { ReactNode } from "react";
import type { FairRangeHeadline } from "@/lib/fair-range";
import { formatFairRangeBounds } from "@/lib/format-myr";
import { getPriceWatchStore, WATCH_STORE_UNAVAILABLE, WATCH_STORE_UNCONFIGURED } from "@/price-watches/store";
import type { PriceWatch } from "@/price-watches/watch";
import { PriceWatchEditor } from "./price-watch-editor";

export async function StockPriceWatch({ ticker, fairRange, renderChart }: {
  ticker: string; fairRange: FairRangeHeadline; renderChart?: (watch: PriceWatch | null) => ReactNode;
}) {
  const store = getPriceWatchStore();
  let watch: PriceWatch | null = null;
  let error = store ? null : WATCH_STORE_UNCONFIGURED;
  try {
    if (store) watch = await store.get(ticker);
  } catch {
    error = WATCH_STORE_UNAVAILABLE;
  }
  return (
    <>
      {renderChart?.(watch)}
      <section className="market-card min-w-0 p-4">
        <h2 className="mb-1 font-semibold">Price watch</h2>
        {error ? <p className="text-sm text-muted-foreground">{error}</p>
          : <PriceWatchEditor key={ticker} ticker={ticker} initialWatch={watch}
              fairRangeText={fairRange.available ? formatFairRangeBounds(fairRange) : null} />}
      </section>
    </>
  );
}
