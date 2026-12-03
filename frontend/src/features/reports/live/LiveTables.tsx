import { ProviderMark, ProviderName } from '@/components/ProviderMark'
import { compact, liveRowMoney, percent } from '@/features/analytics/format'
import { moneyState, type MoneyTotals } from '@/lib/money/contract'
import { MetricTable, type SortValues } from '@/components/ui/MetricTable'
import { ChartCard } from '@/features/analytics/charts'
import type { LivePayload } from '../api'
import type { ReportAd } from '../ReportAdsSection'
import { spendHiddenByLink, type useLiveMetricReader } from './liveMetrics'
import { sectionShown } from '../reportSections'
import { DailyMeasureChart } from './DailyMeasureChart'
import { asContent } from './LiveContent'
import { resultWords } from './leadResults'
import { providerLabel } from '@/features/campaigns/labels'
import { AdPoster } from '@/features/content/AdPoster'
import { TrendPill } from '@/features/analytics/components'
import { platformColor } from '@/features/analytics/platformColor'
import { canonicalPlatform } from '@/lib/platforms'

type Reader = ReturnType<typeof useLiveMetricReader>
type Row = Record<string, unknown>

/**
 * PERF-RENDER-001 — a component TYPE declared outside the render, so React can keep its tree.
 *
 * `Block` was a `const` inside `TablesView`, which made it a NEW component type on every render.
 * React compares types by identity, so each re-render of the parent — the refresh dimming, a content
 * dialog opening, a sort elsewhere — unmounted all four tables and mounted them again from scratch:
 * every row rebuilt, every `MetricTable` sort state reset to its initial column. Hoisted, the blocks
 * are updated in place like any other element.
 */
function Block({ ar, title, testid, empty, children }: { ar: boolean; title: string; testid: string; empty: boolean; children: React.ReactNode }) {
  return (
    <ChartCard title={title}>
      <div data-testid={testid} className="min-w-0">
        {empty ? <p className="text-sm text-text-muted">{ar ? 'لا صفوف في هذه الفترة.' : 'No rows in this period.'}</p> : children}
      </div>
    </ChartCard>
  )
}

const num = (row: Row, key: string): number | null => (typeof row[key] === 'number' ? (row[key] as number) : null)

/*
 * REPORT-TABLES-PRO-001 — Owner 2026-12-02 (1kcoffee): «الجداول احتاج شيء احترافي جدا». Each figure reads at a glance: a movement is a
 * coloured pill, a volume carries its share of the column as a thin bar, a return is set apart, and content leads with its own cover.
 */
function BarCell({ text, value, max, color }: { text: React.ReactNode; value: number | null; max: number; color: string }) {
  const w = value === null || max <= 0 ? 0 : Math.max(3, Math.round((value / max) * 100))

  return (
    <span className="flex min-w-[5.5rem] flex-col gap-1 max-sm:min-w-12">
      <span className="tnum font-semibold text-text-primary">{text}</span>
      <span className="block h-1 w-full overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
        <span className="block h-full rounded-full" style={{ width: `${w}%`, background: color }} />
      </span>
    </span>
  )
}

function RoasCell({ value }: { value: number | null }) {
  if (value === null || !Number.isFinite(value) || value <= 0) return <span className="text-text-muted">—</span>
  const tone = value >= 3 ? 'text-success' : value >= 1 ? 'text-text-primary' : 'text-danger'

  return <span className={`tnum font-extrabold ${tone}`} dir="ltr">{value.toFixed(2)}×</span>
}

const maxOf = (rows: Row[], key: string) => Math.max(0, ...rows.map((r) => num(r, key) ?? 0))

/**
 * REPORT-ARCHITECTURE-001 — the DETAILED product's analytical workspace.
 *
 * Standard is a story to read; Detailed is a set of tables to work in. This view carries the depth
 * the other levels never draw — the day-by-day record, every platform against the previous period,
 * every ad account, every piece of content that ran, and the objective split — each as a sortable
 * table over figures this link's payload already holds, with money columns present only when the
 * link carries money (a link that hides spend has no spend column and no cost column).
 */
export function TablesView({
  payload,
  reader,
  locale,
  onOpenContent,
}: {
  payload: LivePayload
  reader: Reader
  locale: 'ar' | 'en'
  onOpenContent: (content: ReportAd) => void
}) {
  const ar = locale === 'ar'
  const money = !spendHiddenByLink(payload)
  // NASEL 2026-10-29 — the link's own words for Results; with none defined, no column is named after them.
  const words = resultWords(payload, ar)
  const results = words.result
  const cost = words.cost
  const dash = '—'
  // REPORT-ROAS-STANDARD-001 — where the report carries a return, the tables read orders, revenue and ROAS beside spend.
  const totals = (payload.totals ?? {}) as Row
  const returns = money && num(totals, 'roas') !== null && (num(totals, 'revenue') ?? 0) > 0

  /* LIVE-LINK-DAILY-LOG-001 — the ledger is days, whatever grain the chart was bucketed to. */
  const days = ((payload.daily_rows ?? []).length > 0 ? payload.daily_rows : payload.timeseries ?? []) as Row[]
  const platforms = (payload.platforms ?? []) as Row[]
  const accounts = ((payload as { accounts?: Row[] }).accounts ?? []) as Row[]
  // The roster nests each creative's figures under `metrics`; the ranked lists carry them at the top level.
  // Read flat, every figure was undefined and the whole table showed dashes (Owner defect, live link 2026-10-19).
  const roster = (payload.ads_roster ?? []).map(asContent)

  const moneyCell = (v: number | null) => (v === null ? dash : reader.asMoney(v))
  const costCell = (v: number | null) => (v === null || v <= 0 ? dash : reader.asExactMoney(v))
  const movement = (row: Row, key: string): number | null => {
    const mov = (row.movement ?? {}) as Record<string, number | null>

    return typeof mov[key] === 'number' ? mov[key] : null
  }

  /*
   * REPORT-TABLES-OWNER-COLUMNS-001 — the Owner's column choice, per table, on top of the money rule: a link
   * that hides spend never gets a spend or cost column however the picker was set, and the first column (the
   * row's name) is never a choice. An absent table means every column.
   */
  type Col<T> = { key: string; head: string; cell: (item: T) => React.ReactNode; value: (item: T) => string | number | null }
  const chosenFor = (table: string): string[] | undefined => {
    const all = (payload as { columns?: Record<string, string[]> | string[] }).columns

    return Array.isArray(all) ? undefined : all?.[table]
  }
  const build = <T,>(table: string, cols: Array<Col<T> | null>, items: T[]) => {
    const chosen = chosenFor(table)
    const shown = cols.filter((c): c is Col<T> => c !== null).filter((c, i) => i === 0 || chosen === undefined || chosen.includes(c.key))

    return {
      head: shown.map((c) => c.head),
      rows: items.map((item) => shown.map((c) => c.cell(item))),
      values: items.map((item): SortValues => shown.map((c) => c.value(item))),
      keys: shown.map((c) => c.key),
    }
  }
  const sortIndex = (keys: string[], preferred: string): number => Math.max(0, keys.indexOf(preferred))
  // LIVE-LINK-PARTIAL-MONEY-001 — a row whose spend is partly or wholly awaiting a rate prints its amounts in their own units, never «—».
  const spendCell = (row: Row) => {
    const state = moneyState(row as MoneyTotals, 'spend').state

    return state === 'partial' || state === 'complete_withheld' ? liveRowMoney(row as MoneyTotals, 'spend', payload.currency ?? null) : moneyCell(num(row, 'spend'))
  }
  const metricCol = <T,>(key: string, head: string, field: string, read: (item: T) => Row): Col<T> => ({ key, head, cell: (x) => compact(num(read(x), field)), value: (x) => num(read(x), field) })
  /*
   * NASEL 2026-10-29 — with Results configured, every table reads them from the one resolver: a platform's configured events and their cost
   * (`results.by_platform`), a content's `verified_result`. Days and accounts have no figure of their own there, so their Results read «—»
   * rather than the platform's generic `conversions` (TikTok's 1,124 page loads beside 13 real leads).
   */
  const configured = payload.results?.configured === true
  const byPlatform = (p: Row) => payload.results?.by_platform?.[String(p.provider ?? '')]
  const resultsCol = <T,>(read: (item: T) => number | null | undefined): Col<T> => ({ key: 'results', head: results, cell: (x) => compact(read(x) ?? null), value: (x) => read(x) ?? null })
  // RESULT-EVENTS-001 — Results columns exist only where an event is defined, and then read the resolver; nothing else stands in for them.
  const configuredResults = <T,>(_field: (item: T) => Row, verified: (item: T) => number | null | undefined): Col<T> | null =>
    configured ? resultsCol<T>(verified) : null

  /*
   * Owner 2026-12-03 — «السجل اليومي»: the date first under «التاريخ», then what the day delivered (orders where the report carries
   * them, impressions, clicks), spend plain and last. No revenue or return here.
   */
  const dayDate = (d: Row) => String(d.date ?? d.day ?? d.metric_date ?? d.bucket ?? '')
  // Owner 2026-12-03 02:44 — the daily log in the tables' own look, delivery only: impressions and clicks over bars, spend last; no orders or results.
  const dayImpMax = maxOf(days, 'impressions')
  const dayClickMax = maxOf(days, 'clicks')
  const daySpendMax = maxOf(days, 'spend')
  const dayTable = build<Row>('days', [
    { key: 'day', head: ar ? 'التاريخ' : 'Date', value: (d) => dayDate(d), cell: (d) => <span className="tnum font-bold text-text-primary" dir="ltr">{dayDate(d)}</span> },
    { key: 'impressions', head: ar ? 'الظهور' : 'Impressions', cell: (d: Row) => <BarCell text={compact(num(d, 'impressions'))} value={num(d, 'impressions')} max={dayImpMax} color="var(--info, #2563eb)" />, value: (d: Row) => num(d, 'impressions') },
    { key: 'clicks', head: ar ? 'النقرات' : 'Clicks', cell: (d: Row) => <BarCell text={compact(num(d, 'clicks'))} value={num(d, 'clicks')} max={dayClickMax} color="var(--purple, #7c3aed)" />, value: (d: Row) => num(d, 'clicks') },
    money ? { key: 'spend', head: ar ? 'الإنفاق' : 'Spend', cell: (d: Row) => <BarCell text={spendCell(d)} value={num(d, 'spend')} max={daySpendMax} color="var(--text-muted, #94a3b8)" />, value: (d: Row) => num(d, 'spend') } : null,
  ], days)

  const platSpendMax = maxOf(platforms, 'spend')
  const pColor = (p: Row) => platformColor(canonicalPlatform(String(p.provider ?? '')))
  const platTable = build<Row>('platforms', [
    { key: 'name', head: ar ? 'المنصة' : 'Platform', cell: (p) => <span className="font-bold"><ProviderName provider={String(p.provider ?? '')} locale={locale} size={18} /></span>, value: (p) => String(p.provider ?? '') },
    money ? { key: 'spend', head: ar ? 'الإنفاق' : 'Spend', cell: (p: Row) => <BarCell text={spendCell(p)} value={num(p, 'spend')} max={platSpendMax} color={pColor(p)} />, value: (p: Row) => num(p, 'spend') } : null,
    configuredResults<Row>((p) => p, (p) => byPlatform(p)?.results ?? null),
    returns && !configured ? { key: 'results', head: ar ? 'الطلبات' : 'Orders', cell: (p: Row) => compact(num(p, 'purchases')), value: (p: Row) => num(p, 'purchases') } : null,
    returns ? { key: 'results', head: ar ? 'الإيرادات' : 'Revenue', cell: (p: Row) => moneyCell(num(p, 'revenue')), value: (p: Row) => num(p, 'revenue') } : null,
    returns ? { key: 'results', head: ar ? 'معدل العائد' : 'ROAS', cell: (p: Row) => <RoasCell value={num(p, 'roas')} />, value: (p: Row) => num(p, 'roas') } : null,
    metricCol('impressions', ar ? 'الظهور' : 'Impressions', 'impressions', (p) => p),
    { key: 'impressions', head: ar ? 'مقابل الفترة السابقة' : 'vs previous', cell: (p) => <TrendPill delta={movement(p, 'impressions')} calm />, value: (p) => movement(p, 'impressions') },
    { key: 'ctr', head: ar ? 'معدل النقر' : 'CTR', cell: (p) => percent(num(p, 'ctr'), 2), value: (p) => num(p, 'ctr') },
    // With Results, their cost from the resolver; without, the cost per click (named «تكلفة النقرة» by `resultWords`).
    money && configured ? { key: 'cost', head: cost, cell: (p: Row) => costCell(byPlatform(p)?.cost ?? null), value: (p: Row) => byPlatform(p)?.cost ?? null } : null,
  ], platforms)

  // Owner 2026-12-03 — «الحسابات الإعلانية» drawn like the other tables: the account under its platform mark, bars in the platform's colour.
  const accName = (a: Row) => String((!ar && a.account_name_withheld ? a.account_name_en : null) ?? a.account_name ?? (ar ? 'حساب بلا اسم' : 'Unnamed account'))
  const accColor = (a: Row) => platformColor(canonicalPlatform(String(a.provider ?? '')))
  const accSpendMax = maxOf(accounts, 'spend')
  const accImpMax = maxOf(accounts, 'impressions')
  const accClickMax = maxOf(accounts, 'clicks')
  const accTable = build<Row>('accounts', [
    // REPORT-CLIENT-ACCOUNT-NAMES-OFF-001 — a withheld name arrives as «حساب ميتا 1» with an English twin; the real name only when the Owner enabled it.
    {
      key: 'name', head: ar ? 'الحساب الإعلاني' : 'Ad account', value: (a) => String(a.account_name ?? ''),
      cell: (a) => (
        <span className="flex min-w-0 items-center gap-2 max-sm:max-w-[7.5rem] max-sm:gap-1.5">
          <ProviderMark provider={String(a.provider ?? '')} size={20} bare />
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate font-bold text-text-primary">{accName(a)}</span>
            <span className="text-xs text-text-muted">{providerLabel(canonicalPlatform(String(a.provider ?? '')), locale)}</span>
          </span>
        </span>
      ),
    },
    money ? { key: 'spend', head: ar ? 'الإنفاق' : 'Spend', cell: (a: Row) => <BarCell text={spendCell(a)} value={num(a, 'spend')} max={accSpendMax} color={accColor(a)} />, value: (a: Row) => num(a, 'spend') } : null,
    // Owner 2026-12-03 — an account has no resolver figure of its own; where the link's result is orders it reads the account's orders.
    configuredResults<Row>((a) => a, (a) => (returns ? num(a, 'purchases') : null)),
    returns && !configured ? { key: 'results', head: ar ? 'الطلبات' : 'Orders', cell: (a: Row) => <span className="tnum font-bold">{compact(num(a, 'purchases'))}</span>, value: (a: Row) => num(a, 'purchases') } : null,
    returns ? { key: 'results', head: ar ? 'معدل العائد' : 'ROAS', cell: (a: Row) => <RoasCell value={(num(a, 'spend') ?? 0) > 0 && num(a, 'revenue') !== null ? (num(a, 'revenue') as number) / (num(a, 'spend') as number) : null} />, value: (a: Row) => ((num(a, 'spend') ?? 0) > 0 && num(a, 'revenue') !== null ? (num(a, 'revenue') as number) / (num(a, 'spend') as number) : null) } : null,
    { key: 'impressions', head: ar ? 'الظهور' : 'Impressions', cell: (a: Row) => <BarCell text={compact(num(a, 'impressions'))} value={num(a, 'impressions')} max={accImpMax} color={accColor(a)} />, value: (a: Row) => num(a, 'impressions') },
    { key: 'clicks', head: ar ? 'النقرات' : 'Clicks', cell: (a: Row) => <BarCell text={compact(num(a, 'clicks'))} value={num(a, 'clicks')} max={accClickMax} color={accColor(a)} />, value: (a: Row) => num(a, 'clicks') },
  ], accounts)

  const conRow = (c: ReportAd) => c as unknown as Row
  const contentCost = (c: ReportAd): number | null => {
    const value = c.verified_result?.value ?? null
    const spent = num(conRow(c), 'spend')
    return value !== null && value > 0 && spent !== null ? spent / value : null
  }
  const conSpendMax = Math.max(0, ...roster.map((c) => num(conRow(c), 'spend') ?? 0))
  const conTable = build<ReportAd>('content', [
    {
      key: 'name', head: ar ? 'المحتوى' : 'Content', value: (c) => String(c.name ?? ''),
      cell: (c) => (
        // TABLE-FITS-PHONE-001 — on a phone the row is the name and its figures (the cover is on the content tab), so the table stays on screen.
        <button key="n" type="button" className="flex min-w-0 max-w-[18rem] items-center gap-2.5 text-start max-sm:max-w-[5rem]" onClick={() => onOpenContent(c)}>
          <span className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-border max-sm:hidden">
            <AdPoster preview={c.preview ?? null} name={c.name ?? ''} provider={c.provider ?? null} forClient fit="cover" className="h-11 w-11" />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-semibold text-text-primary hover:text-brand-600 hover:underline">{c.name ?? '—'}</span>
            <span className="text-xs text-text-muted"><ProviderName provider={String(c.provider ?? '')} locale={locale} size={12} /></span>
          </span>
        </button>
      ),
    },
    money ? { key: 'spend', head: ar ? 'الإنفاق' : 'Spend', cell: (c: ReportAd) => <BarCell text={spendCell(conRow(c))} value={num(conRow(c), 'spend')} max={conSpendMax} color={platformColor(canonicalPlatform(String(c.provider ?? '')))} />, value: (c: ReportAd) => num(conRow(c), 'spend') } : null,
    configuredResults<ReportAd>(conRow, (c) => c.verified_result?.value ?? (returns ? num(conRow(c), 'purchases') : null)),
    returns ? { key: 'results', head: ar ? 'معدل العائد' : 'ROAS', cell: (c: ReportAd) => <RoasCell value={c.roas ?? null} />, value: (c: ReportAd) => c.roas ?? null } : null,
    metricCol('impressions', ar ? 'الظهور' : 'Impressions', 'impressions', conRow),
    metricCol('clicks', ar ? 'النقرات' : 'Clicks', 'clicks', conRow),
    // A content's cost per result: its own spend over its own defined result — the same event, never generic conversions.
    money && configured
      ? { key: 'cost', head: cost, cell: (c: ReportAd) => costCell(contentCost(c)), value: (c: ReportAd) => contentCost(c) }
      : null,
  ], roster)

  return (
    <div data-testid="live-mode-tables" className="flex flex-col gap-5">
      {/* NASEL 2026-10-29 — a table of the «detailed tables» component: the switch that names it is the one that hides it. */}
      {sectionShown(payload, 'detailed_tables') && (
        <Block ar={ar} title={ar ? 'كل منصة مقابل الفترة السابقة' : 'Every platform against the previous period'} testid="tables-platforms" empty={platforms.length === 0}>
          <MetricTable pageSize={8} head={platTable.head} rows={platTable.rows} values={platTable.values} initialSort={{ column: sortIndex(platTable.keys, money ? 'spend' : 'results'), dir: 'desc' }} />
        </Block>
      )}

      {sectionShown(payload, 'account_breakdown') && (
        <Block ar={ar} title={ar ? 'الحسابات الإعلانية' : 'Ad accounts'} testid="tables-accounts" empty={accounts.length === 0}>
          <MetricTable pageSize={8} head={accTable.head} rows={accTable.rows} values={accTable.values} initialSort={{ column: sortIndex(accTable.keys, 'results'), dir: 'desc' }} />
        </Block>
      )}

      {/* REPORT-COMPOSITION-CONTROL-001 — the daily record is its own component, off for a new client report. REPORT-WEBSITE-TAB-001 — drawn as the interactive chart; the rows stay in the CSV / XLSX download. */}
      {sectionShown(payload, 'daily_records') && <DailyMeasureChart payload={payload} reader={reader} ar={ar} />}

      {/* LIVE-LINK-DAILY-LOG-001 — «السجل اليومي» is back as a table (it had become the chart alone): one row a day, eight to a page, newest first. */}
      {sectionShown(payload, 'daily_records') && (
        <Block ar={ar} title={ar ? 'السجل اليومي' : 'Daily log'} testid="tables-days" empty={days.length === 0}>
          {/* TABLE-FITS-PHONE-001 — a date needs no more than its ten characters, so three figures fit beside it at 360px. */}
          <MetricTable pageSize={8} nameMinWidth={76} head={dayTable.head} rows={dayTable.rows} values={dayTable.values} initialSort={{ column: 0, dir: 'desc' }} />
        </Block>
      )}

      {sectionShown(payload, 'content_performance') && (
        <Block ar={ar} title={ar ? 'كل المحتوى الذي عُرض' : 'All content that ran'} testid="tables-content" empty={roster.length === 0}>
          <MetricTable pageSize={8} nameMinWidth={80} head={conTable.head} rows={conTable.rows} values={conTable.values} initialSort={{ column: sortIndex(conTable.keys, money ? 'spend' : 'results'), dir: 'desc' }} />
        </Block>
      )}

    </div>
  )
}
