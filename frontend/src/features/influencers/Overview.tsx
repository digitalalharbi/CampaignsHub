/*
 * INFLUENCER-FIGURES-001 — every influencer page opens on the same parts an advertisement is read with (Owner 2026-12-14:
 * «the same idea across the whole influencer category»): figure tiles, a donut, bars and a funnel. Counts are of what the
 * page actually holds, and a figure nobody gave is left out rather than shown as zero.
 */
import { PlatformDonutChart, RankingBarChart } from '@/features/analytics/charts'
import { Panel } from '@/features/creatorNetwork/figures'

export function Split({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap gap-3 [&>*]:flex-[1_1_300px]">{children}</div>
}

/** Shares of a whole. Nothing to share, nothing drawn. */
export function Donut({ title, rows, testid }: { title: string; rows: Array<{ name: string; value: number; key?: string }>; testid?: string }) {
  const known = rows.filter((r) => r.value > 0)
  if (known.length === 0) return null
  const total = known.reduce((sum, r) => sum + r.value, 0)

  return (
    <Panel title={title} testid={testid}>
      <PlatformDonutChart data={known} colorBy="series" height={180} valueKind="num" centerValue={String(total)} />
    </Panel>
  )
}

export function Bars({ title, rows, name, testid }: { title: string; rows: Array<{ label: string; value: number }>; name: string; testid?: string }) {
  if (rows.length < 2) return null

  return (
    <Panel title={title} testid={testid}>
      <RankingBarChart horizontal height={Math.max(160, rows.length * 34)} data={rows} bars={[{ key: 'value', name, kind: 'num' }]} />
    </Panel>
  )
}
