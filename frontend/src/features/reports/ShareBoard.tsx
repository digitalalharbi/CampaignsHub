import { ContributionBoard } from '@/features/analytics/ContributionBoard'
import { num } from '@/features/analytics/format'
import { SHARE_COLORS } from './ShareTiles'

/**
 * SHARE-BOARD-001 — a whole split into its parts (channels, devices, order sources), drawn by the ONE contribution board:
 * the ring with a colour per part, the ranked table with the figure, its share and a bar. Hosts hand it parts; the colours follow
 * the order of size so the same split reads the same wherever it is drawn.
 */
export function ShareBoard({ parts, ar, testId, nameLabel, unitLabel, rowTestId }: { parts: { key: string; label: string; value: number }[]; ar: boolean; testId: string; nameLabel: string; unitLabel: string; rowTestId?: (key: string) => string }) {
  const ordered = parts.filter((p) => p.value > 0).sort((a, b) => b.value - a.value)
  if (ordered.length === 0) return null

  return (
    <ContributionBoard
      testId={testId}
      ar={ar}
      showShare
      dense
      rowTestId={rowTestId}
      nameLabel={nameLabel}
      ringTitle={nameLabel}
      title={unitLabel}
      metrics={[{ key: 'value', label: unitLabel, format: (v) => num(v), additive: true }]}
      rows={ordered.map((p, i) => ({ key: p.key, label: p.label, color: SHARE_COLORS[i % SHARE_COLORS.length], values: { value: p.value } }))}
    />
  )
}
