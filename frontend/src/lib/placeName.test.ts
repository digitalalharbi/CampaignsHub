import { describe, expect, it } from 'vitest'
import { cityKey, placeName } from './placeName'

/** MEMBER-ACTIVITY-001 / REPORT-LINK-REGION-001 — the geo file's transliterated names read in Arabic. */
describe('placeName', () => {
  it('reads a transliterated Saudi town in Arabic (Production 2026-12-25: «Ad Dir‘īyah»)', () => {
    expect(placeName('SA', 'Ad Dir‘īyah', true)).toBe('الدرعية، السعودية')
    expect(placeName('SA', 'Ḩafr al Bāţin', true)).toBe('حفر الباطن، السعودية')
    expect(placeName('SA', 'Khamīs Mushayţ', true)).toBe('خميس مشيط، السعودية')
  })

  it('keeps the plain names it read before, and an unknown city as given', () => {
    expect(placeName('SA', 'Riyadh', true)).toBe('الرياض، السعودية')
    expect(placeName('SA', "Ha'il", true)).toBe('حائل، السعودية')
    expect(placeName('SA', 'Somewhere', true)).toBe('Somewhere، السعودية')
    expect(placeName('SA', 'Ad Dir‘īyah', false)).toBe('Ad Dir‘īyah, Saudi Arabia')
    expect(placeName(null, null, true)).toBe('غير معروف')
  })

  it('one key for the spellings of one town', () => {
    expect(cityKey('Ad Dir‘īyah')).toBe(cityKey("Ad-Dir'iyah"))
    expect(cityKey('Ad Dir‘īyah')).toBe('ad diriyah')
  })
})
