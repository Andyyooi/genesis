"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { FileSearch } from "lucide-react";

export default function Error({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-16">
    <section className="market-card p-8">
      <FileSearch className="mb-5 size-8 text-primary" aria-hidden="true" />
      <p className="section-kicker mb-2">SAVED RESEARCH</p>
      <h1 className="text-2xl font-semibold tracking-tight">We couldn’t open this view</h1>
      <p className="mt-3 text-sm text-muted-foreground">Your research may still be available. Try loading this view again, or return to the overview.</p>
      <div className="mt-6 flex flex-wrap items-center gap-5"><Button onClick={() => retry()}>Try again</Button><Link href="/" className="text-sm font-medium text-primary underline underline-offset-4">Back to overview</Link></div>
    </section>
  </main>;
}
