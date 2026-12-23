import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { BadgePercent, Calculator, Megaphone, ShoppingCart, Upload } from 'lucide-react'
import { PublicPageShell } from '@/features/marketing/PublicPageShell'
import { useUi } from '@/stores/ui'
import { withMark } from '@/lib/money/mark'
import { ratio } from '@/features/analytics/format'
import { BudgetPlanner } from './BudgetPlanner'
import { OBJECTIVES, type Objective } from './engine'
import { QUICK_TOOLS, quickTool, type QuickTool, type ToolCategory } from './quickTools'
import { Num } from '@/components/ui/Num'

/**
 * TOOLS-PUBLIC-001 — the public tools on the marketing site (`/tools`, `/tools/budget-planner`, `/tools/{slug}`).
 *
 * Hidden until the Owner opens them: while `VITE_TOOLS_PUBLIC` is not `true` every page carries `noindex, nofollow`, the
 * edge adds the same header (infrastructure/nginx/frontend.conf), and nothing on the site links here. Turning the flag on
 * lets search engines in; the «الأدوات» entry in the site's menu follows the same flag. Everything is computed in the
 * browser: no request, no stored plan, nothing a visitor types leaves the page.
 */
export const TOOLS_PUBLIC = import.meta.env.VITE_TOOLS_PUBLIC === 'true'

const SIGNUP = '/register?utm_source=tools&utm_medium=budget_planner&utm_campaign=free_tools'

function useRobots() {
  useEffect(() => {
    if (TOOLS_PUBLIC) return
    const tag = document.createElement('meta')
    tag.name = 'robots'
    tag.content = 'noindex, nofollow'
    document.head.appendChild(tag)
    return () => { tag.remove() }
  }, [])
}

function Cta({ ar }: { ar: boolean }) {
  return (
    <Link to={SIGNUP} data-testid="tools-cta"
      className="inline-flex items-center gap-2 rounded-[10px] bg-brand-600 px-4 py-2 text-sm font-semibold text-white">
      {ar ? 'ابدأ مع كمبينز هب' : 'Start with CampaignsHub'}
    </Link>
  )
}

export function ToolsIndexPage() {
  useRobots()
  const ar = useUi((s) => s.locale) === 'ar'
  const [cat, setCat] = useState<ToolCategory>('marketing')
  const tools = QUICK_TOOLS.filter((t) => t.category === cat)
  return (
    <PublicPageShell title={ar ? 'الأدوات' : 'Tools'}>
      <div className="mx-auto max-w-5xl space-y-5 px-4 py-8" data-testid="tools-index">
        <h1 className="text-2xl font-extrabold">{ar ? 'الأدوات' : 'Tools'}</h1>
        <Link to="/tools/budget-planner" data-testid="tools-planner-card"
          className="flex items-center gap-4 rounded-2xl border-2 border-brand-600 bg-surface p-5">
          <Calculator className="h-10 w-10 shrink-0 text-brand-600" aria-hidden />
          <div className="min-w-0">
            <div className="text-lg font-bold">{ar ? 'حاسبة الميزانية' : 'Budget planner'}</div>
            <div className="text-sm text-text-secondary">{ar ? 'وعي · زيارات · عملاء محتملون · مبيعات · تحميل · متابعين' : 'Awareness · traffic · leads · sales · installs · followers'}</div>
          </div>
        </Link>
        <div role="radiogroup" className="flex w-fit gap-1 rounded-[13px] border border-border bg-surface-secondary p-1">
          {([['marketing', Megaphone, 'التسويق والإعلانات', 'Marketing & ads'], ['ecommerce', ShoppingCart, 'التجارة الإلكترونية', 'E-commerce']] as const).map(([k, Icon, a, e]) => (
            <button key={k} type="button" role="radio" aria-checked={cat === k} onClick={() => setCat(k)} data-testid={`tools-cat-${k}`}
              className={`inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-sm font-semibold ${cat === k ? 'bg-brand-600 text-white' : 'text-text-secondary'}`}>
              <Icon className="h-4 w-4" aria-hidden />{ar ? a : e}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {tools.map((t) => (
            <Link key={t.slug} to={`/tools/${t.slug}`} data-testid={`tool-card-${t.slug}`}
              className="flex min-w-0 items-center gap-2 rounded-2xl border border-border bg-surface p-4 hover:border-border-strong">
              <BadgePercent className="h-5 w-5 shrink-0 text-brand-600" aria-hidden />
              <span className="truncate text-sm font-semibold">{ar ? t.ar : t.en}</span>
            </Link>
          ))}
        </div>
      </div>
    </PublicPageShell>
  )
}

export function PublicBudgetPlannerPage() {
  useRobots()
  const ar = useUi((s) => s.locale) === 'ar'
  const [q] = useSearchParams()
  const [logo, setLogo] = useState<string | null>(null)
  const [org, setOrg] = useState('')
  const [name, setName] = useState('')
  useEffect(() => () => { if (logo) URL.revokeObjectURL(logo) }, [logo])
  const obj = q.get('objective') as Objective | null
  const initial = {
    objective: obj && OBJECTIVES.includes(obj) ? obj : undefined,
    aov: q.get('aov') ? Number(q.get('aov')) : undefined,
    margin: q.get('margin') ? Number(q.get('margin')) : undefined,
  }
  const editor = (
    <div className="flex flex-wrap items-center gap-2" data-testid="tools-identity">
      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border border-border px-3 py-1.5 text-sm font-semibold text-text-secondary">
        <Upload className="h-4 w-4" aria-hidden />{ar ? 'شعارك' : 'Your logo'}
        <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="sr-only"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) setLogo(URL.createObjectURL(f)) }} />
      </label>
      <input value={org} onChange={(e) => setOrg(e.target.value)} placeholder={ar ? 'اسم الجهة' : 'Company'}
        className="h-9 w-36 rounded-[10px] border border-border bg-surface px-2 text-sm" />
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={ar ? 'اسم المُعِد' : 'Prepared by'}
        className="h-9 w-36 rounded-[10px] border border-border bg-surface px-2 text-sm" />
    </div>
  )
  return (
    <PublicPageShell title={ar ? 'حاسبة الميزانية' : 'Budget planner'}>
      <div className="mx-auto max-w-6xl space-y-4 px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold">{ar ? 'حاسبة الميزانية' : 'Budget planner'}</h1>
          <Cta ar={ar} />
        </div>
        <BudgetPlanner ar={ar} guidedDefault initial={initial} identity={{ logoUrl: logo, org: org || null, exporter: name || null }}
          identityEditor={editor} testid="public-planner" />
      </div>
    </PublicPageShell>
  )
}

const fmt = (n: number, d: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: d }).format(n)

export function QuickToolPage() {
  useRobots()
  const ar = useUi((s) => s.locale) === 'ar'
  const { slug } = useParams()
  const tool = quickTool(slug)
  if (!tool) {
    return (
      <PublicPageShell title={ar ? 'الأدوات' : 'Tools'}>
        <div className="mx-auto max-w-xl px-4 py-16 text-center">
          <Link to="/tools" className="font-semibold text-brand-600">{ar ? 'كل الأدوات' : 'All tools'}</Link>
        </div>
      </PublicPageShell>
    )
  }
  return <QuickToolBody tool={tool} ar={ar} />
}

function QuickToolBody({ tool, ar }: { tool: QuickTool; ar: boolean }) {
  const [vals, setVals] = useState<Record<string, number>>(() => Object.fromEntries(tool.inputs.map((i) => [i.key, i.value])))
  const [cur, setCur] = useState<'SAR' | 'USD'>('SAR')
  const out = useMemo(() => tool.compute(vals), [tool, vals])
  const mark = cur === 'SAR' ? (ar ? 'ر.س' : 'SAR') : '$'
  const shown = out === null || !Number.isFinite(out) ? '—'
    : tool.unit === 'money' ? withMark(fmt(out, 2), cur)
      : tool.unit === '%' ? `${fmt(out, 2)}%` : tool.unit === 'x' ? ratio(out) : fmt(out, 0)
  const tone = out === null || !tool.band ? 'text-text-primary'
    : (out >= tool.band.high) === tool.band.higherIsBetter ? 'text-success'
      : (out < tool.band.low) === tool.band.higherIsBetter ? 'text-danger' : 'text-warning'
  const plannerQuery = tool.toPlanner && out !== null ? new URLSearchParams(tool.toPlanner(vals)).toString() : null
  return (
    <PublicPageShell title={ar ? tool.ar : tool.en}>
      <div className="mx-auto max-w-xl space-y-4 px-4 py-8" data-testid={`tool-${tool.slug}`}>
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-extrabold">{ar ? tool.ar : tool.en}</h1>
          {tool.inputs.some((i) => i.suffix === 'money') && (
            <div role="radiogroup" className="flex gap-1 rounded-[13px] border border-border bg-surface-secondary p-1">
              {(['SAR', 'USD'] as const).map((c) => (
                <button key={c} type="button" role="radio" aria-checked={cur === c} onClick={() => setCur(c)}
                  className={`rounded-[10px] px-3 py-1 text-sm font-semibold ${cur === c ? 'bg-brand-600 text-white' : 'text-text-secondary'}`}>
                  {c === 'SAR' ? (ar ? 'ر.س' : 'SAR') : '$'}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-3 rounded-2xl border border-border bg-surface p-5">
          <div className={`text-center text-4xl font-extrabold tabular-nums ${tone}`} data-testid="tool-answer"><Num>{shown}</Num></div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {tool.inputs.map((i) => (
              <label key={i.key} className="block min-w-0">
                <span className="text-xs font-semibold text-text-secondary">
                  {ar ? i.ar : i.en}{i.suffix === 'money' ? ` (${mark})` : i.suffix === '%' ? ' (%)' : ''}
                </span>
                <input type="number" min={0} dir="ltr" value={vals[i.key]} data-testid={`tool-input-${i.key}`}
                  onChange={(e) => setVals({ ...vals, [i.key]: Math.max(0, Number(e.target.value) || 0) })}
                  className="mt-1 h-10 w-full rounded-[10px] border border-border bg-surface px-3 text-sm tabular-nums" />
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link to="/tools" className="text-sm font-semibold text-text-secondary">{ar ? 'كل الأدوات' : 'All tools'}</Link>
          {plannerQuery
            ? <Link to={`/tools/budget-planner?${plannerQuery}`} className="text-sm font-semibold text-brand-600">{ar ? 'احسب ميزانية إعلاناتك' : 'Plan your ad budget'}</Link>
            : <Cta ar={ar} />}
        </div>
      </div>
    </PublicPageShell>
  )
}
