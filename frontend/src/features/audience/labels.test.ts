import { describe, expect, it } from 'vitest'
import { audienceValueLabel, targetRegionLabel } from './labels'

/** REPORT-AUDIENCE-LABELS-001 — the platforms' own labels, read once in the client's words (Owner 2026-12-02, 1kcoffee link). */
describe('audience value labels', () => {
  it('names the same Saudi region one way whichever platform sent it', () => {
    expect(audienceValueLabel('region', "Asir Region'", 'ar')).toBe('منطقة عسير')
    expect(audienceValueLabel('region', 'Asir', 'ar')).toBe('منطقة عسير')
    expect(audienceValueLabel('region', '108179', 'ar')).toBe('منطقة عسير')
    expect(audienceValueLabel('region', 'Al - Madinah', 'ar')).toBe('منطقة المدينة المنورة')
    expect(audienceValueLabel('region', 'Makkah Region', 'ar')).toBe('منطقة مكة المكرمة')
    expect(audienceValueLabel('region', 'Eastern Province', 'ar')).toBe('المنطقة الشرقية')
    expect(audienceValueLabel('region', '103628', 'ar')).toBe('منطقة نجران')
    expect(audienceValueLabel('region', '101627', 'en')).toBe('Tabuk')
    expect(audienceValueLabel('region', 'Jizan', 'ar')).toBe('منطقة جازان')
  })

  it('leaves a value it does not know as the platform sent it', () => {
    expect(audienceValueLabel('region', 'Dubai', 'ar')).toBe('Dubai')
    expect(audienceValueLabel('region', '999999', 'ar')).toBe('999999')
  })

  it('reads gender and age brackets in Arabic', () => {
    expect(audienceValueLabel('gender', 'MALE', 'ar')).toBe('ذكور')
    expect(audienceValueLabel('gender', 'FEMALE', 'ar')).toBe('إناث')
    expect(audienceValueLabel('gender', 'NONE', 'ar')).toBe('غير محدد')
    expect(audienceValueLabel('age', 'AGE_25_34', 'ar')).toBe('25–34')
    expect(audienceValueLabel('age', 'AGE_55_100', 'ar')).toBe('55+')
    expect(audienceValueLabel('age', '18-24', 'ar')).toBe('18–24')
  })

  it('names a targeted region and a country', () => {
    expect(targetRegionLabel('Najran', 'ar')).toBe('منطقة نجران')
    expect(audienceValueLabel('country', 'SA', 'ar')).toBe('السعودية')
  })
})
