import { ContributionBoard } from './ContributionBoard'
import { num, percent } from './format'
import type { SourceRow } from './storeAnalyticsApi'

/** Palette in order of size, the same one every split in the product wears (reports/ShareTiles SHARE_COLORS). */
const COLORS = ['var(--brand-500)', 'var(--info)', 'var(--warning)', 'var(--purple)', 'var(--teal)', 'var(--danger)', 'var(--text-muted)']

/**
 * STORE-SOURCES-VISUAL-001 → CONTRIBUTION-BOARD-001 (Owner 2026-12-18) — the order-sources detail is the ONE contribution board:
 * a ring of the store's own orders by source beside a ranked table that keeps the two measurements apart as separate columns
 * (the store's orders, the website's sessions, and the share of those sessions that ended in a confirmed order). A source one of
 * them cannot see reads «—», never zero.
 */
export function StoreSourcesVisual({ rows, ar, name }: { rows: SourceRow[]; ar: boolean; currency?: string; name: (r: SourceRow) => string }) {
  const seen = rows.filter((r) => r.orders > 0 || (r.ga4_sessions ?? 0) > 0)
  if (seen.length === 0) return null
  const ordered = seen.slice().sort((a, b) => b.orders - a.orders || (b.ga4_sessions ?? 0) - (a.ga4_sessions ?? 0)).slice(0, 8)

  return (
    <div data-testid="store-sources-visual">
      <ContributionBoard
        testId="store-sources"
        ar={ar}
        nameLabel={ar ? 'المصدر' : 'Source'}
        ringTitle={ar ? 'طلبات المتجر حسب المصدر' : 'Store orders by source'}
        title={ar ? 'المصادر: الطلبات وجلسات الموقع' : 'Sources: orders and website sessions'}
        metrics={[
          { key: 'orders', label: ar ? 'الطلبات' : 'Orders', format: (v) => num(v), additive: true },
          { key: 'sessions', label: ar ? 'جلسات الموقع' : 'Sessions', format: (v) => num(v), additive: true },
          { key: 'confirmed', label: ar ? 'مؤكد/جلسة' : 'Confirmed/session', format: (v) => percent(v, 2) },
        ]}
        rows={ordered.map((r, i) => ({
          key: `${r.kind}-${i}`,
          label: name(r),
          color: COLORS[i % COLORS.length],
          values: { orders: r.orders > 0 ? r.orders : null, sessions: (r.ga4_sessions ?? 0) > 0 ? (r.ga4_sessions as number) : null, confirmed: r.confirmed_per_session },
        }))}
      />
    </div>
  )
}
