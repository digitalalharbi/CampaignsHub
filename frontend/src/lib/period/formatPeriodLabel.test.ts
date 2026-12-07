import { describe, expect, it } from 'vitest'
import examples from './periodLabelExamples.json'
import { formatPeriodLabel, formatPeriodRange } from './formatPeriodLabel'
import { presetPeriod, type PeriodKey, type PresetKey } from './periodMath'

/** The Owner's approved examples (shared with the PHP twin), today = 2026-11-19. */
describe('formatPeriodLabel — the approved examples', () => {
  for (const c of examples.cases) {
    for (const locale of ['ar', 'en'] as const) {
      it(`${c.key} ${c.from}..${c.to} (${locale})`, () => {
        // PERIOD-RTL-001 — an Arabic label that starts with a digit carries the right-to-left mark in front of the approved text.
        const want = locale === 'ar' && /^\d/.test(c[locale]) ? `\u200F${c[locale]}` : c[locale]
        expect(formatPeriodLabel({ key: c.key as PeriodKey, from: c.from, to: c.to, locale })).toBe(want)
      })
    }
  }

  it('the preset RESOLVER and the label agree: every example preset resolves to its own dates on that day', () => {
    for (const c of examples.cases) {
      if (c.key === 'custom') continue
      const p = presetPeriod(c.key as PresetKey, { today: examples.today })
      expect([p.from, p.to]).toEqual([c.from, c.to])
    }
  })

  it('infers the name from the dates only when asked, and never for a custom range', () => {
    const t = examples.today
    expect(formatPeriodLabel({ from: '2026-11-12', to: '2026-11-18', locale: 'en', today: t, inferName: true })).toBe('Last 7 days: Nov 12 – Nov 18, 2026')
    expect(formatPeriodLabel({ from: '2026-11-12', to: '2026-11-18', locale: 'en', today: t })).toBe('Nov 12 – Nov 18, 2026')
    expect(formatPeriodLabel({ from: '2026-11-03', to: '2026-11-10', locale: 'ar', today: t, inferName: true })).toBe('\u200F3 نوفمبر – 10 نوفمبر 2026')
  })

  it('orders a reversed pair and keeps Latin digits and the en-dash', () => {
    expect(formatPeriodRange('2026-11-10', '2026-11-03', 'ar')).toBe('\u200F3 نوفمبر – 10 نوفمبر 2026')
    expect(formatPeriodRange('2026-11-03', '2026-11-10', 'ar')).not.toMatch(/[٠-٩]/)
    expect(formatPeriodRange('2026-11-03', '2026-11-10', 'ar')).toContain('–')
  })
})

import { formatPeriodFromTo } from './formatPeriodLabel'
describe('formatPeriodFromTo', () => {
  it('writes the year and the month once when the two days share them', () => {
    expect(formatPeriodFromTo('2026-12-01', '2026-12-31', 'ar')).toBe('من 1 حتى 31 ديسمبر 2026')
    expect(formatPeriodFromTo('2026-11-04', '2026-12-07', 'ar')).toBe('من 4 نوفمبر حتى 7 ديسمبر 2026')
    expect(formatPeriodFromTo('2025-12-20', '2026-01-05', 'ar')).toBe('من 20 ديسمبر 2025 حتى 5 يناير 2026')
    expect(formatPeriodFromTo('2026-12-01', '2026-12-31', 'en')).toBe('From Dec 1 to 31, 2026')
  })
})
