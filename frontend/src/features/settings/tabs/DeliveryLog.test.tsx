import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'

import { DeliveryLog } from './DeliveryLog'
import type { DeliveryRow } from '../deliveryLog'
import { renderWithProviders } from '@/test/utils'

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>()
  return { ...actual, useDeliveryLog: vi.fn() }
})

import { useDeliveryLog } from '../api'

/**
 * EMAIL-SETTINGS-DEPTH-001 — the delivery log reaches a screen.
 *
 * The ledgers have recorded every attempt since they shipped, `useDeliveryLog` and
 * `summariseDeliveries` were written and tested, and nothing rendered them. A log nobody can open
 * answers no question — and the question it exists for is the one somebody asks with a client on the
 * phone saying they never see the report.
 *
 * The two ways of getting this wrong are both easy to write by accident, and both are asserted:
 * counting only successes, so «12 sent» cannot say the last four failed; and treating an empty log
 * as «no failures», which hides the strongest signal on the page behind a reassuring zero.
 */
const row = (over: Partial<DeliveryRow> = {}): DeliveryRow => ({
  source: 'digest',
  kind: 'daily_digest',
  recipient: 'lead@agency.test',
  status: 'sent',
  reason: null,
  attempts: 1,
  at: '2026-08-29T08:04:00Z',
  ...over,
})

const log = (rows: DeliveryRow[]) =>
  vi.mocked(useDeliveryLog).mockReturnValue({ data: rows, isLoading: false, isError: false, refetch: vi.fn() } as never)

describe('the delivery log', () => {
  beforeEach(() => vi.clearAllMocks())

  it('counts what was sent, what failed and what is waiting on the provider', async () => {
    log([
      row(),
      row({ status: 'failed', reason: 'provider_refused' }),
      row({ status: 'awaiting_provider_credentials' }),
    ])
    renderWithProviders(<DeliveryLog />, { locale: 'en' })

    expect(await screen.findByTestId('delivery-count-sent')).toHaveTextContent('1')
    expect(screen.getByTestId('delivery-count-failed')).toHaveTextContent('1')
    expect(screen.getByTestId('delivery-count-blocked')).toHaveTextContent('1')
  })

  /**
   * Nothing sent is not «no failures».
   *
   * Every count on an empty log is zero, and zero failures reads as health — on a workspace that
   * expects a daily digest, an empty log is the strongest signal there is.
   */
  it('says nothing has been sent rather than reporting zero failures', async () => {
    log([])
    renderWithProviders(<DeliveryLog />, { locale: 'en' })

    expect(await screen.findByText(/Nothing has been sent yet/)).toBeInTheDocument()
    expect(screen.queryByTestId('delivery-count-failed')).not.toBeInTheDocument()
  })

  it('says why a send failed, in words as well as in the ledger code', async () => {
    log([row({ status: 'failed', reason: 'no_recipients' })])
    renderWithProviders(<DeliveryLog />, { locale: 'en' })

    const reason = await screen.findByTestId('delivery-reason-0')
    expect(reason).toHaveTextContent('Nobody is subscribed to this type.')
    /* The machine code stays, for a support conversation. */
    expect(reason).toHaveTextContent('no_recipients')
  })

  /**
   * A reason this build has never heard of still prints.
   *
   * Rendering only known reasons would silently drop a new failure mode — the reader would see a
   * failed row with no explanation and no way to ask about it.
   */
  it('prints an unrecognised reason rather than swallowing it', async () => {
    log([row({ status: 'failed', reason: 'quota_exhausted' })])
    renderWithProviders(<DeliveryLog />, { locale: 'en' })

    expect(await screen.findByTestId('delivery-reason-0')).toHaveTextContent('quota_exhausted')
  })

  it('shows the attempt count only when there was more than one', async () => {
    log([row({ status: 'failed', reason: 'provider_refused', attempts: 3 }), row()])
    renderWithProviders(<DeliveryLog />, { locale: 'en' })

    expect(await screen.findByTestId('delivery-attempts-0')).toHaveTextContent('3 attempts')
    expect(screen.queryByTestId('delivery-attempts-1')).not.toBeInTheDocument()
  })

  /**
   * A digest is one send per person, summarised — it has no single recipient, and inventing one lies.
   *
   * The `kind` is deliberately NOT `daily_digest` here: asserting the row contains «digest» passed
   * even with a hardcoded address injected, because the kind contains the word too. What the test
   * has to say is that no address appears.
   */
  it('does not invent a recipient for a digest row', async () => {
    log([row({ recipient: null, kind: 'weekly_summary' })])
    renderWithProviders(<DeliveryLog />, { locale: 'en' })

    const item = await screen.findByTestId('delivery-row-0')
    expect(item).toHaveTextContent('digest')
    expect(item.textContent ?? '').not.toMatch(/@/)
  })

  it('speaks Arabic', async () => {
    log([row({ status: 'failed', reason: 'no_recipients' })])
    renderWithProviders(<DeliveryLog />, { locale: 'ar' })

    expect(await screen.findByTestId('delivery-reason-0')).toHaveTextContent('لا يوجد مستلمون مشتركون في هذا النوع.')
  })

  // TEAM-MAIL-LOG-001 — who received what, inside or outside the platform, with the quiet rows folded away by default.
  it('names each mail, marks internal and external recipients and filters by them', async () => {
    const { fireEvent } = await import('@testing-library/react')
    log([
      row({ label: 'ملخص المشاريع : أمس', audience: 'internal', recipient: 'pm@agency.test' }),
      row({ source: 'external', kind: 'spend_summary_external', label: 'متابعة الميزانية (خارج المنصة)', audience: 'external', recipient: 'client@brand.test' }),
      row({ status: 'skipped', reason: 'no_delivery', audience: 'internal', recipient: 'quiet@agency.test' }),
    ])
    renderWithProviders(<DeliveryLog />, { locale: 'ar' })

    expect(screen.getByText('ملخص المشاريع : أمس')).toBeInTheDocument()
    expect(screen.getByText('داخلي')).toBeInTheDocument()
    expect(screen.getByText('خارجي')).toBeInTheDocument()
    expect(screen.queryByText('quiet@agency.test')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('delivery-audience-external'))
    expect(screen.getByText('client@brand.test')).toBeInTheDocument()
    expect(screen.queryByText('pm@agency.test')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('delivery-audience-all'))
    fireEvent.click(screen.getByTestId('delivery-hide-quiet'))
    expect(screen.getByText('quiet@agency.test')).toBeInTheDocument()
  })

  it('narrows the log to what matches the search: recipient, message or project', () => {
    log([
      row({ recipient: 'finance@agency.test', label: 'مهم: أضف ميزانية', project: 'Alpha' }),
      row({ recipient: 'lead@agency.test', label: 'ملخص المشاريع : أمس', project: 'Beta' }),
    ])
    renderWithProviders(<DeliveryLog />, { locale: 'ar' })

    expect(screen.getAllByTestId(/^delivery-row-/)).toHaveLength(2)
    fireEvent.change(screen.getByTestId('delivery-search'), { target: { value: 'FINANCE' } })
    expect(screen.getAllByTestId(/^delivery-row-/)).toHaveLength(1)
    fireEvent.change(screen.getByTestId('delivery-search'), { target: { value: 'beta' } })
    expect(screen.getAllByTestId(/^delivery-row-/)).toHaveLength(1)
    fireEvent.change(screen.getByTestId('delivery-search'), { target: { value: 'لا شيء يطابق' } })
    expect(screen.queryAllByTestId(/^delivery-row-/)).toHaveLength(0)
    fireEvent.click(screen.getByTestId('delivery-search-clear'))
    expect(screen.getAllByTestId(/^delivery-row-/)).toHaveLength(2)
  })

  // SETTINGS-NOTIF-TEAM-001 — the log is read a page at a time; a new search starts from the first page.
  it('shows ten rows a page and a search returns to the first page', () => {
    log(Array.from({ length: 25 }, (_, i) => row({ recipient: `member${i + 1}@agency.test`, project: i % 2 === 0 ? 'Even' : 'Odd' })))
    renderWithProviders(<DeliveryLog />, { locale: 'en' })

    expect(screen.getAllByTestId(/^delivery-row-/)).toHaveLength(10)
    expect(screen.getByText('member1@agency.test')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('member11@agency.test')).toBeInTheDocument()
    expect(screen.queryByText('member1@agency.test')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getAllByTestId(/^delivery-row-/)).toHaveLength(5)

    fireEvent.change(screen.getByTestId('delivery-search'), { target: { value: 'odd' } })
    expect(screen.getAllByTestId(/^delivery-row-/)).toHaveLength(10)
    expect(screen.getByText('member2@agency.test')).toBeInTheDocument()
  })

  // DELIVERY-LOG-FIT-001 — a message whose ledger names it by its code reads in words; the code stays in its tooltip.
  it('never prints a message code as its name', () => {
    log([
      row({ kind: 'alert_event', label: 'alert_event' }),
      row({ kind: 'scheduled_report', label: undefined }),
      row({ kind: 'something_new', label: 'something_new' }),
      row({ kind: 'daily', label: 'ملخص المشروع : أمس' }),
    ])
    renderWithProviders(<DeliveryLog />, { locale: 'ar' })
    const names = screen.getAllByTestId(/^delivery-row-/).map((r) => r.querySelector('span span')?.textContent)
    expect(names).toEqual(['تنبيه', 'تقرير مجدول', 'رسالة', 'ملخص المشروع : أمس'])
    expect(screen.queryByText('alert_event')).not.toBeInTheDocument()
    expect(screen.getByText('تنبيه').getAttribute('title')).toBe('alert_event')
  })
  // DELIVERY-LOG-FIT-001 — no line of its own for the counts, no title repeating the pressed part, the long chip in its tooltip.
  it('puts the counts on the pager line and keeps the hide chip short', () => {
    log(Array.from({ length: 30 }, (_, i) => row({ recipient: `member${i}@agency.test` })))
    renderWithProviders(<DeliveryLog />, { locale: 'ar' })
    expect(screen.getByTestId('delivery-summary').parentElement).toContainElement(screen.getByTestId('delivery-pager'))
    expect(screen.getByTestId('delivery-filters')).not.toContainElement(screen.getByTestId('delivery-summary'))
    expect(screen.queryByRole('heading', { name: 'سجل الإرسال' })).not.toBeInTheDocument()
    const chip = screen.getByTestId('delivery-hide-quiet')
    expect(chip).toHaveTextContent('إخفاء غير المُرسَل')
    expect(chip.getAttribute('title')).toBe('إخفاء ما لم يُرسل لعدم وجود بيانات')
  })
})
