import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BulkBar, decideInOrder, summarise } from './ApprovalsBulk'
import type { Proposal } from './api'

const row = (id: string, action: string): Proposal => ({ id, action, status: 'pending' } as unknown as Proposal)

describe('summarise', () => {
  it('counts each kind of change', () => {
    expect(summarise([row('a', 'pause'), row('b', 'pause'), row('c', 'set_daily_budget')], true)).toBe('إيقاف 2، تعديل الميزانية 1')
  })
})

describe('decideInOrder', () => {
  it('goes one at a time through the single decision; a refusal never stops the rest and each is counted for what happened', async () => {
    const calls: string[] = []
    const decideOne = vi.fn(async (_p: string, id: string) => {
      calls.push(id)
      if (id === 'boom') throw new Error('403')
      return { status: id === 'blocked' ? 'blocked' : 'executed' } as Proposal
    })
    const progress: number[] = []
    const out = await decideInOrder('p1', ['a', 'blocked', 'boom', 'b'], 'approve', (n) => progress.push(n), decideOne)
    expect(calls).toEqual(['a', 'blocked', 'boom', 'b'])
    expect(out).toEqual({ done: 2, refused: 1, failed: [{ id: 'boom', message: '403' }] })
    expect(progress).toEqual([1, 2, 3, 4])
  })

  it('counts a rejection as done even when the request was not an executed one', async () => {
    const out = await decideInOrder('p1', ['a'], 'reject', undefined, vi.fn(async () => ({ status: 'rejected' }) as Proposal))
    expect(out.done).toBe(1)
  })
})

describe('BulkBar', () => {
  it('asks first, names what will happen, and does nothing until «نعم»', async () => {
    const onSettled = vi.fn()
    render(<BulkBar projectId="p1" selected={new Set(['a', 'b'])} rows={[row('a', 'pause'), row('b', 'set_daily_budget')]} ar onClear={() => undefined} onSettled={onSettled} />)
    expect(screen.getByTestId('bulk-count')).toHaveTextContent('المحدد: 2')
    fireEvent.click(screen.getByTestId('bulk-approve'))
    expect(screen.getByTestId('bulk-confirm')).toHaveTextContent('تأكيد اعتماد 2 تغييرًا؟')
    expect(screen.getByTestId('bulk-confirm')).toHaveTextContent('إيقاف 1، تعديل الميزانية 1')
    expect(onSettled).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('bulk-back'))
    expect(screen.getByTestId('bulk-count')).toBeInTheDocument()
  })

  it('renders nothing when nothing is selected', () => {
    const { container } = render(<BulkBar projectId="p1" selected={new Set()} rows={[row('a', 'pause')]} ar onClear={() => undefined} onSettled={() => undefined} />)
    expect(container).toBeEmptyDOMElement()
    void waitFor
  })
})
