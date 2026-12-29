import { describe, expect, it } from 'vitest'

import { fmtClock, fmtDate, fmtDateTime, fmtDay, parseDate } from './datetime'

/**
 * DATE-FORMAT-002 — a bare `toLocaleTimeString()` takes the READER's locale.
 *
 * Under Arabic that renders «3:40:04 م» — an Arabic AM/PM marker beside Latin digits, which is
 * exactly the garbling this module exists to prevent, and it was on the page whose whole job is to
 * state that the system is healthy.
 */
describe('canonical date and time formatting', () => {
  const noon = new Date('2026-08-25T15:40:04Z')

  it('renders a clock in 24h with no AM/PM marker in any language', () => {
    const out = fmtClock(noon)

    expect(out).toMatch(/^\d{2}:\d{2}:\d{2}$/)
    expect(out).not.toMatch(/[صم]/) // the Arabic AM/PM markers
    expect(out.toLowerCase()).not.toContain('am')
    expect(out.toLowerCase()).not.toContain('pm')
  })

  it('renders a date as YYYY-MM-DD', () => {
    expect(fmtDate('2026-08-25T00:00:00Z')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('renders a timestamp as YYYY-MM-DD HH:mm', () => {
    expect(fmtDateTime('2026-08-25T15:40:04Z')).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  })

  it('says «—» for an absent or unparseable value rather than «Invalid Date»', () => {
    for (const bad of [null, undefined, '', 'not a date']) {
      expect(fmtClock(bad as never)).toBe('—')
      expect(fmtDate(bad as never)).toBe('—')
      expect(fmtDateTime(bad as never)).toBe('—')
    }
  })
})

describe('NOV-SAFARI-001 — a spaced timestamp is read the way Safari needs it', () => {
  it('turns «YYYY-MM-DD HH:mm:ss» into the ISO form before parsing', () => {
    const spaced = parseDate('2026-11-15 10:30:00')
    const iso = new Date('2026-11-15T10:30:00')

    expect(spaced.getTime()).toBe(iso.getTime())
    expect(fmtDateTime('2026-11-15 10:30:00')).toBe('2026-11-15 10:30')
    expect(fmtDate('2026-11-15 10:30:00')).toBe('2026-11-15')
    expect(fmtClock('2026-11-15 10:30:45')).toBe('10:30:45')
  })

  it('leaves a value that is already ISO, and a number, alone', () => {
    expect(parseDate('2026-11-15T10:30:00Z').toISOString()).toBe('2026-11-15T10:30:00.000Z')
    expect(parseDate(0).getTime()).toBe(0)
  })
})

describe('TIME-READER-CLOCK-001 — a stored day in the reader\'s calendar', () => {
  it('keeps a bare date as the day it already is, in any time zone', () => {
    expect(fmtDay('2026-12-28')).toBe('2026-12-28')
    expect(fmtDay(' 2026-01-01 ')).toBe('2026-01-01')
  })

  it('reads an instant as the reader\'s day, never its UTC date cut', () => {
    const late = '2026-12-28T22:30:00+00:00'
    expect(fmtDay(late)).toBe(fmtDate(late))
    expect(fmtDay(late)).toBe(new Date(late).toLocaleDateString('en-CA'))
  })

  it('moves a late UTC instant to the next day in Riyadh, where the old date cut kept the UTC day', () => {
    const was = process.env.TZ
    process.env.TZ = 'Asia/Riyadh'
    try {
      expect(fmtDay('2026-12-28T22:30:00+00:00')).toBe('2026-12-29')
      expect('2026-12-28T22:30:00+00:00'.slice(0, 10)).toBe('2026-12-28')
    } finally {
      process.env.TZ = was
    }
  })

  it('says nothing was stored as a dash', () => {
    expect(fmtDay(null)).toBe('—')
    expect(fmtDay('')).toBe('—')
  })
})

describe('TIME-DB-OFFSET-001 — an instant written the way PostgreSQL writes it', () => {
  it('reads a two- or four-digit offset with no colon, and fractions of a second', () => {
    expect(parseDate('2026-12-28 23:33:00+00').toISOString()).toBe('2026-12-28T23:33:00.000Z')
    expect(parseDate('2026-12-28 23:33:00.123456+00').toISOString()).toBe('2026-12-28T23:33:00.123Z')
    expect(parseDate('2026-12-28 23:33:00+0300').toISOString()).toBe('2026-12-28T20:33:00.000Z')
    expect(parseDate('2026-12-28 23:33:00-05').toISOString()).toBe('2026-12-29T04:33:00.000Z')
    expect(fmtDateTime('2026-12-28 23:33:00+00')).not.toBe('—')
  })

  it('leaves a bare date and an ISO offset alone', () => {
    expect(parseDate('2026-12-28T23:33:00+00:00').toISOString()).toBe('2026-12-28T23:33:00.000Z')
    expect(fmtDay('2026-12-28')).toBe('2026-12-28')
  })
})
