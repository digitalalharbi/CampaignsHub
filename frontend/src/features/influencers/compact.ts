/** Latin digits everywhere, compact past a thousand; a count nobody gave is «—», never 0. */
export function compact(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`

  return n.toLocaleString('en-US')
}
