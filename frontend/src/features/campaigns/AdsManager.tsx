import { useCanWriteCampaigns } from './writeControl'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Columns3, ExternalLink, GitCompare, Image as ImageIcon, Layers, Link2, Megaphone, Search, SlidersHorizontal } from 'lucide-react'
import { usePortalPath } from '@/app/portalPath'
import { ProviderMark } from '@/components/ProviderMark'
import { Button } from '@/components/ui/Button'
import { DateRangePicker } from '@/components/ui/DateRangePicker'
import { Modal } from '@/components/ui/Modal'
import { MetricTable } from '@/components/ui/MetricTable'
import { Num } from '@/components/ui/Num'
import { StatCard, StatGrid } from '@/components/ui/StatCard'
import { PageIntro } from '@/components/ui/PageIntro'
import { Skeleton } from '@/components/ui/States'
import { KpiSparkline, MetricLineChart } from '@/features/analytics/charts'
import { ProvenanceBadge } from '@/features/analytics/components'
import { compact, money, moneyFromTotals, num, percent, ratio } from '@/features/analytics/format'
import {
  useAccountPulse, useAccounts, useCampaignTrend, useCampaigns, useEntities, useSummary, useTimeseries,
  type AccountState, type MetricFilters, type MetricTotals,
} from '@/features/analytics/api'
import { ProjectChooser } from '@/features/projects/ProjectChooser'
import { usePeriod } from '@/lib/period/usePeriod'
import { useLatestSearchParams } from '@/lib/url/latestSearchParams'
import { useAuth } from '@/stores/auth'
import { useProject } from '@/stores/project'
import { useUi } from '@/stores/ui'
import { runBulk } from './BulkCampaignActions'
import { campaignResult, costLabelOf, resultCostText, resultLabel } from './campaignResult'
import { relevanceOf, type CampaignRelevance } from './campaignRelevance'
import { PRESET_ORDER, PRESETS, evenRows, type ColumnDef, type ColumnKind, type PresetKey } from './adsManagerColumns'
import { CampaignControlPanel } from './CampaignControlPanel'
import { getCampaign } from './api'
import { BulkCampaignActions } from './BulkCampaignActions'
import { SpendLimitChip } from '@/features/budget/SpendLimitChip'
import { useSpendLimits } from '@/features/budget/spendLimitsApi'
import { CampaignComparison } from './CampaignComparison'
import { CompareMenu } from './CompareMenu'
import { NewCampaignMenu } from '@/features/launch/NewCampaignMenu'
import { HoverMenu, MenuChoice } from './HoverMenu'
import { listCampaigns } from './api'
import { AccountCampaigns, AccountCovers, AccountSpark, useAccountCovers } from './AdsManagerAccounts'
import { AdThumb, AdsManagerSpotlight, useAdCovers, useEntityCovers } from './AdsManagerSpotlight'
import type { CreativeCard } from '@/features/content/api'
import { objectiveLabel, providerLabel } from './labels'

/**
 * ADS-MANAGER-001 (Owner 2026-11-23) — campaigns, ad groups, ads and accounts from one simple page, the way Snapchat's
 * Ads Manager reads: the period's five figures as tabs over one chart (a second figure for comparison), a delivery filter
 * and one search, a strip of four levels, and one table per level with a switch, the delivery state and the totals row.
 *
 * Every figure comes from the same metric endpoints the analysis pages read; every switch goes through the provider write
 * path the bulk actions use (`runBulk`), after a confirmation, and changes nothing locally before the platform answers.
 * The advanced view is retired (ADS-MANAGER-007); its bulk actions and comparison live here, over ticked campaigns.
 */
type Level = 'accounts' | 'campaigns' | 'ad_sets' | 'ads'
type Delivery = 'all' | 'serving' | 'off'
type MetricKey = string

interface Row {
  id: string
  name: string
  provider: string | null
  sub: string | null
  delivery: CampaignRelevance | 'error'
  objective: string | null
  totals: Record<string, unknown>
  /** The unified campaign a switch acts on — campaigns only. */
  campaignId: string | null
  running: boolean
  /** The unified campaign this row belongs to (its own id for a campaign) — what the control panel manages. */
  unifiedId: string | null
  /** The platform's id of this row, so the control panel opens focused on it. */
  externalId: string | null
  /** The parents, for «show its ad sets / ads». */
  adSetId: string | null
}

/**
 * Owner 2026-11-24 — the figures over the chart are chosen by the reader, slot by slot, the way Snapchat's are: each tab
 * names its figure with a menu, and the choice is remembered.
 */
const METRICS: Array<{ key: MetricKey; ar: string; en: string; kind: ColumnKind }> = [
  { key: 'spend', ar: 'الإنفاق', en: 'Amount spent', kind: 'money' },
  { key: 'impressions', ar: 'الظهور', en: 'Impressions', kind: 'count' },
  { key: 'reach', ar: 'الوصول', en: 'Reach', kind: 'count' },
  { key: 'clicks', ar: 'النقرات', en: 'Clicks', kind: 'count' },
  { key: 'ctr', ar: 'معدل النقر', en: 'Click rate', kind: 'percent' },
  { key: 'cpc', ar: 'تكلفة النقرة', en: 'CPC', kind: 'money' },
  { key: 'cpm', ar: 'تكلفة الألف ظهور', en: 'CPM', kind: 'money' },
  { key: 'video_views', ar: 'مشاهدات الفيديو', en: 'Video views', kind: 'count' },
  { key: 'landing_page_views', ar: 'زيارات الصفحة', en: 'Landing page views', kind: 'count' },
  { key: 'engagements', ar: 'التفاعلات', en: 'Engagements', kind: 'count' },
  { key: 'leads', ar: 'العملاء المحتملون', en: 'Leads', kind: 'count' },
  { key: 'cpl', ar: 'تكلفة العميل', en: 'Cost per lead', kind: 'money' },
  { key: 'purchases', ar: 'الطلبات', en: 'Purchases', kind: 'count' },
  { key: 'revenue', ar: 'المبيعات', en: 'Revenue', kind: 'money' },
  { key: 'roas', ar: 'العائد', en: 'ROAS', kind: 'ratio' },
  { key: 'cpa', ar: 'تكلفة الطلب', en: 'Cost per purchase', kind: 'money' },
  { key: 'installs', ar: 'التحميلات', en: 'Installs', kind: 'count' },
]
/**
 * ADS-MANAGER-005 (Owner 2026-11-24, «الحملة بيعية ولايوجد حملات ليد جرايشن لذلك غير منطقي يكون هناك نتائج عملاء محتملين») —
 * a figure that is the RESULT of one objective is offered only where a campaign in scope was bought for that objective.
 * A sales campaign's pixel can still fire a «Lead» event (Meta reports it), but that is not a lead result, and a page with
 * no lead-generation campaign does not offer «العملاء المحتملون» at all. Delivery figures belong to every objective.
 */
const METRIC_FAMILY: Record<string, string> = {
  leads: 'leads', cpl: 'leads', installs: 'app', purchases: 'sales', revenue: 'sales', roas: 'sales', cpa: 'sales',
}
const DEFAULT_SLOTS: MetricKey[] = ['spend', 'impressions', 'clicks', 'ctr', 'video_views']
/**
 * ADS-MANAGER-004 (Owner 2026-11-24) — choosing a metric set by objective re-points the five figures over the chart and the
 * chart itself to that objective («مثلا الى مبيعات»), not only the table's columns. Each slot can still be changed by hand.
 */
const PRESET_SLOTS: Record<PresetKey, MetricKey[]> = {
  performance: DEFAULT_SLOTS,
  sales: ['spend', 'purchases', 'revenue', 'roas', 'cpa'],
  awareness: ['spend', 'impressions', 'reach', 'cpm', 'video_views'],
  traffic: ['spend', 'clicks', 'ctr', 'cpc', 'landing_page_views'],
  leads: ['spend', 'leads', 'cpl', 'clicks', 'ctr'],
  app: ['spend', 'installs', 'clicks', 'ctr', 'cpc'],
  video: ['spend', 'video_views', 'impressions', 'reach', 'cpm'],
  engagement: ['spend', 'engagements', 'impressions', 'clicks', 'ctr'],
}
const SLOTS_KEY = 'ch-ads-manager-kpis'
/** A day's figure for the chart: the reported one, else the ratio derived from that day's own counts — never a guess. */
const RATIOS: Record<string, [string, string, number?]> = {
  ctr: ['clicks', 'impressions'], cpc: ['spend', 'clicks'], cpm: ['spend', 'impressions', 1000], cpl: ['spend', 'leads'],
  cpa: ['spend', 'purchases'], roas: ['revenue', 'spend'],
}
function pointValue(row: Record<string, unknown>, key: string): number | null {
  const v = row[key]
  if (typeof v === 'number') return v
  const r = RATIOS[key]
  if (!r) return null
  const a = row[r[0]], b = row[r[1]]
  return typeof a === 'number' && typeof b === 'number' && b > 0 ? (a / b) * (r[2] ?? 1) : null
}
const PRESET_KEY = 'ch-ads-manager-preset'
function readSlots(): MetricKey[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SLOTS_KEY) ?? 'null')
    if (Array.isArray(v) && v.length === 5 && v.every((k) => typeof k === 'string' && METRICS.some((m) => m.key === k))) return v as MetricKey[]
  } catch { /* fall through */ }
  return DEFAULT_SLOTS
}
function readPreset(): PresetKey {
  try { const v = localStorage.getItem(PRESET_KEY); return v && v in PRESETS ? (v as PresetKey) : 'performance' } catch { return 'performance' }
}

/** Owner 2026-11-24 — the hierarchy in its own order: accounts, campaigns, ad sets, ads. */
const LEVELS: Array<{ key: Level; ar: string; en: string; Icon: typeof Megaphone }> = [
  { key: 'accounts', ar: 'الحسابات', en: 'Accounts', Icon: Building2 },
  { key: 'campaigns', ar: 'الحملات', en: 'Campaigns', Icon: Megaphone },
  { key: 'ad_sets', ar: 'المجموعات', en: 'Ad sets', Icon: Layers },
  { key: 'ads', ar: 'الإعلانات', en: 'Ads', Icon: ImageIcon },
]

const DELIVERY_TEXT: Record<Row['delivery'], { ar: string; en: string; dot: string }> = {
  serving: { ar: 'قيد التسليم', en: 'Delivering', dot: 'bg-success' },
  idle: { ar: 'نشطة بلا إنفاق', en: 'Active, not spending', dot: 'bg-warning' },
  stopped: { ar: 'متوقفة', en: 'Paused', dot: 'bg-text-muted' },
  error: { ar: 'يحتاج إعادة ربط', en: 'Needs reconnecting', dot: 'bg-danger' },
}

const ACCOUNT_DELIVERY: Record<AccountState, Row['delivery']> = { running: 'serving', stopped: 'stopped', error: 'error', disabled: 'error' }

export function AdsManager() {
  const ar = useUi((s) => s.locale) === 'ar'
  const lang = ar ? 'ar' : 'en'
  const portal = usePortalPath()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { currentProjectId: projectId } = useProject()
  const canCreate = useAuth((s) => s.hasPermission('campaigns.create'))
  const canPause = useAuth((s) => s.hasPermission('campaigns.pause'))
  const { range } = usePeriod()

  /*
   * CAMPAIGNS-LEVEL-URL-001 (Owner 2026-12-09 12:33: «خلل عند التبديل بين الحملات والمجموعات والاعلانات») — the level IS the
   * address. It was read once at mount and then kept in state, so the rail's «الحملات» on `?level=ad_sets` (the same page,
   * no remount) dropped `level` from the address and left the ad sets on screen; the tabs never wrote it back either. Now
   * the address is read on every render and every switch writes it, so the rail, the tabs, a reload and a shared link agree.
   */
  const [params, writeParams] = useLatestSearchParams()
  const levelParam = params.get('level')
  const level: Level = levelParam === 'accounts' || levelParam === 'ad_sets' || levelParam === 'ads' ? levelParam : 'campaigns'
  /** The level this page wrote itself, so a drill-down keeps its parent and a level changed from outside clears it. */
  const ownLevel = useRef<Level | null>(null)
  const setLevel = (next: Level) => {
    ownLevel.current = next
    writeParams((p) => {
      const out = new URLSearchParams(p)
      if (next === 'campaigns') out.delete('level')
      else out.set('level', next)
      return out
    }, { replace: true })
  }
  /** ADS-MANAGER-007 — the advanced view's tools, brought into the one view: selection, bulk pause/resume, comparison. */
  const [selected, setSelected] = useState<string[]>([])
  const [compareOpen, setCompareOpen] = useState(false)
  const [delivery, setDelivery] = useState<Delivery>('all')
  const [search, setSearch] = useState('')
  const [platform, setPlatform] = useState<string>('all')
  const [slots, setSlots] = useState<MetricKey[]>(readSlots)
  const [metric, setMetric] = useState<MetricKey>(() => readSlots()[0]!)
  const setSlot = (i: number, k: MetricKey) => {
    const next = slots.map((x, j) => (j === i ? k : x))
    setSlots(next)
    if (slots[i] === metric) setMetric(k)
    try { localStorage.setItem(SLOTS_KEY, JSON.stringify(next)) } catch { /* private window */ }
  }
  /** The chart compares the card's figure with ONE other (Owner 2026-12-09: «اختار جزء والمقارنة مع»); null draws the card's figure alone. */
  const [compareTo, setCompareTo] = useState<MetricKey | null>('impressions')
  const [chartOpen, setChartOpen] = useState(true)
  const [toggling, setToggling] = useState<Row | null>(null)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<string | null>(null)
  const [preset, setPreset] = useState<PresetKey>(readPreset)
  const [details, setDetails] = useState<{ row: Row; level: Level } | null>(null)
  /** «show its ad sets / its ads» — the parent the lower level is narrowed to. */
  const [parent, setParent] = useState<{ kind: 'campaign' | 'ad_set'; id: string; name: string } | null>(null)
  useEffect(() => {
    if (ownLevel.current === level) { ownLevel.current = null; return }
    ownLevel.current = null
    setParent(null)
  }, [level])
  const choosePreset = (k: PresetKey) => {
    const next = PRESET_SLOTS[k]
    setPreset(k)
    setSlots(next)
    setMetric(next[1] ?? next[0]!)
    setCompareTo(next[0] ?? null)
    try { localStorage.setItem(PRESET_KEY, k); localStorage.setItem(SLOTS_KEY, JSON.stringify(next)) } catch { /* private window */ }
  }

  const filters: MetricFilters = platform === 'all' ? {} : { provider: [platform] }
  const summary = useSummary(projectId, range, filters)
  const series = useTimeseries(projectId, range, filters)
  const campaigns = useCampaigns(projectId, range, filters)
  /** The objectives actually bought in scope; null while unknown, so nothing is hidden on a guess. */
  const families = useMemo(() => (campaigns.data ? new Set(campaigns.data.map((c) => c.objective_family ?? 'unknown')) : null), [campaigns.data])
  /*
   * CAMPAIGNS-OBJECTIVE-ALL-001 (Owner 2026-12-09 12:12, 12:30: «حافظ على مصطلح المؤشرات واضف كل الاهداف فقط») — every objective's
   * metric set is offered under «المؤشرات», whatever was bought; choosing one switches the figures, the chart and the columns. A
   * figure picked by hand still follows ADS-MANAGER-005, except the chosen set's own figures.
   */
  const offers = (m: MetricKey) => { const f = METRIC_FAMILY[m]; return !f || f === preset || families === null || families.has(f) }
  const activePreset: PresetKey = preset
  const offeredMetrics = METRICS.filter((m) => offers(m.key))
  const shownSlots = slots.map((k, i) => (offers(k) ? k : (DEFAULT_SLOTS[i] && offers(DEFAULT_SLOTS[i]!) ? DEFAULT_SLOTS[i]! : 'spend')))
  const shownMetric = offers(metric) ? metric : shownSlots[0]!
  const shownCompare = compareTo && offers(compareTo) ? compareTo : null
  const adSets = useEntities(projectId, range, 'ad_set', null, filters)
  const ads = useEntities(projectId, range, 'ad', null, filters)
  const accounts = useAccounts(projectId, range, filters)
  const pulse = useAccountPulse(projectId, range)
  /** BUDGET-CONNECTED-001 — a campaign over its project's spend limit says so on its row, as it did on the old board. */
  const spendLimits = useSpendLimits(projectId)
  const currency = summary.data?.currency ?? null

  const rowsByLevel = useMemo<Record<Level, Row[]>>(() => {
    const end = range.to
    const pulseOf = new Map((pulse.data ?? []).map((p) => [`${p.provider}:${p.account_id}`, p]))
    return {
      campaigns: (campaigns.data ?? []).map((c) => {
        const d = relevanceOf({ status: c.status, last_active_on: c.last_active_on }, end)
        return { id: c.campaign_id, name: c.campaign_name ?? '—', provider: c.provider, sub: c.objective ? objectiveLabel(c.objective, lang) : null, delivery: d, objective: c.objective, totals: c as unknown as Record<string, unknown>, campaignId: c.campaign_id, running: d !== 'stopped', unifiedId: c.campaign_id, externalId: null, adSetId: null }
      }),
      ad_sets: (adSets.data?.entities ?? []).map((e) => {
        const d = relevanceOf({ status: e.status, last_active_on: e.last_active_on }, end)
        return { id: e.entity_id, name: e.name ?? '—', provider: e.provider ?? null, sub: e.objective ? objectiveLabel(e.objective, lang) : null, delivery: d, objective: e.objective, totals: e, campaignId: null, running: d !== 'stopped', unifiedId: e.unified_campaign_id ?? null, externalId: e.external_id, adSetId: e.entity_id }
      }),
      ads: (ads.data?.entities ?? []).map((e) => {
        const d = relevanceOf({ status: e.status, last_active_on: e.last_active_on }, end)
        return { id: e.entity_id, name: e.name ?? '—', provider: e.provider ?? null, sub: e.objective ? objectiveLabel(e.objective, lang) : null, delivery: d, objective: e.objective, totals: e, campaignId: null, running: d !== 'stopped', unifiedId: e.unified_campaign_id ?? null, externalId: e.external_id, adSetId: e.ad_set_id }
      }),
      accounts: (accounts.data ?? []).map((a) => {
        const p = pulseOf.get(`${a.provider}:${a.account_id}`)
        const d = p ? ACCOUNT_DELIVERY[p.state] : 'stopped'
        const n = p ? p.active_campaigns : null
        return {
          id: `${a.provider}:${a.account_id ?? '—'}`, name: a.account_name ?? providerLabel(a.provider, lang), provider: a.provider,
          sub: n === null ? null : (ar ? `حملات نشطة: ${n}` : `Active campaigns: ${n}`), delivery: d, objective: null,
          totals: a as unknown as Record<string, unknown>, campaignId: null, running: d === 'serving', unifiedId: null, externalId: a.account_id, adSetId: null,
        }
      }),
    }
  }, [campaigns.data, adSets.data, ads.data, accounts.data, pulse.data, range.to, lang, ar])

  const pending = { campaigns: campaigns.isPending, ad_sets: adSets.isPending, ads: ads.isPending, accounts: accounts.isPending }[level]
  /*
   * Owner 2026-11-24: picking Snapchat hid every other platform's mark — the list was read from the campaigns, which the
   * chosen platform had already narrowed. It is read from the project's ad accounts (never narrowed by the platform
   * filter) together with the campaigns, so a choice can always be undone or changed in place.
   */
  const platforms = useMemo(() => [...new Set([
    ...(pulse.data ?? []).map((p) => p.provider),
    ...(platform === 'all' ? (campaigns.data ?? []).map((c) => c.provider) : [platform]),
  ])].sort(), [pulse.data, campaigns.data, platform])

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rowsByLevel[level].filter((r) => {
      if (parent && level !== 'accounts' && level !== 'campaigns') {
        if (parent.kind === 'campaign' && r.unifiedId !== parent.id) return false
        if (parent.kind === 'ad_set' && (level !== 'ads' || r.adSetId !== parent.id)) return false
      }
      if (delivery === 'serving' && r.delivery !== 'serving') return false
      if (delivery === 'off' && r.delivery === 'serving') return false
      return q === '' || r.name.toLowerCase().includes(q)
    })
  }, [rowsByLevel, level, delivery, search, parent])

  const totals = useMemo(() => rows.reduce((t, r) => {
    for (const c of PRESETS[activePreset].columns) {
      const v = c.additive ? c.get(r.totals) : null
      if (v !== null) t[c.key] = (t[c.key] ?? 0) + v
    }
    for (const k of ['impressions', 'clicks']) t[`__${k}`] = (t[`__${k}`] ?? 0) + (Number(r.totals[k]) || 0)
    return t
  }, {} as Record<string, number>), [rows, activePreset])

  const isAccounts = level === 'accounts'
  const covers = useAccountCovers(projectId, range, isAccounts)
  // ADS-SETS-VISUAL-001 — an ad is drawn with its own cover, matched by the platform ad id the content library names.
  const adCovers = useAdCovers(projectId, rows.map((r) => r.externalId), level === 'ads')
  if (!projectId) {
    return (
      <div className="space-y-4" data-testid="ads-manager-no-project">
        <PageIntro testid="ads-manager-intro" title={ar ? 'إدارة الإعلانات' : 'Manage ads'} />
        <ProjectChooser purpose="analytics" />
      </div>
    )
  }

  const meta = (m: MetricKey) => METRICS.find((x) => x.key === m) ?? METRICS[0]!
  const label = (m: MetricKey) => meta(m)[ar ? 'ar' : 'en']
  const fmtKind = (kind: ColumnKind, v: number | null | undefined): string =>
    v === null || v === undefined ? '—' : kind === 'money' ? money(v, currency) : kind === 'percent' ? percent(v, 2) : kind === 'ratio' ? ratio(v) : compact(v)
  const valueOf = (t: MetricTotals | undefined, m: MetricKey): string => {
    if (!t) return '—'
    if (m === 'spend') return moneyFromTotals(t, 'spend', ar, currency).text
    const v = (t as unknown as Record<string, unknown>)[m]
    return fmtKind(meta(m).kind, typeof v === 'number' ? v : null)
  }
  const chartKind = (m: MetricKey) => { const k = meta(m).kind; return k === 'money' ? ('money' as const) : k === 'percent' ? ('percent' as const) : k === 'ratio' ? ('ratio' as const) : ('num' as const) }
  /* Drawn like the report's «… خلال الفترة» (Owner 2026-12-09): lines only, the card's figure in purple, the compared one in blue. */
  const MAIN_COLOR = 'var(--purple)'
  const COMPARE_COLOR = 'var(--info)'
  const comparing = shownCompare !== null && shownCompare !== shownMetric ? shownCompare : null
  const chartData = (series.data ?? []).map((p) => {
    const row = p as unknown as Record<string, unknown>
    return { date: p.date, [shownMetric]: pointValue(row, shownMetric), ...(comparing ? { [comparing]: pointValue(row, comparing) } : {}) }
  })
  const chartSeries = [
    { key: shownMetric, name: label(shownMetric), color: MAIN_COLOR, kind: chartKind(shownMetric) },
    ...(comparing ? [{ key: comparing, name: label(comparing), color: COMPARE_COLOR, kind: chartKind(comparing) }] : []),
  ]
  const showResult = level !== 'accounts' && activePreset === 'performance'
  const pulseById = new Map((pulse.data ?? []).map((p) => [`${p.provider}:${p.account_id}`, p]))
  const openPlatform = (provider: string | null) => { setPlatform(provider ?? 'all'); setParent(null); setLevel('campaigns') }
  const columns = PRESETS[activePreset].columns
  const cell = (c: ColumnDef, t: Record<string, unknown>): string =>
    c.key === 'spend' ? moneyFromTotals(t as unknown as MetricTotals, 'spend', ar, currency).text : fmtKind(c.kind, c.get(t))

  const confirmToggle = async () => {
    if (!toggling?.campaignId) return
    setBusy(true)
    const out = await runBulk(projectId, [{ id: toggling.campaignId, name: toggling.name }], toggling.running ? 'pause' : 'resume')
    setBusy(false)
    setToggling(null)
    const o = out[0]
    setOutcome(o?.result === 'done' ? (ar ? `أكّدت المنصة: ${o.name}` : `Platform confirmed: ${o.name}`) : (ar ? `لم يُنفّذ: ${o?.name ?? ''}${o?.message ? ` — ${o.message}` : ''}` : `Not done: ${o?.name ?? ''}${o?.message ? ` — ${o.message}` : ''}`))
    void qc.invalidateQueries({ queryKey: ['metrics'] })
    void qc.invalidateQueries({ queryKey: ['project', projectId, 'campaigns'] })
  }

  const counts: Record<Level, number> = { campaigns: rowsByLevel.campaigns.length, ad_sets: rowsByLevel.ad_sets.length, ads: rowsByLevel.ads.length, accounts: rowsByLevel.accounts.length }

  return (
    <div className="space-y-4" data-testid="ads-manager">
      {/* The head: what, which period, and the two ways out. */}
      <PageIntro
        testid="ads-manager-intro"
        title={ar ? 'إدارة الإعلانات' : 'Manage ads'}
        badges={<ProvenanceBadge provenance={summary.data?.provenance} />}
        actions={<>
          <DateRangePicker projectId={projectId} testId="ads-manager-period" />
        </>}
      />

      {/* The period's figures as tabs over one chart. */}
      <section className="overflow-hidden rounded-2xl border border-border bg-surface" data-testid="ads-manager-kpis">
        <div role="tablist" className="grid grid-cols-2 border-b border-border sm:grid-cols-3 lg:grid-cols-5">
          {shownSlots.map((k, i) => (
            <div key={i} role="tab" aria-selected={metric === k} tabIndex={0} data-testid={`ads-manager-kpi-${i}`} data-metric={k}
              onClick={() => setMetric(k)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMetric(k) } }}
              className={`min-w-0 cursor-pointer border-b-2 px-4 py-3 text-start transition-colors ${shownMetric === k ? 'border-text-primary bg-surface' : 'border-transparent bg-surface-secondary/60 hover:bg-surface-secondary'}`}>
              {/* CAMPAIGNS-FILTERS-PILLS-001 — the tab's figure is picked from the page's one menu, never a list. */}
              <HoverMenu
                testid={`ads-manager-kpi-pick-${i}`}
                summaryTestid={`ads-manager-kpi-pick-${i}-open`}
                label={ar ? 'اختر المؤشر' : 'Choose the figure'}
                summaryClassName="max-w-full text-xs text-text-secondary hover:text-text-primary"
                summary={<span className="truncate underline decoration-dotted underline-offset-4">{label(k)}</span>}
              >
                {(close) => (
                  <div className="grid grid-cols-2 gap-0.5">
                    {offeredMetrics.map((m) => (
                      <MenuChoice key={m.key} on={m.key === k} testid={`ads-manager-kpi-pick-${i}-${m.key}`} onClick={() => { setSlot(i, m.key); close() }}>
                        <span className="truncate">{ar ? m.ar : m.en}</span>
                      </MenuChoice>
                    ))}
                  </div>
                )}
              </HoverMenu>
              <span className="block text-lg font-bold text-text-primary">{summary.isPending ? <Skeleton className="h-6 w-20" /> : <Num>{valueOf(summary.data?.current, k)}</Num>}</span>
            </div>
          ))}
        </div>
        {chartOpen && (
          <div className="p-4">
            <div role="group" aria-label={ar ? 'المقارنة' : 'Comparison'} data-testid="ads-manager-chart-compare" className="mb-3 flex flex-wrap items-center gap-2">
              <span data-testid="ads-manager-chart-main" className="inline-flex items-center gap-1.5 rounded-full border border-brand-500 bg-brand-500/10 px-2.5 py-1 text-[11px] font-semibold text-text-primary">
                <span className="h-2 w-2 rounded-full" style={{ background: MAIN_COLOR }} />
                {label(shownMetric)}
              </span>
              <CompareMenu
                ar={ar}
                color={COMPARE_COLOR}
                value={comparing}
                onPick={(key) => setCompareTo(key as MetricKey | null)}
                options={offeredMetrics.filter((m) => m.key !== shownMetric).map((m) => ({ key: m.key, label: ar ? m.ar : m.en }))}
              />
            </div>
            {series.isPending ? <Skeleton className="h-56" /> : <MetricLineChart data={chartData} series={chartSeries} height={240} currency={currency ?? ''} />}
          </div>
        )}
        <button type="button" onClick={() => setChartOpen((o) => !o)} aria-expanded={chartOpen} aria-label={chartOpen ? (ar ? 'طي الرسم' : 'Collapse chart') : (ar ? 'فتح الرسم' : 'Expand chart')}
          className="flex w-full justify-center border-t border-border py-1 text-text-muted hover:bg-surface-secondary" data-testid="ads-manager-chart-toggle">
          {chartOpen ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
        </button>
      </section>

      {/* Delivery, the metric set, platform and one search — one row. */}
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={ar ? 'التسليم' : 'Delivery'} className="flex rounded-xl bg-surface-secondary p-1">
          {([['all', ar ? 'الكل' : 'All'], ['serving', ar ? 'قيد التسليم' : 'Delivering'], ['off', ar ? 'متوقفة' : 'Not delivering']] as const).map(([k, t]) => (
            <button key={k} type="button" aria-pressed={delivery === k} onClick={() => setDelivery(k)} data-testid={`ads-manager-delivery-${k}`}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${delivery === k ? 'bg-surface text-text-primary shadow-[var(--shadow-small)]' : 'text-text-secondary hover:text-text-primary'}`}>{t}</button>
          ))}
        </div>
        {/* CAMPAIGNS-OBJECTIVE-ALL-001 — «المؤشرات» offers every objective's set, picked from the page's one menu. */}
        <HoverMenu
          testid="ads-manager-preset"
          summaryTestid="ads-manager-preset-open"
          label={ar ? 'المؤشرات' : 'Metrics'}
          summaryClassName="h-10 rounded-xl border border-border bg-surface px-3 text-sm font-semibold text-text-secondary hover:text-text-primary"
          summary={<>
            <Columns3 size={16} className="shrink-0" aria-hidden />
            <span>{ar ? 'المؤشرات' : 'Metrics'}</span>
            <span className="font-bold text-text-primary">{ar ? PRESETS[activePreset].ar : PRESETS[activePreset].en}</span>
          </>}
        >
          {(close) => (
            <div className="grid grid-cols-2 gap-0.5">
              {PRESET_ORDER.map((k) => (
                <MenuChoice key={k} on={k === activePreset} testid={`ads-manager-preset-${k}`} onClick={() => { choosePreset(k); close() }}>
                  <span className="truncate">{ar ? PRESETS[k].ar : PRESETS[k].en}</span>
                </MenuChoice>
              ))}
            </div>
          )}
        </HoverMenu>
        {platforms.length > 1 && (
          <div role="group" aria-label={ar ? 'المنصة' : 'Platform'} className="flex items-center gap-1" data-testid="ads-manager-platforms">
            <button type="button" aria-pressed={platform === 'all'} onClick={() => setPlatform('all')} className={`h-9 rounded-lg px-2.5 text-xs font-semibold ${platform === 'all' ? 'bg-text-primary text-surface' : 'border border-border text-text-secondary'}`}>{ar ? 'كل المنصات' : 'All platforms'}</button>
            {platforms.map((p) => (
              <button key={p} type="button" aria-pressed={platform === p} title={providerLabel(p, lang)} aria-label={providerLabel(p, lang)} onClick={() => setPlatform(platform === p ? 'all' : p)}
                className={`flex size-9 items-center justify-center rounded-lg border ${platform === p ? 'border-text-primary bg-surface-secondary' : 'border-border opacity-80 hover:opacity-100'}`}>
                <ProviderMark provider={p} size={18} bare />
              </button>
            ))}
          </div>
        )}
        <label className="flex h-10 min-w-48 flex-1 items-center gap-2 rounded-xl border border-border bg-surface px-3">
          <Search size={16} className="shrink-0 text-text-muted" aria-hidden />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={ar ? 'ابحث بالاسم' : 'Search by name'} aria-label={ar ? 'بحث' : 'Search'} data-testid="ads-manager-search" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </label>
      </div>

      {/* The levels and the table. */}
      <section className="overflow-hidden rounded-2xl border border-border bg-surface">
        <div className="flex flex-wrap items-center gap-1 border-b border-border px-2">
          {LEVELS.map(({ key, ar: tAr, en, Icon }) => (
            <button key={key} type="button" role="tab" aria-selected={level === key} onClick={() => setLevel(key)} data-testid={`ads-manager-level-${key}`}
              className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-3 text-sm font-bold ${level === key ? 'border-text-primary text-text-primary' : 'border-transparent text-text-secondary hover:text-text-primary'}`}>
              <Icon size={15} aria-hidden /> {ar ? tAr : en}
              <span className="rounded-full bg-surface-secondary px-1.5 text-xs font-semibold text-text-muted"><Num>{counts[key]}</Num></span>
            </button>
          ))}
          {canCreate && (
            <div className="my-2 ms-auto"><NewCampaignMenu ar={ar} testid="ads-manager-new" onNew={() => navigate(portal('/launch'))} onExisting={() => navigate(portal('/launch?from=existing'))} /></div>
          )}
        </div>

        {outcome && (
          <p className="flex items-center justify-between gap-2 border-b border-border bg-surface-secondary/60 px-4 py-2 text-sm" data-testid="ads-manager-outcome">
            {outcome}<button type="button" className="text-xs text-text-muted hover:underline" onClick={() => setOutcome(null)}>{ar ? 'إخفاء' : 'Dismiss'}</button>
          </p>
        )}

        {level === 'campaigns' && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2" data-testid="ads-manager-selection">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-text-secondary">
              <input type="checkbox" className="size-4 accent-brand-600" data-testid="ads-manager-select-all"
                checked={rows.length > 0 && rows.every((r) => r.campaignId && selected.includes(r.campaignId))}
                onChange={(e) => setSelected(e.target.checked ? rows.flatMap((r) => (r.campaignId ? [r.campaignId] : [])) : [])} />
              {selected.length > 0 ? (ar ? `محدد: ${selected.length}` : `Selected: ${selected.length}`) : (ar ? 'تحديد كل النتائج' : 'Select all results')}
            </label>
            {selected.length >= 2 && (
              <Button size="sm" variant="secondary" onClick={() => setCompareOpen(true)} data-testid="ads-manager-compare-open"><GitCompare size={14} aria-hidden /> {ar ? 'قارن المحدد' : 'Compare selected'}</Button>
            )}
            <div className="min-w-0 flex-1">
              <BulkCampaignActions projectId={projectId} ar={ar} onClear={() => setSelected([])}
                selected={rowsByLevel.campaigns.filter((r) => r.campaignId && selected.includes(r.campaignId)).map((r) => ({ id: r.campaignId!, name: r.name }))} />
            </div>
          </div>
        )}

        {parent && level !== 'accounts' && level !== 'campaigns' && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
          {(
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-500/10 px-3 py-1 text-xs font-semibold text-brand-600" data-testid="ads-manager-parent">
              {parent.kind === 'campaign' ? (ar ? 'الحملة: ' : 'Campaign: ') : (ar ? 'المجموعة: ' : 'Ad set: ')}{parent.name}
              <button type="button" onClick={() => setParent(null)} aria-label={ar ? 'إلغاء التصفية' : 'Clear'} className="ms-1 font-bold hover:underline">×</button>
            </span>
          )}
        </div>
        )}

        {!pending && (level === 'ad_sets' || level === 'ads') && (
          <AdsManagerSpotlight rows={rows} covers={level === 'ads' ? adCovers : null} currency={currency} ar={ar}
            testId={`ads-manager-spotlight-${level}`}
            onOpen={(id) => { const r = rows.find((x) => x.id === id); if (r) setDetails({ row: r, level }) }} />
        )}
        <div className="p-2">
          {pending ? <Skeleton className="h-24" /> : rows.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-text-muted" data-testid="ads-manager-empty">{ar ? 'لا شيء في هذه الفترة يطابق الاختيار.' : 'Nothing in this period matches.'}</p>
          ) : (
            <MetricTable
              key={`${projectId}:${level}:${range.from}:${range.to}:${platform}:${delivery}:${parent?.id ?? ''}:${search}:${preset}`}
              pageSize={12}
              testId={`ads-manager-table-${level}`}
              // ENTITY-TABLE-FITS-001 — an account's name is short and its row carries three visual columns more; 240px read 80px
              // past the card at 1084px (Production 2026-12-09, ReSano), so the accounts level gives the name 150px.
              nameMinWidth={isAccounts ? 150 : 240}
              head={[
                ar ? 'الاسم' : 'Name',
                ...(level === 'campaigns' ? [ar ? 'الحالة' : 'Status'] : []),
                ar ? 'التسليم' : 'Delivery',
                ...(isAccounts ? [ar ? 'الإنفاق اليومي' : 'Daily spend', ar ? 'الحملات' : 'Campaigns', ar ? 'أعلى المحتوى' : 'Top content'] : []),
                ...(showResult ? [ar ? 'النتائج' : 'Result', ar ? 'تكلفة النتيجة' : 'Cost per result'] : []),
                ...columns.map((c) => (ar ? c.ar : c.en)),
              ]}
              values={rows.map((r) => {
                const result = showResult ? campaignResult(r.objective, r.totals) : null
                const spend = Number(r.totals.spend) || 0
                return [
                  r.name, ...(level === 'campaigns' ? [r.running ? 1 : 0] : []), r.delivery,
                  ...(isAccounts ? [null, pulseById.get(r.id)?.active_campaigns ?? null, null] : []),
                  ...(result ? [result.value, result.value ? spend / result.value : null] : []),
                  ...columns.map((c) => c.get(r.totals)),
                ]
              })}
              rows={rows.map((r) => {
                const result = showResult ? campaignResult(r.objective, r.totals) : null
                const d = DELIVERY_TEXT[r.delivery]
                return [
                  <span key="n" className="flex w-full items-center gap-2.5">
                  {level === 'campaigns' && r.campaignId && (
                    <input type="checkbox" checked={selected.includes(r.campaignId)} data-testid="ads-manager-select"
                      aria-label={ar ? `تحديد ${r.name}` : `Select ${r.name}`}
                      onChange={() => setSelected((cur) => (cur.includes(r.campaignId!) ? cur.filter((x) => x !== r.campaignId) : [...cur, r.campaignId!]))}
                      className="size-4 shrink-0 cursor-pointer accent-brand-600" />
                  )}
                  {/* ENTITY-NAME-WIDTH-001 — the spend-limit chip sits under the name, never beside it: beside it the name had 31px and read «2No / v…». */}
                  <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                  <button type="button" onClick={() => setDetails({ row: r, level })} className="flex w-full min-w-0 items-center gap-2.5 text-start" data-testid="ads-manager-row">
                    {level === 'ads' && <AdThumb creative={r.externalId ? adCovers.get(r.externalId) : undefined} placeholder />}
                    {r.provider && <ProviderMark provider={r.provider} size={20} className="shrink-0" />}
                    <span className="min-w-0">
                      <span title={r.name} className="line-clamp-2 break-words font-semibold leading-snug text-text-primary hover:underline"><bdi>{r.name}</bdi></span>
                      {r.sub && <span className="block truncate text-xs text-text-muted">{r.sub}</span>}
                    </span>
                  </button>
                  {level === 'campaigns' && r.campaignId && spendLimits.data && (
                    <span className="ms-7.5" data-testid="ads-manager-row-limit">
                      <SpendLimitChip campaign={{ campaign_id: r.campaignId }} limits={spendLimits.data.limits}
                        enforcementNote={ar ? spendLimits.data.enforcement_note_ar : spendLimits.data.enforcement_note_en} locale={ar ? 'ar' : 'en'} />
                    </span>
                  )}
                  </span>
                  </span>,
                  ...(level === 'campaigns' ? [
                    <button key="s" type="button" role="switch" aria-checked={r.running} disabled={!canPause || r.campaignId === null}
                      title={canPause ? undefined : (ar ? 'يحتاج صلاحية إيقاف الحملات' : 'Needs the pause permission')}
                      aria-label={r.running ? (ar ? `إيقاف ${r.name}` : `Pause ${r.name}`) : (ar ? `تشغيل ${r.name}` : `Resume ${r.name}`)}
                      onClick={() => setToggling(r)} data-testid="ads-manager-switch"
                      className={`relative inline-block h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${r.running ? 'bg-success' : 'bg-border-strong'}`}>
                      <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${r.running ? 'end-0.5' : 'start-0.5'}`} />
                    </button>,
                  ] : []),
                  <span key="d" className="inline-flex items-center gap-1.5 whitespace-nowrap text-text-primary"><span className={`size-2 rounded-full ${d.dot}`} aria-hidden />{ar ? d.ar : d.en}</span>,
                  ...(isAccounts ? [
                    <AccountSpark key="sp" points={(pulseById.get(r.id)?.daily ?? []).map((x) => x.spend)} />,
                    <AccountCampaigns key="ca" pulse={pulseById.get(r.id)} ar={ar} onOpen={() => openPlatform(r.provider)} />,
                    <AccountCovers key="co" covers={r.externalId ? covers.byAccount.get(r.externalId) ?? [] : []} pending={covers.pending} ar={ar} />,
                  ] : []),
                  ...(result ? [
                    <span key="r" className="flex flex-col"><span>{result.value === null ? '—' : num(result.value)}</span><span className="text-xs text-text-muted">{resultLabel(result, ar)}</span></span>,
                    resultCostText(result, r.totals, currency),
                  ] : []),
                  ...columns.map((c) => cell(c, r.totals)),
                ]
              })}
              footer={[
                <span key="t" className="font-semibold" data-testid="ads-manager-totals">{ar ? `الإجمالي · ${rows.length}` : `Total · ${rows.length}`}</span>,
                ...(level === 'campaigns' ? ['—'] : []),
                '—',
                ...(isAccounts ? ['—', '—', '—'] : []),
                ...(showResult ? ['—', '—'] : []),
                ...columns.map((c) => (c.key === 'ctr' ? (totals.__impressions ? percent((totals.__clicks ?? 0) / totals.__impressions, 2) : '—') : c.additive && totals[c.key] !== undefined ? fmtKind(c.kind, totals[c.key]) : '—')),
              ]}
            />
          )}
        </div>
      </section>

      {compareOpen && <CompareDialog projectId={projectId} selected={selected} setSelected={setSelected} range={range} ar={ar} onClose={() => setCompareOpen(false)} />}

      {details && (
        <EntityDetails
          details={details} ar={ar} projectId={projectId} columns={PRESETS[activePreset].columns}
          fmt={(c, t) => cell(c, t)} range={range} currency={currency}
          adCover={details.level === 'ads' && details.row.externalId ? adCovers.get(details.row.externalId) : undefined}
          accountCovers={{ covers: details.level === 'accounts' && details.row.externalId ? covers.byAccount.get(details.row.externalId) ?? [] : [], pending: details.level === 'accounts' && covers.pending }}
          onClose={() => setDetails(null)}
          onDrill={(kind, target) => {
            const r = details.row
            setDetails(null)
            if (kind === 'campaigns') { setPlatform(r.provider ?? 'all'); setParent(null); setLevel('campaigns'); return }
            setParent(details.level === 'campaigns' ? { kind: 'campaign', id: r.unifiedId ?? r.id, name: r.name } : { kind: 'ad_set', id: r.adSetId ?? r.id, name: r.name })
            setLevel(target)
          }}
        />
      )}

      {toggling && (
        <Modal open onClose={() => { if (!busy) setToggling(null) }} size="md"
          title={toggling.running ? (ar ? 'إيقاف الحملة على المنصة' : 'Pause the campaign on the platform') : (ar ? 'تشغيل الحملة على المنصة' : 'Resume the campaign on the platform')}
          footer={<><Button variant="secondary" disabled={busy} onClick={() => setToggling(null)}>{ar ? 'إلغاء' : 'Cancel'}</Button><Button loading={busy} onClick={() => void confirmToggle()} data-testid="ads-manager-switch-confirm">{toggling.running ? (ar ? 'نعم، أوقف' : 'Yes, pause') : (ar ? 'نعم، شغّل' : 'Yes, resume')}</Button></>}>
          <div className="space-y-2 text-sm" data-testid="ads-manager-switch-dialog">
            <p className="flex items-center gap-2 font-semibold text-text-primary">{toggling.provider && <ProviderMark provider={toggling.provider} size={16} />}{toggling.name}</p>
            <p className="text-text-secondary">{ar ? 'يُرسل الطلب إلى المنصة، ولا يتغير شيء هنا قبل تأكيدها.' : 'The request goes to the platform; nothing changes here before it confirms.'}</p>
            {!toggling.running && <p className="font-semibold text-warning">{ar ? 'تشغيل الحملة يبدأ الإنفاق عليها.' : 'Resuming the campaign starts its spend.'}</p>}
          </div>
        </Modal>
      )}
    </div>
  )
}

/**
 * ADS-MANAGER-002 — a row opens its own part: the figures of the chosen metric set, the way down to what is beneath it, and,
 * for a campaign, an ad set or an ad, the provider control panel that edits and manages it (the same panel the campaign
 * page uses — nothing is written from here directly).
 *
 * ENTITY-POPUP-CARDS-001 (Owner 2026-12-09: «طوّر هذا البوب اب البدائي إلى بطاقات احترافية ومتوازية … وجانب إبداعي»): one
 * identity card — what it is made of (the ad's own cover; a campaign's or an ad set's leading covers; an account's), where
 * it runs and its lead figure, large — then the other figures as even cards on full rows, each with its small coloured mark,
 * and the ways down as cards of one width. The lead figure is not repeated below it (the result read «الطلبات» twice).
 */
/** The set's columns that ARE the result, or what it cost — drawn once, beside each other, at the top. */
const RESULT_ALIASES: Record<string, string[]> = { purchases: ['purchases', 'conversions'], conversions: ['purchases', 'conversions'] }
const COST_OF_RESULT: Record<string, string> = {
  purchases: 'cpa', conversions: 'cpa', leads: 'cpl', form_leads: 'cpl', installs: 'cpi', landing_page_views: 'cost_per_lpv',
  clicks: 'cpc', video_views: 'cost_per_view', engagements: 'cpe', impressions: 'cpm', reach: 'cpm',
}

const KIND_MARK: Record<ColumnKind, string> = {
  money: 'var(--brand-600)', count: 'var(--teal)', percent: 'var(--purple)', ratio: 'var(--info)',
}

/** Literal classes for Tailwind: a card spans its share of a 12-column row (see `evenRows`). */
const SPAN_SM: Record<number, string> = { 1: 'sm:col-span-12', 2: 'sm:col-span-6', 3: 'sm:col-span-4', 4: 'sm:col-span-3' }

function CoverFan({ covers, pending, big, ar }: { covers: CreativeCard[]; pending: boolean; big: boolean; ar: boolean }) {
  if (pending) return <Skeleton className={big ? 'h-40 w-[90px] rounded-xl' : 'h-24 w-28 rounded-xl'} />
  if (covers.length === 0) return null
  if (big) return <AdThumb creative={covers[0]} size="xl" />
  const shown = covers.slice(0, 4)
  return (
    <span className="flex shrink-0 items-center" data-testid="ads-manager-details-covers" title={ar ? 'أعلى المحتوى إنفاقًا' : 'Top content by spend'}>
      {shown.map((c, i) => (
        <span key={c.id} className={`rounded-md ring-2 ring-surface ${i > 0 ? '-ms-5' : ''}`} style={{ zIndex: shown.length - i }}>
          <AdThumb creative={c} size="lg" />
        </span>
      ))}
    </span>
  )
}

function Marked({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="size-2 shrink-0 rounded-[3px]" style={{ backgroundColor: color }} aria-hidden />
      <span className="truncate">{children}</span>
    </span>
  )
}

function EntityDetails({
  details, ar, projectId, columns, fmt, range, currency, adCover, accountCovers, onClose, onDrill,
}: {
  details: { row: Row; level: Level }
  ar: boolean
  projectId: string | null
  columns: ColumnDef[]
  fmt: (c: ColumnDef, t: Record<string, unknown>) => string
  range: { from: string; to: string }
  currency: string | null
  adCover: CreativeCard | undefined
  accountCovers: { covers: CreativeCard[]; pending: boolean }
  onClose: () => void
  onDrill: (kind: 'campaigns' | 'down', target: Level) => void
}) {
  const portal = usePortalPath()
  const locale = ar ? 'ar' : 'en'
  const { row, level } = details
  const canWrite = useCanWriteCampaigns(projectId)
  const manageable = canWrite && level !== 'accounts' && row.unifiedId !== null && projectId !== null
  // ENTITY-POPUP-FITS-001 — the platform control is its own step, opened from its card: the figures fit the popup without
  // scrolling, and the write options (read live per entity) are asked for only when someone means to change something.
  const [view, setView] = useState<'figures' | 'manage'>('figures')
  const campaign = useQuery({
    queryKey: ['ads-manager', 'campaign', projectId, row.unifiedId],
    queryFn: () => getCampaign(projectId!, row.unifiedId!),
    enabled: manageable && view === 'manage',
  })
  // ENTITY-COVERS-ADSET-001 — an ad set is asked for by its own id in CampaignsHub (what its ads and creatives name), not the platform's.
  const by = level === 'campaigns' && row.unifiedId ? { campaign_ids: [row.unifiedId] }
    : level === 'ad_sets' && row.adSetId ? { ad_set_ids: [row.adSetId] } : null
  const entityCovers = useEntityCovers(projectId, range, by)
  const covers = level === 'ads' ? (adCover ? [adCover] : []) : level === 'accounts' ? accountCovers.covers : entityCovers.covers
  const coversPending = level === 'accounts' ? accountCovers.pending : level === 'ads' ? false : entityCovers.pending

  // A campaign's cards carry its own curve over the period and its movement against the period before (the report's cards).
  const trend = useCampaignTrend(projectId, range, level === 'campaigns' ? row.unifiedId : null)
  const days = (trend.series ?? []) as unknown as Array<Record<string, unknown>>
  const prev = trend.previous as unknown as Record<string, unknown> | null
  const hasCurve = days.length >= 2
  const sparkOf = (get: (t: Record<string, unknown>) => number | null, color: string) =>
    hasCurve ? <KpiSparkline points={days.map((p) => get(p) ?? 0)} color={color} /> : undefined
  const deltaOf = (key: string, get: (t: Record<string, unknown>) => number | null) =>
    prev ? { metric: key, current: get(row.totals), previous: get(prev) } : undefined

  const d = DELIVERY_TEXT[row.delivery]
  const result = level !== 'accounts' ? campaignResult(row.objective, row.totals) : null
  const hasResult = result !== null && result.key !== null
  const lead = hasResult
    ? { label: resultLabel(result!, ar), value: result!.value === null ? '—' : num(result!.value), sub: resultCostText(result!, row.totals, currency), subLabel: costLabelOf(result!, ar) }
    : columns[0] ? { label: ar ? columns[0].ar : columns[0].en, value: fmt(columns[0], row.totals), sub: null, subLabel: null } : null
  const leadKey = hasResult ? null : columns[0]?.key
  // Beside the lead figure: what each result cost, or — where there is no result — the set's next figure.
  const costShown = Boolean(lead?.sub && lead.sub !== '—' && lead.subLabel)
  const resultKeys = hasResult ? (RESULT_ALIASES[result!.key!] ?? [result!.key!]) : []
  const costKey = hasResult && costShown ? COST_OF_RESULT[result!.key!] : undefined
  const rest = columns.filter((c) => {
    if (c.key === leadKey) return false
    if (!hasResult) return true
    const label = ar ? c.ar : c.en
    return !resultKeys.includes(c.key) && c.key !== costKey && label !== lead!.label && label !== lead!.subLabel
  })
  const second: { label: string; value: string; kind: ColumnKind } | null = costShown
    ? { label: lead!.subLabel!, value: lead!.sub!, kind: 'money' }
    : rest[0] ? { label: ar ? rest[0].ar : rest[0].en, value: fmt(rest[0], row.totals), kind: rest[0].kind } : null
  const tiles = costShown ? rest : rest.slice(1)
  const spans = evenRows(tiles.length)
  const resultOf = (t: Record<string, unknown>) => (hasResult ? campaignResult(row.objective, t).value : null)
  const costOf = (t: Record<string, unknown>) => {
    const v = resultOf(t)
    const spend = Number(t.spend)
    return v && v > 0 && Number.isFinite(spend) ? (spend / v) * result!.per : null
  }
  const leadGet = hasResult ? resultOf : columns[0] ? columns[0].get : () => null
  const leadKeyName = hasResult ? result!.key! : columns[0]?.key ?? 'spend'
  const secondCol = costShown ? null : rest[0] ?? null
  const LEVEL_NAME: Record<Level, { ar: string; en: string }> = {
    accounts: { ar: 'حساب إعلاني', en: 'Ad account' }, campaigns: { ar: 'حملة', en: 'Campaign' },
    ad_sets: { ar: 'مجموعة', en: 'Ad set' }, ads: { ar: 'إعلان', en: 'Ad' },
  }
  const Forward = ar ? ChevronLeft : ChevronRight
  const ways: Array<{ key: string; icon: typeof Layers; label: string; testid: string; go: () => void; to?: string }> = [
    ...(level === 'accounts' ? [
      { key: 'campaigns', icon: Megaphone, label: ar ? 'حملات هذه المنصة' : 'This platform\'s campaigns', testid: 'ads-manager-drill-campaigns', go: () => onDrill('campaigns', 'campaigns') },
      { key: 'connection', icon: Link2, label: ar ? 'إدارة الربط' : 'Manage the connection', testid: 'ads-manager-manage-connection', go: () => undefined, to: portal('/integrations') },
    ] : []),
    ...(level === 'campaigns' ? [{ key: 'ad_sets', icon: Layers, label: ar ? 'مجموعاتها' : 'Its ad sets', testid: 'ads-manager-drill-ad_sets', go: () => onDrill('down', 'ad_sets') }] : []),
    ...(level === 'campaigns' || level === 'ad_sets' ? [{ key: 'ads', icon: ImageIcon, label: ar ? 'إعلاناتها' : 'Its ads', testid: 'ads-manager-drill-ads', go: () => onDrill('down', 'ads') }] : []),
    ...(row.unifiedId && projectId ? [{ key: 'page', icon: ExternalLink, label: ar ? 'صفحة الحملة' : 'Campaign page', testid: 'ads-manager-open-campaign', go: () => undefined, to: portal(`/campaigns/${projectId}/${row.unifiedId}`) }] : []),
    ...(manageable ? [{ key: 'manage', icon: SlidersHorizontal, label: ar ? 'التحكم في المنصة' : 'Platform control', testid: 'ads-manager-open-manage', go: () => setView('manage') }] : []),
  ]
  const WAYS_COLS: Record<number, string> = { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4' }
  const wayCls = 'group flex min-w-0 items-center gap-3 rounded-2xl border border-border bg-surface p-3 text-start transition-colors hover:border-brand-500/50 hover:bg-surface-secondary'

  return (
    <Modal open onClose={onClose} size="xl" title={row.name}>
      {view === 'manage' && manageable ? (
        <section className="space-y-3" data-testid="ads-manager-manage">
          <button type="button" onClick={() => setView('figures')} data-testid="ads-manager-manage-back"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-bold text-text-primary hover:bg-surface-secondary">
            {ar ? <ChevronRight size={14} aria-hidden /> : <ChevronLeft size={14} aria-hidden />}{ar ? 'الأرقام' : 'Figures'}
          </button>
          {campaign.isPending ? <Skeleton className="h-24" /> : campaign.data ? (
            <CampaignControlPanel campaign={campaign.data} projectId={projectId!} focusExternalId={level === 'campaigns' ? undefined : row.externalId ?? undefined} />
          ) : (
            <p className="text-xs text-text-muted">{ar ? 'تعذّر تحميل خيارات الإدارة لهذه الحملة.' : 'Could not load the management options for this campaign.'}</p>
          )}
        </section>
      ) : (
      <div className="space-y-3" data-testid="ads-manager-details">
        <section data-testid="ads-manager-details-hero" className="flex flex-col gap-3 rounded-2xl border border-border bg-surface-secondary/50 p-3 sm:flex-row sm:items-stretch sm:gap-4 sm:p-4">
          <CoverFan covers={covers} pending={coversPending} big={level === 'ads'} ar={ar} />
          <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
              {row.provider && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-text-primary">
                  <ProviderMark provider={row.provider} size={14} bare />{providerLabel(row.provider, locale)}
                </span>
              )}
              <span className="rounded-full border border-border bg-surface px-2.5 py-1 text-text-secondary">{ar ? LEVEL_NAME[level].ar : LEVEL_NAME[level].en}</span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-text-primary"><span className={`size-2 rounded-full ${d.dot}`} aria-hidden />{ar ? d.ar : d.en}</span>
              {row.sub && <span className="rounded-full border border-border bg-surface px-2.5 py-1 text-text-secondary"><bdi>{row.sub}</bdi></span>}
            </div>
            {lead && (
              <div data-testid="ads-manager-details-lead"><StatGrid columns="grid-cols-2" sparks={hasCurve}>
                <StatCard lead label={<Marked color={hasResult ? KIND_MARK.count : KIND_MARK[columns[0]?.kind ?? 'money']}>{lead.label}</Marked>} value={<Num>{lead.value}</Num>} testid="ads-manager-details-lead-figure"
                  delta={deltaOf(leadKeyName, leadGet)} spark={sparkOf(leadGet, hasResult ? KIND_MARK.count : KIND_MARK[columns[0]?.kind ?? 'money'])} />
                {second && (
                  <StatCard lead label={<Marked color={KIND_MARK[second.kind]}>{second.label}</Marked>} value={<Num>{second.value}</Num>} testid="ads-manager-details-lead-second"
                    delta={costShown ? deltaOf(COST_OF_RESULT[result!.key!] ?? 'cpa', costOf) : secondCol ? deltaOf(secondCol.key, secondCol.get) : undefined}
                    spark={costShown ? sparkOf(costOf, KIND_MARK.money) : secondCol ? sparkOf(secondCol.get, KIND_MARK[secondCol.kind]) : undefined} />
                )}
              </StatGrid></div>
            )}
          </div>
        </section>

        {tiles.length > 0 && (
          <div data-testid="ads-manager-details-figures"><StatGrid columns="grid-cols-12" sparks={hasCurve}>
            {tiles.map((c, i) => {
              const inRow = spans[i] ?? 1
              const phoneLast = tiles.length % 2 === 1 && i === tiles.length - 1
              return (
                <div key={c.key} className={`${phoneLast ? 'col-span-12' : 'col-span-6'} ${SPAN_SM[inRow]} min-w-0`}>
                  <StatCard label={<Marked color={KIND_MARK[c.kind]}>{ar ? c.ar : c.en}</Marked>} value={<Num>{fmt(c, row.totals)}</Num>} testid={`ads-manager-details-figure-${c.key}`}
                    delta={deltaOf(c.key, c.get)} spark={sparkOf(c.get, KIND_MARK[c.kind])} />
                </div>
              )
            })}
          </StatGrid></div>
        )}

        {ways.length > 0 && (
          <nav className={`grid grid-cols-1 gap-2.5 ${WAYS_COLS[Math.min(ways.length, 4)]}`} data-testid="ads-manager-details-ways">
            {ways.map((w) => {
              const inner = (
                <>
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-brand-600"><w.icon size={17} aria-hidden /></span>
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-text-primary">{w.label}</span>
                  <Forward size={16} className="shrink-0 text-text-muted transition-transform group-hover:-translate-x-0.5 rtl:group-hover:translate-x-0.5" aria-hidden />
                </>
              )
              return w.to
                ? <Link key={w.key} to={w.to} className={wayCls} data-testid={w.testid}>{inner}</Link>
                : <button key={w.key} type="button" onClick={w.go} className={wayCls} data-testid={w.testid}>{inner}</button>
            })}
          </nav>
        )}

      </div>
      )}
    </Modal>
  )
}

/** ADS-MANAGER-007 — the comparison the advanced view had, opened over the campaigns the reader ticked. */
function CompareDialog({ projectId, selected, setSelected, range, ar, onClose }: {
  projectId: string
  selected: string[]
  setSelected: (fn: (cur: string[]) => string[]) => void
  range: { from: string; to: string }
  ar: boolean
  onClose: () => void
}) {
  const list = useQuery({
    queryKey: ['ads-manager', 'compare-list', projectId],
    queryFn: () => listCampaigns(projectId, { per_page: 100 }),
    staleTime: 60_000,
  })
  return (
    <Modal open onClose={onClose} size="xl" title={ar ? 'مقارنة الحملات' : 'Compare campaigns'}>
      <div data-testid="ads-manager-compare-dialog">
        {list.isPending ? <Skeleton className="h-40" /> : (
          <CampaignComparison
            projectId={projectId}
            campaigns={list.data?.campaigns ?? []}
            selected={selected}
            onToggle={(id) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))}
            onClear={() => setSelected(() => [])}
            range={range}
            locale={ar ? 'ar' : 'en'}
          />
        )}
      </div>
    </Modal>
  )
}
