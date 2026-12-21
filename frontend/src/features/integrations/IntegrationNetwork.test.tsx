import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { IntegrationNetwork, IntegrationWorkspace, IntegrationFigures } from './IntegrationNetwork'

describe('scoped integration network', () => {
  it('counts actual sources and opens the selected source only', () => {
    const onOpen = vi.fn()
    render(<IntegrationNetwork ar={false} scope="Project A" label="Sources" onOpen={onOpen} sources={[
      { id: 'one', provider: 'meta', name: 'First', needsAction: false },
      { id: 'two', provider: 'salla', name: 'Second', needsAction: true },
    ]} />)
    expect(screen.getByTestId('integration-network-count')).toHaveTextContent('1/2')
    expect(screen.getByTestId('integration-network-value')).toHaveTextContent('1/2')
    expect(screen.getByTestId('integration-network-attention')).toHaveTextContent('1')
    fireEvent.click(screen.getByTestId('integration-network-source-two'))
    expect(onOpen).toHaveBeenCalledWith('two')
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('keeps the entire map and compact rows beside one real inspector', () => {
    const onOpen = vi.fn()
    render(<IntegrationWorkspace inspector={<div data-testid="fixture-inspector">Source details</div>}>
      <IntegrationNetwork ar={false} scope="Project A" label="Sources" onOpen={onOpen} selectedId="source-8"
        summary={<IntegrationFigures label="Summary" figures={[{ id: 'fixture-count', label: 'Accounts', value: 9 }]} />}
        sources={Array.from({ length: 9 }, (_, i) => ({ id: `source-${i}`, provider: 'meta', name: `Account ${i}`, needsAction: i === 8 }))} />
      <ul data-testid="fixture-rows"><li>Actual row</li></ul>
    </IntegrationWorkspace>)
    const main = screen.getByTestId('integration-workspace-main')
    expect(main).toContainElement(screen.getByTestId('integration-network'))
    expect(main).toContainElement(screen.getByTestId('fixture-rows'))
    expect(main).not.toContainElement(screen.getByTestId('fixture-inspector'))
    expect(screen.getByTestId('integration-workspace-inspector')).toContainElement(screen.getByTestId('fixture-inspector'))
    expect(screen.getByTestId('integration-network-count')).toHaveTextContent('8/9')
    expect(screen.getByTestId('integration-network-sources').querySelectorAll('button')).toHaveLength(7)
    fireEvent.click(screen.getByRole('button', { name: 'Next sources' }))
    const selected = screen.getByTestId('integration-network-source-source-8')
    expect(selected).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(selected)
    expect(onOpen).toHaveBeenCalledWith('source-8')
    expect(screen.getByTestId('fixture-count')).toHaveTextContent('9')
  })

  it('has no invented sources when the scope is empty', () => {
    render(<IntegrationNetwork ar={true} scope="مشروع" label="مصادر" sources={[]} onOpen={vi.fn()} />)
    expect(screen.getByTestId('integration-network-count')).toHaveTextContent('0')
    expect(screen.getByTestId('integration-network-sources').querySelectorAll('button')).toHaveLength(0)
  })
})
