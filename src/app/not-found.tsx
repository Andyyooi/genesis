import Link from "next/link";
import { Search } from "lucide-react";

export default function NotFound() {
  return <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-16">
    <section className="market-card p-8"><Search className="mb-5 size-8 text-primary" aria-hidden="true" /><p className="section-kicker mb-2">NOT IN THIS VIEW</p><h1 className="text-2xl font-semibold tracking-tight">No saved research here</h1><p className="mt-3 text-sm text-muted-foreground">This page or ticker isn’t available. Search for another company or explore the saved market scan.</p><Link href="/market" className="mt-6 inline-block text-sm font-medium text-primary underline underline-offset-4">Explore the market</Link></section>
  </main>;
}
