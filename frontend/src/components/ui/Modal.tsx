import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

type Size = 'sm' | 'md' | 'lg' | 'xl'

const sizes: Record<Size, string> = {
  sm: 'max-w-[420px]',
  md: 'max-w-[560px]',
  lg: 'max-w-[760px]',
  xl: 'max-w-[1000px]',
}

/** Accessible modal: Escape to close, click-outside to close, focus trapped inside. */
export function Modal({
  open,
  onClose,
  title,
  size = 'md',
  children,
  footer,
}: {
  open: boolean
  onClose: () => void
  title?: string
  size?: Size
  children: ReactNode
  footer?: ReactNode
}) {
  const panelRef = useRef<HTMLDivElement>(null)

  /*
   * `onClose` is held in a ref so the effect below does not depend on its identity.
   *
   * Every caller passes an inline arrow — `onClose={() => setOpen(false)}` — which is a new function
   * on each render of the parent. With `onClose` in the dependency list the effect therefore re-ran
   * on EVERY re-render, and re-ran the focus call with it: any query settling behind an open modal
   * pulled focus out of whatever the person was typing into. Keystrokes landing in that instant went
   * nowhere, and the field they had just filled looked as though it had emptied itself.
   *
   * A ref keeps the handler current without making it a reason to re-run.
   */
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
      if (e.key === 'Tab') trapFocus(e, panelRef.current)
    }
    document.addEventListener('keydown', onKey)

    /*
     * The field the modal's author designated, and only then the first focusable thing.
     *
     * A single comma-separated selector returns the first match in DOCUMENT order, so the close
     * button in the title row always won and `data-autofocus` never did anything — every modal
     * opened with focus on "close" no matter which field it was asking for.
     */
    const panel = panelRef.current
    const target = panel?.querySelector<HTMLElement>('[data-autofocus]')
      ?? panel?.querySelector<HTMLElement>('button,input,textarea,select')
    target?.focus()

    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  if (!open) return null

  /*
   * MODAL-PORTAL-001 — rendered on <body>, never inside its caller. A `fixed` overlay is positioned against the
   * nearest ancestor with a transform, filter or backdrop-filter, not the screen: the budget-issue dialog opened from
   * the top bar (sticky, `backdrop-blur-md`) was centred on the 60px bar and its top 270px went off screen.
   */
  return createPortal(
    <div
      /*
       * UX-MOTION-TOKENS-001 — opacity only, and only when motion is allowed.
       * Not a slide or a scale: a dialog whose buttons move while it opens is a click that misses
       * (see CLICK-STABLE-001 below). A fade changes nothing a pointer can land on, and nothing waits
       * for it — the dialog is interactive from its first frame.
       *
       * z-[60], the overlay layer (DetailPanel, drawers): at z-50 the phone's bottom tab bar (also z-50, later in the
       * document) sat over the sheet's footer and swallowed its confirm button (found by project-lifecycle.spec at 390px).
       */
      className="modal-overlay fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center sm:p-2 motion-safe:animate-[fadeIn_var(--motion-panel)_var(--motion-ease)_both]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {/*
        The body scrolls; the title and the actions do not — CLICK-STABLE-001.

        The whole panel used to be one scrolling box, so its height followed its contents and the
        actions sat wherever the content had reached. In a modal whose body fills in from a query
        that means the buttons MOVE after the modal has been shown: the report builder's scope
        picker stands in at 160px, settles far taller, and then grows again when its templates
        arrive, and «إنشاء وتوليد» travelled down the screen twice.

        A press and its release must reach the same element for a click to exist, so a button that
        moves in between is a click that never happens — no error, no request, and a three-minute
        wait for a response nobody asked for. That is exactly how `report-pdf-download.spec.ts` died
        on firefox: `waitForResponse` on `POST /reports` timed out because no POST was ever sent.

        Pinning the actions also fixes the ordinary version of the same problem, which is that in a
        tall modal you had to scroll to find the button that finishes the job.
      */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        /*
          NOV-MOBILE-001 — a bottom sheet on a phone, a centred dialog from `sm` up.
          A centred card on a 360px screen leaves a 16px frame of page around a form that wants the whole
          width; a sheet that rises from the bottom reads as «this is a layer», keeps the thumb's reach, and
          clears the home indicator. `dvh`, not `vh`: the latter is the height WITHOUT the browser bars.
        */
        className={`flex max-h-[92dvh] w-full flex-col rounded-t-[20px] border border-border bg-surface shadow-[var(--shadow-large)] sm:max-h-[96dvh] sm:rounded-[16px] ${sizes[size]}`}
      >
        {title && (
          <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3">
            {/* ENTITY-NAME-READS-001 — a Latin name («27Oct 2026 ــ Sales ــ Purchase») keeps its own order in an Arabic dialog. */}
            <h3 className="min-w-0 break-words font-[var(--font-heading)] text-base font-bold text-text-primary"><bdi>{title}</bdi></h3>
            {/* POPUP-CLOSE-001 — the same «✕ إغلاق» pill as `CloseButton`, inline: this file ships in the public report's budgeted bundle. */}
            <button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-10 items-center gap-1 rounded-xl border border-border px-3 text-sm font-semibold text-text-secondary hover:bg-surface-hover">
              <X size={16} aria-hidden />
              {document.documentElement.lang === 'en' ? 'Close' : 'إغلاق'}
            </button>
          </div>
        )}
        <div className="modal-scroll min-h-0 flex-1 overflow-y-auto p-5 text-sm text-text-secondary">{children}</div>
        {footer && (
          <div className="flex shrink-0 justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  )
}

function trapFocus(e: KeyboardEvent, container: HTMLElement | null) {
  if (!container) return
  const focusables = container.querySelectorAll<HTMLElement>(
    'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
  )
  if (focusables.length === 0) return
  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}
