import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Clock, CreditCard, GitBranch, Info, Layers, Users } from 'lucide-react'
import {
  fetchRevenue, fetchRevenueStreams, fetchSubscriptions,
  type PlatformSubscription, type RevenueStream,
} from './api'
import { StatCard, StatGrid } from '@/components/ui/StatCard'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { Num } from '@/components/ui/Num'
import { InfoTip } from '@/components/fit/InfoTip'
import { KpiMini, KpiStrip } from '@/components/fit/KpiMini'
import { initialOf, toneOf } from '@/features/settings/access/people'
import { subscriptionStateLabel } from './labels'
import { seats, subscriptions } from '@/lib/counted'
import { PillTabs } from '@/features/notifications/workspace/ui'
import { PlansTab } from './PlanBoard'

/**
 * `/admin/billing` — plans, subscriptions and what the platform is owed (ADMIN-002).
 *
 * One page, three tabs, because plans and the subscribers on them are the same question asked twice
 * and splitting them across rail entries would make the owner navigate to compare them.
 *
 * The honesty that matters here is in the revenue tab: the figure is COMMITTED subscription value,
 * not cash. `invoices`/`payments` belong to agencies invoicing THEIR clients, so counting them would
 * report customers' money as the platform's own result. The page says so rather than showing a
 * number that reads like revenue.
 */

type TabKey = 'plans' | 'subscriptions' | 'revenue' | 'streams'

const money = (amount: string, currency: string) => `${Number(amount).toLocaleString('en-US')} ${currency}`

/** A subscription's state as a coloured chip: green runs, blue is on trial, amber owes, grey has ended. */
const STATE_TONE: Record<string, string> = {
  active: 'bg-[var(--positive-background)] text-[var(--positive-foreground)]',
  trialing: 'bg-info/15 text-info',
  past_due: 'bg-brand-gold/15 text-brand-gold',
  unpaid: 'bg-brand-gold/15 text-brand-gold',
  paused: 'bg-surface-secondary text-text-secondary',
}

export function BillingPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const [tab, setTab] = useState<TabKey>('plans')

  const TABS: { key: TabKey; ar: string; en: string; icon: typeof Layers }[] = [
    { key: 'plans', ar: 'الخطط', en: 'Plans', icon: Layers },
    { key: 'subscriptions', ar: 'الاشتراكات', en: 'Subscriptions', icon: Users },
    { key: 'revenue', ar: 'الإيراد', en: 'Revenue', icon: CreditCard },
    { key: 'streams', ar: 'مسارات المال', en: 'Money streams', icon: GitBranch },
  ]

  return (
    <div className="w-full">
      <header className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="font-heading text-2xl font-extrabold tracking-tight text-text-primary sm:text-3xl">
          {ar ? 'الخطط والاشتراكات' : 'Plans & subscriptions'}
        </h1>
        <InfoTip
          label={ar ? 'عن الخطط' : 'About plans'}
          text={ar
            ? 'ما تبيعه المنصة ومن اشترك فيه في كل المساحات. إيقاف الخطة يمنع الاشتراكات الجديدة فقط، وتعديل السعر يسري على المشتركين الجدد فقط.'
            : 'What the platform sells and who is on it, across every workspace. Switching a plan off stops new sign-ups only, and a price change reaches new subscribers only.'}
        />
      </header>

      <div className="mb-4">
        <PillTabs<TabKey> testid="billing-tab" label={ar ? 'أجزاء الصفحة' : 'Page parts'} active={tab} onChange={setTab}
          items={TABS.map((t) => ({ key: t.key, label: ar ? t.ar : t.en, icon: t.icon }))} />
      </div>

      <div role="tabpanel">
        {tab === 'plans' && <PlansTab ar={ar} />}
        {tab === 'subscriptions' && <SubscriptionsTab ar={ar} />}
        {tab === 'revenue' && <RevenueTab ar={ar} />}
        {tab === 'streams' && <StreamsTab ar={ar} />}
      </div>
    </div>
  )
}

function SubscriptionsTab({ ar }: { ar: boolean }) {
  const [status, setStatus] = useState('')
  const subs = useQuery({ queryKey: ['admin', 'subscriptions', status], queryFn: () => fetchSubscriptions(status || undefined) })

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        {['', 'active', 'cancelled'].map((key) => (
          <button key={key || 'all'} type="button" onClick={() => setStatus(key)} aria-pressed={status === key}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${status === key ? 'bg-brand-primary-soft text-brand-700' : 'text-text-secondary hover:bg-surface-hover'}`}>
            {key === '' ? (ar ? 'الكل' : 'All') : key === 'active' ? (ar ? 'نشط' : 'Active') : (ar ? 'ملغى' : 'Cancelled')}
          </button>
        ))}
      </div>

      {subs.isPending && <div className="grid gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div>}
      {subs.isError && (
        <QueryFailure error={subs.error} ar={ar} testId="admin-subscriptions-failure" onRetry={() => void subs.refetch()}
          fallbackTitle={ar ? 'تعذّر تحميل الاشتراكات.' : 'Subscriptions could not be loaded.'} />
      )}

      {subs.data && subs.data.subscriptions.length === 0 && (
        <p className="rounded-2xl border border-dashed border-border px-4 py-12 text-center text-sm text-text-muted">
          {ar ? 'لا اشتراكات تطابق هذا الفلتر.' : 'No subscriptions match that filter.'}
        </p>
      )}

      {subs.data && subs.data.subscriptions.length > 0 && (() => {
        const list = subs.data.subscriptions
        const count = (states: string[]) => list.filter((x) => states.includes(x.status)).length
        return (
          <>
            {/* ADMIN-SUBSCRIPTIONS-BOARD-001 — the shape of what is shown first, then each workspace as a card that says its state in words. */}
            <KpiStrip cols={4} testid="subscriptions-strip">
              <KpiMini icon={Users} tone="brand" label={ar ? 'المعروض' : 'Shown'} value={<Num className="tnum">{list.length}</Num>} />
              <KpiMini icon={CheckCircle2} tone="success" label={ar ? 'نشط' : 'Active'} value={<Num className="tnum">{count(['active'])}</Num>} />
              <KpiMini icon={Clock} tone="info" label={ar ? 'تجربة' : 'Trial'} value={<Num className="tnum">{count(['trialing'])}</Num>} />
              <KpiMini icon={AlertTriangle} tone={count(['past_due', 'unpaid']) > 0 ? 'warning' : 'neutral'} label={ar ? 'متأخر السداد' : 'Past due'} value={<Num className="tnum">{count(['past_due', 'unpaid'])}</Num>} />
            </KpiStrip>
            <ul data-testid="subscription-list" className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 [&>*]:min-w-0 md:[&>*:last-child:nth-child(odd)]:col-span-2">
              {list.map((s: PlatformSubscription) => (
                <li key={s.id} data-testid={`subscription-${s.id}`} className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-4">
                  <span aria-hidden className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold ${toneOf(s.tenant_name ?? s.id)}`}>
                    {initialOf(s.tenant_name ?? '—')}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-text-primary" title={s.tenant_name ?? undefined}>{s.tenant_name ?? '—'}</span>
                    <span className="mt-0.5 block truncate text-xs text-text-muted">
                      {s.plan ?? (ar ? 'خطة محذوفة' : 'Removed plan')}
                      {s.seats !== null && <Num className="tnum"> · {seats(s.seats, ar ? 'ar' : 'en')}</Num>}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span data-testid={`subscription-state-${s.id}`} className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATE_TONE[s.status] ?? 'bg-surface-secondary text-text-muted'}`}>
                      {subscriptionStateLabel(s.status, ar)}
                    </span>
                    {/* ADMIN-PLAN-WORDS-001 — four read «نشط» while the value counted one: the other three are complimentary. */}
                    {s.commercial_basis === 'complimentary' && (
                      <span data-testid={`subscription-complimentary-${s.id}`} className="rounded-full bg-info/15 px-2.5 py-0.5 text-xs font-semibold text-info"
                        title={ar ? 'لا يُحصَّل عنه شيء، فلا يُحتسب في القيمة الملتزم بها.' : 'Nothing is charged for it, so the committed value leaves it out.'}>
                        {ar ? 'مجاني' : 'Complimentary'}
                      </span>
                    )}
                    {s.current_period_end && (
                      <span className="text-xs text-text-muted">
                        {ar ? 'نهاية الفترة' : 'Period ends'} <Num className="tnum">{s.current_period_end}</Num>
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )
      })()}
    </>
  )
}

function RevenueTab({ ar }: { ar: boolean }) {
  const revenue = useQuery({ queryKey: ['admin', 'revenue'], queryFn: fetchRevenue })

  if (revenue.isPending) return <Skeleton className="h-40" />
  if (revenue.isError || !revenue.data) {
    return <ErrorState error={revenue.error} title={ar ? 'تعذّر تحميل الإيراد.' : 'Revenue could not be loaded.'} onRetry={() => void revenue.refetch()} />
  }

  const d = revenue.data

  return (
    <>
      {/* Stated before the figure, not after it — a number this size is read first. */}
      <div data-testid="revenue-honesty" className="mb-4 flex items-start gap-2.5 rounded-xl border border-info/30 bg-info/10 px-4 py-3 text-sm">
        <Info size={17} className="mt-0.5 shrink-0 text-info" aria-hidden />
        <span className="text-text-primary">
          {ar
            ? 'هذه قيمة اشتراكات ملتزَم بها شهريًا — وليست مبالغ محصَّلة. لا توجد بعد آلية تحصيل من المساحات، وسجل الفواتير والمدفوعات يخص فوترة الوكالات لعملائها ولا يُحتسب هنا.'
            : 'This is committed monthly subscription value — not money collected. There is no charging path for workspaces yet, and the invoices/payments ledger belongs to agencies billing their own clients, so it is not counted here.'}
        </span>
      </div>

      {d.committed_monthly.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-12 text-center text-sm text-text-muted">
          {ar ? 'لا اشتراكات نشطة، فلا قيمة ملتزَم بها.' : 'No active subscriptions, so nothing is committed.'}
        </p>
      ) : (
        <StatGrid>
          {d.committed_monthly.map((row) => (
            <StatCard
              key={row.currency}
              testid={`committed-${row.currency}`}
              label={ar ? 'شهريًا (ملتزَم به)' : 'per month (committed)'}
              value={money(row.monthly, row.currency)}
              hint={ar ? `اشتراكات مدفوعة محتسبة: ${row.subscriptions} — المجانية لا تُحتسب` : `${subscriptions(row.subscriptions, 'en')} counted — complimentary ones are not`}
            />
          ))}
        </StatGrid>
      )}
    </>
  )
}

/**
 * PAY-005 — the four streams money moves through, kept apart.
 *
 * Only one of them is the platform's. Tenants owe CampaignsHub for their subscriptions; an agency's
 * clients owe the AGENCY for its invoices; the request payments are those same invoices filtered by
 * where they came from; and creator payouts would be the platform paying out, except no payout ledger
 * exists.
 *
 * Two mistakes this page is built to make impossible. Adding the platform's subscriptions to an
 * agency's client invoices reports customers' money as the platform's business result — the single
 * most expensive lie an owner's console could tell. And adding request payments to agency invoices
 * counts the same invoice twice, because the first is a VIEW of the second, not additional money.
 * Each card therefore says whose money it is, a subset card says what it is a subset OF, and the
 * refusal to produce one total is written on the page rather than left as an omission a reader might
 * fill in with a calculator.
 */
function StreamsTab({ ar }: { ar: boolean }) {
  const q = useQuery({ queryKey: ['admin', 'revenue-streams'], queryFn: fetchRevenueStreams })

  if (q.isPending) return <Skeleton className="h-64" />
  if (q.isError || !q.data) {
    return <ErrorState error={q.error} title={ar ? 'تعذّر تحميل مسارات المال.' : 'The money streams could not be loaded.'} onRetry={() => void q.refetch()} />
  }

  /*
   * Name, direction AND explanation live here, in both languages.
   *
   * The backend returns its own `note`, and rendering it put a full English paragraph on an
   * Arabic-first page under Arabic headings — the exact half-translated state REVIEW-003a exists to
   * catch, and one a source grep would have missed because the English is in PHP. The API keeps its
   * note for anyone reading the endpoint directly; what the reader sees is written for them.
   */
  const COPY: Record<RevenueStream['key'], { name: { ar: string; en: string }; direction: { ar: string; en: string }; note: { ar: string; en: string } }> = {
    platform_subscriptions: {
      name: { ar: 'اشتراكات المنصة', en: 'Platform subscriptions' },
      direction: { ar: 'المساحات ← CampaignsHub', en: 'workspaces → CampaignsHub' },
      note: {
        ar: 'القيمة الشهرية الملتزَم بها للاشتراكات النشطة والتجريبية، محسوبة من المبلغ المتفق عليه في كل اشتراك لا من سعر الخطة الحالي. لم يُحصَّل أي مبلغ: لا يوجد مسار تحصيل فعّال بعد.',
        en: 'Committed monthly value of active and trialing subscriptions, priced from the amount agreed on each subscription rather than the plan’s current price. Nothing has been collected: there is no live charging path yet.',
      },
    },
    agency_client_invoices: {
      name: { ar: 'فواتير الوكالة لعملائها', en: 'Agency → client invoices' },
      direction: { ar: 'العملاء ← الوكالة', en: 'clients → agency' },
      note: {
        ar: 'وكالة تُصدر فواتير لعملائها. هذا المال مِلك المساحة ولا يُحتسب إيرادًا للمنصة أبدًا، وكل فاتورة مربوطة إلزاميًا بعميلها، فالفصل قابل للتحقق لا مجرد وعد.',
        en: 'An agency invoicing its own clients. This money is the workspace’s and is never counted as platform revenue; `invoices.client_workspace_id` is NOT NULL, which makes that checkable rather than a promise.',
      },
    },
    request_service_payments: {
      name: { ar: 'مدفوعات طلبات الخدمة', en: 'Request service payments' },
      direction: { ar: 'العملاء ← الوكالة، مقابل خدمة مطلوبة', en: 'clients → agency, for a requested service' },
      note: {
        ar: 'فواتير صادرة عن طلب خدمة. هي نفسها فواتير المسار أعلاه، مُرشَّحة حسب مصدرها — عرضٌ لها لا مال إضافي.',
        en: 'Invoices raised from a service request. These are the SAME invoices as the stream above, filtered by where they came from — a view, not additional money.',
      },
    },
    creator_payouts: {
      name: { ar: 'مستحقات صنّاع المحتوى', en: 'Creator payouts' },
      direction: { ar: 'المنصة ← صنّاع المحتوى', en: 'platform → creators' },
      note: {
        ar: 'لا يوجد سجل مستحقات، ونظام المؤثرين وUGC موقوف. يُعرض كغير منفَّذ لا كصفر: الصفر يعني أنه لا شيء مستحق، وهذا ما لم يقسه النظام أصلًا.',
        en: 'No payout ledger exists, and the influencer/UGC sub-system is withdrawn behind `influencers_ugc_enabled=false`. Reported as not implemented rather than as zero: a zero would claim nothing is owed, and that is not something this system has measured.',
      },
    },
  }

  /** English needs the singular; Arabic reads correctly with the bare noun after a numeral. */
  const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

  const OWNER: Record<RevenueStream['belongs_to'], { ar: string; en: string; cls: string }> = {
    platform: { ar: 'مال المنصة', en: 'the platform’s money', cls: 'border-brand-500/40 bg-brand-primary-soft text-brand-700' },
    tenant: { ar: 'مال العميل، لا المنصة', en: 'the customer’s money, not the platform’s', cls: 'border-warning/40 bg-warning/10 text-warning' },
  }

  const STATE: Record<RevenueStream['status'], { ar: string; en: string }> = {
    live: { ar: 'يعمل', en: 'Live' },
    awaiting_credentials: { ar: 'بانتظار بيانات اعتماد', en: 'Awaiting credentials' },
    not_implemented: { ar: 'غير منفَّذ', en: 'Not implemented' },
  }

  return (
    <div data-testid="revenue-streams" className="grid gap-3">
      {/* The refusal, stated before the figures rather than under them. */}
      <p data-testid="no-combined-total" className="flex items-start gap-2.5 rounded-xl border border-info/30 bg-info/10 px-4 py-3 text-sm text-text-primary">
        <Info size={17} className="mt-0.5 shrink-0 text-info" aria-hidden />
        {ar
          ? 'لا يوجد مجموع واحد لهذه المسارات، وهذا مقصود: جمع اشتراكات المنصة مع فواتير الوكالة يحسب مال العملاء إيرادًا للمنصة، وجمع مدفوعات الطلبات مع فواتير الوكالة يحسب الفاتورة نفسها مرتين.'
          : 'There is no single total across these, deliberately: adding platform subscriptions to agency invoices counts customers’ money as the platform’s revenue, and adding request payments to agency invoices counts the same invoice twice.'}
      </p>

      {q.data.streams.map((s) => (
        <section key={s.key} data-testid={`stream-${s.key}`} className="rounded-2xl border border-border bg-surface p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-heading text-lg font-bold text-text-primary">{ar ? COPY[s.key].name.ar : COPY[s.key].name.en}</h3>
              <p className="mt-0.5 text-xs text-text-muted">{ar ? COPY[s.key].direction.ar : COPY[s.key].direction.en}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${OWNER[s.belongs_to].cls}`}>
                {ar ? OWNER[s.belongs_to].ar : OWNER[s.belongs_to].en}
              </span>
              <span className="rounded-full border border-border bg-surface-secondary px-2.5 py-0.5 text-xs font-semibold text-text-secondary">
                {ar ? STATE[s.status].ar : STATE[s.status].en}
              </span>
            </div>
          </div>

          {/* A subset must announce itself, or a reader adds it to its parent. */}
          {s.subset_of && (
            <p data-testid={`subset-${s.key}`} className="mt-2 text-sm font-semibold text-warning">
              {ar
                ? 'هذه الفواتير جزء من «فواتير الوكالة لعملائها» أعلاه — عرض لها، وليست مالًا إضافيًا. لا تُجمع مع ما فوقها.'
                : 'These invoices are part of «Agency → client invoices» above — a view of them, not extra money. Do not add the two together.'}
            </p>
          )}

          {s.amounts.length > 0 ? (
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {s.amounts.map((a) => (
                <li key={a.currency} className="rounded-xl border border-border bg-surface-secondary px-4 py-3">
                  <span className="text-start tnum block font-heading text-xl font-extrabold text-text-primary">
                    <Num>{a.monthly !== undefined
                      ? `${a.monthly.toLocaleString('en-US')} ${a.currency}`
                      : `${(a.invoiced ?? 0).toLocaleString('en-US')} ${a.currency}`}</Num>
                  </span>
                  <span className="mt-0.5 block text-xs font-semibold text-text-secondary">
                    {a.monthly !== undefined
                      ? (ar ? `شهريًا · ${a.subscriptions} اشتراك` : `per month · ${count(a.subscriptions ?? 0, 'subscription', 'subscriptions')}`)
                      : (ar ? `مُفوتر · ${a.invoices} فاتورة` : `invoiced · ${count(a.invoices ?? 0, 'invoice', 'invoices')}`)}
                  </span>
                  {a.collected !== undefined && (
                    <span className="text-start tnum mt-1 block text-xs text-text-muted">
                      <Num>{(a.collected).toLocaleString('en-US')} {a.currency} {ar ? 'محصَّل' : 'collected'}</Num>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            /* No figure at all rather than a zero — see the note, which says why. */
            <p className="mt-3 rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-text-muted">
              {s.status === 'not_implemented'
                ? (ar ? 'لا يوجد سجل لهذا المسار بعد — لا رقم يُعرض، ولا صفر يُدّعى.' : 'No ledger exists for this stream yet — no figure is shown, and no zero is claimed.')
                : (ar ? 'لا توجد حركة في هذا المسار.' : 'Nothing has moved through this stream.')}
            </p>
          )}

          <p className="mt-3 text-xs leading-relaxed text-text-secondary">{ar ? COPY[s.key].note.ar : COPY[s.key].note.en}</p>
        </section>
      ))}
    </div>
  )
}
