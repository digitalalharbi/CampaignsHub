import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TenantSectionsPanel } from './TenantSectionsPanel'
import * as api from './api'

const SECTIONS = [
  { key: 'budgets', ar: 'الميزانيات', en: 'Budgets', open: true },
  { key: 'invoices', ar: 'الفواتير', en: 'Invoices', open: true },
  { key: 'subscription', ar: 'الاشتراك وفواتيره', en: 'Subscription', open: true },
]

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}><TenantSectionsPanel tenantId="t1" ar /></QueryClientProvider>)
}

describe('TenantSectionsPanel (WORKSPACE-SECTIONS-OFF-001)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(api, 'fetchTenantSections').mockResolvedValue({ sections: SECTIONS })
  })

  it('closes invoices and the subscription for the whole workspace with a reason', async () => {
    const set = vi.spyOn(api, 'setTenantSections').mockResolvedValue({
      sections: SECTIONS.map((s) => ({ ...s, open: s.key === 'budgets' })),
    })
    mount()
    fireEvent.click(await screen.findByTestId('tenant-section-invoices'))
    fireEvent.click(screen.getByTestId('tenant-section-subscription'))
    expect(screen.getByTestId('tenant-section-invoices').getAttribute('data-open')).toBe('false')

    fireEvent.click(screen.getByTestId('sections-save'))
    expect(await screen.findByTestId('sections-reason-missing')).toBeTruthy()
    expect(set).not.toHaveBeenCalled()

    fireEvent.click(screen.getAllByTestId('sections-reason-ready')[0])
    fireEvent.click(screen.getByTestId('sections-save'))
    await waitFor(() => expect(set).toHaveBeenCalledWith('t1', ['invoices', 'subscription'], 'لديهم إدارة مالية خاصة'))
    await waitFor(() => expect(screen.getByTestId('tenant-section-budgets').getAttribute('data-open')).toBe('true'))
  })

  it('says nothing changed instead of writing the same list', async () => {
    const set = vi.spyOn(api, 'setTenantSections')
    mount()
    await screen.findByTestId('tenant-section-invoices')
    fireEvent.click(screen.getByTestId('sections-save'))
    expect(await screen.findByTestId('sections-save-nochange')).toBeTruthy()
    expect(set).not.toHaveBeenCalled()
  })
})
