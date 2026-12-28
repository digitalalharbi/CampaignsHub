import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { PortalNotesTab } from './PortalNotesTab'
import { renderWithProviders } from '@/test/utils'

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return {
    ...actual,
    fetchApprovedNotes: vi.fn().mockResolvedValue({
      version: 1, editable: false, enabled: { short: true },
      sections: {
        short: { ar: 'ملاحظة: تُدار الحملات وفق منهجية قائمة على الأداء.', en: 'Note: performance-based.' },
        figures_notes: { ar: ['الأرقام من بيانات المنصات وقت إعداد {what}{sources}.', 'فواتير المنصات هي المرجع.'], en: ['Figures {what}{sources}.', 'Invoices rule.'] },
        objectives: { sales: { ar: 'قد تختلف المبيعات.', en: 'Sales may differ.' } },
      },
    }),
  }
})

/** ADMIN-PORTAL-NOTES-001 — the approved notes shown read-only, each with where it is read, placeholders said in words. */
describe('portal notes in the console', () => {
  it('shows each approved note with where it appears, and offers nothing to edit', async () => {
    renderWithProviders(<PortalNotesTab />, { locale: 'ar' })

    const short = await screen.findByTestId('portal-note-short')
    expect(short).toHaveTextContent('الملاحظة المختصرة')
    expect(short).toHaveTextContent('اللوحات والتحليلات والروابط الحية')
    expect(short).toHaveTextContent('تُدار الحملات')
    expect(screen.getByTestId('portal-note-figures_notes')).toHaveTextContent('المنصات')
    expect(screen.getByTestId('portal-note-figures_notes')).not.toHaveTextContent('{sources}')
    expect(screen.getByTestId('portal-note-objectives-sales')).toHaveTextContent('المبيعات')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /حفظ|نشر/ })).not.toBeInTheDocument()
  })
})
