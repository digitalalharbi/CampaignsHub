import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAgencyListScope } from '@/features/agency/scopeAddress'
import { AgencyFit, FitPanel } from '@/components/fit/AgencyFit'
import { FitPaged } from '@/components/fit/FitPaged'
import { TabStrip } from '@/components/fit/TabStrip'
import { Link, useLocation } from 'react-router-dom'
import { AlertTriangle, ArrowLeftRight, CircleDollarSign, FileText, ReceiptText, Wallet } from 'lucide-react'
import { BillingTabs } from './BillingTabs'
import { getFinanceOverview, listReceivables, type FinanceOverview } from './api'
import { PageIntro } from '@/components/ui/PageIntro'
import { StatCard, StatGrid } from '@/components/ui/StatCard'
import { Badge } from '@/components/ui/Badge'
import { EmptyState, Skeleton } from '@/components/ui/States'
import { compact, money } from '@/features/analytics/format'
import { ProgressRing, StatusMixBar } from '@/features/analytics/charts'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'

/**
 * FINANCE-001 — the consolidated finance center. Quotes, invoices and payments were three unrelated
 * lists; this page answers the questions a finance owner actually asks: how much is owed, how late is
 * it, and how much of what we invoiced did we really collect.
 *
 * Honesty rules made visible here: outstanding money is derived from invoices (total − paid), a pending
 * or failed payment is shown in its own bucket and never counted as collected, and the collection rate
 * is blank rather than 0% when nothing has been invoiced.
 */

const QUOTE_STATUS: Record<string, { ar: string; en: string }> = {
  draft: { ar: 'مسودة', en: 'Draft' }, sent: { ar: 'مُرسل', en: 'Sent' }, approved: { ar: 'معتمد', en: 'Approved' },
  rejected: { ar: 'مرفوض', en: 'Rejected' }, expired: { ar: 'منتهٍ', en: 'Expired' },
}
const INVOICE_STATUS: Record<string, { ar: string; en: string }> = {
  draft: { ar: 'مسودة', en: 'Draft' }, issued: { ar: 'صادرة', en: 'Issued' }, sent: { ar: 'مُرسلة', en: 'Sent' },
  partially_paid: { ar: 'مدفوعة جزئيًا', en: 'Partly paid' },
  paid: { ar: 'مدفوعة', en: 'Paid' }, overdue: { ar: 'متأخرة', en: 'Overdue' }, cancelled: { ar: 'ملغاة', en: 'Cancelled' },
}
const PAYMENT_STATUS: Record<string, { ar: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  succeeded: { ar: 'ناجحة', tone: 'success' },
  pending: { ar: 'قيد الانتظار', tone: 'warning' },
  awaiting_provider_credentials: { ar: 'بانتظار مزوّد دفع', tone: 'warning' },
  failed: { ar: 'فاشلة', tone: 'danger' },
  refunded: { ar: 'مستردة', tone: 'neutral' },
}

/**
 * The invoice states' colours, cycled.
 *
 * A state is a CATEGORY, not a degree: «sent» is not worse than «draft», and a severity ramp across
 * them would be the chart asserting a judgement the data does not make. The ageing bands below are
 * the opposite case and carry an explicit ramp for exactly that reason.
 */
const INVOICE_TONES = ['brand', 'info', 'success', 'warning', 'danger'] as const

const AGING_LABEL: Array<[keyof FinanceOverview['aging'], string, string, string]> = [
  ['current', 'غير مستحقة بعد', 'Not due yet', 'bg-success'],
  ['d1_30', 'متأخرة 1–30 يومًا', '1–30 days late', 'bg-warning'],
  ['d31_60', 'متأخرة 31–60 يومًا', '31–60 days late', 'bg-orange-500'],
  ['d61_90', 'متأخرة 61–90 يومًا', '61–90 days late', 'bg-danger'],
  ['d90_plus', 'متأخرة أكثر من 90 يومًا', 'More than 90 days late', 'bg-red-800'],
]

export function FinanceOverviewPage() {
  const ar = useUi((u) => u.locale) === 'ar'
  const canView = useAuth((s) => s.hasPermission('billing.view'))

  const { clientId } = useAgencyListScope()
  const overview = useQuery({ queryKey: ['finance-overview', ...(clientId === null ? [] : [clientId])], queryFn: () => getFinanceOverview(clientId), enabled: canView })
  const receivables = useQuery({ queryKey: ['finance-receivables', ...(clientId === null ? [] : [clientId])], queryFn: () => listReceivables(clientId), enabled: canView })
  /* AF2 — under /agency the page fits the screen: the collection shape, the status breakdown and the collection list are three tabs. */
  const fit = useLocation().pathname.startsWith('/agency')
  const [tab, setTab] = useState<'shape' | 'status' | 'list'>('shape')

  if (!canView) {
    return <EmptyState title={ar ? 'لا تملك صلاحية الاطلاع على المالية' : 'You may not view finance'} description={ar ? 'تحتاج صلاحية billing.view لعرض هذه الصفحة.' : 'This page needs the billing.view permission.'} />
  }

  const d = overview.data
  // FX-APPLY-001 — the totals' own currency (from the server), never a guessed «SAR».
  const cur = d?.currency ?? null
  const agingTotal = d ? Object.values(d.aging).reduce((a, b) => a + b, 0) : 0

  return (
    <AgencyFit className="space-y-4" testid="finance-fit">
      {/*
        UX-PAGE-HERO-001 — the shared head (§44).

        The four figures stay where they are rather than moving into the hero slot: they are behind
        this page's loading and error branches, which draw a skeleton row and a failure panel in
        their place. Lifting them into the header would mean the header itself changing shape while
        the request is in flight, and a page whose title block jumps is worse than one whose figures
        arrive a moment after it.
      */}
      <PageIntro
        testid="finance-intro"
        title={ar ? 'المالية' : 'Finance'}
        purpose={ar
          ? 'صورة موحّدة لعروض الأسعار والفواتير والتحصيل — المبالغ المستحقة محسوبة من الفواتير نفسها، ولا يُحتسب أي مبلغ محصَّلًا قبل تأكيد الدفع.'
          : 'One view of quotes, invoices and collection — what is outstanding is computed from the invoices themselves, and nothing counts as collected until the payment is confirmed.'}
      />

      <BillingTabs />

      {overview.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : overview.isError || !d ? (
        <EmptyState title={ar ? 'تعذّر تحميل ملخص المالية' : 'The finance summary could not be loaded'} description={ar ? 'حاول تحديث الصفحة.' : 'Try refreshing the page.'} />
      ) : (
        <>
          {/* Headline KPIs */}
          <StatGrid>
            <Kpi
              icon={FileText} label={ar ? 'عروض معتمدة' : 'Approved quotes'} value={money(d.quotes.approved_total, cur)}
              sub={ar ? `${d.quotes.count} عرضًا بإجمالي ${compact(d.quotes.total)}` : `${d.quotes.count} quotes totalling ${compact(d.quotes.total)}`} to="/app/billing/quotes"
            />
            <Kpi
              icon={ReceiptText} label={ar ? 'إجمالي الفواتير' : 'Invoices total'} value={money(d.invoices.total, cur)}
              sub={ar ? `${d.invoices.count} فاتورة` : `${d.invoices.count} invoices`} to="/app/billing/invoices"
            />
            <Kpi
              icon={Wallet} label={ar ? 'المحصَّل' : 'Collected'} value={money(d.invoices.collected, cur)} tone="success"
              sub={d.invoices.collection_rate !== null
                ? (ar ? `نسبة التحصيل ${Math.round(d.invoices.collection_rate * 100)}%` : `${Math.round(d.invoices.collection_rate * 100)}% collected`)
                : (ar ? 'لا توجد فواتير بعد لحساب النسبة' : 'No invoices yet to compute a rate')}
            />
            <Kpi
              icon={CircleDollarSign} label={ar ? 'المستحق غير المحصَّل' : 'Outstanding'} value={money(d.invoices.outstanding, cur)}
              tone={d.invoices.outstanding > 0 ? 'warning' : undefined}
              sub={d.invoices.overdue_count > 0
                ? (ar ? `${d.invoices.overdue_count} فاتورة متأخرة` : `${d.invoices.overdue_count} overdue`)
                : (ar ? 'لا فواتير متأخرة' : 'Nothing overdue')}
            />
          </StatGrid>

          {/*
            VIZ-FINANCE-001 — how much of what was billed has come back, and the state it is in.

            Both halves were already on the page as text: a «60% collected» sub-line on a card, and
            three lists of state → count and total. What neither could do is show the SHAPE — that
            most of the money is in one state, or that the collected share is a sliver — which is the
            thing somebody opens a receivables page to see.
          */}
          {fit && (
            <TabStrip
              label={ar ? 'أقسام المالية' : 'Finance sections'}
              testid="finance-tabs"
              active={tab}
              onChange={(k) => setTab(k as 'shape' | 'status' | 'list')}
              items={[
                { key: 'shape', label: ar ? 'التحصيل والأعمار' : 'Collection & ageing' },
                { key: 'status', label: ar ? 'توزيع الحالات' : 'Status breakdown' },
                { key: 'list', label: ar ? 'قائمة التحصيل' : 'Collection list', count: (receivables.data ?? []).length },
              ]}
            />
          )}
          <FitPanel className={fit ? '' : 'space-y-4'}>
          {(!fit || tab === 'shape') && (
          <>
          <section className="grid gap-4 lg:grid-cols-[auto_1fr]" data-testid="collection-shape">
            <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-small)]">
              <h2 className="mb-3 font-bold text-text-primary">{ar ? 'نسبة التحصيل' : 'Collection rate'}</h2>
              {d.invoices.collection_rate !== null ? (
                <div data-testid="collection-ring">
                  <ProgressRing
                    value={d.invoices.collection_rate}
                    sublabel={ar ? 'من المفوتر' : 'of what was billed'}
                    tone={d.invoices.collection_rate >= 0.8 ? 'success' : d.invoices.collection_rate >= 0.5 ? 'warning' : 'danger'}
                  />
                </div>
              ) : (
                /*
                 * Null is not zero, and the payload says so in its own comment: the rate is null when
                 * nothing was invoiced. A ring at 0% would say «none of it was collected» about a
                 * period in which nothing was billed — a failing grade for an empty month.
                 */
                <p data-testid="collection-rate-absent" className="max-w-[200px] text-center text-sm text-text-muted">
                  {ar
                    ? 'لا توجد فواتير في هذه الفترة، فلا نسبة تحصيل لها.'
                    : 'Nothing was invoiced in this period, so there is no rate to state.'}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-small)]">
              <h2 className="mb-1 font-bold text-text-primary">{ar ? 'أين يقف المال المفوتر' : 'Where the invoiced money stands'}</h2>
              <p className="mb-3 text-sm text-text-secondary">
                {ar ? 'حصة كل حالة من إجمالي ما تمّت فوترته.' : 'Each state’s share of everything invoiced.'}
              </p>
              {/*
                The TOTAL is the denominator, not the sum of the states. An invoice in a state this
                build has no label for still holds real money, and summing the labelled ones would
                redefine «everything invoiced» as «the part we have names for» — every share then too
                large. The bar names that remainder instead, and refuses outright if the states
                somehow exceed the total.
              */}
              <StatusMixBar
                testId="invoice-states"
                ar={ar}
                label={ar ? 'المفوتر' : 'Invoiced'}
                total={d.invoices.total}
                format={(v) => money(v, cur)}
                residualLabel={ar ? 'حالات أخرى' : 'Other states'}
                bands={Object.entries(d.invoices.by_status).map(([key, bucket], i) => ({
                  key,
                  label: INVOICE_STATUS[key] ? (ar ? INVOICE_STATUS[key].ar : INVOICE_STATUS[key].en) : key,
                  count: bucket.total,
                  tone: INVOICE_TONES[i % INVOICE_TONES.length],
                }))}
              />
            </div>
          </section>

          {/* Aging — where the outstanding money actually sits. */}
          <section className="rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-small)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-text-primary">{ar ? 'أعمار الديون' : 'Debt ageing'}</h2>
              {/*
                NUMBER-PRESENTATION-001 — the figure is marked, not the sentence.

                «الإجمالي 47.5K SAR» rendered as «47.5الإجمالي K SAR»: an unmarked amount with a
                currency after it is reordered by the bidi algorithm, and it splits around the Arabic
                word beside it. Marking the WHOLE line `ltr` would put the label on the wrong side
                instead, so only the amount carries the direction.
              */}
              <span className="text-sm text-text-secondary">
                {ar ? 'الإجمالي' : 'Total'} <Num className="tnum">{money(agingTotal, cur)}</Num>
              </span>
            </div>
            {/*
              VIZ-FINANCE-001 — the same divided bar the rest of the product uses.

              This drew its own: a flex track, a span per band, a percentage width and a legend
              underneath. It was correct, and that was never the objection — the objection is that it
              was a second copy of `StatusMixBar`'s contract WITHOUT its refusals. Bands exceeding
              their total normalised silently here; on the canonical bar that is a contradiction and
              it declines. Over money, that refusal is the one that matters: shares computed on an
              incomplete denominator are every figure too large, and they look exactly like correct ones.

              The bands carry explicit fills rather than semantic tones, because ageing is an ORDERED
              ramp of five steps and the semantic set has four names. Telling a reader that money 40
              days late and money 80 days late are the same thing is the one judgement this card exists
              to make.
            */}
            <div className="mt-3">
              <StatusMixBar
                testId="aging"
                ar={ar}
                label={ar ? 'المستحق غير المحصَّل' : 'Outstanding'}
                total={agingTotal}
                format={(v) => money(v, cur)}
                bands={AGING_LABEL.map(([key, labelAr, labelEn, color]) => ({
                  key,
                  label: ar ? labelAr : labelEn,
                  count: d.aging[key],
                  tone: 'neutral' as const,
                  fill: color,
                }))}
              />
            </div>
          </section>
          </>
          )}
          <div className={fit ? 'grid gap-4 lg:grid-cols-1' : 'grid gap-4 lg:grid-cols-2'}>
            {/* Status breakdowns — every state shown as recorded, including the awkward ones. */}
            {(!fit || tab === 'status') && (
            <section className="space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-small)]">
              <h2 className="font-bold text-text-primary">{ar ? 'توزيع الحالات' : 'Status breakdown'}</h2>
              <StatusList title={ar ? 'عروض الأسعار' : 'Quotes'} buckets={d.quotes.by_status} labels={QUOTE_STATUS} currency={cur} />
              <StatusList title={ar ? 'الفواتير' : 'Invoices'} buckets={d.invoices.by_status} labels={INVOICE_STATUS} currency={cur} />
              <div>
                <h3 className="text-xs font-bold text-text-secondary">{ar ? 'المدفوعات' : 'Payments'}</h3>
                {Object.keys(d.payments.by_status).length === 0 ? (
                  <p className="mt-1 text-xs text-text-muted">{ar ? 'لا توجد محاولات دفع مسجّلة.' : 'No payment attempts recorded.'}</p>
                ) : (
                  <ul className="mt-1.5 space-y-1">
                    {Object.entries(d.payments.by_status).map(([status, b]) => {
                      const meta = PAYMENT_STATUS[status] ?? { ar: status, tone: 'neutral' as const }
                      return (
                        <li key={status} className="flex items-center justify-between gap-2 rounded-lg bg-surface-secondary px-2.5 py-1.5 text-sm">
                          <span className="flex items-center gap-2"><Badge tone={meta.tone}>{meta.ar}</Badge><span className="tnum text-text-muted">×{b.count}</span></span>
                          <span className="tnum font-semibold text-text-primary">{money(b.total, cur)}</span>
                        </li>
                      )
                    })}
                  </ul>
                )}
                <p className="mt-1.5 text-[11px] text-text-muted">
                  {ar
                    ? `يُحتسب ضمن المحصَّل ما نجح فعليًا فقط (${money(d.payments.succeeded_total, cur)}) — المعلّق والفاشل يظهران في خانتيهما ولا يُضافان للإيراد.`
                    : `Only what actually succeeded counts as collected (${money(d.payments.succeeded_total, cur)}) — pending and failed are shown in their own columns and never added to revenue.`}
                </p>
              </div>
            </section>
            )}
            {/* Collections worklist — ordered by how late each invoice is. */}
            {(!fit || tab === 'list') && (
            <section className="rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-small)]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-bold text-text-primary">{ar ? 'قائمة التحصيل' : 'Collection list'}</h2>
                <Link to="/app/billing/invoices" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">
                  {ar ? 'كل الفواتير' : 'All invoices'} <ArrowLeftRight size={13} />
                </Link>
              </div>
              {receivables.isLoading ? (
                <Skeleton className="mt-3 h-40" />
              ) : (receivables.data ?? []).length === 0 ? (
                <p className="mt-3 text-sm text-text-muted">{ar ? 'لا توجد فواتير مستحقة — كل ما صدر تم تحصيله.' : 'Nothing is outstanding — everything issued has been collected.'}</p>
              ) : (
                <FitPaged
                  items={receivables.data ?? []}
                  itemHeight={56}
                  rowKey={(r) => String(r.id)}
                  render={(r) => (
                    <div className="flex h-full flex-wrap items-center justify-between gap-2 overflow-hidden rounded-xl border border-border px-2.5 py-1.5">
                      <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-text-primary">{r.number}</span>
                    <span className="block text-[11px] text-text-muted">{r.client ?? '—'} · {ar ? 'استحقاق' : 'due'} {r.due_date ?? (ar ? 'غير محدد' : 'not set')}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {r.days_late > 0 && (
                      <Badge tone={r.days_late > 60 ? 'danger' : 'warning'}>
                        <AlertTriangle size={11} /> {ar ? 'متأخرة' : 'late by'} <span className="tnum">{r.days_late}</span> {ar ? 'يومًا' : 'days'}
                      </Badge>
                    )}
                    <span className="tnum font-bold text-text-primary">{money(r.due, r.currency)}</span>
                  </span>
                    </div>
                  )}
                  ar={ar}
                  testid="receivables-fit"
                  fallback={() => (
                <ul data-testid="receivables" className="mt-3 space-y-2">
                      {(receivables.data ?? []).slice(0, 8).map((r) => (
                        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-2.5">
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-text-primary">{r.number}</span>
                            <span className="block text-[11px] text-text-muted">{r.client ?? '—'} · {ar ? 'استحقاق' : 'due'} {r.due_date ?? (ar ? 'غير محدد' : 'not set')}</span>
                          </span>
                          <span className="flex items-center gap-2">
                            {r.days_late > 0 && (
                              <Badge tone={r.days_late > 60 ? 'danger' : 'warning'}>
                                <AlertTriangle size={11} /> {ar ? 'متأخرة' : 'late by'} <span className="tnum">{r.days_late}</span> {ar ? 'يومًا' : 'days'}
                              </Badge>
                            )}
                            <span className="tnum font-bold text-text-primary">{money(r.due, r.currency)}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                />
              )}
            </section>
            )}
          </div>
          </FitPanel>
        </>
      )}
    </AgencyFit>
  )
}

/**
 * UX-KPI-PRESENTATION-001 — the finance headline is the product's card now, not this page's.
 *
 * What is left here is what actually belongs to finance: which icon names the figure, which tone it
 * carries, and where pressing it goes. The size of the number, the size of the label, the padding
 * and the height are the shared card's — this page's copy had a 14px label against the product's
 * 13px and its own padding, so a finance row and a dashboard row did not line up.
 */
function Kpi({ icon: Icon, label, value, sub, tone, to }: {
  icon: typeof Wallet; label: string; value: string; sub?: string
  tone?: 'success' | 'warning'; to?: string
}) {
  const card = (
    <StatCard
      label={<><Icon size={15} className="shrink-0" /> {label}</>}
      value={value}
      hint={sub}
      tone={tone ?? 'neutral'}
    />
  )

  return to ? <Link to={to} className="block h-full transition-colors hover:opacity-90">{card}</Link> : card
}

function StatusList({ title, buckets, labels, currency }: {
  title: string; buckets: Record<string, { count: number; total: number }>; labels: Record<string, { ar: string; en: string }>; currency: string | null
}) {
  const ar = useUi((u) => u.locale) === 'ar'
  const entries = Object.entries(buckets)
  return (
    <div>
      <h3 className="text-xs font-bold text-text-secondary">{title}</h3>
      {entries.length === 0 ? (
        <p className="mt-1 text-xs text-text-muted">{ar ? 'لا توجد سجلات.' : 'No records.'}</p>
      ) : (
        <ul className="mt-1.5 space-y-1">
          {entries.map(([status, b]) => (
            <li key={status} className="flex items-center justify-between gap-2 rounded-lg bg-surface-secondary px-2.5 py-1.5 text-sm">
              <span className="flex items-center gap-2">
                <span className="font-medium text-text-primary">{labels[status] ? (ar ? labels[status].ar : labels[status].en) : status}</span>
                <span className="tnum text-text-muted">×{b.count}</span>
              </span>
              <span className="tnum font-semibold text-text-primary">{money(b.total, currency)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
