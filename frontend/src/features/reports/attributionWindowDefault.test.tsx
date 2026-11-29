import { describe, expect, it } from 'vitest'
import { attributionLine, reportFooterItems } from './reportFooter'

/** ATTRIBUTION-WINDOW-DEFAULT-001 — the report states each platform's window in one short line. */
describe('attributionLine', () => {
  const entries = [
    { provider: 'snapchat', window: '7d_click_1d_view' },
    { provider: 'meta', window: '7d_click_1d_view' },
    { provider: 'tiktok', window: 'platform_setting' },
    { provider: 'google_ads', window: 'conversion_action' },
  ]

  it('groups platforms that share a window and names the rest', () => {
    const line = attributionLine(entries, 'ar') ?? ''
    expect(line).toContain('نقرة خلال 7 أيام، ومشاهدة خلال يوم واحد')
    expect(line).toContain('إعداد حساب المنصة')
    expect(line).toContain('إعداد إجراء التحويل')
    expect(line.split(' · ')).toHaveLength(3)
  })

  it('is a footer fact, and absent when the link carries no windows', () => {
    expect(reportFooterItems({ attribution: entries }, 'ar').map(([k]) => k)).toContain('نافذة الإسناد')
    expect(reportFooterItems({ attribution: [] }, 'ar').map(([k]) => k)).not.toContain('نافذة الإسناد')
    expect(attributionLine(null, 'en')).toBeNull()
  })
})
