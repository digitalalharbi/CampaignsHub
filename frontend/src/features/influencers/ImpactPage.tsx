import { useState } from 'react'
import { api, getData } from '@/lib/api/client'
import { Badge } from '@/components/ui/Badge'
import { DataTable, type Column, type TableLabels, type TableState } from '@/components/ui/DataTable'
import { Num } from '@/components/ui/Num'
import { PageIntro } from '@/components/ui/PageIntro'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { Link } from 'react-router-dom'
import { Panel, Tiles } from '@/features/creatorNetwork/figures'
import { ChartCard, RankingBarChart } from '@/features/analytics/charts'
import { money, moneyExact, num, percent } from '@/features/analytics/format'
import { formatFixed } from '@/lib/numerals'
import { useSwrQuery } from '@/lib/query/swr'
import { useUi } from '@/stores/ui'

/**
 * INFLUENCER-IMPACT-001 — each creator's figures with the evidence behind them.
 *
 * Mounted inside the influencers portal tree only, so INFL-OFF-001 withdraws this page with the rest. Clicks are the
 * redirect's own count and prove no sale; orders are the store's, tied by the creator's coupon; a ratio appears only
 * where its formula holds; a figure no source measures is «—» and the page says why.
 */
interface ImpactRow {
  influencer_id: string
  name: string
  handle: string | null
  collaborations: number
  links: number
  codes: number
  clicks: number
  visits: null
  add_to_cart: null
  orders: number | null
  confirmed: number | null
  overlap_orders: number | null
  net_revenue: number | null
  currency: string | null
  revenue_by_currency: Record<string, number>
  cost: number | null
  cost_currency: string | null
  cpa: number | null
  roas: number | null
  roi: number | null
  is_ugc: boolean
}

interface ImpactPayload {
  state: 'empty' | 'ready'
  can_see_costs: boolean
  rows: ImpactRow[]
  total: number
  summary: {
    influencers: number
    clicks: number
    orders: number
    overlap_orders: number
    has_ledger: boolean
    comparison: Array<{ group: string; label_ar: string; label_en: string; orders: number }>
  }
  notes: Record<'clicks' | 'orders' | 'visits' | 'overlap', { ar: string; en: string }>
}

/** One compact figure: its name, the number, and why it is a dash when it is. */
function Kpi({ testid, label, value, hint }: { testid: string; label: string; value: string; hint?: string }) {
  return (
    <div data-testid={testid} className="rounded-lg bg-surface-secondary p-2 text-center">
      <dt className="text-xs font-semibold leading-tight text-text-muted">{label}</dt>
      <dd className="tnum text-lg font-bold text-text-primary"><bdi dir="ltr">{value}</bdi></dd>
      {hint && <dd className="text-xs text-text-muted">{hint}</dd>}
    </div>
  )
}

const SORTS = [
  { key: 'orders', ar: 'الأكثر طلبات', en: 'Most orders' }, { key: 'clicks', ar: 'الأكثر نقرات', en: 'Most clicks' },
  { key: 'net_revenue', ar: 'الأعلى مبيعات', en: 'Most sales' }, { key: 'cost', ar: 'الأعلى تكلفة', en: 'Highest cost' },
]

/** What each cost next to what the store took for it — only where one currency covers both, so the bars can be compared. */
function CostAgainstSales({ rows, ar }: { rows: ImpactRow[]; ar: boolean }) {
  const both = rows.filter((r) => r.cost !== null && r.net_revenue !== null && r.currency !== null && r.currency === r.cost_currency)
  if (both.length === 0 || new Set(both.map((r) => r.currency)).size !== 1 || both.every((r) => !r.cost && !r.net_revenue)) return null

  return (
    <Panel title={ar ? 'التكلفة مقابل المبيعات' : 'Cost against sales'} testid="impact-cost-sales">
      <RankingBarChart height={220} data={both.slice(0, 8).map((r) => ({ label: r.name, cost: r.cost, sales: r.net_revenue }))}
        bars={[{ key: 'cost', name: ar ? 'التكلفة' : 'Cost', kind: 'num', color: 'var(--warning)' }, { key: 'sales', name: ar ? 'مبيعات المتجر' : 'Store sales', kind: 'num', color: 'var(--brand-600)' }]} />
    </Panel>
  )
}

/** One creator's result, said as a verdict first and the figures behind it after. */
function ResultCard({ row: r, costs, ar }: { row: ImpactRow; costs: boolean; ar: boolean }) {
  const measured = r.clicks > 0 || (r.orders ?? 0) > 0
  const verdict = r.roas !== null
    ? r.roas >= 1 ? { text: ar ? 'يغطي تكلفته' : 'Covers its cost', tone: 'bg-success/15 text-success' } : { text: ar ? 'أقل من تكلفته' : 'Below its cost', tone: 'bg-danger/15 text-danger' }
    : measured ? { text: ar ? 'يتم القياس' : 'Measuring', tone: 'bg-info/15 text-info' }
      : r.links + r.codes === 0 ? { text: ar ? 'بدون رابط أو كود' : 'No link or code', tone: 'bg-warning/15 text-warning' }
        : { text: ar ? 'ما فيه نتائج بعد' : 'No results yet', tone: 'bg-surface-secondary text-text-muted' }
  const figures = [
    { key: 'clicks', label: ar ? 'نقرات' : 'Clicks', value: num(r.clicks) },
    r.orders !== null && { key: 'orders', label: ar ? 'طلبات' : 'Orders', value: num(r.orders) },
    r.confirmed !== null && { key: 'confirmed', label: ar ? 'مؤكدة' : 'Confirmed', value: num(r.confirmed) },
    r.net_revenue !== null && { key: 'sales', label: ar ? 'مبيعات' : 'Sales', value: money(r.net_revenue, r.currency) },
    costs && r.cost !== null && { key: 'cost', label: ar ? 'التكلفة' : 'Cost', value: moneyExact(r.cost, r.cost_currency) },
    costs && r.cpa !== null && { key: 'cpa', label: ar ? 'تكلفة الطلب' : 'Cost per order', value: moneyExact(r.cpa, r.cost_currency) },
    costs && r.roas !== null && { key: 'roas', label: ar ? 'العائد' : 'Return', value: `${formatFixed(r.roas, 2)}×` },
  ].filter((f): f is { key: string; label: string; value: string } => !!f)

  return (
    <li data-testid={`impact-card-${r.influencer_id}`} className="flex min-w-0 flex-[1_1_260px] flex-col gap-2 rounded-xl border border-border bg-surface p-3">
      <div className="flex items-center gap-2">
        <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-info font-bold text-white">{r.name.trim().slice(0, 1)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-text-primary" dir="auto">{r.name}{r.is_ugc && <Badge tone="info">UGC</Badge>}</span>
          {r.handle && <span className="block truncate text-xs text-text-muted"><bdi dir="ltr">{r.handle}</bdi></span>}
        </span>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${verdict.tone}`}>{verdict.text}</span>
      </div>
      <Tiles items={figures} />
      {r.links + r.codes === 0 && <Link to="/influencers" className="text-xs font-bold text-brand-600">{ar ? 'أضف رابط أو كود من التعاون' : 'Add a link or code'}</Link>}
    </li>
  )
}

const INITIAL: TableState = { page: 1, pageSize: 10, sort: { key: 'orders', dir: 'desc' }, query: '' }

export function ImpactPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const [table, setTable] = useState<TableState>(INITIAL)
  const [asTable, setAsTable] = useState(false)
  const today = new Date()
  const [range] = useState(() => ({
    from: new Date(today.getTime() - 29 * 86400000).toISOString().slice(0, 10),
    to: today.toISOString().slice(0, 10),
  }))
  const params = new URLSearchParams({ from: range.from, to: range.to, page: String(table.page), per_page: String(table.pageSize) })
  if (table.sort) { params.set('sort', table.sort.key); params.set('dir', table.sort.dir) }
  if (table.query.trim()) params.set('q', table.query.trim())

  const q = useSwrQuery({
    name: 'creator-impact',
    scope: ['influencers'],
    window: [range.from, range.to, table.page, table.pageSize, table.sort?.key, table.sort?.dir, table.query],
    queryFn: () => getData<ImpactPayload>(`/influencers/impact?${params.toString()}`),
  })

  const labels: Partial<TableLabels> = ar
    ? { search: 'ابحث…', rowsPerPage: 'صفوف في الصفحة', previous: 'السابق', next: 'التالي', total: 'إجمالي', page: 'صفحة', columns: 'الأعمدة', expandRow: 'عرض التفاصيل', collapseRow: 'إخفاء التفاصيل' }
    : {}
  const count = (n: number | null) => <span dir="ltr" className="tnum">{n === null ? '—' : num(n)}</span>
  const columns: Column<ImpactRow>[] = [
    { key: 'name', header: ar ? 'المؤثر' : 'Creator', sortable: true, render: (r) => <span className="block max-w-[12rem] truncate font-semibold" dir="auto" title={r.name}>{r.name}{r.is_ugc && <Badge tone="info">UGC</Badge>}</span> },
    { key: 'clicks', header: ar ? 'النقرات' : 'Clicks', sortable: true, align: 'end', render: (r) => count(r.clicks) },
    { key: 'orders', header: ar ? 'طلبات بالكوبون' : 'Coupon orders', sortable: true, align: 'end', render: (r) => count(r.orders) },
    { key: 'confirmed', header: ar ? 'المؤكدة' : 'Confirmed', sortable: true, align: 'end', hideable: true, defaultHidden: true, render: (r) => count(r.confirmed) },
    { key: 'net_revenue', header: ar ? 'صافي المتجر' : 'Store net', sortable: true, align: 'end', render: (r) => <span dir="ltr" className="tnum">{r.net_revenue === null ? '—' : money(r.net_revenue, r.currency)}</span> },
    { key: 'overlap_orders', header: ar ? 'تداخل مع الإعلانات' : 'Overlap with ads', sortable: true, align: 'end', hideable: true, defaultHidden: true, render: (r) => count(r.overlap_orders) },
    ...(q.data?.can_see_costs ? [
      { key: 'cost', header: ar ? 'التكلفة' : 'Cost', sortable: true, align: 'end', hideable: true, render: (r) => <span dir="ltr" className="tnum">{r.cost === null ? '—' : moneyExact(r.cost, r.cost_currency)}</span> },
      { key: 'cpa', header: 'CPA', sortable: true, align: 'end', hideable: true, defaultHidden: true, render: (r) => <span dir="ltr" className="tnum">{r.cpa === null ? '—' : moneyExact(r.cpa, r.cost_currency)}</span> },
      { key: 'roas', header: 'ROAS', sortable: true, align: 'end', hideable: true, render: (r) => <span dir="ltr" className="tnum">{r.roas === null ? '—' : formatFixed(r.roas, 2)}</span> },
      { key: 'roi', header: 'ROI', sortable: true, align: 'end', hideable: true, defaultHidden: true, render: (r) => <span dir="ltr" className="tnum">{r.roi === null ? '—' : percent(r.roi, 0)}</span> },
    ] as Column<ImpactRow>[] : []),
  ]

  const download = async (format: 'csv' | 'xlsx') => {
    const p = new URLSearchParams(params)
    p.delete('page'); p.delete('per_page'); p.set('format', format)
    const res = await api.get(`/influencers/impact/export?${p.toString()}`, { responseType: 'blob' })
    const url = URL.createObjectURL(res.data as Blob)
    const a = document.createElement('a')
    a.href = url; a.download = `creator-impact.${format}`; a.click()
    URL.revokeObjectURL(url)
  }

  if (q.isError) {
    return <QueryFailure error={q.error} ar={ar} testId="impact-failure" onRetry={() => void q.refetch()} fallbackTitle={ar ? 'تعذّرت قراءة نتائج المؤثرين' : 'Creator impact could not be read'} />
  }
  const d = q.data
  const note = (k: 'clicks' | 'orders' | 'visits' | 'overlap') => d?.notes[k][ar ? 'ar' : 'en']

  return (
    <div data-testid="creator-impact" className="min-w-0 space-y-2">
      <PageIntro title={ar ? 'نتائج المؤثرين' : 'Creator impact'} />
      <dl className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        <Kpi testid="impact-creators" label={ar ? 'المؤثرون' : 'Creators'} value={num(d?.summary.influencers ?? null)} />
        <Kpi testid="impact-clicks" label={ar ? 'النقرات منذ الإصدار' : 'Clicks since issued'} value={num(d?.summary.clicks ?? null)} />
        <Kpi testid="impact-orders" label={ar ? 'طلبات بكوبون المؤثر' : 'Orders by creator coupon'} value={d?.summary.has_ledger ? num(d.summary.orders) : '—'} hint={d && !d.summary.has_ledger ? (ar ? 'لا سجل متجر مرتبط بهذه التعاونات' : 'No store ledger is tied to these collaborations') : undefined} />
        <Kpi testid="impact-overlap" label={ar ? 'تداخل مع الإعلانات' : 'Overlap with ads'} value={d?.summary.has_ledger ? num(d.summary.overlap_orders) : '—'} />
      </dl>

      {d && d.can_see_costs && <CostAgainstSales rows={d.rows} ar={ar} />}

      <div className="flex flex-wrap items-center gap-2">
        <input type="search" aria-label={ar ? 'ابحث عن مؤثر' : 'Search a creator'} placeholder={ar ? 'ابحث عن مؤثر' : 'Search a creator'} value={table.query}
          onChange={(e) => setTable((t) => ({ ...t, page: 1, query: e.target.value }))} className="h-9 min-w-0 flex-[1_1_180px] rounded-lg border border-border bg-surface px-3 text-xs text-text-primary" />
        {SORTS.filter((x) => x.key !== 'cost' || d?.can_see_costs).map((x) => (
          <button key={x.key} type="button" aria-pressed={table.sort?.key === x.key} onClick={() => setTable((t) => ({ ...t, page: 1, sort: { key: x.key, dir: 'desc' } }))}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${table.sort?.key === x.key ? 'border-brand-600 bg-brand-primary-soft text-brand-700' : 'border-border text-text-secondary'}`}>{ar ? x.ar : x.en}</button>
        ))}
        <button type="button" data-testid="impact-view" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-text-secondary">
          {asTable ? (ar ? 'بطاقات' : 'Cards') : (ar ? 'جدول وتصدير' : 'Table and export')}
        </button>
      </div>

      {!asTable && d && (
        <ul data-testid="impact-cards" className="flex flex-wrap gap-2">
          {d.rows.map((r) => <ResultCard key={r.influencer_id} row={r} costs={d.can_see_costs} ar={ar} />)}
        </ul>
      )}
      {!asTable && d && d.total > table.pageSize && (
        <div className="flex items-center justify-center gap-3 text-xs">
          <button type="button" disabled={table.page <= 1} onClick={() => setTable((t) => ({ ...t, page: t.page - 1 }))} className="rounded-lg border border-border px-3 py-1.5 font-semibold disabled:opacity-40">{ar ? 'السابق' : 'Previous'}</button>
          <span className="tnum" dir="ltr">{table.page} / {Math.ceil(d.total / table.pageSize)}</span>
          <button type="button" disabled={table.page >= Math.ceil(d.total / table.pageSize)} onClick={() => setTable((t) => ({ ...t, page: t.page + 1 }))} className="rounded-lg border border-border px-3 py-1.5 font-semibold disabled:opacity-40">{ar ? 'التالي' : 'Next'}</button>
        </div>
      )}

      {asTable && (
      <ChartCard title={ar ? 'الترتيب' : 'Ranking'}>
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void download('csv')} data-testid="impact-export-csv" className="rounded-[8px] border border-border px-2.5 py-1.5 text-xs font-semibold">CSV</button>
            <button type="button" onClick={() => void download('xlsx')} data-testid="impact-export-xlsx" className="rounded-[8px] border border-border px-2.5 py-1.5 text-xs font-semibold">XLSX</button>
          </div>
          <DataTable<ImpactRow>
            columns={columns} rows={d?.rows ?? []} loading={q.isLoading} rowKey={(r) => r.influencer_id} labels={labels}
            emptyTitle={ar ? 'لا مؤثرين في نطاقك' : 'No creators in your scope'} columnPicker stateKey="creator-impact"
            expandRow={(r) => (
              <div data-testid="impact-funnel" className="space-y-1">
                <p dir="auto">{ar ? 'المسار:' : 'Path:'} {ar ? 'نقرات' : 'clicks'} <span dir="ltr" className="tnum">{num(r.clicks)}</span> ← {ar ? 'زيارات' : 'visits'} — ← {ar ? 'إضافة للسلة' : 'add to cart'} — ← {ar ? 'طلبات' : 'orders'} <span dir="ltr" className="tnum">{r.orders === null ? '—' : num(r.orders)}</span> ← {ar ? 'مؤكدة' : 'confirmed'} <span dir="ltr" className="tnum">{r.confirmed === null ? '—' : num(r.confirmed)}</span></p>
                <p>{ar ? `${num(r.links)} رابط · ${num(r.codes)} كود · ${num(r.collaborations)} تعاون` : `${num(r.links)} link(s) · ${num(r.codes)} code(s) · ${num(r.collaborations)} collaboration(s)`}</p>
                {Object.keys(r.revenue_by_currency).length > 1 && <p><Num className="tnum">{Object.entries(r.revenue_by_currency).map(([c, v]) => moneyExact(v, c)).join(' · ')}</Num></p>}
              </div>
            )}
            server={{ total: d?.total ?? 0, state: table, onChange: setTable }} maxHeight="32rem"
          />
        </div>
      </ChartCard>
      )}

      {d && d.summary.comparison.length > 0 && (
        <ChartCard title={ar ? 'المؤثرون وUGC والمنصات' : 'Creators, UGC and platforms'} subtitle={ar ? 'تقسيم لطلبات المتجر نفسها حسب الدليل.' : 'One store ledger, split by the evidence that ties each order.'}>
          <div data-testid="impact-comparison" className="min-w-0">
            <RankingBarChart horizontal height={200} data={d.summary.comparison.map((c) => ({ label: ar ? c.label_ar : c.label_en, orders: c.orders }))} bars={[{ key: 'orders', name: ar ? 'طلبات المتجر' : 'Store orders', kind: 'num' }]} />
          </div>
        </ChartCard>
      )}

      {d && (
        <ul data-testid="impact-notes" className="grid gap-x-4 gap-y-1 rounded-xl bg-surface-hover px-3 py-2 text-xs text-text-muted md:grid-cols-2">
          <li>{note('clicks')}</li>
          <li>{note('orders')}</li>
          <li>{note('visits')}</li>
          <li>{note('overlap')}</li>
        </ul>
      )}
    </div>
  )
}
