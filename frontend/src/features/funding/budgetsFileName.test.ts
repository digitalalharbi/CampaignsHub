import { describe, expect, it } from 'vitest'
import { budgetsFileName } from './fundingApi'

// EXPORT-FILE-NAME-001 — Owner 2026-12-01: «اسم الملف - الفترة», e.g. «البيان المالي - نوفمبر 2026».
describe('budgetsFileName', () => {
  it('names the accountant statement by its month', () => {
    expect(budgetsFileName({ audience: 'finance', month: '2026-11', lang: 'ar' })).toBe('البيان المالي - نوفمبر 2026')
    expect(budgetsFileName({ audience: 'finance', month: '2026-11', lang: 'en' })).toBe('Financial statement - November 2026')
  })

  it('names the projects files and every period', () => {
    expect(budgetsFileName({ month: '2026-11', lang: 'ar' })).toBe('ميزانيات المشاريع - نوفمبر 2026')
    expect(budgetsFileName({ month: '2026-11', lang: 'ar', history: '1' })).toBe('ميزانيات المشاريع مع السجل - نوفمبر 2026')
    expect(budgetsFileName({ month: 'all', lang: 'ar' })).toBe('ميزانيات المشاريع - الإجمالي التراكمي')
  })

  it('names one project budget by the project and its month', () => {
    expect(budgetsFileName({ project_id: 'p', title: 'كرم النخيل', from: '2026-11-01', to: '2026-11-30' })).toBe('ميزانية كرم النخيل - نوفمبر 2026')
    expect(budgetsFileName({ project_id: 'p', title: 'A/B', from: '2026-10-15', to: '2026-11-30' })).toBe('ميزانية A B - 15 أكتوبر – 30 نوفمبر 2026')
  })
})
