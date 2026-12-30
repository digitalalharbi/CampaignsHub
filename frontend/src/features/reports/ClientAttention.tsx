import { portfolioBudget } from '@/lib/money/portfolioBudget'
import { ProviderMark } from '@/components/ProviderMark'
import { Num } from '@/components/ui/Num'
import { moneyExact } from '@/features/analytics/format'
import { platformColor } from '@/features/analytics/platformColor'
import { canonicalPlatform } from '@/lib/platforms'
import { providerLabel } from '@/features/campaigns/labels'
import type { LivePayload } from './api'
import type { Locale } from '@/stores/ui'

/**
 * CLIENT-FACING-PRESENTATION-001 — the last three blocks of the composition.
 *
 * The client link answered «what was spent», «what was achieved», «at what cost», «what moved» and
 * «where», and then stopped. It never answered the sixth question, which is the one a client acts
 * on: **what needs attention.** A report that ends at the figures leaves the reader to work out
 * which of them is a problem, which is the work they were paying somebody else to do.
 *
 * Three blocks, in the order the requirement names them:
 *
 *   1. **budget status** — plan against spend, per PLATFORM, with pace;
 *   2. **alerts that need a decision** — derived from that pacing rather than from a second engine,
 *      because a client alert that disagreed with the agency's own budget screen would be worse than
 *      no alert;
 *   3. **concise actions** — each one carrying the figure it came from.
 *
 * ## Nothing here is invented
 *
 * Every sentence is a restatement of a number already on the page. An «action» with no figure behind
 * it is advice, and advice a client cannot check is advice they are right to ignore. Where the money
 * could not be compared — a withheld or mixed-currency scope — the row simply does not produce an
 * alert, because «this campaign is overspending» computed from a figure the product refused to state
 * is exactly the fabrication the money contract exists to prevent.
 *
 * ## Why the rows are platforms
 *
 * They were campaigns, by internal name, until CLIENT-REPORT-ENTITY-BOUNDARY-001: a client link may
 * state what their money did and not how the agency arranged it. The alert survives the fold — «Meta
 * is spending ahead of plan» is the same decision as «this campaign is», and it is the decision the
 * reader can actually take to the person running it. The pace itself is now computed server-side per
 * platform, and it REFUSES where a platform's spend is not all against a stated plan, so a bucket
 * that would once have produced a confident ratio out of half a plan produces no finding at all.
 */
type BudgetRow = NonNullable<LivePayload['budget']>[number]

/** Ahead of plan by more than a tenth: enough to matter, not so tight that normal variance trips it. */
const AHEAD = 1.1

/** Behind plan by more than a fifth — a campaign that will not spend what was set aside for it. */
const BEHIND = 0.8

/**
 * How much of the plan has to be at stake before a campaign is worth a client's attention.
 *
 * Without it this block listed fourteen findings for fifteen campaigns — every small campaign that
 * drifted a few hundred off plan got its own sentence, and a list that flags everything flags
 * nothing. The bar is the MONEY at stake as a share of the whole plan, not the ratio: a campaign at
 * half its pace on a two-thousand budget is noise beside one at ninety per cent of a forty-thousand
 * one, and the ratio cannot tell them apart.
 */
const MATERIAL = 0.05

/** A client reads a short list. What does not fit is counted, not dropped silently. */
const SHOWN = 5

export function ClientAttention({
  payload,
  currency,
  locale,
}: {
  payload: LivePayload
  currency: string | null
  locale: Locale
}) {
  const ar = locale === 'ar'
  const rows = (payload.budget ?? []).filter((r) => r.budget !== null && r.budget > 0)

  if (rows.length === 0) return null

  const name = (r: BudgetRow): string => providerLabel(r.provider ?? '', locale)

  /*
   * REPORT-BUDGET-ONE-CURRENCY-001 — each figure wears the unit the server stated for IT.
   *
   * One unit used to be read for the whole block, from the budget alone, and printed on the spend too: a spend of 291 dollars
   * beside a riyal limit read «SAR 291». The server now states both in one currency; where it could not, the two differ and
   * each says its own.
   */
  const limitUnit = (r: BudgetRow) => r.budget_currency ?? r.spent_currency ?? currency
  const spentUnit = (r: BudgetRow) => r.spent_currency ?? (r.consumed_pct === null ? currency : limitUnit(r))

  /*
   * A platform only produces a finding when its pace could actually be computed.
   *
   * `pace` is null wherever the money contract refused to compare — a withheld spend, a
   * mixed-currency scope. Producing «overspending» from a figure the product would not print is the
   * fabrication the contract exists to prevent, and a client has no way to catch it.
   */
  /*
   * The money each finding is ABOUT — overspend for a platform running hot, the plan it will not
   * reach for one running cold. It is what ranks the list and what the bar is measured against, so a
   * finding a client reads is always the one with the most of their money behind it.
   */
  /*
   * The denominator is the COMPARABLE plan, not every row with a number on it.
   *
   * `material()` asks «is this finding worth a client's attention», as a share of the money in play.
   * Summed across rows the aggregator refused to compare — a platform in another currency, a partial
   * spend — that share is measured against a denominator adding riyals to dollars, and the threshold
   * then admits or hides findings for a reason nobody chose.
   *
   * `portfolioBudget` is the same rule the campaigns overview, the client rollup and the report's own
   * budget slide use. A plan it cannot state leaves nothing material, which is the honest outcome:
   * without a denominator there is no share to threshold on.
   */
  const plan = portfolioBudget(rows).budget ?? 0
  const material = (stake: number) => plan > 0 && stake / plan >= MATERIAL

  const ahead = rows
    .filter((r) => r.pace !== null && r.pace > AHEAD)
    .map((r) => ({ row: r, stake: Math.max(0, (r.spent ?? 0) - (r.budget ?? 0)) }))
    .filter((f) => material(f.stake))

  const behind = rows
    .filter((r) => r.pace !== null && r.pace < BEHIND)
    .map((r) => ({ row: r, stake: Math.max(0, (r.budget ?? 0) - (r.spent ?? 0)) }))
    .filter((f) => material(f.stake))

  const byStake = (a: { stake: number }, b: { stake: number }) => b.stake - a.stake

  const findings = [
    ...ahead.sort(byStake).map(({ row: r }) => ({
      key: `ahead-${r.provider}`,
      tone: 'warning' as const,
      text: ar
        ? `الإنفاق على ${name(r)} أسرع من الخطة (${(r.pace ?? 0).toFixed(2)}×) — قد تنفد الميزانية قبل نهاية الفترة.`
        : `Spending on ${name(r)} is ahead of plan (${(r.pace ?? 0).toFixed(2)}×) — its budget may run out before the period ends.`,
    })),
    ...behind.sort(byStake).map(({ row: r }) => ({
      key: `behind-${r.provider}`,
      tone: 'muted' as const,
      text: ar
        ? `الإنفاق على ${name(r)} أبطأ من الخطة (${(r.pace ?? 0).toFixed(2)}×) — قد لا تُستهلك الميزانية.`
        : `Spending on ${name(r)} is behind plan (${(r.pace ?? 0).toFixed(2)}×) — it may not use its budget.`,
    })),
  ]

  const shown = findings.slice(0, SHOWN)
  const rest = findings.length - shown.length

  return (
    <section className="mt-6 flex flex-col gap-4" data-testid="live-attention">
      <div>
        <h3 className="text-base font-bold text-text-primary">{ar ? 'حالة الميزانية' : 'Budget status'}</h3>
        {/*
          BUDGET-PLATFORM-LIFETIME-001 — Owner 2026-12-03: one card per platform — its own lifetime limit, what it spent against it,
          what remains and the pace. Owner 2026-12-30: the spend and the remaining each on a line of its own, out of the limit.
        */}
        <ul data-testid="live-budget-platforms" className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {rows.map((r) => {
            const used = r.consumed_pct === null ? null : Math.max(0, r.consumed_pct)
            const over = used !== null && used > 1
            const tone = r.pace === null ? '' : r.pace > AHEAD ? 'text-warning bg-warning/15' : r.pace < BEHIND ? 'text-info bg-info/15' : 'text-success bg-success/15'
            const colour = platformColor(canonicalPlatform(r.provider))
            return (
              <li key={r.provider} data-testid={`live-budget-${r.provider}`} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 font-bold text-text-primary">
                    <ProviderMark provider={r.provider} size={20} bare />
                    <span className="truncate">{name(r)}</span>
                  </span>
                  {r.pace !== null && (
                    <span className={`tnum shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${tone}`} title={ar ? 'الوتيرة' : 'Pace'}>
                      {ar ? 'الوتيرة' : 'Pace'} <Num>{`${r.pace.toFixed(2)}×`}</Num>
                    </span>
                  )}
                </div>
                <div className="flex items-baseline justify-between gap-2 rounded-lg bg-surface-secondary px-3 py-2">
                  <span className="text-xs text-text-muted">{r.basis === 'lifetime_cap' ? (ar ? 'حد المنصة' : 'Platform limit') : (ar ? 'الميزانية' : 'Budget')}</span>
                  <span className="tnum text-lg font-extrabold text-text-primary"><Num>{moneyExact(r.budget, limitUnit(r))}</Num></span>
                </div>
                <dl className="flex flex-col gap-3">
                  <BudgetLine
                    id="spent"
                    label={ar ? 'الإنفاق' : 'Spent'}
                    amount={moneyExact(r.spent, spentUnit(r))}
                    share={used}
                    colour={over ? 'var(--danger)' : colour}
                    danger={over}
                  />
                  <BudgetLine
                    id="remaining"
                    label={ar ? 'المتبقي من الحد' : 'Remaining'}
                    amount={moneyExact(r.remaining, limitUnit(r))}
                    share={used === null ? null : 1 - used}
                    colour="var(--brand-500)"
                    danger={over}
                  />
                </dl>
              </li>
            )
          })}
        </ul>
      </div>

      {/*
        «Nothing needs you» is a RESULT, and a report that cannot say it teaches its reader that the
        section is decorative. It is said once, here, rather than as an empty table.
      */}
      <div data-testid="live-attention-findings">
        <h3 className="text-base font-bold text-text-primary">
          {ar ? 'ما يحتاج قرارًا' : 'What needs a decision'}
        </h3>
        {findings.length === 0 ? (
          <p className="mt-1 text-sm text-text-secondary" data-testid="live-attention-clear">
            {ar
              ? 'لا شيء يستدعي قرارًا الآن — كل منصة ضمن خطة إنفاقها.'
              : 'Nothing needs a decision right now — every platform is within its spending plan.'}
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {shown.map((f) => (
              <li
                key={f.key}
                data-testid={`live-attention-${f.tone}`}
                className={`rounded-xl border p-3 text-sm ${
                  f.tone === 'warning'
                    ? 'border-warning/40 bg-[var(--warning-background)] text-warning'
                    : 'border-border bg-surface-secondary text-text-secondary'
                }`}
              >
                {f.text}
              </li>
            ))}
            {rest > 0 && (
              <li className="text-sm text-text-secondary" data-testid="live-attention-rest">
                {ar
                  ? `و${rest} منصة أخرى خارج خطة إنفاقها — التفصيل في الجدول أعلاه.`
                  : `And ${rest} more off their spending plan — the detail is in the table above.`}
              </li>
            )}
          </ul>
        )}
      </div>
    </section>
  )
}

/** One figure of the limit: its amount, its share of the limit and that share drawn. No share stated means no bar drawn. */
function BudgetLine({ id, label, amount, share, colour, danger }: { id: string; label: string; amount: string; share: number | null; colour: string; danger: boolean }) {
  const percent = share === null ? null : Math.round(share * 100)
  return (
    <div data-testid={`live-budget-line-${id}`}>
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="flex flex-col gap-1.5">
        <span className="flex items-baseline justify-between gap-2">
          <span className={`tnum text-lg font-extrabold ${danger ? 'text-danger' : 'text-text-primary'}`}><Num>{amount}</Num></span>
          {percent !== null && <span className={`tnum shrink-0 text-sm font-bold ${danger ? 'text-danger' : 'text-text-secondary'}`}><Num>{`${percent}%`}</Num></span>}
        </span>
        {percent !== null && (
          <span className="block h-2.5 w-full overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
            <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, Math.max(0, percent))}%`, background: colour }} />
          </span>
        )}
      </dd>
    </div>
  )
}
