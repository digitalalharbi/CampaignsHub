import { describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { StoreChain } from './StoreChain'

const base = { spend: 30000, clicks: 12000, storeOrders: 400, salesBefore: 150000, net: 110000, cur: 'SAR', platforms: [{ provider: 'meta', spend: 20000, claimed: 700 }, { provider: 'snapchat', spend: 10000, claimed: null }] }

describe('STORE-CHAIN-001', () => {
  it('draws spend → clicks → store orders → sales with the cost per order and MER between them', () => {
    renderWithProviders(<StoreChain c={base} ar={false} />, { locale: 'en' })
    const c = screen.getByTestId('store-chain')
    expect(within(c).getByTestId('store-chain-orders')).toHaveTextContent('400')
    expect(within(c).getByTestId('store-chain-orders')).toHaveTextContent('75')
    expect(within(c).getByTestId('store-chain-sales')).toHaveTextContent('MER 5.00')
    expect(within(c).getByTestId('store-chain-gap')).toHaveTextContent('×1.8')
    expect(within(c).getByTestId('store-chain-platform-snapchat')).toHaveTextContent('No orders sent')
  })

  it('is not drawn without ad spend, and drops the clicks link rather than drawing zero', () => {
    const { container, rerender } = renderWithProviders(<StoreChain c={{ ...base, spend: null }} ar={false} />, { locale: 'en' })
    expect(container.querySelector('[data-testid=store-chain]')).toBeNull()
    rerender(<StoreChain c={{ ...base, clicks: null }} ar={false} />)
    expect(screen.queryByTestId('store-chain-clicks')).toBeNull()
  })
})
