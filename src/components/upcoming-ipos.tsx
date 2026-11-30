"use client";

import { Rocket } from "lucide-react";
import { useEffect, useState } from "react";
import type { IpoBoard, IpoEntry, IpoStage, UpcomingIposFeed } from "@/news/upcoming-ipos";

const BURSA_IPO_URL = "https://www.bursamalaysia.com/listing/listing_resources/ipo/ipo_summary";
const INITIAL_SHOW = 6;

const STAGE_STYLE: Record<IpoStage, { label: string; className: string }> = {
  launched: {
    label: "Priced / launched",
    className: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  },
  preparing: {
    label: "Preparing",
    className: "bg-sky-50 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  },
  delayed: {
    label: "On hold",
    className: "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  },
  listed: {
    label: "Recently listed",
    className: "bg-muted text-muted-foreground",
  },
};

const BOARD_STYLE: Record<IpoBoard, string> = {
  "Main Market": "border-emerald-300/70 text-emerald-800 dark:border-emerald-800 dark:text-emerald-200",
  "ACE Market": "border-sky-300/70 text-sky-900 dark:border-sky-800 dark:text-sky-200",
  "LEAP Market": "border-border text-muted-foreground",
};

const dateText = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-MY", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kuala_Lumpur",
      })
    : "Date unknown";

function IpoRow({ entry }: { entry: IpoEntry }) {
  const stage = STAGE_STYLE[entry.stage];
  const facts = [
    entry.offerPrice ? { label: "IPO price", value: entry.offerPrice } : null,
    entry.amountToRaise ? { label: "Target raise", value: entry.amountToRaise } : null,
    entry.listingDate ? { label: "Mentioned date", value: entry.listingDate } : null,
  ].filter((f): f is { label: string; value: string } => f !== null);

  return (
    <li className="min-w-0 px-5 py-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{entry.company}</span>
        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${stage.className}`}>
          {stage.label}
        </span>
        {entry.board && (
          <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${BOARD_STYLE[entry.board]}`}>
            {entry.board}
          </span>
        )}
      </div>

      {facts.length > 0 && (
        <dl className="mt-2.5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt className="text-xs text-muted-foreground">{fact.label}</dt>
              <dd className="font-medium">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}

      <p className="mt-2.5 text-sm">
        <a
          href={entry.headline.link}
          target="_blank"
          rel="noreferrer"
          className="font-medium underline-offset-4 hover:underline"
        >
          {entry.headline.title}
        </a>
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {dateText(entry.headline.publishedAt)}
        {entry.headline.source ? ` · ${entry.headline.source}` : ""}
      </p>

      {entry.moreHeadlines.length > 0 && (
        <details className="mt-2.5 text-sm">
          <summary className="cursor-pointer text-xs text-muted-foreground underline underline-offset-4">
            More coverage ({entry.moreHeadlines.length})
          </summary>
          <ul className="mt-2 space-y-2 border-l pl-3">
            {entry.moreHeadlines.map((h) => (
              <li key={h.link} className="min-w-0 text-xs [overflow-wrap:anywhere]">
                <a href={h.link} target="_blank" rel="noreferrer" className="font-medium underline-offset-4 hover:underline">
                  {h.title}
                </a>
                <p className="mt-0.5 text-muted-foreground">
                  {dateText(h.publishedAt)}
                  {h.source ? ` · ${h.source}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

export function UpcomingIposSection() {
  const [data, setData] = useState<UpcomingIposFeed | null>(null);
  const [error, setError] = useState("");
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/ipos", { signal: controller.signal, cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error("Could not load upcoming IPOs. Reload to try again.");
        return r.json() as Promise<UpcomingIposFeed>;
      })
      .then((feed) => {
        setData(feed);
        setError("");
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => controller.abort();
  }, []);

  const upcoming = data?.upcoming ?? [];
  const delayed = data?.delayed ?? [];
  const recentDebuts = data?.recentDebuts ?? [];
  const visibleUpcoming = showAll ? upcoming : upcoming.slice(0, INITIAL_SHOW);

  return (
    <section id="upcoming-ipos" aria-labelledby="upcoming-ipos-heading" className="market-card min-w-0">
      <div className="border-b px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="upcoming-ipos-heading" className="flex items-center gap-2 text-lg font-semibold">
            <Rocket className="size-5" aria-hidden="true" />
            Upcoming IPOs
          </h2>
          {data && (
            <p className="text-xs text-muted-foreground">
              Google News · Checked{" "}
              {new Date(data.fetchedAt).toLocaleString("en-MY", {
                timeZone: "Asia/Kuala_Lumpur",
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </p>
          )}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          New companies preparing to list on Bursa Malaysia, spotted from Malaysian financial news over the last 30 days.
          For research only — not a recommendation to apply or buy.{" "}
          <a href={BURSA_IPO_URL} target="_blank" rel="noreferrer" className="underline underline-offset-4">
            Verify official details on Bursa Malaysia
          </a>
          .
        </p>
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-xs text-muted-foreground underline underline-offset-4">
            What do these labels mean?
          </summary>
          <dl className="mt-2 grid gap-2 rounded-lg border bg-muted/30 p-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="font-semibold">Main Market vs ACE Market</dt>
              <dd className="mt-0.5 text-muted-foreground">
                Main Market is for larger, more established companies. ACE Market is for smaller or younger growing companies.
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Priced / launched</dt>
              <dd className="mt-0.5 text-muted-foreground">
                The company has announced its offer price or prospectus, or public applications have closed ahead of listing.
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Preparing</dt>
              <dd className="mt-0.5 text-muted-foreground">
                Early stage — the company signed an underwriter, got regulator approval, or announced plans to list.
              </dd>
            </div>
            <div>
              <dt className="font-semibold">On hold</dt>
              <dd className="mt-0.5 text-muted-foreground">
                Recent news says the company delayed or paused its IPO plans.
              </dd>
            </div>
          </dl>
        </details>
      </div>

      {error ? (
        <p role="alert" className="p-5 text-sm text-destructive">
          {error}
        </p>
      ) : !data ? (
        <p role="status" className="p-5 text-sm text-muted-foreground">
          Checking recent Bursa Malaysia IPO announcements…
        </p>
      ) : data.error ? (
        <p role="alert" className="p-5 text-sm text-destructive">
          {data.error}
        </p>
      ) : (
        <>
          {visibleUpcoming.length > 0 ? (
            <ul className="divide-y">
              {visibleUpcoming.map((entry) => (
                <IpoRow key={entry.id} entry={entry} />
              ))}
            </ul>
          ) : (
            <p className="p-5 text-sm text-muted-foreground">
              No upcoming Bursa Malaysia IPO announcements were spotted in the last 30 days.
            </p>
          )}

          {upcoming.length > INITIAL_SHOW && (
            <div className="border-t px-5 py-3">
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                className="text-sm font-medium underline underline-offset-4"
              >
                {showAll ? "Show fewer upcoming IPOs" : `Show all upcoming IPOs (${upcoming.length - INITIAL_SHOW} more)`}
              </button>
            </div>
          )}

          {delayed.length > 0 && (
            <details className="border-t">
              <summary className="cursor-pointer px-5 py-3 text-sm font-medium">
                Delayed or on hold ({delayed.length})
              </summary>
              <ul className="divide-y border-t">
                {delayed.map((entry) => (
                  <IpoRow key={entry.id} entry={entry} />
                ))}
              </ul>
            </details>
          )}

          {recentDebuts.length > 0 && (
            <details className="border-t">
              <summary className="cursor-pointer px-5 py-3 text-sm font-medium">
                Recently listed on Bursa Malaysia ({recentDebuts.length})
              </summary>
              <p className="border-t px-5 py-2.5 text-xs text-muted-foreground">
                These companies have already begun trading. Newly listed stocks appear in Genesis once they are picked up by Yahoo Finance and the market scan.
              </p>
              <ul className="divide-y border-t">
                {recentDebuts.map((entry) => (
                  <IpoRow key={entry.id} entry={entry} />
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
