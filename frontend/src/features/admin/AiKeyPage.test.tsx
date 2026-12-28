import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { AiKeyPage } from './AiKeyPage'
import { renderWithProviders } from '@/test/utils'

vi.mock('@/lib/api/client', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, getData: vi.fn(), putData: vi.fn(), postData: vi.fn() }
})

import { getData, postData, putData } from '@/lib/api/client'

const row = (provider: string, over: Record<string, unknown> = {}) => ({
  provider, configured: false, key: null, model: null, needs_model: provider !== 'anthropic', enabled: false, updated_at: null,
  base_url: null, needs_address: provider === 'self_hosted', ...over,
})
const settings = (providers: ReturnType<typeof row>[], active: string | null = null) => ({
  providers, active_provider: active,
  allowance: { unit: 'message', per: 'person_month', plans: [{ code: 'team', name: 'Team', name_ar: 'الفريق', messages: 100 }] },
  this_month: { messages: 0, tokens: 0 },
})

/** AI-PLATFORM-AGENT-001 — the platform's one assistant: DeepSeek, Kimi and OpenRouter with the model the operator names. */
describe('AiKeyPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('keeps a number typed while the last allowance save was still coming back (ADMIN-SAVE-RACE-001)', async () => {
    vi.mocked(getData).mockResolvedValue(settings([row('deepseek')]))
    let answer: (v: unknown) => void = () => {}
    vi.mocked(putData).mockImplementationOnce(() => new Promise((r) => { answer = r }))
    renderWithProviders(<AiKeyPage />, { locale: 'en' })

    fireEvent.change(await screen.findByTestId('ai-allowance-team'), { target: { value: '123' } })
    fireEvent.click(screen.getByTestId('ai-allowance-save'))
    await waitFor(() => expect(putData).toHaveBeenCalledTimes(1))

    fireEvent.change(screen.getByTestId('ai-allowance-team'), { target: { value: '' } })
    const saved = settings([row('deepseek')])
    saved.allowance.plans[0].messages = 123
    answer(saved)

    await waitFor(() => expect(screen.getByTestId('ai-allowance-save')).not.toBeDisabled())
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.getByTestId('ai-allowance-team')).toHaveValue(null)
  })

  it('keeps the old number typed back while a save is still coming back, and sends it next (ADMIN-SAVE-RACE-001)', async () => {
    const first = settings([row('deepseek')])
    first.allowance.plans[0].messages = 30
    vi.mocked(getData).mockResolvedValue(first)
    let answer: (v: unknown) => void = () => {}
    vi.mocked(putData).mockImplementationOnce(() => new Promise((r) => { answer = r }))
    renderWithProviders(<AiKeyPage />, { locale: 'en' })

    await waitFor(() => expect(screen.getByTestId('ai-allowance-team')).toHaveValue(30))
    fireEvent.change(screen.getByTestId('ai-allowance-team'), { target: { value: '123' } })
    fireEvent.click(screen.getByTestId('ai-allowance-save'))
    await waitFor(() => expect(putData).toHaveBeenCalledTimes(1))

    // The number read before is typed back while the first save is still on its way.
    fireEvent.change(screen.getByTestId('ai-allowance-team'), { target: { value: '30' } })
    const saved = settings([row('deepseek')])
    saved.allowance.plans[0].messages = 123
    answer(saved)
    await waitFor(() => expect(screen.getByTestId('ai-allowance-save')).not.toBeDisabled())
    expect(screen.getByTestId('ai-allowance-team')).toHaveValue(30)

    vi.mocked(putData).mockResolvedValue(first)
    fireEvent.click(screen.getByTestId('ai-allowance-save'))
    await waitFor(() => expect(putData).toHaveBeenCalledTimes(2))
    expect(vi.mocked(putData).mock.calls[1][1]).toEqual({ plans: { team: 30 } })
  })

  it('lists the six providers and saves a DeepSeek key with its model; it cannot be switched on without one', async () => {
    const stored = row('deepseek', { configured: true, key: '••••1234' })
    vi.mocked(getData).mockResolvedValue(settings(['anthropic', 'openai', 'gemini'].map((p) => row(p)).concat([stored, row('kimi'), row('openrouter')])))
    vi.mocked(putData).mockResolvedValue(settings([row('deepseek', { configured: true, key: '••••1234', model: 'deepseek-flash', enabled: true })], 'deepseek'))

    renderWithProviders(<AiKeyPage />, { locale: 'ar' })
    const deepseek = await screen.findByTestId('ai-key-deepseek')
    for (const p of ['anthropic', 'openai', 'gemini', 'kimi', 'openrouter']) expect(screen.getByTestId(`ai-key-${p}`)).toBeInTheDocument()
    expect(screen.queryByTestId('ai-key-model-anthropic')).not.toBeInTheDocument()

    // A stored key with no model cannot be switched on: the model is not in the code. The switch says so and sends nothing.
    fireEvent.click(within(deepseek).getByRole('switch'))
    expect(within(deepseek).getByTestId('ai-key-note-deepseek')).toHaveTextContent('اكتب اسم النموذج واحفظه أولًا.')
    expect(putData).not.toHaveBeenCalled()
    const model = within(deepseek).getByTestId('ai-key-model-deepseek')
    expect(model).toHaveAttribute('placeholder', 'اسم النموذج · deepseek-flash')
    fireEvent.change(model, { target: { value: 'deepseek flash; x' } })
    fireEvent.click(within(deepseek).getByTestId('ai-key-save-deepseek'))
    expect(within(deepseek).getByTestId('ai-key-note-deepseek')).toHaveTextContent('اسم النموذج غير صالح.')
    expect(putData).not.toHaveBeenCalled()
    fireEvent.change(model, { target: { value: 'deepseek-flash' } })
    fireEvent.click(within(deepseek).getByTestId('ai-key-save-deepseek'))

    await waitFor(() => expect(putData).toHaveBeenCalledWith('/admin/settings/ai/deepseek', { model: 'deepseek-flash' }))
    expect(await screen.findByTestId('ai-active')).toHaveTextContent('DeepSeek')
  })

  it('sets up the own server: its address, a key generated once, and a test that offers the names it serves', async () => {
    const server = row('self_hosted', { model: 'gpt-oss', base_url: null })
    vi.mocked(getData).mockResolvedValue(settings([server, row('gemini')]))
    vi.mocked(putData).mockResolvedValue(settings([row('self_hosted', { model: 'gpt-oss', base_url: 'https://llm.example.test/v1' }), row('gemini')]))
    vi.mocked(postData).mockImplementation(async (url: string) => (url.endsWith('/key')
      ? { ...settings([row('self_hosted', { configured: true, key: '••••abcd', model: 'gpt-oss', base_url: 'https://llm.example.test/v1' }), row('gemini')]), generated_key: 'chsh_generated_once_abcd' }
      : { ok: true, status: 200, model_listed: false, models: 2, sample: ['gpt-oss-20b', 'qwen3-30b-a3b'] }) as never)

    renderWithProviders(<AiKeyPage />, { locale: 'ar' })
    const own = await screen.findByTestId('ai-key-self_hosted')
    expect(own).toHaveTextContent('سيرفر خاص')
    // Only the own server takes an address and a generated key.
    expect(screen.queryByTestId('ai-key-address-gemini')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ai-key-generate-gemini')).not.toBeInTheDocument()
    fireEvent.click(within(own).getByTestId('ai-key-test-self_hosted'))
    expect(within(own).getByTestId('ai-key-note-self_hosted')).toHaveTextContent('احفظ المفتاح أولًا ثم اختبره.')

    // SECRET-FIELD-AUTOFILL-001 — the browser's saved sign-in is never filled into the address or the key.
    expect(within(own).getByTestId('ai-key-address-self_hosted')).toHaveAttribute('autocomplete', 'off')
    expect(within(own).getByTestId('ai-key-input-self_hosted')).toHaveAttribute('autocomplete', 'new-password')
    expect(within(own).getByTestId('ai-key-input-self_hosted')).not.toHaveAttribute('name', expect.stringMatching(/pass|user|email/i))
    fireEvent.change(within(own).getByTestId('ai-key-address-self_hosted'), { target: { value: 'https://llm.example.test/v1' } })
    fireEvent.click(within(own).getByTestId('ai-key-save-self_hosted'))
    await waitFor(() => expect(putData).toHaveBeenCalledWith('/admin/settings/ai/self_hosted', { base_url: 'https://llm.example.test/v1' }))

    fireEvent.click(within(own).getByTestId('ai-key-generate-self_hosted'))
    const shown = await screen.findByTestId('ai-key-generated-self_hosted')
    expect(within(shown).getByRole('textbox')).toHaveValue('chsh_generated_once_abcd')

    fireEvent.click(within(screen.getByTestId('ai-key-self_hosted')).getByTestId('ai-key-test-self_hosted'))
    const probe = await screen.findByTestId('ai-key-probe-self_hosted')
    expect(probe).toHaveTextContent('النموذج غير موجود')
    fireEvent.click(within(probe).getByText('gpt-oss-20b'))
    expect(screen.getByTestId('ai-key-model-self_hosted')).toHaveValue('gpt-oss-20b')
  })
})
