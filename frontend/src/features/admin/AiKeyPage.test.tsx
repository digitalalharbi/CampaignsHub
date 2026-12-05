import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { AiKeyPage } from './AiKeyPage'
import { renderWithProviders } from '@/test/utils'

vi.mock('@/lib/api/client', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, getData: vi.fn(), putData: vi.fn() }
})

import { getData, putData } from '@/lib/api/client'

const row = (provider: string, over: Record<string, unknown> = {}) => ({
  provider, configured: false, key: null, model: null, needs_model: provider !== 'anthropic', enabled: false, updated_at: null, ...over,
})
const settings = (providers: ReturnType<typeof row>[], active: string | null = null) => ({
  providers, active_provider: active,
  allowance: { unit: 'message', per: 'person_month', plans: [{ code: 'team', name: 'Team', name_ar: 'الفريق', messages: 100 }] },
  this_month: { messages: 0, tokens: 0 },
})

/** AI-PLATFORM-AGENT-001 — the platform's one assistant: DeepSeek, Kimi and OpenRouter with the model the operator names. */
describe('AiKeyPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lists the six providers and saves a DeepSeek key with its model; it cannot be switched on without one', async () => {
    const stored = row('deepseek', { configured: true, key: '••••1234' })
    vi.mocked(getData).mockResolvedValue(settings(['anthropic', 'openai', 'gemini'].map((p) => row(p)).concat([stored, row('kimi'), row('openrouter')])))
    vi.mocked(putData).mockResolvedValue(settings([row('deepseek', { configured: true, key: '••••1234', model: 'deepseek-flash', enabled: true })], 'deepseek'))

    renderWithProviders(<AiKeyPage />, { locale: 'ar' })
    const deepseek = await screen.findByTestId('ai-key-deepseek')
    for (const p of ['anthropic', 'openai', 'gemini', 'kimi', 'openrouter']) expect(screen.getByTestId(`ai-key-${p}`)).toBeInTheDocument()
    expect(screen.queryByTestId('ai-key-model-anthropic')).not.toBeInTheDocument()

    // A stored key with no model cannot be switched on: the model is not in the code.
    expect(within(deepseek).getByRole('switch')).toBeDisabled()
    const model = within(deepseek).getByTestId('ai-key-model-deepseek')
    expect(model).toHaveAttribute('placeholder', 'اسم النموذج · deepseek-flash')
    fireEvent.change(model, { target: { value: 'deepseek flash; x' } })
    expect(within(deepseek).getByTestId('ai-key-save-deepseek')).toBeDisabled()
    fireEvent.change(model, { target: { value: 'deepseek-flash' } })
    fireEvent.click(within(deepseek).getByTestId('ai-key-save-deepseek'))

    await waitFor(() => expect(putData).toHaveBeenCalledWith('/admin/settings/ai/deepseek', { model: 'deepseek-flash' }))
    expect(await screen.findByTestId('ai-active')).toHaveTextContent('DeepSeek')
  })
})
