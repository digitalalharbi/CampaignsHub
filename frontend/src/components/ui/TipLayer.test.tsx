import { describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { TipLayer, placeTip } from './TipLayer'
import { placeMenu } from '@/features/reports/FitMenu'

/*
 * HOVER-LABEL-FIT-001 / REPORTS-MENU-FIT-001 (Owner 2026-12-25 01:29) — a hover label and a menu are placed inside the screen: above
 * or below the control, moved along the edge, never cut.
 */
describe('hover labels and menus stay inside the screen', () => {
  it('a label over a control at the left edge is moved right, never cut', () => {
    const p = placeTip({ top: 300, bottom: 332, left: 2, width: 32 }, { width: 200, height: 24 }, 1470, 745)
    expect(p.left).toBe(8)
    expect(p.top).toBe(300 - 24 - 6)
  })

  it('a label over a control at the right edge ends 8 px inside it', () => {
    const p = placeTip({ top: 300, bottom: 332, left: 1450, width: 16 }, { width: 200, height: 24 }, 1470, 745)
    expect(p.left + 200).toBe(1470 - 8)
  })

  it('a label with no room above goes below the control', () => {
    const p = placeTip({ top: 4, bottom: 36, left: 600, width: 32 }, { width: 120, height: 24 }, 1470, 745)
    expect(p.top).toBe(36 + 6)
  })

  it('a menu near the foot of the screen opens above its button, and stays inside the edges', () => {
    const m = placeMenu({ top: 613, bottom: 645, left: 8, right: 40 }, { width: 220, height: 180 }, 1470, 745, true)
    expect(m.top + 180).toBeLessThanOrEqual(613)
    expect(m.left).toBe(8)
  })

  it('a menu with room below opens below its button, its end on the button’s end in RTL', () => {
    const m = placeMenu({ top: 100, bottom: 132, left: 900, right: 960 }, { width: 220, height: 180 }, 1470, 745, true)
    expect(m.top).toBe(136)
    expect(m.left).toBe(960 - 220)
  })

  it('draws the label of the control under a mouse, from its own data-tip', () => {
    render(<><TipLayer /><button type="button" data-tip="نسخ الرابط">x</button></>)
    act(() => { fireEvent.pointerOver(screen.getByText('x'), { pointerType: 'mouse' }) })
    expect(screen.getByTestId('hover-label')).toHaveTextContent('نسخ الرابط')
    act(() => { fireEvent.pointerDown(document.body) })
    expect(screen.queryByTestId('hover-label')).toBeNull()
  })
})
