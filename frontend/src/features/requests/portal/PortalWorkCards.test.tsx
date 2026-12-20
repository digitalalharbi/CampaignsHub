import { describe, expect, it } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { useState } from 'react'
import { PortalStatusStrip } from './PortalWorkCards'
import { renderWithProviders } from '@/test/utils'

function Example() {
  const [value, setValue] = useState('')
  const rows = ['paid', 'paid', 'unpaid']
  return <>
    <PortalStatusStrip rows={rows} value={value} onChange={setValue} label={(status) => status} ar={false} />
    <output data-testid="filtered-count">{rows.filter((row) => !value || row === value).length}</output>
  </>
}

describe('portal workflow status filtering', () => {
  it('filters the displayed collection and resets without asserting a server total', () => {
    renderWithProviders(<Example />, { locale: 'en' })
    const unpaid = screen.getByRole('button', { name: /unpaid/ })
    fireEvent.click(unpaid)
    expect(unpaid).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('filtered-count')).toHaveTextContent('1')
    fireEvent.click(screen.getByRole('button', { name: /All displayed/ }))
    expect(screen.getByTestId('filtered-count')).toHaveTextContent('3')
  })
})
