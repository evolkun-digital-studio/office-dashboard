/** Stable route fallback while server session/data work is in flight. */
export function PageSkeleton() {
  return <div role="status" aria-label="Loading page" className="space-y-5 p-4 sm:p-6">
    <span className="sr-only">Loading page…</span>
    <div aria-hidden className="h-8 w-44 rounded-lg bg-field" />
    <div aria-hidden className="h-10 max-w-xl rounded-lg bg-field" />
    <div aria-hidden className="space-y-3">{Array.from({ length: 5 }, (_, i) =>
      <div key={i} className="h-16 rounded-lg border border-line bg-field" />)}</div>
  </div>;
}
