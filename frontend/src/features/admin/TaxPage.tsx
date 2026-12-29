import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchInvoiceReview, fetchTax, updateTaxEdition, type TaxEdition } from './api'
import { Num } from '@/components/ui/Num'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { fmtDate } from '@/lib/datetime'
import { useUi } from '@/stores/ui'
import { ReasonedSave } from './ReasonedSave'
import { InfoTip } from '@/components/fit/InfoTip'
import { KpiMini, KpiStrip } from '@/components/fit/KpiMini'
import { FileWarning, FileCheck2, Layers, Percent } from 'lucide-react'

const TREATMENT = {
  basic_15: { ar: 'ضريبة قياسية 15%', en: 'Standard VAT 15%' },
  zero_rated: { ar: 'خاضع بنسبة صفر', en: 'Zero-rated' },
  exempt: { ar: 'معفى', en: 'Exempt' },
  out_of_scope: { ar: 'خارج نطاق الضريبة', en: 'Out of scope' },
  historical_5: { ar: '5% (تاريخي)', en: '5% (historical)' },
} as Record<string, { ar: string; en: string }>

const ISSUE = {
  total_differs_from_charge: { ar: 'إجمالي الفاتورة يختلف عن المبلغ المطلوب', en: 'Total differs from the charge' },
  paid_amount_differs_from_collected: { ar: 'المدفوع المسجّل يختلف عن المحصّل', en: 'Recorded paid ≠ collected' },
  paid_without_collection: { ar: 'مسجّلة مدفوعة دون تحصيل', en: 'Marked paid, not collected' },
  no_tax_treatment: { ar: 'بلا معالجة ضريبية', en: 'No tax treatment' },
} as Record<string, { ar: string; en: string }>

/**
 * `/admin/tax` — PRICING-VAT-002: the VAT treatment and price basis of each catalogue edition, and the invoices that need an
 * accountant. A change applies to new sales only — every subscription keeps the terms it was sold under — and only the legal
 * treatments can be chosen. The review is read-only: it flags documents and changes none.
 */
export function TaxPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const tax = useQuery({ queryKey: ['admin', 'tax'], queryFn: fetchTax })
  const review = useQuery({ queryKey: ['admin', 'tax-review'], queryFn: fetchInvoiceReview })

  return (
    <div data-testid="admin-tax" className="w-full">
      <header className="mb-4">
        <h1 className="flex items-center gap-2 font-heading text-3xl font-extrabold tracking-tight text-text-primary">
          {ar ? 'ضريبة القيمة المضافة' : 'VAT'}
          <InfoTip testid="tax-tip" text={ar ? 'المعالجة الضريبية لكل إصدار من الباقات وهل أسعاره تشمل الضريبة. التغيير يسري على المبيعات الجديدة فقط؛ كل اشتراك قائم يحتفظ بشروطه.'
            : 'The VAT treatment of each catalogue edition and whether its prices include VAT. A change applies to new sales only; every existing subscription keeps its terms.'} />
        </h1>
      </header>
      {tax.data && review.data && (
        <div className="mb-4">
          <KpiStrip cols={4} testid="tax-strip">
            <KpiMini icon={Layers} tone="brand" label={ar ? 'إصدارات الباقات' : 'Catalogue editions'} value={<Num className="tnum">{tax.data.editions.length}</Num>} />
            <KpiMini icon={Percent} tone="info" label={ar ? 'اشتراكات بشروطها' : 'Subscriptions on their terms'} value={<Num className="tnum">{tax.data.editions.reduce((n, e) => n + e.subscriptions_keeping_their_terms, 0)}</Num>} />
            <KpiMini icon={FileCheck2} tone="success" label={ar ? 'فواتير فُحصت' : 'Invoices checked'} value={<Num className="tnum">{review.data.checked}</Num>} />
            <KpiMini icon={FileWarning} tone={review.data.flagged > 0 ? 'warning' : 'neutral'} label={ar ? 'تحتاج مراجعة' : 'Need review'} value={<Num className="tnum">{review.data.flagged}</Num>} />
          </KpiStrip>
        </div>
      )}
      {tax.isPending && <Skeleton className="h-32" />}
      {tax.isError && <ErrorState error={tax.error} ar={ar} title={ar ? 'تعذّر التحميل.' : 'Could not load.'} onRetry={() => void tax.refetch()} />}
      {tax.data && (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 [&>*]:min-w-0 md:[&>*:last-child:nth-child(odd)]:col-span-2">
          {tax.data.editions.map((e) => <EditionCard key={e.id} e={e} ar={ar} treatments={tax.data.treatments.map((t) => t.key)} />)}
        </ul>
      )}
      {(tax.data?.needs_customer_eligibility ?? []).length > 0 && (
        <p data-testid="tax-eligibility-note" className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
          {ar ? 'غير متاحة على مستوى الإصدار: ' : 'Not available for a whole edition: '}
          {(tax.data?.needs_customer_eligibility ?? []).map((t) => (ar ? TREATMENT[t]?.ar : TREATMENT[t]?.en) ?? t).join('، ')}
          {ar ? ' — تعتمد على أهلية العميل (إقامته وإثباتها) ولا تُطبَّق على كتالوج كامل.'
            : ' — each depends on the customer’s eligibility (residence and evidence of it) and never applies to a whole catalogue.'}
        </p>
      )}

      <section data-testid="tax-review" className="mt-6">
        <h2 className="flex items-center gap-2 font-heading text-lg font-bold text-text-primary">
          {ar ? 'فواتير تحتاج مراجعة محاسبية' : 'Invoices for accounting review'}
          <InfoTip testid="tax-review-tip" text={ar ? 'قراءة فقط: لا تُعدَّل أي فاتورة تاريخية تلقائيًا. التصحيح، إن لزم، بإشعار دائن يقرره المحاسب.'
            : 'Read-only: no historical invoice is changed automatically. A correction, if any, is a credit note an accountant decides on.'} />
        </h2>
        {review.data && (
          <>
            <p data-testid="tax-review-summary" className="mt-2 text-xs text-text-secondary">
              {ar ? 'فُحصت' : 'Checked'} <Num>{review.data.checked}</Num> · {ar ? 'تحتاج مراجعة' : 'need review'} <Num>{review.data.flagged}</Num>
            </p>
            {review.data.rows.length > 0 && (
              <ul className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2 [&>*]:min-w-0 md:[&>*:last-child:nth-child(odd)]:col-span-2">
                {review.data.rows.map((r) => (
                  <li key={r.invoice_id} data-testid={`tax-review-${r.number}`} className="flex flex-col gap-2 rounded-2xl border border-warning/40 bg-surface p-3">
                    <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                      <bdi className="font-bold text-text-primary">{r.number}</bdi>
                      <span className="min-w-0 truncate text-xs text-text-secondary">{r.tenant}</span>
                      {r.issued_at && <span className="ms-auto text-xs text-text-muted">{fmtDate(r.issued_at)}</span>}
                    </p>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <span className="rounded-lg bg-surface-secondary px-2 py-1.5">
                        <span className="block text-xs text-text-muted">{ar ? 'الإجمالي' : 'Total'}</span>
                        <Num className="tnum font-bold text-text-primary">{r.total} {r.currency}</Num>
                      </span>
                      <span className="rounded-lg bg-surface-secondary px-2 py-1.5">
                        <span className="block text-xs text-text-muted">{ar ? 'المطلوب' : 'Charged'}</span>
                        {r.charged === null ? <span className="font-bold text-text-muted">—</span> : <Num className="tnum font-bold text-text-primary">{r.charged} {r.currency}</Num>}
                      </span>
                    </div>
                    <p className="flex flex-wrap gap-1">
                      {r.issues.map((i) => (
                        <span key={i} className="rounded-full bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning">{(ar ? ISSUE[i]?.ar : ISSUE[i]?.en) ?? i}</span>
                      ))}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  )
}

const TAX_REASONS = [
  { ar: 'تعليمات هيئة الزكاة والضريبة', en: 'ZATCA guidance' },
  { ar: 'رأي المحاسب', en: 'The accountant’s advice' },
  { ar: 'تصحيح إعداد', en: 'Correcting a setting' },
]

const BASIS: Array<{ key: 'exclusive' | 'inclusive'; ar: string; en: string }> = [
  { key: 'exclusive', ar: 'الأسعار قبل الضريبة (تُضاف عند الدفع)', en: 'Prices exclude VAT (added at payment)' },
  { key: 'inclusive', ar: 'الأسعار شاملة الضريبة', en: 'Prices include VAT' },
]

/**
 * ADMIN-TAX-002 (Owner 2026-12-28: «احتاج تطويرها كاملة جذرية لكل التصنيفات»): each edition is a card with its treatment and its
 * price basis as pressed choices (two lists per row before), the subscriptions that keep their terms, and the reason step.
 */
function EditionCard({ e, ar, treatments }: { e: TaxEdition; ar: boolean; treatments: string[] }) {
  const qc = useQueryClient()
  const [treatment, setTreatment] = useState(e.tax_treatment)
  const [inclusive, setInclusive] = useState(e.prices_include_vat)
  const [reason, setReason] = useState('')
  const save = useMutation({
    mutationFn: (sent: string) => updateTaxEdition(e.id, { tax_treatment: treatment, prices_include_vat: inclusive, reason: sent }),
    /* A reason chosen while the last save was still in flight is the next save's: clear only the one that was sent (ADMIN-SAVE-RACE-001). */
    onSuccess: (_d, sent) => { setReason((r) => (r.trim() === sent ? '' : r)); void qc.invalidateQueries({ queryKey: ['admin', 'tax'] }) },
  })
  const changed = treatment !== e.tax_treatment || inclusive !== e.prices_include_vat
  const live = e.status === 'published'
  const chip = (on: boolean) => `rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-40 ${on ? 'border-brand-gold bg-brand-gold/15 text-brand-gold' : 'border-border text-text-secondary hover:bg-surface-hover'}`

  return (
    <li data-testid={`tax-edition-${e.number}`} className={`flex flex-col gap-3 rounded-2xl border bg-surface p-4 ${changed ? 'border-brand-gold/60' : 'border-border'}`}>
      <div className="flex items-start gap-3">
        <span aria-hidden className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold ${live ? 'bg-brand-500/15 text-brand-500' : 'bg-surface-secondary text-text-muted'}`}>{e.currency}</span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-text-primary">
            <bdi className="truncate" title={e.label}>{e.label}</bdi>
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${live ? 'bg-[var(--positive-background)] text-[var(--positive-foreground)]' : 'bg-surface-secondary text-text-muted'}`}>
              {live ? (ar ? 'يُباع الآن' : 'On sale') : (ar ? 'متوقف عن البيع' : 'Retired')}
            </span>
          </p>
          <p className="text-xs text-text-muted">
            {e.subscriptions_keeping_their_terms === 0
              ? (ar ? 'لا اشتراك قائم على هذا الإصدار' : 'No existing subscription on this edition')
              : ar ? `اشتراكات قائمة تحتفظ بشروطها: ${e.subscriptions_keeping_their_terms}` : `${e.subscriptions_keeping_their_terms === 1 ? '1 existing subscription keeps its terms' : `${e.subscriptions_keeping_their_terms} existing subscriptions keep their terms`}`}
          </p>
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-xs font-semibold text-text-muted">{ar ? 'المعالجة الضريبية' : 'Tax treatment'}</p>
        <span role="radiogroup" aria-label={ar ? 'المعالجة الضريبية' : 'Tax treatment'} data-testid={`tax-treatment-${e.number}`} className="flex flex-wrap gap-1">
          {treatments.map((t) => (
            <button key={t} type="button" role="radio" aria-checked={treatment === t} data-testid={`tax-treatment-${e.number}-${t}`} disabled={save.isPending}
              onClick={() => setTreatment(t)} className={chip(treatment === t)}>
              {(ar ? TREATMENT[t]?.ar : TREATMENT[t]?.en) ?? t}
            </button>
          ))}
        </span>
      </div>
      <div>
        <p className="mb-1.5 text-xs font-semibold text-text-muted">{ar ? 'الأسعار' : 'Prices'}</p>
        <span role="radiogroup" aria-label={ar ? 'الأسعار' : 'Prices'} data-testid={`tax-basis-${e.number}`} className="flex flex-wrap gap-1">
          {BASIS.map((b) => {
            const on = (b.key === 'inclusive') === inclusive
            return (
              <button key={b.key} type="button" role="radio" aria-checked={on} data-testid={`tax-basis-${e.number}-${b.key}`} disabled={save.isPending}
                onClick={() => setInclusive(b.key === 'inclusive')} className={chip(on)}>
                {ar ? b.ar : b.en}
              </button>
            )
          })}
        </span>
      </div>
      <div className="mt-auto border-t border-border pt-3">
        <ReasonedSave ar={ar} reason={reason} onReason={setReason} changed={changed} showReason="when-changed" pending={save.isPending}
          error={save.isError ? toApiError(save.error).message : null} onSave={() => save.mutate(reason.trim())} ready={TAX_REASONS}
          reasonTestid={`tax-reason-${e.number}-pick`} reasonInputTestid={`tax-reason-${e.number}`} saveTestid={`tax-save-${e.number}`} />
      </div>
    </li>
  )
}
