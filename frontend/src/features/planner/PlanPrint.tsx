import { days } from '@/lib/counted'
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
  const src = document.querySelector('[data-testid="plan-print"]')
  if (!src) return
  // Printed from a copy placed directly on <body>, so nothing of the page around it (rails, frames, page height) reaches
  // the file — only the plan.
  const copy = src.cloneNode(true) as HTMLElement
  copy.classList.add('pp-clone')
  copy.removeAttribute('data-testid')
  document.body.appendChild(copy)
  document.body.classList.add('printing-plan')
  const done = () => {
    document.body.classList.remove('printing-plan')
    copy.remove()
    window.removeEventListener('afterprint', done)
  }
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

export function PlanPrint({ ar, plan, second, total, level, currency, objective, industry, start, end, identity }: {
  ar: boolean; plan: Plan; second?: { plan: Plan; objective: Objective } | null; total?: number; level: Level; currency: Currency; objective: Objective; industry: Industry; mode: Mode
  start: string; end: string; identity?: PlannerIdentity
}) {
  const p = plan.levels[level]
  const now = new Date()
  // Riyadh has no daylight saving: UTC+3 all year, written out so the digits are always Latin.
  const r = new Date(now.getTime() + 3 * 3_600_000)
  const iso = r.toISOString().slice(0, 10)
  const stamp = `${periodLabel(iso, iso, ar).split(' – ')[1] ?? iso} ${r.toISOString().slice(11, 16)}`
  const unit = ar ? OBJECTIVE_COPY[objective].unitAr : OBJECTIVE_COPY[objective].unitEn
  const t = (a: string, e: string) => (ar ? a : e)
  const sum = (pl: typeof p, k: 'impressions' | 'clicks') => pl.platforms.reduce((x, r) => x + r[k], 0)
  /** Cost per result; awareness is priced per thousand impressions. */
  const per = (ob: Objective, budget: number, results: number) => (results > 0 ? money(ob === 'awareness' ? (budget / results) * 1000 : budget / results, currency) : '—')
  const renderTable = (pl: typeof p, ob: Objective) => (
        <table className="pp-grid">
          <colgroup><col style={{ width: '17%' }} /><col style={{ width: '15%' }} /><col style={{ width: '12%' }} /><col style={{ width: '11%' }} /><col style={{ width: '15%' }} /><col style={{ width: '12%' }} /><col style={{ width: '18%' }} /></colgroup>
          <thead><tr>
            <th>{t('المنصة', 'Platform')}</th>
            <th className="n">{t('الميزانية التقديرية', 'Est. Budget')}</th>
            <th className="n">{ar ? OBJECTIVE_COPY[ob].costAr : OBJECTIVE_COPY[ob].costEn}</th>
            <th className="n">{t('التكلفة لكل ألف ظهور', 'CPM')}</th>
            <th className="n">{t('الظهور التقديري', 'Est. Impressions')}</th>
            <th className="n">{t('النقرات التقديرية', 'Est. Clicks')}</th>
            <th className="n">{ar ? OBJECTIVE_COPY[ob].ar : `Est. ${OBJECTIVE_COPY[ob].unitEn}`}</th>
          </tr></thead>
          <tbody>
            {pl.platforms.map((r) => (
              <tr key={r.platform}>
                <td>{ar ? PLATFORM_COPY[r.platform].ar : PLATFORM_COPY[r.platform].en}</td>
                <td className="n"><bdi>{money(r.budget, currency)}</bdi></td>
                <td className="n"><bdi>{per(ob, r.budget, r.results.base)}</bdi></td>
                <td className="n"><bdi>{r.impressions > 0 ? money((r.budget / r.impressions) * 1000, currency) : '—'}</bdi></td>
                <td className="n"><bdi>{compact(r.impressions)}</bdi></td>
                <td className="n"><bdi>{compact(r.clicks)}</bdi></td>
                <td className="n"><bdi>{compact(r.results.low)} – {compact(r.results.high)}</bdi></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr>
            <td>{t('الإجمالي', 'Total')}</td>
            <td className="n"><bdi>{money(pl.budget, currency)}</bdi></td>
            <td className="n"><bdi>{per(ob, pl.budget, pl.results.base)}</bdi></td>
            <td className="n"><bdi>{sum(pl,'impressions') > 0 ? money((pl.budget / sum(pl,'impressions')) * 1000, currency) : '—'}</bdi></td>
            <td className="n"><bdi>{compact(sum(pl,'impressions'))}</bdi></td>
            <td className="n"><bdi>{compact(sum(pl,'clicks'))}</bdi></td>
            <td className="n"><bdi>{compact(pl.results.low)} – {compact(pl.results.high)}</bdi></td>
          </tr></tfoot>
        </table>
  )
  const curName = currency === 'SAR' ? t('ريال سعودي', 'Saudi riyal') : t('دولار أمريكي', 'US dollar')
  return (
    <div className="plan-print hidden" dir={ar ? 'rtl' : 'ltr'} data-testid="plan-print">
      {/* BUDGET-PLANNER-PDF-001 — the grammar of «البيان المالي» (backend/resources/views/funding/document.blade.php): A4 landscape,
          brand band, three identity boxes, figure tiles with the first one dark, one grid with a dark header, thin rules and a
          total row, and a fixed footer. No shadow (NO-SHADOW-001). */}
      <style>{`
        .plan-print { --pp-ink:#0b1a16; --pp-muted:#5b6b68; --pp-line:#e4e0d6; --pp-brand:#0d8a6f; --pp-soft:#f7f5f0;
          font-family:'IBM Plex Sans Arabic','Noto Sans Arabic','Segoe UI',system-ui,sans-serif; color:var(--pp-ink); font-size:9.5pt; line-height:1.4; background:#fff; }
        .plan-print .pp-page { width:297mm; padding:10mm 12mm 18mm; position:relative; }
        .plan-print .pp-band { height:3mm; background:var(--pp-brand); position:absolute; top:0; left:0; right:0; }
        .plan-print .pp-id { display:flex; gap:6mm; align-items:stretch; margin-top:2mm; }
        .plan-print .pp-box { flex:1; border:0.3mm solid var(--pp-line); border-radius:2mm; padding:2.5mm 4mm; background:var(--pp-soft); }
        .plan-print .pp-box h1 { margin:0 0 1mm; font-size:17pt; font-weight:800; }
        .plan-print .pp-k { font-size:7.5pt; color:var(--pp-muted); } .plan-print .pp-v { font-size:10pt; font-weight:800; }
        .plan-print .pp-org { display:flex; gap:3mm; align-items:center; } .plan-print .pp-org img { max-height:12mm; max-width:28mm; object-fit:contain; }
        .plan-print .pp-meta { display:flex; flex-wrap:wrap; gap:1mm 6mm; margin-top:1.5mm; font-size:8pt; color:var(--pp-muted); }
        .plan-print .pp-meta b { color:var(--pp-ink); font-weight:700; }
        .plan-print .pp-tiles { display:flex; gap:4mm; margin-top:5mm; }
        .plan-print .pp-tile { flex:1; border:0.3mm solid var(--pp-line); border-radius:2mm; padding:2.5mm 4mm; background:#fff; }
        .plan-print .pp-tile .pp-v { font-size:14pt; }
        .plan-print .pp-tile.dark { background:var(--pp-ink); border-color:var(--pp-ink); color:#fff; }
        .plan-print .pp-tile.dark .pp-k { color:#c9d3d0; }
        .plan-print h2 { margin:6mm 0 0; font-size:11pt; font-weight:800; }
        .plan-print .pp-sub { font-size:8pt; color:var(--pp-muted); }
        .plan-print table.pp-grid { width:100%; border-collapse:collapse; table-layout:fixed; margin-top:3mm; }
        .plan-print .pp-grid th { background:var(--pp-ink); color:#fff; font-size:8.5pt; padding:1.8mm 2.5mm; text-align:start; font-weight:700; }
        .plan-print .pp-grid td { padding:1.8mm 2.5mm; border-bottom:0.2mm solid var(--pp-line); vertical-align:middle; background:#fff; }
        .plan-print .pp-grid th.n, .plan-print .pp-grid td.n { text-align:right; }
        .plan-print .pp-grid td.n bdi { direction:ltr; unicode-bidi:isolate; white-space:nowrap; font-variant-numeric:tabular-nums; }
        .plan-print .pp-grid td:first-child { font-weight:700; }
        .plan-print .pp-grid tfoot td { border-top:0.5mm solid var(--pp-ink); border-bottom:0; font-weight:800; background:var(--pp-soft); }
        .plan-print .pp-note { margin-top:2.5mm; font-size:7.5pt; line-height:1.5; direction:ltr; text-align:left; color:var(--pp-muted); }
        .plan-print .pp-note b { color:#c62828; }
        .plan-print .pp-foot { position:fixed; bottom:5mm; left:12mm; right:12mm; font-size:7.5pt; color:var(--pp-muted); border-top:0.2mm solid var(--pp-line); padding-top:1.5mm; display:flex; justify-content:space-between; gap:6mm; background:#fff; }
        @media screen { .pp-clone { display:none !important; } }
        @media print {
          html:has(body.printing-plan), body.printing-plan { background:#fff !important; }
          body.printing-plan > *:not(.pp-clone) { display:none !important; }
          body.printing-plan .pp-clone { display:block !important; }
          body.printing-plan .pp-clone * { box-shadow:none !important; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
          @page { size:A4 landscape; margin:0; }
        }
      `}</style>
      <div className="pp-page">
        <div className="pp-band" />
        <div className="pp-id">
          <div className="pp-box" style={{ flex: 1.2 }}>
            <h1>{t('خطة الإعلانات المدفوعة', 'Paid Media Plan')}</h1>
            <div className="pp-org">
              {identity?.logoUrl && <img src={identity.logoUrl} alt="" />}
              <div>
                <div className="pp-k">{t('الجهة', 'Organisation')}</div>
                <div className="pp-v">{identity?.org || 'CampaignsHub'}</div>
              </div>
            </div>
          </div>
          <div className="pp-box">
            <div className="pp-k">{t('الهدف والنشاط', 'Objective and business')}</div>
            <div className="pp-v">{ar ? OBJECTIVE_COPY[objective].ar : OBJECTIVE_COPY[objective].en}{second ? ` + ${ar ? OBJECTIVE_COPY[second.objective].ar : OBJECTIVE_COPY[second.objective].en}` : ''} · {ar ? INDUSTRY_COPY[industry].ar : INDUSTRY_COPY[industry].en}</div>
            <div className="pp-meta"><span>{t('مستوى التقدير', 'Estimate level')}: <b>{ar ? LEVEL_COPY[level].ar : LEVEL_COPY[level].en}</b></span></div>
          </div>
          <div className="pp-box">
            <div className="pp-k">{t('فترة الحملة', 'Campaign period')}</div>
            <div className="pp-v">{periodLabel(start, end, ar)}</div>
            <div className="pp-meta"><span>{t('العملة', 'Currency')}: <b>{currency === 'SAR' ? t('ريال سعودي SAR', 'Saudi riyal SAR') : t('دولار أمريكي USD', 'US dollar USD')}</b></span>
              {currency === 'USD' && <span dir="ltr">1 USD = 3.75 SAR</span>}</div>
          </div>
        </div>
        <div className="pp-meta">
          <span>{t('أصدر', 'Issued')}: <b dir="ltr">{stamp}</b> {t('بتوقيت الرياض', 'Riyadh time')}</span>
          <span>{t('بواسطة', 'By')}: <b>{identity?.exporter || '—'}</b></span>
        </div>

        <div className="pp-tiles">
          <div className="pp-tile dark">
            <div className="pp-k">{t('إجمالي الميزانية', 'Total budget')}</div>
            <div className="pp-v"><bdi dir="ltr">{money(total ?? p.budget, currency)}</bdi></div>
          </div>
          <div className="pp-tile">
            <div className="pp-k">{t('المتوقع', 'Expected')} · {unit}</div>
            <div className="pp-v"><bdi dir="ltr">{compact(p.results.low)} – {compact(p.results.high)}</bdi></div>
          </div>
          <div className="pp-tile">
            <div className="pp-k">{t('المنصات', 'Platforms')}</div>
            <div className="pp-v">{p.platforms.length}</div>
          </div>
          <div className="pp-tile">
            <div className="pp-k">{t('مرحلة الاختبار', 'Test phase')}</div>
            <div className="pp-v">{days(plan.test.days, ar ? 'ar' : 'en')}</div>
          </div>
        </div>

        <h2>Total Paid Media Plan</h2>
        <div className="pp-sub">{t(`المبالغ بعملة الخطة (${curName})، والنتائج نطاق تقديري يتأكد بعد مرحلة الاختبار.`, `Amounts in ${curName}; results are an estimated range, confirmed after the test phase.`)}</div>
        {second && <div className="pp-sub"><b>{t('الهدف الأول', 'First goal')}: {ar ? OBJECTIVE_COPY[objective].ar : OBJECTIVE_COPY[objective].en}</b></div>}
        {renderTable(p, objective)}
        {second && (() => { const p2 = second.plan.levels[level]; return (
          <>
            <h2>{t('الهدف الثاني', 'Second goal')} · {ar ? OBJECTIVE_COPY[second.objective].ar : OBJECTIVE_COPY[second.objective].en}</h2>
            {renderTable(p2, second.objective)}
          </>
        ) })()}
        <p className="pp-note"><b>Note:</b> {PLAN_NOTE}</p>

        <div className="pp-foot">
          <span>{t('خطة الإعلانات المدفوعة', 'Paid Media Plan')} · <bdi dir="ltr">{stamp}</bdi></span>
          <span dir="ltr">CampaignsHub — campaignshub.io</span>
        </div>
      </div>
    </div>
  )
}
