import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { REPORT_NOTE } from '@/features/reports/reportFooter'

/**
 * DISCLAIMER-ALWAYS-VISIBLE-001 (Owner 2026-12-19, permanent) — the approved methodology note is part of the page, never a decoration:
 * it is excluded from the «remove explanatory text» rule and from every show/hide control, drawn as readable secondary text, never behind
 * an icon or a tooltip, on analytics, the dashboards, live links, saved reports and print. The wording lives in `docs/rules/approved-notes.md`.
 */
const SRC = join(__dirname, '..')
const read = (p: string) => readFileSync(join(SRC, p), 'utf8')

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const full = join(dir, f)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(tsx|ts)$/.test(f) && !/\.test\./.test(f)) out.push(full)
  }

  return out
}

describe('the approved methodology note is never hidden', () => {
  it('keeps the approved short sentence word for word, and the document that records it names it', () => {
    const short = 'ملاحظة: تُدار الحملات وفق منهجية قائمة على الأداء، وقد تختلف النتائج بحسب الفترة والمنصة ومصدر البيانات ونموذج الإسناد ومرحلة تعلّم الحملة.'
    expect(REPORT_NOTE.ar).toBe(short)
    const doc = readFileSync(join(SRC, '..', '..', 'docs', 'rules', 'approved-notes.md'), 'utf8')
    expect(doc).toContain(short)
  })

  it('has no tooltip or icon way to show a disclaimer: those variants do not exist and no page asks for them', () => {
    const notice = read('features/disclaimers/PerformanceNotice.tsx')
    expect(notice).not.toMatch(/variant === 'tooltip'|'tooltip'\s*\|/)
    expect(read('features/funding/FinancialDisclaimer.tsx')).not.toMatch(/variant === 'icon'|cursor-help|title=\{text\}/)
    const offenders = walk(SRC).filter((f) => /(Performance|Financial)\w*Notice|FinancialDisclaimer/.test(readFileSync(f, 'utf8')) && /<(Live)?(Performance(Notice)?|FinancialDisclaimer)[^>]*variant="(tooltip|icon)"/.test(readFileSync(f, 'utf8')))
    expect(offenders.map((f) => relative(SRC, f))).toEqual([])
  })

  it('draws the short note whole: no one-line clamp, and no stored switch can turn it off', () => {
    const notice = read('features/disclaimers/PerformanceNotice.tsx')
    expect(notice).not.toContain('line-clamp-1')
    expect(notice).not.toMatch(/on\('short'\)/)
  })

  it('closes every analytics and dashboard page with the note, as text', () => {
    for (const page of ['features/analytics/AnalyticsPage.tsx', 'features/roleDashboard/RoleDashboardPage.tsx', 'features/agency/AgencyDashboardPage.tsx', 'features/campaigns/CampaignsPage.tsx', 'features/reports/ReportsPage.tsx']) {
      expect(read(page), `${page} must draw LivePerformanceNotice`).toMatch(/<LivePerformanceNotice/)
    }
  })

  it('keeps the methodology visible in detail pages and resolves it for the record project, not another selected project', () => {
    const creative = read('features/content/CreativeDetailPage.tsx')
    const campaign = read('features/campaigns/CampaignDetailPage.tsx')
    expect(creative).toContain('useDisclaimer(data?.project_id ?? null)')
    expect(campaign).toContain('useDisclaimer(projectId || null)')
    for (const page of [creative, campaign]) expect(page).toContain('<PerformanceNotice data={disclaimer.data} variant="footer" />')
  })

  it('ends the live link, the saved report and the print with the one report footer / note', () => {
    expect(read('features/reports/LiveSharedReport.tsx')).toContain('<ReportFooter')
    expect(read('features/reports/InteractiveReport.tsx')).toContain('<ReportFooter')
    expect(read('features/reports/PrintReport.tsx')).toContain('REPORT_NOTE')
    expect(read('features/reports/PrintDocument.tsx')).toContain('REPORT_NOTE')
  })

  it('keeps the footer out of the report settings: it is not a section anybody can switch off', () => {
    const controls = read('features/reports/ReportSectionControls.tsx') + read('features/reports/reportSections.ts')
    expect(controls).not.toMatch(/report-footer|REPORT_NOTE|methodology_note|'disclaimer'/)
  })
})
