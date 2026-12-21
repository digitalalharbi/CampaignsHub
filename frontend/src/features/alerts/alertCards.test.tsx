import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { AlertsPage } from './AlertsPage'
import type { AlertEvent } from './api'
import { alertFigure, requiredSteps } from './alertFigure'
import { renderWithProviders } from '@/test/utils'

vi.mock('@/features/taxonomy/taxonomyApi', () => ({
  useTaxonomyOptions: () => ({ options: [], isPending: false, isError: false, refetch: vi.fn() }),
}))
vi.mock('./api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  listAlertEvents: vi.fn(), listAlertRules: vi.fn(), listRuleRecipients: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/features/notifications/api', () => ({ listDeliveries: vi.fn().mockResolvedValue([]) }))
vi.mock('@/features/projects/api', () => ({
  listProjects: vi.fn().mockResolvedValue([{ id: 'p1', name: 'NASEL' }]),
  listClientWorkspaces: vi.fn().mockResolvedValue([]),
}))

import { listAlertEvents, listAlertRules } from './api'

/**
 * ALERTS-CARDS-001 (Owner, 2026-12-21) — «احتاج بنفس المنطق والرسوم هذي الابداعية … اعطني شيء واضح كذا ابداعي».
 *
 * Every alert is a card in the automation board's logic: «ماذا حدث» drawn from what the server sent → «المطلوب» in the alert's
 * colour, its first step big. The tiles carry chips and the board sits beside the cards. Nothing is drawn the server did not send.
 */
const base = {
  project_id: 'p1', rule_id: 'r1', entity_type: 'campaign', entity_id: 'c1', status: 'open' as const,
  notification_id: null, task_id: null, last_triggered_at: '2026-12-21T00:15:00Z', snoozed_until: null, resolved_at: null, created_at: null,
  campaign_name: '06Dec 2026 ــ Nasel', platforms: ['snapchat'],
}
const cpa: AlertEvent = {
  ...base, id: 'c', type: 'cpa_increase', severity: 'warning', priority: 'P2', context: {},
  evidence: { metric: 'cpa', window_days: 7, before: 11.93, now: 32.16, threshold: 30, threshold_unit: '%', completeness: 'complete', sufficient: true, missing: [] },
  said: {
    ar: { title: 'تكلفة النتيجة زادت على سناب شات', detail: '', numbers: 'قبل 11.93 ← الآن 32.16', action: 'راجع الجمهور ← ثم المحتوى ← ابدأ بالأقل أداءً.', where: '' },
    en: { title: 'Cost per result rose on Snapchat', detail: '', numbers: 'Before 11.93 → now 32.16', action: 'Review the audience ← then the content.', where: '' },
  },
}
const budget: AlertEvent = {
  ...base, id: 'b', type: 'budget_risk', severity: 'critical', priority: 'P1',
  context: { spend: 555.11, budget: 400, ratio: 1.3878, basis_class: 'measured' },
  said: {
    ar: { title: 'خلصت ميزانية سناب شات', detail: '', numbers: 'الإنفاق 555.11 / 400.00 (⁦139%⁩)', action: 'جدّد الميزانية ← أو اتركها تنتهي.', where: '' },
    en: { title: 'The Snapchat budget ran out', detail: '', numbers: 'Spent 555.11 / 400.00 (139%)', action: 'Renew the budget, or let it end.', where: '' },
  },
}
const idle: AlertEvent = {
  ...base, id: 'n', type: 'not_spending', severity: 'warning', priority: 'P2', context: {}, platforms: ['tiktok'],
  said: {
    ar: { title: 'ما تصرف على تيك توك', detail: '', numbers: '7 ديسمبر · شغّالة · آخر صرف 1 ديسمبر', action: 'راجع الجمهور والميزانية ← تحقق من رصيد الدفع', where: '' },
    en: { title: 'Not spending on TikTok', detail: '', numbers: '7 Dec · running · last spend 1 Dec', action: 'Review the audience and budget', where: '' },
  },
}

describe('the alerts as cards', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listAlertRules).mockResolvedValue({ rules: [], total: 0 })
    vi.mocked(listAlertEvents).mockResolvedValue({ events: [cpa, budget, idle], total: 3, counts: { open: 3, snoozed: 0, resolved: 0, open_critical: 1 } })
  })

  it('draws a change as before → now with how much it moved, then the first required step big', async () => {
    renderWithProviders(<AlertsPage />, { locale: 'ar' })

    const card = await screen.findByTestId('alert-row-c')
    expect(card.tagName).toBe('ARTICLE')
    const change = within(card).getByTestId('alert-change-c')
    expect(change).toHaveTextContent('32.16')
    expect(change).toHaveTextContent('قبل 11.93')
    expect(within(card).getByTestId('alert-delta-c')).toHaveTextContent('+170%')
    expect(within(card).getByTestId('alert-what-c')).toHaveTextContent('تكلفة النتيجة · آخر 7 أيام')
    const action = within(card).getByTestId('alert-action-c')
    expect(action).toHaveTextContent('المطلوب')
    expect(action).toHaveTextContent('راجع الجمهور')
    expect(action).toHaveTextContent('ثم المحتوى · ابدأ بالأقل أداءً')
    expect(action).not.toHaveTextContent('←')
    expect(action.className).toMatch(/bg-warning/)
  })

  it('draws a budget as its spent share, in the server words and without saying the percentage twice', async () => {
    renderWithProviders(<AlertsPage />, { locale: 'ar' })

    const box = await screen.findByTestId('alert-budget-b')
    expect(box).toHaveTextContent('139%')
    expect(box).toHaveTextContent('الإنفاق 555.11 / 400.00')
    expect(box.textContent?.match(/139%/g)).toHaveLength(1)
    expect(screen.getByTestId('alert-action-b').className).toMatch(/bg-danger/)
  })

  it('lays the server facts out as chips, the first one bold', async () => {
    renderWithProviders(<AlertsPage />, { locale: 'ar' })

    const facts = await screen.findByTestId('alert-facts-n')
    expect(facts).toHaveTextContent('7 ديسمبر')
    expect(facts).toHaveTextContent('آخر صرف 1 ديسمبر')
  })

  it('puts the board beside the cards and gives the tiles their chips', async () => {
    renderWithProviders(<AlertsPage />, { locale: 'ar' })

    await screen.findByTestId('alerts-cards')
    const side = screen.getByTestId('alerts-side')
    expect(within(side).getByTestId('alerts-ring')).toBeInTheDocument()
    expect(within(side).getByTestId('alerts-by-platform')).toBeInTheDocument()
    expect(screen.getByTestId('alert-summary-open')).toHaveTextContent('الأداء 2')
    expect(screen.getByTestId('alert-summary-open')).toHaveTextContent('الميزانية 1')
    expect(screen.getByTestId('alert-summary-critical')).toHaveTextContent('NASEL')
    expect(screen.queryByTestId('alerts-table')).toBeNull()
  })
})

describe('what a card draws, read from the event', () => {
  it('has no percentage for a change from zero, and nothing invented for an event with no figures', () => {
    const fromZero = alertFigure({ ...cpa, evidence: { ...cpa.evidence!, before: 0 } }, 'ar')
    expect(fromZero).toMatchObject({ kind: 'change', delta: null })
    expect(alertFigure({ ...idle, said: null }, 'ar')).toEqual({ kind: 'none' })
  })

  it('splits the required steps on the server arrow and drops the closing stop', () => {
    expect(requiredSteps(budget, 'ar')).toEqual({ first: 'جدّد الميزانية', rest: 'أو اتركها تنتهي' })
  })
})

describe('the alert rules as cards', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listAlertEvents).mockResolvedValue({ events: [], total: 0, counts: { open: 0, snoozed: 0, resolved: 0, open_critical: 0 } })
    vi.mocked(listAlertRules).mockResolvedValue({
      rules: [{ id: 'r1', type: 'cpa_increase', name: 'CPA watch', severity: 'critical', cooldown_minutes: 720, channels: ['in_app'], create_task: true, active: true, threshold: { pct: 20 }, project_id: 'p1', recipients: null }],
      total: 1,
    } as never)
  })

  it('reads «إذا» the kind and when it fires → «إذن نبّه» in the rule colour, with how often', async () => {
    renderWithProviders(<AlertsPage />, { locale: 'ar' })

    const card = await screen.findByTestId('alert-rule-r1')
    expect(card.tagName).toBe('ARTICLE')
    const sentence = within(card).getByTestId('alert-rule-sentence-r1')
    expect(sentence).toHaveTextContent('إذا')
    expect(sentence).toHaveTextContent('عند 20%')
    const then = within(card).getByTestId('alert-rule-then-r1')
    expect(then).toHaveTextContent('إذن نبّه')
    expect(then).toHaveTextContent('كل 12 ساعة')
    expect(then.className).toMatch(/bg-danger/)
    expect(within(card).getByTestId('alert-rule-toggle-r1')).toHaveAttribute('aria-checked', 'true')
    expect(card.closest('[data-testid="alert-rules-list"]')).not.toBeNull()
  })
})
