import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatPercentSafe } from "@/lib/display";
import { formatSharePrice } from "@/lib/format-myr";
import { loadTrackRecordDate, type TrackRecordEntry } from "@/track-record/load";

export const dynamic = "force-dynamic";

const percent = (value: number | null) => `${value !== null && value > 0 ? "+" : ""}${formatPercentSafe(value, 2)}`;

function StockReturns({ entries }: { entries: TrackRecordEntry[] }) {
  if (!entries.length) return <p className="p-5 text-sm text-muted-foreground">No stocks were saved for this group on this date.</p>;
  return <ol className="divide-y border-t">
    {entries.map((entry) => <li key={entry.ticker} className="grid gap-2 px-5 py-4 sm:grid-cols-[minmax(0,2fr)_3fr] sm:items-center">
      <div className="min-w-0">
        <p className="text-sm font-semibold"><span className="mr-2 text-muted-foreground">#{entry.rank}</span>
          {entry.name === null ? entry.ticker : <Link href={`/stock/${encodeURIComponent(entry.ticker)}`} className="text-primary underline underline-offset-4">{entry.ticker}</Link>}
        </p>
        {entry.name && entry.name !== entry.ticker && <p className="wrap-break-word text-xs text-muted-foreground">{entry.name}</p>}
      </div>
      <dl className="grid grid-cols-3 gap-x-2 text-sm tabular-nums">
        <div><dt className="text-muted-foreground">Pick close</dt><dd>{formatSharePrice(entry.entryClose)}</dd></div>
        <div><dt className="text-muted-foreground">Latest close</dt><dd>{entry.latestClose === null ? "Unavailable" : formatSharePrice(entry.latestClose)}
          {entry.latestDate && entry.latestClose !== null && <time dateTime={entry.latestDate} className="block text-xs text-muted-foreground">{entry.latestDate}</time>}
        </dd></div>
        <div><dt className="text-muted-foreground">Return</dt><dd className={entry.priceReturn === null ? "text-muted-foreground" : entry.priceReturn > 0 ? "font-semibold text-emerald-300" : entry.priceReturn < 0 ? "font-semibold text-rose-300" : "font-semibold"}>{entry.priceReturn === null ? "Not counted" : percent(entry.priceReturn)}</dd></div>
      </dl>
    </li>)}
  </ol>;
}

export default async function TrackRecordDatePage({ params }: PageProps<"/track-record/[date]">) {
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();
  const result = loadTrackRecordDate(date);
  if (!result) notFound();

  return <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6">
    <header className="space-y-2">
      <Link href="/track-record" className="inline-flex items-center gap-2 text-sm text-primary underline underline-offset-4"><ArrowLeft className="size-4" aria-hidden />All pick dates</Link>
      <h1 className="text-3xl font-semibold tracking-tight">Picks from <time dateTime={date}>{date}</time></h1>
      <p className="text-muted-foreground">Each stock with a return counts equally in its group. A stock marked “Not counted” had no usable price data.</p>
    </header>
    <section aria-labelledby="top-picks-heading" className="market-card">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-5 py-4">
        <h2 id="top-picks-heading" className="text-lg font-semibold">Top picks</h2>
        <p className="text-sm text-muted-foreground">Average return: <span className="font-semibold text-foreground">{percent(result.picks.priceReturn)}</span></p>
      </div>
      <StockReturns entries={result.picksEntries} />
    </section>
    <details className="market-card">
      <summary className="cursor-pointer px-5 py-4">
        <span className="ml-2 font-semibold">Big-company basket</span>
        <span className="ml-2 text-sm text-muted-foreground">Average return: <span className="font-semibold text-foreground">{percent(result.basket.priceReturn)}</span></span>
      </summary>
      <StockReturns entries={result.basketEntries} />
    </details>
    <p className="text-sm text-muted-foreground">Past returns are for research, not buy or sell instructions.</p>
  </main>;
}
