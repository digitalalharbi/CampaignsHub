import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/*
 * HOVER-LABEL-FIT-001 (Owner 2026-12-25 01:29 «النص يجي جزء منه عند التمرير بطرف الشاشة غير ظاهر») — the short label of a control
 * that shows only an icon (`data-tip`), drawn once for the whole app in a fixed layer and placed from the control's own box: above
 * it, below when there is no room above, and moved along the edge so it never leaves the screen. The CSS pseudo-element it
 * replaces was centred on the control and was cut at the screen's edges.
 *
 * A mouse shows it on hover and the keyboard on focus; a touch shows nothing (a tap acts). A press, a scroll or leaving hides it.
 */

const GAP = 6
const EDGE = 8

/** Where a label of `size` goes for a control at `rect` in a `vw` × `vh` window: above, else below, never past an edge. */
export function placeTip(
  rect: { top: number; bottom: number; left: number; width: number },
  size: { width: number; height: number },
  vw: number,
  vh: number,
): { top: number; left: number } {
  let top = rect.top - size.height - GAP
  if (top < EDGE) top = Math.min(rect.bottom + GAP, vh - size.height - EDGE)
  const centre = rect.left + rect.width / 2 - size.width / 2
  const left = Math.max(EDGE, Math.min(centre, vw - size.width - EDGE))

  return { top: Math.max(EDGE, top), left }
}

export function TipLayer() {
  const [anchor, setAnchor] = useState<{ el: HTMLElement; text: string } | null>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const bubble = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let current: HTMLElement | null = null
    const find = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>('[data-tip]') : null)
    const show = (el: HTMLElement) => {
      const text = el.getAttribute('data-tip')
      if (!text) return
      current = el
      setPos(null)
      setAnchor({ el, text })
    }
    const hide = () => {
      if (current === null) return
      current = null
      setAnchor(null)
    }
    const over = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const el = find(e.target)
      if (el === current) return
      if (el) show(el)
      else hide()
    }
    const out = (e: PointerEvent) => { if (e.relatedTarget === null) hide() }
    const focusIn = (e: FocusEvent) => {
      const el = find(e.target)
      if (el && e.target instanceof Element && e.target.matches(':focus-visible')) show(el)
    }
    document.addEventListener('pointerover', over)
    document.addEventListener('pointerout', out)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('focusin', focusIn)
    document.addEventListener('focusout', hide)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      document.removeEventListener('pointerover', over)
      document.removeEventListener('pointerout', out)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('focusin', focusIn)
      document.removeEventListener('focusout', hide)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [])

  useLayoutEffect(() => {
    if (anchor === null || bubble.current === null) return
    if (!anchor.el.isConnected) {
      setAnchor(null)
      return
    }
    const b = bubble.current.getBoundingClientRect()
    setPos(placeTip(anchor.el.getBoundingClientRect(), { width: b.width, height: b.height }, window.innerWidth, window.innerHeight))
  }, [anchor])

  if (anchor === null) return null

  return createPortal(
    <div
      ref={bubble}
      role="tooltip"
      dir="auto"
      data-testid="hover-label"
      className="pointer-events-none fixed z-[90] w-max max-w-[min(18rem,calc(100vw-16px))] rounded-md bg-text-primary px-2 py-1 text-center text-xs font-semibold leading-snug text-surface"
      style={pos === null ? { top: 0, left: 0, visibility: 'hidden' } : { top: pos.top, left: pos.left }}
    >
      {anchor.text}
    </div>,
    document.body,
  )
}
