import { days } from '@/lib/counted'
import { CampaignsHubLogo } from '@/components/brand/CampaignsHubLogo'
import { compact, money, type Currency, type Industry, type Level, type Mode, type Objective, type Plan } from './engine'
import { INDUSTRY_COPY, LEVEL_COPY, OBJECTIVE_COPY, PLATFORM_COPY, PLAN_NOTE } from './copy'
import type { PlannerIdentity } from './BudgetPlanner'

/**
 * BUDGET-PLANNER-PDF-001 — the plan as a file: the workspace logo, who exported it and when, the «Total Paid Media Plan»
 * card the Owner has sent clients for years, one row per platform, the test phase, and the Owner's note word for word.
 *
 * Printed by the browser (Save as PDF), so the file is made on the reader's machine and nothing about the plan travels to
 * a server. On screen this block is never drawn; printing hides the page and shows only it. No shadow (NO-SHADOW-001).
 */
export function printPlan() {
  document.body.classList.add('printing-plan')
  const done = () => { document.body.classList.remove('printing-plan'); window.removeEventListener('afterprint', done) }
  window.addEventListener('afterprint', done)
  window.print()
}

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function periodLabel(start: string, end: string, ar: boolean): string {
  const a = new Date(`${start}T00:00:00Z`)
  const b = new Date(`${end}T00:00:00Z`)
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return ''
  const m = ar ? MONTHS_AR : MONTHS_EN
  const one = (d: Date) => `${d.getUTCDate()} ${m[d.getUTCMonth()]}`
  return `${one(a)} – ${one(b)} ${b.getUTCFullYear()}`
}

export function PlanPrint({ ar, plan, level, currency, objective, industry, mode, start, end, identity }: {
  ar: boolean; plan: Plan; level: Level; currency: Currency; objective: Objective; industry: Industry; mode: Mode
  start: string; end: string; identity?: PlannerIdentity
}) {
  const p = plan.levels[level]
  const now = new Date()
  // Riyadh has no daylight saving: UTC+3 all year, written out so the digits are always Latin.
  const r = new Date(now.getTime() + 3 * 3_600_000)
  const iso = r.toISOString().slice(0, 10)
  const stamp = `${periodLabel(iso, iso, ar).split(' – ')[1] ?? iso} ${r.toISOString().slice(11, 16)}`
  const unit = ar ? OBJECTIVE_COPY[objective].unitAr : OBJECTIVE_COPY[objective].unitEn
  const head = 'border border-white/70 bg-brand-700 px-3 py-2 text-white'
  const cell = 'border border-white/70 bg-brand-500 px-3 py-2 text-white tabular-nums'
  return (
    <div className="plan-print hidden" dir={ar ? 'rtl' : 'ltr'} data-testid="plan-print">
      <style>{`
        @media print {
          body.printing-plan * { visibility: hidden !important; }
          body.printing-plan .plan-print, body.printing-plan .plan-print * { visibility: visible !important; }
          body.printing-plan .plan-print { display: block !important; position: absolute; inset: 0; background: #fff; color: #111; padding: 24px; }
          body.printing-plan .plan-print * { box-shadow: none !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          @page { size: A4; margin: 12mm; }
        }
      `}</style>
      <header className="flex items-center justify-between border-b border-black/10 pb-3">
        {identity?.logoUrl
          ? <img src={identity.logoUrl} alt="" className="h-12 max-w-[180px] object-contain" />
          : <CampaignsHubLogo locale={ar ? 'ar' : 'en'} variant="compact" />}
        <div className="text-end text-xs leading-5">
          {identity?.org && <div className="font-bold">{identity.org}</div>}
          <div>{ar ? 'العملة' : 'Currency'}: {currency === 'SAR' ? (ar ? 'ريال سعودي SAR' : 'Saudi riyal SAR') : (ar ? 'دولار أمريكي USD' : 'US dollar USD')}</div>
          {currency === 'USD' && <div dir="ltr">1 USD = 3.75 SAR</div>}
        </div>
      </header>

      <h1 className="mt-4 text-xl font-bold">{ar ? 'خطة الإعلانات المدفوعة — Paid Media Plan' : 'Paid Media Plan'}</h1>
      <div className="mt-1 text-sm">
        {ar ? OBJECTIVE_COPY[objective].ar : OBJECTIVE_COPY[objective].en} · {ar ? INDUSTRY_COPY[industry].ar : INDUSTRY_COPY[industry].en}
        {' · '}{ar ? LEVEL_COPY[level].ar : LEVEL_COPY[level].en} · {periodLabel(start, end, ar)}
      </div>

      <table className="mt-4 w-full border-collapse text-center text-sm font-bold" dir="ltr">
        <thead>
          <tr><th colSpan={5} className={`${head} text-lg`}>Total Paid Media Plan</th></tr>
          <tr>
            <th className={head}>Platform</th><th className={head}>Est. Budget</th><th className={head}>Est. Impressions</th>
            <th className={head}>Est. Clicks</th><th className={head}>Est. {OBJECTIVE_COPY[objective].unitEn}</th>
          </tr>
        </thead>
        <tbody>
          {p.platforms.map((r) => (
            <tr key={r.platform}>
              <td className={cell}>{PLATFORM_COPY[r.platform].en}</td>
              <td className={cell}>{money(r.budget, currency, false)}</td>
              <td className={cell}>{compact(r.impressions)}</td>
              <td className={cell}>{compact(r.clicks)}</td>
              <td className={cell}>{compact(r.results.low)} – {compact(r.results.high)}</td>
            </tr>
          ))}
          <tr>
            <td className={cell}>Total Platform</td>
            <td className={cell}>{money(p.budget, currency, false)}</td>
            <td className={cell}>{compact(p.platforms.reduce((s, r) => s + r.impressions, 0))}</td>
            <td className={cell}>{compact(p.platforms.reduce((s, r) => s + r.clicks, 0))}</td>
            <td className={cell}>{compact(p.results.low)} – {compact(p.results.high)}</td>
          </tr>
        </tbody>
      </table>
      <p className="mt-1 text-[11px] leading-4" dir="ltr"><span className="font-bold text-danger">Note:</span> {PLAN_NOTE}</p>

      <div className="mt-5 grid grid-cols-3 gap-3 text-sm">
        <div className="rounded-lg border border-black/10 p-3">
          <div className="text-xs">{ar ? 'المتوقع' : 'Expected'}</div>
          <div className="text-lg font-bold" dir="ltr">{mode === 'budget' ? <>{compact(p.results.base)} <span>{unit}</span></> : money(p.budget, currency, ar)}</div>
        </div>
        <div className="rounded-lg border border-black/10 p-3">
          <div className="text-xs">{ar ? 'مرحلة الاختبار' : 'Test phase'}</div>
          <div className="text-lg font-bold">{days(plan.test.days, ar ? 'ar' : 'en')} · <span dir="ltr">{money(plan.test.budget, currency, ar)}</span></div>
        </div>
        <div className="rounded-lg border border-black/10 p-3">
          <div className="text-xs">{ar ? 'التقدير المؤكد' : 'Confirmed estimate'}</div>
          <div className="text-lg font-bold">{ar ? 'بعد نتائج الاختبار' : 'After the test results'}</div>
        </div>
      </div>

      <footer className="mt-6 flex items-center justify-between border-t border-black/10 pt-2 text-[11px]">
        <span>{ar ? 'صدّرها' : 'Exported by'}: {identity?.exporter || '—'} — {stamp}</span>
        <span dir="ltr">CampaignsHub — campaignshub.io</span>
      </footer>
    </div>
  )
}
