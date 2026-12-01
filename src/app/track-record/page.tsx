import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { formatPercentSafe } from "@/lib/display";
import { loadTrackRecord } from "@/track-record/load";

export const dynamic = "force-dynamic";

const percent = (value: number | null) => `${value !== null && value > 0 ? "+" : ""}${formatPercentSafe(value, 2)}`;

export default function TrackRecordPage() {
  const { dates, summary } = loadTrackRecord();
  return <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6">
    <header className="space-y-2">
      <p className="section-kicker">FOLLOW THE RESULTS</p>
      <h1 className="text-3xl font-semibold tracking-tight">Track record</h1>
      <p className="text-muted-foreground">How saved top picks have done since they were picked, compared with a basket of big companies.</p>
    </header>
    <details className="market-card px-5 py-3 text-sm text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">How these returns are measured</summary>
      <div className="mt-3 space-y-2">
      <p>Each refresh saves the default top picks and up to 30 of the largest listed companies by market value with a closing price on the pick date. Each company gets an equal share of its basket.</p>
      <p>Returns use Yahoo adjusted closes on the pick date and latest date when both are available, accounting for splits and provider dividend adjustments. Otherwise, we show price return only from the saved entry price; splits may distort that fallback. Displayed prices remain unadjusted. Fees and trading costs are not included. Prices are not live and may have different dates. This is not a backtest or a promise of future returns.</p>
      <p>Same-date refreshes replace that date’s picks. Averages give each saved date equal weight; they are not a compounded portfolio return. Missing latest prices are left out: {summary.excluded} saved entries excluded.</p>
      </div>
    </details>
    {!dates.length ? <p className="market-card p-6">Top picks are saved at each refresh; the first results appear after the next refresh.</p> : <>
      <section aria-label="Summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[["Saved pick dates", summary.count], ["Average top-pick return", percent(summary.pickReturn)], ["Average big-company return", percent(summary.basketReturn)], ["Dates ahead of the basket", `${summary.beatCount} of ${summary.comparableCount}`]].map(([label, value]) => <div key={label} className="market-card p-5"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p></div>)}
      </section>
      <section aria-labelledby="pick-dates-heading" className="market-card">
        <div className="px-5 py-4">
          <h2 id="pick-dates-heading" className="text-lg font-semibold">Results by pick date</h2>
          <p className="text-sm text-muted-foreground">Choose a date to see how each stock did.</p>
        </div>
        <ul className="divide-y border-t">
          {dates.map((date) => <li key={date.pickDate} className="grid gap-2 px-5 py-4 md:grid-cols-[8rem_1fr] md:items-center">
            <Link href={`/track-record/${encodeURIComponent(date.pickDate)}`} className="inline-flex w-fit items-center gap-1 py-1 font-semibold text-primary underline underline-offset-4">
              <time dateTime={date.pickDate}>{date.pickDate}</time><ChevronRight className="size-4" aria-hidden />
            </Link>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm tabular-nums md:grid-cols-4">
              <div><dt className="text-muted-foreground">Top picks</dt><dd>{percent(date.picks.priceReturn)} <span className="text-xs text-muted-foreground">({date.picks.count} stocks)</span></dd></div>
              <div><dt className="text-muted-foreground">Big-company basket</dt><dd>{percent(date.basket.priceReturn)} <span className="text-xs text-muted-foreground">({date.basket.count} stocks)</span></dd></div>
              <div><dt className="text-muted-foreground">Ahead / behind</dt><dd>{date.difference === null ? "Unavailable" : date.difference === 0 ? "Level" : `${Math.abs(date.difference * 100).toFixed(2)} points ${date.difference > 0 ? "ahead" : "behind"}`}</dd></div>
              <div><dt className="text-muted-foreground">Missing prices</dt><dd>{date.picks.excluded} picks / {date.basket.excluded} basket</dd></div>
            </dl>
          </li>)}
        </ul>
      </section>
    </>}
  </main>;
}
