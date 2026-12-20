import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { IntegrationNetwork } from './IntegrationNetwork'

describe('scoped integration network', () => {
  it('counts actual sources and opens the selected source only', () => {
    const onOpen = vi.fn()
    render(<IntegrationNetwork ar={false} scope="Project A" label="Sources" onOpen={onOpen} sources={[
      { id: 'one', provider: 'meta', name: 'First', needsAction: false },
      { id: 'two', provider: 'salla', name: 'Second', needsAction: true },
    ]} />)
    expect(screen.getByTestId('integration-network-count')).toHaveTextContent('2')
    expect(screen.getByTestId('integration-network-attention')).toHaveTextContent('1')
    fireEvent.click(screen.getByTestId('integration-network-source-two'))
    expect(onOpen).toHaveBeenCalledWith('two')
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('has no invented sources when the scope is empty', () => {
    render(<IntegrationNetwork ar={true} scope="مشروع" label="مصادر" sources={[]} onOpen={vi.fn()} />)
    expect(screen.getByTestId('integration-network-count')).toHaveTextContent('0')
    expect(screen.getByTestId('integration-network-sources').querySelectorAll('button')).toHaveLength(0)
  })
})
