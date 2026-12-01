"use client";

import { Combobox } from "@base-ui/react/combobox";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { StockSearchResult } from "@/db/queries";

export function StockSearch() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [response, setResponse] = useState<{ query: string; items: StockSearchResult[] | null }>();
  const query = input.trim();

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/stock-search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        if (!res.ok) throw new Error("Stock search failed");
        const items: StockSearchResult[] = await res.json();
        if (!controller.signal.aborted) setResponse({ query, items });
      } catch {
        if (!controller.signal.aborted) setResponse({ query, items: null });
      }
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const result = response?.query === query ? response : undefined;
  const status = !query ? "Type a company name, ticker, or Bursa code."
    : !result ? "Searching…"
    : !result.items ? "Search is unavailable. Try again in a moment."
    : !result.items.length ? "No matching stocks. Try a different name or code."
    : null;

  return <Combobox.Root
    items={result?.items ?? []}
    filter={null}
    autoHighlight
    value={null}
    inputValue={input}
    onInputValueChange={setInput}
    itemToStringLabel={(item: StockSearchResult) => item.ticker}
    onValueChange={(item) => {
      if (!item) return;
      setInput("");
      setResponse(undefined);
      router.push(`/stock/${encodeURIComponent(item.ticker)}`);
    }}
  >
    <Combobox.InputGroup className="relative order-2 w-full sm:order-none sm:w-60 xl:w-52">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Combobox.Input
        aria-label="Search stocks"
        placeholder="Search stocks…"
        maxLength={100}
        className="h-10 w-full rounded-lg border bg-background pr-3 pl-9 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring sm:text-sm"
      />
    </Combobox.InputGroup>
    <Combobox.Portal>
      <Combobox.Positioner className="z-50" sideOffset={6}>
        <Combobox.Popup className="w-[max(18rem,var(--anchor-width))] max-w-[var(--available-width)] overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-xl">
          {status && <Combobox.Status className="px-3 py-3 text-sm text-muted-foreground">{status}</Combobox.Status>}
          <Combobox.List className="max-h-[min(20rem,var(--available-height))] overflow-y-auto overscroll-contain">
            {(item: StockSearchResult) => <Combobox.Item key={item.ticker} value={item} className="flex cursor-pointer flex-col px-3 py-2 text-sm data-highlighted:bg-accent data-highlighted:text-accent-foreground">
              <span className="font-semibold">{item.ticker}{item.bursaCode && <span className="ml-2 font-normal text-muted-foreground">{item.bursaCode}</span>}</span>
              {item.name !== item.ticker && <span className="wrap-break-word text-xs text-muted-foreground">{item.name}</span>}
            </Combobox.Item>}
          </Combobox.List>
        </Combobox.Popup>
      </Combobox.Positioner>
    </Combobox.Portal>
  </Combobox.Root>;
}
