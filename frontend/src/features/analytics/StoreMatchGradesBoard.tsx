import { useState } from 'react'
import { Link2, ShieldAlert } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { ProviderMark } from '@/components/ProviderMark'
import { canonicalPlatform } from '@/lib/platforms'
import { platformColor } from '@/lib/colors'
import { providerLabel } from '@/features/campaigns/labels'
import { num, percent } from './format'
import { Donut } from './StoreDonut'
import type { MatchGrade, StoreMatchPayload } from './storeAnalyticsApi'

/**
 * STORE-MATCH-GRADES-001 (Owner 2026-12-19) — «المطابقة المؤكدة والمحتملة والطلبات غير القابلة للمطابقة».
 *
 * The store's confirmed orders, graded one by one from the evidence their own rows hold: the ring and the strip show how the window's
 * orders divide between the five grades, and each platform's row shows how many of its orders are proven and how many only named.
 * A contested order (evidence from two platforms) belongs to neither and is counted once. The gap between a platform's claim and this
 * grading is a difference of method, never a conclusion that orders were counted twice; only the contested grade says that.
 */
const GRADES: MatchGrade[] = ['confirmed', 'probable', 'contested', 'other', 'unmatched']

const META: Record<MatchGrade, { ar: string; en: string; hintAr: string; hintEn: string; color: string }> = {
  confirmed: { ar: 'مؤكدة', en: 'Confirmed', hintAr: 'منصة مثبتة بمعرّف نقرة أو بحملة مطابقة', hintEn: 'Platform proven by a click id or a matched campaign', color: 'var(--success)' },
  probable: { ar: 'محتملة', en: 'Probable', hintAr: 'اسم منصة في كلمة مصدر فقط', hintEn: 'A platform named in a source word only', color: 'var(--info)' },
  contested: { ar: 'متعارضة', en: 'Contested', hintAr: 'أدلة منصتين مختلفتين لنفس الطلب، فلا تُنسب لأي منهما', hintEn: 'Two platforms’ evidence on one order, given to neither', color: 'var(--warning)' },
  other: { ar: 'مصدر آخر', en: 'Other source', hintAr: 'مصدر ليس منصة إعلانية: نشرة أو كوبون أو موقع محيل', hintEn: 'A source that is not an ad platform', color: 'var(--purple)' },
  unmatched: { ar: 'غير قابلة للمطابقة', en: 'Unmatchable', hintAr: 'لا دليل في الطلب، ولا يُخمَّن له مصدر', hintEn: 'No evidence on the order; no source is guessed', color: 'var(--text-muted)' },
}

export default function StoreMatchGradesBoard({ data, ar }: { data: StoreMatchPayload | undefined; ar: boolean }) {
  const [active, setActive] = useState<string | null>(null)
  if (!data || data.state !== 'ready' || !data.grades) return null

  const T = (a: string, e: string) => (ar ? a : e)
  const peak = Math.max(1, ...data.platforms.map((p) => p.confirmed + p.probable))

  return (
    <section data-testid="store-match-grades" className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-surface p-4">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-extrabold text-text-primary">{T('درجات مطابقة الطلبات', 'Order match grades')}</h3>
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-text-secondary" data-testid="store-match-coverage">
          <Link2 size={13} aria-hidden />{T('تغطية المطابقة', 'Match coverage')} <Num>{data.coverage === null ? '—' : percent(data.coverage, 0)}</Num>
        </span>
      </div>

      <div className="grid items-stretch gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col items-center justify-center gap-3 rounded-2xl bg-surface-secondary/40 p-3">
          <Donut testId="store-match-donut" active={active} onActive={setActive} size="h-36 w-36" total={num(data.orders)} totalLabel={T('طلب مؤكد', 'orders')}
            parts={GRADES.map((g) => ({ key: g, label: ar ? META[g].ar : META[g].en, value: data.grades[g].orders, color: META[g].color }))} />
        </div>

        <ul data-testid="store-match-grade-list" className="flex min-w-0 flex-col justify-center gap-2 lg:col-span-2">
          {GRADES.map((g) => {
            const row = data.grades[g]

            return (
              <li key={g} data-testid={`store-match-grade-${g}`} onMouseEnter={() => setActive(g)} onMouseLeave={() => setActive(null)} title={T(META[g].hintAr, META[g].hintEn)}
                className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-surface-secondary/40 px-3 py-2">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-text-primary">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: META[g].color }} aria-hidden />
                    <span className="truncate">{T(META[g].ar, META[g].en)}</span>
                    {g === 'contested' && row.orders > 0 && <ShieldAlert size={13} className="shrink-0 text-warning" aria-hidden />}
                  </span>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-surface" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${data.orders > 0 ? Math.max(row.orders > 0 ? 2 : 0, (row.orders / data.orders) * 100) : 0}%`, background: META[g].color }} /></span>
                </div>
                <span className="tnum text-xs font-extrabold text-text-primary"><Num>{`${num(row.orders)} · ${percent(data.orders > 0 ? row.orders / data.orders : null, 0)}`}</Num></span>
              </li>
            )
          })}
        </ul>
      </div>

      {data.platforms.length > 0 && (
        <ul data-testid="store-match-platforms" className="flex min-w-0 flex-col gap-3 rounded-2xl bg-surface-secondary/40 p-3">
          {data.platforms.map((p) => {
            const key = canonicalPlatform(p.platform)

            return (
              <li key={p.platform} data-testid={`store-match-platform-${key}`} className="grid min-w-0 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-3">
                <span className="grid size-9 place-items-center rounded-full bg-surface"><ProviderMark provider={key} size={16} bare /></span>
                <div className="flex min-w-0 flex-col gap-1" dir="ltr" title={providerLabel(key, ar ? 'ar' : 'en')}>
                  <span className="flex h-2.5 overflow-hidden rounded-full bg-surface">
                    <span className="h-full" style={{ width: `${(p.confirmed / peak) * 100}%`, background: platformColor(key) }} />
                    <span className="h-full opacity-45" style={{ width: `${(p.probable / peak) * 100}%`, background: platformColor(key) }} />
                  </span>
                </div>
                <span className="tnum text-xs font-bold text-text-secondary"><Num>{`${num(p.confirmed)} + ${num(p.probable)}`}</Num></span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
