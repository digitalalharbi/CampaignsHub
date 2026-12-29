import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeft, ArrowRight, Bell, Building2, CheckCircle2, CreditCard, History, Info, Link2Off, LogIn, Plus, Receipt, Settings2, ShieldCheck, ToggleRight, Users, Wallet } from 'lucide-react'
import { fetchOverview, type PlatformOverview } from './api'
import { accountTypeLabel, attentionLabel, planLabel, subscriptionStateLabel } from './labels'
import { ChartCard, MetricLineChart, RankingBarChart } from '@/features/analytics/charts'
import { StatCard, StatGrid } from '@/components/ui/StatCard'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { fmtDateTime } from '@/lib/datetime'
import { Num } from '@/components/ui/Num'
import { InfoTip } from '@/components/fit/InfoTip'
import { PillTabs } from '@/features/notifications/workspace/ui'
import { relativeTime } from '@/features/projects/integrationsControl'
import { memberships, openRequests, subscriptions, workspaces } from '@/lib/counted'
import { ProviderMark } from '@/components/ProviderMark'
import { consoleActionLabel, isVisit } from './consoleWords'

/**
 * `/admin` — the platform at a glance (ADMIN-001, rebuilt for ADMIN-100).
 *
 * Counts and statuses only. No customer's campaigns, clients or figures appear here: owning the
 * platform is not a reason to read a tenant's work, and a console that put it one click away would
 * see it happen without anyone deciding to. Every number on this page is about the PLATFORM —
 * how many tenants, in what state, on what plan, owing what.
 *
 * Two things this page refuses to do:
 *
 * - **Call committed subscription value "revenue".** CampaignsHub does not charge tenants yet; the
 *   invoices ledger in this database is agency-to-client billing and belongs to the agency. The card
 *   says «committed», and the note under it says the collection side is not built. A dashboard that
 *   showed it as money in the bank would be the most expensive lie in the product.
 * - **Print database codes at a reader.** `self_serve_company` and `past_due` are column values, not
 *   words; they were being rendered raw into an Arabic-first interface. See `labels.ts`.
 */

/** Latin digits everywhere, per the product's standing rule. */
const num = (n: number) => n.toLocaleString('en-US')

export function PlatformOverviewPage() {
  const { locale } = useUi()
  const ar = locale === 'ar'
  const Arrow = ar ? ArrowLeft : ArrowRight
  const query = useQuery({ queryKey: ['admin', 'overview'], queryFn: fetchOverview })

  if (query.isPending) {
    return (
      <div className="grid gap-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}
        </div>
        <Skeleton className="h-20" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-80" />
          <Skeleton className="h-80" />
        </div>
      </div>
    )
  }

  if (query.isError || !query.data) {
    return (
      <ErrorState
        error={query.error}
        title={ar ? 'تعذّر تحميل نظرة عامة على المنصة.' : 'The platform overview could not be loaded.'}
        onRetry={() => void query.refetch()}
      />
    )
  }

  const d = query.data
  const stranded = d.people.without_membership
  const committed = d.subscriptions.committed_monthly
  const primary = committed[0]

  // The growth series, in the reader's calendar. `month` is `YYYY-MM`; the day is added so the
  // formatter has a real date to work with rather than parsing a partial one.
  const growth = d.growth.map((p) => ({
    label: new Date(`${p.month}-01T00:00:00`).toLocaleDateString(ar ? 'ar' : 'en-GB', { month: 'short', year: '2-digit' }),
    opened: p.opened,
    total: p.total,
  }))

  const byState = Object.entries(d.subscriptions.by_status)
    .map(([code, count]) => ({ label: subscriptionStateLabel(code, ar), count }))
    .sort((a, b) => b.count - a.count)

  const byType = Object.entries(d.tenants.by_account_type)
    .map(([code, count]) => ({ label: accountTypeLabel(code, ar), count }))
    .sort((a, b) => b.count - a.count)

  const byPlan = Object.entries(d.tenants.by_plan)
    .map(([code, count]) => ({ label: planLabel(code, ar), count }))
    .sort((a, b) => b.count - a.count)

  const open = d.attention.filter((a) => a.count > 0)

  return (
    <div data-testid="platform-overview" className="flex w-full flex-col gap-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-1.5 font-heading text-2xl font-extrabold tracking-tight text-text-primary">
          {ar ? 'نظرة عامة على المنصة' : 'Platform overview'}
          <InfoTip text={ar ? 'حالة المنصة: المساحات والوصول والاشتراكات — لا بيانات عمل أي عميل.' : 'The state of the platform: workspaces, access and subscriptions — never any customer’s work.'} />
        </h1>
        <QuickActions ar={ar} />
      </header>

      {/* Two across on a phone instead of four tall cards stacked. */}
      <StatGrid min="9.5rem">
        {/*
          The money card, said honestly.
          `monthly` is what active and trialing subscriptions are worth per month. It is a COMMITMENT,
          and the sub-label says so; the note below the row says the collection side is not built.
        */}
        <Metric
          testId="committed-monthly"
          to="/admin/billing" icon={Wallet} tone="brand"
          label={ar ? 'قيمة الاشتراكات شهريًا' : 'Committed monthly'}
          display={primary ? `${num(primary.monthly)} ${primary.currency}` : '—'}
          hint={primary
            ? (ar ? `${subscriptions(primary.subscriptions, 'ar')} · قيمة ملتزم بها` : `${subscriptions(primary.subscriptions, 'en')} · committed`)
            : (ar ? 'لا اشتراكات نشطة' : 'No active subscriptions')}
        />
        <Metric
          to="/admin/workspaces" icon={Building2} tone="info"
          label={ar ? 'المساحات' : 'Workspaces'} display={num(d.tenants.total)}
          hint={ar ? `${num(d.tenants.active)} نشط · ${num(d.tenants.suspended)} موقوف`
            : `${num(d.tenants.active)} active · ${num(d.tenants.suspended)} suspended`}
        />
        <Metric
          to="/admin/workspaces?sort=active" icon={Users} tone="success"
          label={ar ? 'المستخدمون' : 'People'} display={num(d.people.users)}
          hint={memberships(d.people.memberships, ar ? 'ar' : 'en')}
        />
        <Metric
          to="/admin/workspaces" icon={ShieldCheck} tone="warning"
          label={ar ? 'مساحات العملاء' : 'Client workspaces'} display={num(d.workload.client_workspaces)}
          hint={openRequests(d.workload.open_requests, ar ? 'ar' : 'en')}
        />
      </StatGrid>

      {/* The one honesty note that has to sit beside the figure it qualifies, not in a tooltip. */}
      {d.subscriptions.collection_status === 'not_implemented' && (
        <p data-testid="collection-note" className="flex items-start gap-2 rounded-xl border border-border bg-surface-secondary/60 px-3 py-2 text-xs leading-relaxed text-text-secondary">
          <Info size={14} className="mt-0.5 shrink-0 text-text-muted" aria-hidden />
          {ar
            ? 'القيمة أعلاه ملتزم بها شهريًا وليست محصّلة: تحصيل اشتراكات المنصة غير مفعّل بعد. فواتير النظام هي فوترة الوكالة لعملائها وتخص الوكالة وحدها.'
            : 'The figure above is committed per month, not collected: platform subscription collection is not live yet. The invoices in this system are agency-to-client billing and belong to the agency.'}
        </p>
      )}

      {/* Above zero this is a defect, not a statistic — say which. */}
      {stranded > 0 && (
        <div data-testid="stranded-users" role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <AlertTriangle size={17} className="mt-0.5 shrink-0 text-warning" aria-hidden />
          <span className="text-text-primary">
            {ar
              ? `${num(stranded)} مستخدمًا بلا أي مساحة عمل. هذا ليس وضعًا طبيعيًا — يعني أن مسار منح صلاحية يُسقط المستخدمين، وهؤلاء يسجّلون الدخول ولا يصلون إلى شيء.`
              : `${num(stranded)} people belong to no workspace at all. That is not a normal state — it means a grant path is dropping users, and they sign in to nothing.`}
          </span>
        </div>
      )}

      {/*
        What to look at, and where it lives: one card each, side by side, the count leading.
        Only non-zero rows are listed; "nothing needs attention" is stated in words rather than left
        as an empty strip somebody has to interpret.
      */}
      <section data-testid="attention" className="rounded-2xl border border-border bg-surface p-3">
        <h2 className="mb-2 flex items-center gap-2 px-1 font-heading text-sm font-bold text-text-primary">
          <AlertTriangle size={15} className="text-warning" aria-hidden />
          {ar ? 'يحتاج إجراء' : 'Needs action'}
          {open.length > 0 && <Num className="tnum rounded-full bg-surface-secondary px-2 text-xs text-text-secondary">{num(open.length)}</Num>}
        </h2>
        {open.length === 0 ? (
          <p className="flex items-center gap-2 px-1 text-sm text-text-secondary">
            <CheckCircle2 size={16} className="text-success" aria-hidden />
            {ar ? 'لا شيء معلّق: لا طلبات بانتظار المراجعة، ولا اشتراكات متأخرة، ولا حسابات موقوفة.'
              : 'Nothing pending: no registrations awaiting review, no subscriptions past due, no suspended accounts.'}
          </p>
        ) : (
          <ul className={`grid grid-cols-1 gap-2 sm:grid-cols-2 ${open.length >= 4 ? 'xl:grid-cols-4' : open.length === 3 ? 'xl:grid-cols-3' : ''} [&>li]:min-w-0 sm:[&>li:last-child:nth-child(odd)]:col-span-2 xl:[&>li:last-child:nth-child(odd)]:col-span-1`}>
            {open.map((row) => {
              const tone = row.tone === 'danger' ? 'bg-danger-soft text-danger' : row.tone === 'warning' ? 'bg-warning-soft text-warning' : 'bg-[var(--info-background)] text-info'
              return (
                <li key={row.key}>
                  <Link
                    to={row.to}
                    data-testid={`attention-${row.key}`}
                    className="group flex h-full items-center gap-3 rounded-xl border border-border px-3 py-2.5 transition-colors hover:border-brand-400 hover:bg-surface-hover"
                  >
                    <Num className={`tnum flex size-10 shrink-0 items-center justify-center rounded-xl text-base font-extrabold ${tone}`}>{num(row.count)}</Num>
                    <span className="min-w-0 flex-1 text-sm font-semibold leading-snug text-text-primary">
                      {attentionLabel(row.key, row.count, ar)}
                    </span>
                    <Arrow size={15} className="shrink-0 text-text-muted transition-transform group-hover:-translate-x-0.5 rtl:group-hover:translate-x-0.5" aria-hidden />
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <Operations ops={d.operations} ar={ar} />

      <div className="grid gap-3 lg:grid-cols-[1.5fr_1fr]">
        {/* Latin digits in the Arabic copy too — the product's standing rule, and why every figure
            on this page reads the same way whichever language it is in. */}
        <ChartCard
          title={ar ? 'نمو المنصة' : 'Platform growth'}
          subtitle={ar ? 'المساحات المفتوحة شهريًا، وإجماليها التراكمي — آخر 12 شهرًا.'
            : 'Workspaces opened each month, and the running total — the last 12 months.'}
        >
          <div data-testid="growth-chart">
            <MetricLineChart
              data={growth}
              series={[
                { key: 'total', name: ar ? 'الإجمالي' : 'Total', kind: 'num' },
                { key: 'opened', name: ar ? 'مفتوح هذا الشهر' : 'Opened', color: 'var(--info)', kind: 'num' },
              ]}
              height={220}
            />
          </div>
        </ChartCard>

        <ChartCard
          title={ar ? 'حالة الاشتراكات' : 'Subscription status'}
          subtitle={ar ? 'كل اشتراك في المنصة، حسب حالته الآن.' : 'Every subscription on the platform, by its current state.'}
        >
          {byState.length === 0 ? (
            <Empty ar={ar} text={ar ? 'لا اشتراكات بعد.' : 'No subscriptions yet.'} />
          ) : (
            <ShareBoard testid="subscription-status" rows={byState} ar={ar} />
          )}
        </ChartCard>
      </div>

      <Breakdown ar={ar} byType={byType} byPlan={byPlan} />

      {d.workload.unpaid_invoices > 0 && (
        <p className="flex items-center gap-2 text-xs text-text-muted">
          <Receipt size={14} aria-hidden />
          {ar
            ? `فواتير غير مسددة عبر المنصة: ${num(d.workload.unpaid_invoices)} — وهي فوترة الوكالات لعملائها، لا فواتير المنصة.`
            : `${num(d.workload.unpaid_invoices)} unpaid invoices across the platform — agency-to-client billing, not the platform’s own.`}
        </p>
      )}
    </div>
  )
}

const SHARE_TONES = ['bg-brand-500', 'bg-brand-gold', 'bg-info', 'bg-danger', 'bg-success', 'bg-text-muted']

/** The counted noun without its numeral, for a figure drawn large beside its word. */
const nounOf = (counted: string): string => counted.replace(/^\S+\s/, '')

/**
 * ADMIN-OVERVIEW-002 — a share of a whole as one bar and a legend, instead of a bar chart with one bar on it: the
 * subscriptions' states read as parts of all subscriptions, each with its count and its share.
 */
function ShareBoard({ rows, ar, testid }: { rows: Array<{ label: string; count: number }>; ar: boolean; testid: string }) {
  const total = rows.reduce((a, r) => a + r.count, 0)

  return (
    <div data-testid={testid} className="flex flex-col gap-3">
      <div className="flex items-baseline gap-2">
        <Num className="tnum font-heading text-xl font-bold text-text-primary">{num(total)}</Num>
        {/* TIME-COUNTED-001 — the word agrees with the figure: «1 اشتراك», «4 اشتراكات», never «1 اشتراكًا». */}
        <span className="text-xs text-text-muted">{nounOf(subscriptions(total, ar ? 'ar' : 'en'))}</span>
      </div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
        {rows.map((r, i) => <span key={r.label} className={SHARE_TONES[i % SHARE_TONES.length]} style={{ width: `${total ? (r.count / total) * 100 : 0}%` }} />)}
      </div>
      <ul className="grid grid-cols-1 gap-1.5">
        {rows.map((r, i) => (
          <li key={r.label} className="flex min-w-0 items-center gap-2 rounded-lg bg-surface-secondary/60 px-2.5 py-2 text-xs">
            <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${SHARE_TONES[i % SHARE_TONES.length]}`} />
            <span className="min-w-0 flex-1 truncate font-semibold text-text-primary">{r.label}</span>
            <Num className="tnum font-bold text-text-primary">{num(r.count)}</Num>
            <Num className="tnum text-text-muted">{total ? Math.round((r.count / total) * 100) : 0}%</Num>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** ADMIN-OVERVIEW-002 — who is on the platform, by account type or by plan, in one card switched by two pills. */
function Breakdown({ ar, byType, byPlan }: { ar: boolean; byType: Array<{ label: string; count: number }>; byPlan: Array<{ label: string; count: number }> }) {
  const [by, setBy] = useState<'type' | 'plan'>('type')
  const rows = by === 'type' ? byType : byPlan

  return (
    <ChartCard
      title={ar ? 'المساحات حسب النوع والخطة' : 'Workspaces by type and plan'}
      subtitle={ar ? 'من يستخدم المنصة، وعلى أي خطة.' : 'Who is on the platform, and on what plan.'}
      action={
        <span className="flex items-center gap-1.5">
          <PillTabs<'type' | 'plan'> size="sm" testid="breakdown-by" label={ar ? 'التقسيم' : 'Split by'} active={by} onChange={setBy} items={[
            { key: 'type', label: ar ? 'النوع' : 'Type', icon: Building2 },
            { key: 'plan', label: ar ? 'الخطة' : 'Plan', icon: CreditCard },
          ]} />
          <Link to="/admin/billing" className="text-xs font-semibold text-brand-600 hover:underline">{ar ? 'الخطط' : 'Plans'}</Link>
        </span>
      }
    >
      {rows.length === 0
        ? <Empty ar={ar} text={by === 'type' ? (ar ? 'لا مساحات بعد.' : 'No workspaces yet.') : (ar ? 'لا خطط بعد.' : 'No plans yet.')} />
        : (
          <div data-testid={by === 'type' ? 'tenants-by-type' : 'tenants-by-plan'}>
            <RankingBarChart
              data={rows}
              bars={[{ key: 'count', name: ar ? 'مساحات' : 'Workspaces', kind: 'num' }]}
              horizontal height={Math.max(160, rows.length * 34)}
            />
          </div>
        )}
    </ChartCard>
  )
}

function Empty({ text }: { ar: boolean; text: string }) {
  return (
    <p className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-text-muted">{text}</p>
  )
}

/**
 * UX-KPI-PRESENTATION-001 — the platform console's tile is the product's card with a mark on it.
 *
 * What was local here and is now shared: the value size (26px against the product's 24/26 step), the
 * label size, the padding, and the order — this tile put the FIGURE above its name, which is a
 * second composition of the same object and the reason an operator moving between the console and
 * the rest of the product met two designs of one thing.
 *
 * What stays local, because it is genuinely this surface's: the coloured icon chip that says which
 * part of the platform the figure belongs to, and where pressing it goes.
 */
function Metric({
  to, label, display, hint, icon: Icon, tone, testId,
}: {
  to: string; label: string; display: string; hint?: string
  icon: typeof Building2; tone: 'brand' | 'success' | 'warning' | 'info'; testId?: string
}) {
  const chip = {
    brand: 'bg-brand-primary-soft text-brand-700',
    success: 'bg-success/15 text-success',
    warning: 'bg-warning/15 text-warning',
    info: 'bg-info/15 text-info',
  } as const

  return (
    <Link to={to} data-testid={testId} className="block h-full transition-colors hover:opacity-90">
      <StatCard
        label={label}
        value={display}
        hint={hint}
        trailing={
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${chip[tone]}`}>
            <Icon size={16} aria-hidden />
          </span>
        }
      />
    </Link>
  )
}

const PROVIDERS: Record<string, { ar: string; en: string }> = {
  meta: { ar: 'ميتا', en: 'Meta' },
  google: { ar: 'جوجل', en: 'Google' },
  tiktok: { ar: 'تيك توك', en: 'TikTok' },
  snapchat: { ar: 'سناب شات', en: 'Snapchat' },
  x: { ar: 'إكس', en: 'X' },
  linkedin: { ar: 'لينكدإن', en: 'LinkedIn' },
}

/**
 * SUPERADMIN-CONSOLE-HOME-001 — the console's usual errands, one press away. Each goes to the page that does
 * the work; nothing is done from here.
 */
function QuickActions({ ar }: { ar: boolean }) {
  const actions = [
    { to: '/admin/workspaces?new=1', icon: Plus, label: ar ? 'إنشاء مساحة عمل' : 'Create a workspace', id: 'create-workspace' },
    { to: '/admin/settings/integrations/payments', icon: CreditCard, label: ar ? 'بوابات الدفع' : 'Payment gateways', id: 'payments' },
    { to: '/admin/features', icon: ToggleRight, label: ar ? 'التحكم بالميزات' : 'Feature control', id: 'features' },
    { to: '/admin/audit', icon: History, label: ar ? 'سجل التدقيق' : 'Audit log', id: 'audit' },
  ]

  return (
    <nav data-testid="quick-actions" aria-label={ar ? 'إجراءات سريعة' : 'Quick actions'} className="mt-4 flex flex-wrap gap-2">
      {actions.map(({ to, icon: Icon, label, id }) => (
        <Link key={id} to={to} data-testid={`quick-${id}`}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-text-primary transition-colors hover:border-brand-400 hover:bg-surface-hover">
          <Icon size={15} className="text-brand-600" aria-hidden />
          {label}
        </Link>
      ))}
    </nav>
  )
}

/**
 * SUPERADMIN-CONSOLE-HOME-001 — connections that stopped working, open alerts, and what was last done from
 * the console. The console names a broken connection; only the workspace's owner can sign it in again.
 *
 * ADMIN-OVERVIEW-002 — three even cards: the broken connections as rows, the open alerts as one ring by severity, and
 * the console's last actions in words, repeats folded into one row with their count, each with how long ago.
 */
function Operations({ ops, ar }: { ops: PlatformOverview['operations']; ar: boolean }) {
  const { connections, alerts, recent } = ops
  const now = new Date()
  const card = 'flex min-w-0 flex-col rounded-2xl border border-border bg-surface p-3'
  const head = 'mb-2 flex items-center gap-2 px-1 font-heading text-sm font-bold text-text-primary'

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      <section data-testid="console-connections" className={card}>
        <h2 className={head}>
          <Link2Off size={15} className="text-warning" aria-hidden />
          {ar ? 'حسابات تحتاج إعادة ربط' : 'Accounts needing reconnection'}
          <InfoTip label={ar ? 'إعادة الربط يقوم بها مالك مساحة العمل من صفحة التكاملات؛ لا تتم من لوحة المنصة.' : 'The workspace owner reconnects from their integrations page; it is not done from the console.'}
            text={ar ? 'إعادة الربط يقوم بها مالك مساحة العمل من صفحة التكاملات؛ لا تتم من لوحة المنصة.' : 'The workspace owner reconnects from their integrations page; it is not done from the console.'} />
          <Num className="tnum ms-auto rounded-full bg-surface-secondary px-2 text-xs text-text-secondary">{num(connections.total)}</Num>
        </h2>
        {connections.items.length === 0 ? (
          <p className="flex items-center gap-2 px-1 text-sm text-text-secondary">
            <CheckCircle2 size={16} className="text-success" aria-hidden />
            {ar ? 'كل الحسابات المربوطة تعمل.' : 'Every connected account is working.'}
          </p>
        ) : (
          <ul className="grid gap-1.5">
            {connections.items.map((c) => (
              <li key={c.id} data-testid={`console-connection-${c.id}`} className="flex min-w-0 items-center gap-2.5 rounded-xl border border-border px-2.5 py-2">
                <ProviderMark provider={c.provider} size={22} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-text-primary" dir="auto">{c.connection_name ?? '—'}</span>
                  <span className="block truncate text-2xs text-text-muted">
                    {(ar ? PROVIDERS[c.provider]?.ar : PROVIDERS[c.provider]?.en) ?? c.provider} · {c.tenant_name ?? (ar ? 'مساحة محذوفة' : 'Deleted workspace')}
                    {c.since && <span title={fmtDateTime(c.since)}> · {relativeTime(c.since, now, ar) ?? fmtDateTime(c.since)}</span>}
                  </span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-2xs font-bold ${c.reason === 'refused' ? 'bg-danger/15 text-danger' : 'bg-warning/15 text-warning'}`}>
                  {c.reason === 'refused' ? (ar ? 'رفضته المنصة' : 'Refused') : (ar ? 'انتهت صلاحيته' : 'Expired')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section data-testid="console-alerts" className={card}>
        <h2 className={head}>
          <Bell size={15} className="text-info" aria-hidden />
          {ar ? 'التنبيهات المفتوحة' : 'Open alerts'}
          <Num className="tnum ms-auto rounded-full bg-surface-secondary px-2 text-xs text-text-secondary">{num(alerts.open)}</Num>
        </h2>
        {alerts.open === 0 ? (
          <p className="flex items-center gap-2 px-1 text-sm text-text-secondary">
            <CheckCircle2 size={16} className="text-success" aria-hidden />
            {ar ? 'لا تنبيهات مفتوحة في أي مساحة عمل.' : 'No open alerts in any workspace.'}
          </p>
        ) : (
          <div className="flex flex-1 items-center gap-4 px-1">
            <SeverityRing by={alerts.by_severity} total={alerts.open} label={ar ? (alerts.tenants === 1 ? 'في مساحة واحدة' : alerts.tenants === 2 ? 'في مساحتين' : `في ${workspaces(alerts.tenants, 'ar')}`) : `in ${workspaces(alerts.tenants, 'en')}`} />
            <dl className="grid min-w-0 flex-1 gap-1.5">
              {SEVERITIES.map(({ key, ar: la, en, dot, text }) => (
                <div key={key} data-testid={`console-alerts-${key}`} className="flex items-center gap-2 rounded-lg bg-surface-secondary/60 px-2.5 py-1.5 text-xs">
                  <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${dot}`} />
                  <dt className="min-w-0 flex-1 truncate font-semibold text-text-primary">{ar ? la : en}</dt>
                  <dd className={`tnum font-extrabold ${text}`}><Num>{num(alerts.by_severity[key])}</Num></dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </section>

      <section data-testid="console-recent" className={card}>
        <h2 className={head}>
          <History size={15} className="text-brand-600" aria-hidden />
          {ar ? 'آخر ما تم من اللوحة' : 'Recent console activity'}
          <Link to="/admin/audit" className="ms-auto text-xs font-semibold text-brand-600 hover:underline">
            {ar ? 'السجل' : 'Audit log'}
          </Link>
        </h2>
        {recent.length === 0 ? (
          <p className="px-1 text-sm text-text-secondary">{ar ? 'لا نشاط مسجّل بعد.' : 'Nothing recorded yet.'}</p>
        ) : (
          <ul className="grid gap-1">
            {folded(recent).map((r) => {
              const Icon = isVisit(r.action) ? LogIn : Settings2
              return (
                <li key={r.id} title={r.action} className="flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-1 hover:bg-surface-hover">
                  <span aria-hidden className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${isVisit(r.action) ? 'bg-[var(--info-background)] text-info' : 'bg-brand-primary-soft text-brand-600'}`}><Icon size={14} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-text-primary">
                      <span className="truncate">{consoleActionLabel(r.action, ar)}</span>
                      {r.times > 1 && <Num className="tnum shrink-0 rounded-full bg-surface-secondary px-1.5 text-2xs text-text-secondary">×{r.times}</Num>}
                    </span>
                    <span className="block truncate text-2xs text-text-muted" dir="auto">{r.user_name ?? '—'} · {r.tenant_name ?? (ar ? 'المنصة' : 'Platform')}</span>
                  </span>
                  <span className="shrink-0 text-2xs text-text-muted" title={r.created_at ? fmtDateTime(r.created_at) : undefined}>
                    {relativeTime(r.created_at, now, ar) ?? '—'}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

const SEVERITIES = [
  { key: 'critical', ar: 'حرجة', en: 'Critical', dot: 'bg-danger', text: 'text-danger', stroke: 'var(--danger)' },
  { key: 'warning', ar: 'تحذير', en: 'Warning', dot: 'bg-warning', text: 'text-warning', stroke: 'var(--warning)' },
  { key: 'info', ar: 'معلومة', en: 'Info', dot: 'bg-info', text: 'text-info', stroke: 'var(--info)' },
] as const

/** The open alerts as one ring, each severity its share of it, the total in the middle. */
function SeverityRing({ by, total, label }: { by: PlatformOverview['operations']['alerts']['by_severity']; total: number; label: string }) {
  const r = 34
  const c = 2 * Math.PI * r
  let offset = 0

  return (
    <span className="relative flex size-24 shrink-0 items-center justify-center" data-testid="console-alerts-ring">
      <svg viewBox="0 0 84 84" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="42" cy="42" r={r} fill="none" stroke="var(--surface-secondary)" strokeWidth="10" />
        {SEVERITIES.map(({ key, stroke }) => {
          const part = total ? (by[key] / total) * c : 0
          const arc = <circle key={key} cx="42" cy="42" r={r} fill="none" stroke={stroke} strokeWidth="10" strokeDasharray={`${part} ${c - part}`} strokeDashoffset={-offset} />
          offset += part
          return part > 0 ? arc : null
        })}
      </svg>
      <span className="relative flex flex-col items-center leading-tight">
        <Num className="tnum font-heading text-xl font-extrabold text-text-primary">{num(total)}</Num>
        <span className="text-2xs text-text-muted">{label}</span>
      </span>
    </span>
  )
}

/** Consecutive rows of the same action by the same person in the same workspace read as one row and a count. */
function folded(rows: PlatformOverview['operations']['recent']) {
  const out: Array<PlatformOverview['operations']['recent'][number] & { times: number }> = []
  for (const r of rows) {
    const last = out[out.length - 1]
    if (last && last.action === r.action && last.user_name === r.user_name && last.tenant_name === r.tenant_name) last.times += 1
    else out.push({ ...r, times: 1 })
  }

  return out
}
