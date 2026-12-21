import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'
import { useProject } from '@/stores/project'
import { GoalsPage } from './GoalsPage'

const put = vi.hoisted(() => vi.fn((_url: string, body: unknown) => Promise.resolve(body)))
vi.mock('@/lib/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/client')>()),
  putData: put,
  getData: () => Promise.resolve({
    rules: [{ platform: null, kpi: 'ctr', direction: 'min', target_value: 0.02, min_spend_to_judge: 100, forbidden_words: ['free'], special_days: [], notes: 'keep' }],
    limits: { max_increase_percent: 20, daily_budget_ceiling: null },
    kpis: ['cpa', 'roas', 'ctr'],
  }),
}))

describe('AGENT-GOALS-001 — the client goals screen', () => {
  beforeEach(() => { useProject.getState().setCurrentProjectId('p1'); put.mockClear() })
  afterEach(() => signOut())

  it('shows a ratio as a percentage and saves it back as a ratio, keeping what it does not edit', async () => {
    signInWith(['ai.view', 'ai.manage'])
    renderWithProviders(<GoalsPage />, { locale: 'ar' })

    const target = await screen.findByDisplayValue('2')
    fireEvent.change(target, { target: { value: '3' } })
    fireEvent.click(screen.getByTestId('goals-save'))

    await waitFor(() => expect(put).toHaveBeenCalled())
    expect(put.mock.calls[0]).toEqual(['/projects/p1/agent-rules', {
      rules: [{ platform: null, kpi: 'ctr', direction: 'min', target_value: 0.03, min_spend_to_judge: 100, forbidden_words: ['free'], special_days: [], notes: 'keep' }],
      limits: { max_increase_percent: 20, daily_budget_ceiling: null },
    }])
  })

  it('gives a reader without the manage permission nothing to change', async () => {
    signInWith(['ai.view'])
    renderWithProviders(<GoalsPage />, { locale: 'ar' })

    expect(await screen.findByDisplayValue('2')).toHaveProperty('disabled', true)
    expect(screen.queryByTestId('goals-save')).toBeNull()
  })

  /* GOALS-CARDS-001 (Owner, 2026-12-21) — a goal is a card of pressed choices: no list to pick from, «المقياس» → «الهدف». */
  it('has no list to pick from: the platform, the metric and the direction are pressed', async () => {
    signInWith(['ai.view', 'ai.manage'])
    renderWithProviders(<GoalsPage />, { locale: 'ar' })

    await screen.findByDisplayValue('2')
    expect(document.querySelector('select')).toBeNull()
    expect(screen.getByTestId('goal-sentence-0')).toHaveTextContent('المقياس')
    fireEvent.click(screen.getByRole('radio', { name: 'سناب شات' }))
    fireEvent.click(screen.getByRole('radio', { name: 'تكلفة النتيجة' }))
    expect(screen.getByRole('radio', { name: 'لا يزيد عن' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.change(screen.getByLabelText('الهدف'), { target: { value: '30' } })
    fireEvent.click(screen.getByTestId('goals-save'))

    await waitFor(() => expect(put).toHaveBeenCalled())
    expect(put.mock.calls[0]?.[1]).toMatchObject({ rules: [{ platform: 'snapchat', kpi: 'cpa', direction: 'max', target_value: 30 }] })
  })
})
