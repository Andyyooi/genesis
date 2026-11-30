import Link from "next/link";
import { NewsBoard } from "@/components/news-headlines";

export default function NewsPage() {
  return <main className="mx-auto flex w-full max-w-[88rem] flex-1 flex-col gap-6 px-4 py-8 sm:px-6">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="section-kicker mb-2">HEADLINES</p>
        <h1 className="text-3xl font-semibold">News</h1>
        <p className="mt-2 text-muted-foreground">Recent headlines for the stocks you hold and watch, with dates and links to the full articles.</p>
      </div>
      <Link href="/calendar#upcoming-ipos" className="text-sm font-medium underline underline-offset-4">
        See upcoming IPOs on Calendar
      </Link>
    </header>
    <NewsBoard />
  </main>;
}
