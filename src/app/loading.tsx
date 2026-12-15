export default function Loading() {
  return <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-6" role="status" aria-label="Loading research">
    <span className="sr-only">Opening your saved research…</span>
    <div aria-hidden="true" className="space-y-6">
      <div className="loading-skeleton h-4 w-36" />
      <div className="loading-skeleton h-10 w-2/3 max-w-md" />
      <div className="market-card space-y-5 p-6"><div className="loading-skeleton h-6 w-1/3" /><div className="loading-skeleton h-24 w-full" /></div>
      <div className="grid gap-4 sm:grid-cols-3">{[0, 1, 2].map((item) => <div key={item} className="loading-skeleton h-32" />)}</div>
    </div>
  </main>;
}
