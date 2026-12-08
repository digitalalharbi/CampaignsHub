import { describe, expect, it } from 'vitest'

import { CAMPAIGN_RELEVANCE_ORDER, campaignRelevance, deliveredInWindow, orderByRelevance, orderByReportability, reportability, type RelevanceRow } from './campaignRelevance'

/**
 * ENTITY-RELEVANCE-ORDERING-001 — the operational ordering, in one place.
 *
 * The backend hands every campaign row `status` and `last_active_on` and orders them spend-first,
 * because that same breakdown feeds reports and the digest where «top campaigns» means largest
 * spend. An operator is asking a different question — what is running, and what needs looking at —
 * and this is the one answer to it. A second copy on the next surface would drift, and the drift
 * would be silent: two screens disagreeing about which campaigns are live.
 */
const row = (o: Partial<RelevanceRow>): RelevanceRow => ({
  campaign_id: 'c',
  status: 'active',
  last_active_on: '2026-07-30',
  spend: 0,
  ...o,
})

const WINDOW_END = '2026-07-31'

describe('what a campaign is, operationally', () => {
  it('calls a campaign that is running and reported recently «serving»', () => {
    expect(campaignRelevance(row({ status: 'active', last_active_on: '2026-07-30' }), WINDOW_END)).toBe('serving')
  })

  /*
   * Reporting lags. A campaign whose last figure is from two days ago is running, not idle, and
   * calling it idle would send an operator to fix a campaign that is working.
   */
  it('allows for the lag between a campaign spending and the platform reporting it', () => {
    expect(campaignRelevance(row({ last_active_on: '2026-07-29' }), WINDOW_END)).toBe('serving')
    expect(campaignRelevance(row({ last_active_on: '2026-07-20' }), WINDOW_END)).toBe('idle')
  })

  /*
   * «Active but dark» is the state worth surfacing: the platform says it is on and it has spent
   * nothing. It is neither serving nor finished, and folding it into either hides the one campaign
   * on the page somebody should look at.
   */
  it('keeps a campaign that is switched on but has gone dark in its own state', () => {
    expect(campaignRelevance(row({ status: 'active', last_active_on: null }), WINDOW_END)).toBe('idle')
  })

  it('calls a halted, finished or filed campaign «stopped», whatever it spent', () => {
    for (const status of ['paused', 'completed', 'archived']) {
      expect(campaignRelevance(row({ status, last_active_on: '2026-07-31', spend: 90000 }), WINDOW_END)).toBe('stopped')
    }
  })

  /*
   * A draft has not stopped — it has not STARTED, and that distinction was bought with a real defect.
   *
   * A campaign is created as `draft`, so filing draft under «stopped» made the campaign an operator
   * had just created disappear from the list they created it in. Both `campaigns.spec.ts` and
   * `campaigns-linking.spec.ts` caught it. Unfinished work is work in hand, and belongs beside the
   * running campaigns rather than in the history.
   */
  it('does not file work that has not started yet with work that has finished', () => {
    for (const status of ['draft', 'pending']) {
      expect(campaignRelevance(row({ status, last_active_on: null }), WINDOW_END)).toBe('idle')
    }
  })

  /*
   * An unknown status is not a claim that the campaign stopped. It is a campaign whose state the
   * platform did not tell us, and its activity is the only evidence there is.
   */
  it('reads an unknown status from the activity rather than assuming it stopped', () => {
    expect(campaignRelevance(row({ status: 'unknown', last_active_on: '2026-07-31' }), WINDOW_END)).toBe('serving')
    expect(campaignRelevance(row({ status: null, last_active_on: null }), WINDOW_END)).toBe('idle')
  })
})

describe('the order an operator reads them in', () => {
  it('puts what is running above what needs looking at, and both above what has finished', () => {
    expect(CAMPAIGN_RELEVANCE_ORDER).toEqual(['serving', 'idle', 'stopped'])
  })

  /*
   * The defect this exists to prevent, stated as a test: a finished campaign that outspent every
   * running one led the operational list, so the first thing an operator saw was a campaign they
   * could do nothing about.
   */
  it('never lets a big historical spender outrank a campaign that is serving', () => {
    const ordered = orderByRelevance(
      [
        row({ campaign_id: 'finished', status: 'completed', last_active_on: '2026-07-05', spend: 90000 }),
        row({ campaign_id: 'running', status: 'active', last_active_on: '2026-07-31', spend: 10 }),
      ],
      WINDOW_END,
    )

    expect(ordered.map((r) => r.campaign_id)).toEqual(['running', 'finished'])
  })

  it('orders within a state by spend, and breaks a tie on a key that cannot move', () => {
    const ordered = orderByRelevance(
      [
        row({ campaign_id: 'c-9', spend: 500 }),
        row({ campaign_id: 'c-2', spend: 900 }),
        row({ campaign_id: 'c-4', spend: 500 }),
      ],
      WINDOW_END,
    )

    expect(ordered.map((r) => r.campaign_id)).toEqual(['c-2', 'c-4', 'c-9'])
  })

  /** Inactive is never hidden — it sorts last, and it is still on the page. */
  it('keeps every campaign it was given', () => {
    const rows = [row({ campaign_id: 'a', status: 'archived' }), row({ campaign_id: 'b' })]

    expect(orderByRelevance(rows, WINDOW_END)).toHaveLength(2)
  })
})

/**
 * REPORT-SCOPE-SELECTION-001 — reportability is a different question, and gives a different answer.
 *
 * The rule above answers «what can an operator act on now» and files anything completed as stopped
 * however much it spent, deliberately. A report builder asks «what contributed to the period I am
 * reporting on», and for a July report a campaign completed in August is one of the most important
 * rows on the screen. Reusing the operational rule would bury it under campaigns running today that
 * contributed nothing to that month — which is the clause the matrix states outright.
 */
describe('reportability, which relevance is not', () => {
  const period = { from: '2026-07-01', to: '2026-07-31' }

  it('calls a completed campaign that ran in the window «ran»', () => {
    expect(reportability({ last_active_on: '2026-07-28' }, period)).toBe('ran')
  })

  it('calls one with nothing in the window «silent»', () => {
    expect(reportability({ last_active_on: null }, period)).toBe('silent')
  })

  /** With no period asked about, no claim is made either way. */
  it('makes no claim when nobody asked about a period', () => {
    expect(reportability({ last_active_on: null }, {})).toBe('unknown')
  })

  it('reads the ones that ran first, most recent at the top', () => {
    const rows = [
      { id: 'quiet', last_active_on: null },
      { id: 'early', last_active_on: '2026-07-03' },
      { id: 'late', last_active_on: '2026-07-28' },
    ]

    expect(orderByReportability(rows, period).map((r) => r.id)).toEqual(['late', 'early', 'quiet'])
  })

  /** And it orders — it never removes. An operator may have a reason this rule does not know. */
  it('keeps every campaign in the list', () => {
    const rows = [{ id: 'a', last_active_on: null }, { id: 'b', last_active_on: '2026-07-02' }]

    expect(orderByReportability(rows, period)).toHaveLength(2)
  })

  /** The operational rule would have answered differently, which is why both exist. */
  it('disagrees with relevance about a completed campaign, on purpose', () => {
    const row = { campaign_id: 'c', status: 'completed', last_active_on: '2026-07-28', spend: 900 }

    expect(campaignRelevance(row, '2026-07-31')).toBe('stopped')
    expect(reportability(row, period)).toBe('ran')
  })
})

describe('DASH-PERIOD-STRICT-001 — a table lists only what delivered in the period', () => {
  it('drops a stopped row with no delivery day, keeps one that delivered', () => {
    expect(deliveredInWindow({ last_active_on: null, status: 'paused' })).toBe(false)
    expect(deliveredInWindow({ last_active_on: null, status: 'active' })).toBe(false)
    expect(deliveredInWindow({ last_active_on: '2026-12-05', status: 'paused' })).toBe(true)
  })

  it('keeps a draft or pending row, which has not started yet', () => {
    expect(deliveredInWindow({ last_active_on: null, status: 'draft' })).toBe(true)
    expect(deliveredInWindow({ last_active_on: null, status: 'pending' })).toBe(true)
  })
})
