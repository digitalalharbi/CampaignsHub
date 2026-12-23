import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SiteHighlights } from './SiteHighlights'
import type { StoreSessionRow } from './storeTypes'

const row = (name: string, sessions: number, purchases: number | null, revenue: number | null = null): StoreSessionRow => ({
  name, sub: null, sessions, engagement_rate: null, purchases, conversion_rate: purchases == null ? null : purchases / sessions, revenue, revenue_usd: null,
})

const series = [
  { date: '2026-12-01', sessions: 100, purchases: 2, revenue: 200, revenue_usd: null }, // Tuesday
  { date: '2026-12-04', sessions: 400, purchases: 8, revenue: 800, revenue_usd: null }, // Friday
  { date: '2026-12-11', sessions: 300, purchases: 3, revenue: 300, revenue_usd: null }, // Friday
  { date: '2026-12-12', sessions: 0, purchases: 0, revenue: 0, revenue_usd: null },
]

describe('SITE-HIGHLIGHTS-001 — the website read like the store', () => {
  it('ranks the busiest days by visits and adds the week up from the window it was given', () => {
    render(<SiteHighlights ar data={{ series, currency: 'SAR' }} />)

    expect(within(screen.getByTestId('site-when-top-0')).getByText('4 ديسمبر')).toBeInTheDocument()
    expect(screen.queryByTestId('site-when-top-3'), 'a day with no visit is not a busy day').toBeNull()
    // Two Fridays in the window: 400 + 300 visits.
    expect(screen.getByTestId('site-when-day-5')).toHaveAttribute('title', expect.stringContaining('700'))
    expect(screen.getByTestId('site-when-day-2')).toHaveAttribute('title', expect.stringContaining('100'))
  })

  it('splits new from returning visitors and crowns the one that turns more visits into orders', () => {
    render(<SiteHighlights ar data={{ visitors: { rows: [row('new', 700, 7), row('returning', 300, 9), row('(not set)', 5, 0)], total: 3 } }} />)

    expect(within(screen.getByTestId('site-visitors-new')).getByText('70%')).toBeInTheDocument()
    expect(within(screen.getByTestId('site-visitors-returning')).getByLabelText('الأعلى تحويلًا')).toBeInTheDocument()
    expect(within(screen.getByTestId('site-visitors-new')).queryByLabelText('الأعلى تحويلًا')).toBeNull()
  })

  it('never crowns a landing page on a handful of visits, and marks a big page that does not sell', () => {
    const pages = { rows: [row('/home', 1000, 10), row('/offer', 400, 20), row('/tiny', 10, 5)], total: 3 }
    render(<SiteHighlights ar data={{ series, landing_pages: pages }} />)

    // The site turns 13 of 800 visits into orders (1.6%); /home turns 1% and /offer 5%.
    expect(within(screen.getByTestId('site-landing-1')).getByLabelText('الأعلى تحويلًا')).toBeInTheDocument()
    expect(within(screen.getByTestId('site-landing-2')).queryByLabelText('الأعلى تحويلًا'), '10 visits prove nothing').toBeNull()
    expect(within(screen.getByTestId('site-landing-0')).queryByLabelText(/طلبات أقل من نصف المعدل/)).toBeNull()
  })

  it('names the countries in Arabic and draws nothing when the window has nothing', () => {
    const { rerender } = render(<SiteHighlights ar data={{ countries: { rows: [row('Saudi Arabia', 900, 9), row('Kuwait', 50, 1)], total: 2 } }} />)
    expect(within(screen.getByTestId('site-countries-0')).getByText('السعودية')).toBeInTheDocument()

    rerender(<SiteHighlights ar data={{ series: [], visitors: null, countries: { rows: [], total: 0 }, landing_pages: null }} />)
    expect(screen.queryByTestId('site-highlights')).toBeNull()
  })

  it('leaves a withheld amount out instead of drawing a zero', () => {
    render(<SiteHighlights ar data={{ series: series.map((d) => ({ ...d, revenue: null })), currency: null }} />)
    expect(screen.getByTestId('site-when-top-0').textContent).not.toMatch(/ر\.س|SAR|\$/)
  })
})

describe('SITE-HIGHLIGHTS-001 — a leaking page', () => {
  it('marks the page with many visits and under half the site rate of orders', () => {
    const pages = { rows: [row('/home', 1000, 1), row('/offer', 400, 20)], total: 2 }
    render(<SiteHighlights ar data={{ series, landing_pages: pages }} />)
    expect(within(screen.getByTestId('site-landing-0')).getByLabelText(/طلبات أقل من نصف المعدل/)).toBeInTheDocument()
  })
})

describe('SITE-HIGHLIGHTS-001 — reading the parts', () => {
  it('shows a landing page as people read it, and returning visitors as a share of orders', () => {
    render(<SiteHighlights ar data={{
      visitors: { rows: [row('new', 700, 6), row('returning', 300, 6)], total: 2 },
      landing_pages: { rows: [row('/ar/%D8%AA%D9%85%D9%88%D8%B1', 500, 5), row('/bad%E0%A4%A', 100, 1)], total: 2 },
    }} />)
    expect(within(screen.getByTestId('site-landing-0')).getByText('/ar/تمور')).toHaveAttribute('dir', 'ltr')
    expect(within(screen.getByTestId('site-landing-1')).getByText('/bad%E0%A4%A')).toBeInTheDocument()
    expect(within(screen.getByTestId('site-visitors-bar-orders')).getByTitle('زوار عائدون · 50%')).toBeInTheDocument()
    expect(within(screen.getByTestId('site-visitors-bar-visits')).getByTitle('زوار عائدون · 30%')).toBeInTheDocument()
    expect(screen.getByTestId('site-visitors-returning-orders-share').textContent).toContain('50%')
  })
})
