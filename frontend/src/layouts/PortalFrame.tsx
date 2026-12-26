import { MoneyWithheldNote } from '@/components/MoneyWithheldNote'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { FitContext } from './fitContext'
import { useFocusTrap } from '@/lib/useFocusTrap'
import { ReviewBanner } from '@/components/ReviewBanner'
import { SupportBanner } from '@/components/SupportBanner'
import { TwoStepBanner } from '@/components/TwoStepBanner'
import { PortalFooter } from '@/features/legal/PolicyFooter'
import { MOBILE_TAB_BAR_CLEARANCE, MobileTabBar, type MobileMoreGroup, type MobileTab } from './MobileTabBar'

/**
 * SHELL-001 — the frame every portal wears, owned once.
 *
 * ## The defect this exists to remove
 *
 * `AppShell`, `AgencyShell`, `AdminShell` and `InfluencerShell` each hand-built the same skeleton,
 * character for character:
 *
 * ```jsx
 * <div className="flex min-h-screen …">
 *   <aside className="sticky top-0 h-screen … md:flex" />
 *   <div className="flex min-w-0 flex-1 flex-col">
 *     <header className="sticky top-0 …" />
 *     <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-12 pt-4 …">
 *       <Outlet />
 *       <PortalFooter />
 *     </main>
 *   </div>
 * </div>
 * ```
 *
 * Four copies of one layout is four places for one bug to live, and it did:
 *
 * **`<main>` is `flex-1` but lays its children out in normal block flow.** So on any page whose
 * content is shorter than the viewport, `main` stretches to fill the column, the footer sits
 * immediately under the short content, and everything below the footer is empty — a band of dead
 * space, often more than half the screen, with the copyright line stranded in the middle of it. It
 * is not a footer that "ends early"; it is a footer that never learned it should sink.
 *
 * The fix is one line of intent: **`main` becomes the flex column, the content area takes the
 * slack, and the footer is the last item.** Short page → the content box absorbs the space and the
 * footer lands on the bottom edge. Long page → the content box is its natural height and the footer
 * follows the content, as it always did. No `position: fixed`, no viewport arithmetic, nothing that
 * behaves differently at one height than another.
 *
 * ## `100dvh`, not `100vh`
 *
 * `min-h-screen` is `100vh`, which on a mobile browser means the viewport *with the URL bar hidden*
 * — a height the page does not have when it loads. Every portal was therefore ~60px too tall on a
 * phone before you scrolled, which is its own small band of dead space. `100dvh` is the height the
 * page actually has, and it tracks the bar as it collapses.
 *
 * ## What each portal still owns
 *
 * The CONTENTS of the rail, the drawer and the header, and its own four primary tabs. Those genuinely
 * differ — an agency has clients and scopes, an advertiser has integrations and a subscription — and
 * REG-001 exists because they were once shared. This owns the geometry and nothing else.
 */
export function PortalFrame({
  testId,
  /** Desktop rail contents, rendered inside the frame's own `<aside>`. */
  rail,
  /** Mobile drawer contents (the hamburger drawer). Rendered inside the frame's overlay. */
  drawer,
  drawerOpen = false,
  onDrawerClose,
  /** Header contents, rendered inside the frame's own sticky `<header>`. */
  header,
  /** Bottom-navigation tabs on a phone. Four, plus the More sheet the frame adds. */
  tabs,
  /** Everything the tabs do not cover, for the More sheet. Never a subset — see `MobileTabBar`. */
  moreGroups,
  moreHeader,
  /** Rail width, which the portals vary by their own collapse state. */
  railWidth = 'w-[264px]',
  /** NOV-SIDEBAR-001 — the 64px icon strip: tighter padding so a 44px target fits inside it. */
  railCompact = false,
  /** What the phone's navigation layer is called for assistive technology. */
  drawerLabel,
  /** The reading measure for content. Portals with dense tables use the wide one. */
  contentWidth = 'max-w-[1440px]',
  /**
   * OPS-PANEL-001 — an optional panel on the END side, desktop only.
   *
   * Absent (null) it takes no width at all: the panel is not hidden behind a zero-width box, it is
   * not in the tree, so a closed panel cannot move a single pixel of the page.
   */
  endPanel,
  style,
  children,
}: {
  testId?: string
  rail?: ReactNode
  drawer?: ReactNode
  drawerOpen?: boolean
  onDrawerClose?: () => void
  header?: ReactNode
  tabs?: MobileTab[]
  moreGroups?: MobileMoreGroup[]
  moreHeader?: ReactNode
  railWidth?: string
  railCompact?: boolean
  drawerLabel?: string
  contentWidth?: string
  endPanel?: ReactNode
  style?: CSSProperties
  children: ReactNode
}) {
  const hasTabs = Boolean(tabs && tabs.length > 0)
  /* NOV-FIT-001 — set by a page that fits the screen (`useFitLock`); `index.css` pins the height from it. */
  const [fit, setFit] = useState(false)

  return (
    <FitContext.Provider value={setFit}>
    <div data-testid={testId} data-text-clarity data-fit={fit ? 'true' : undefined} style={style} className="flex min-h-[100dvh] bg-background text-text-primary">
      {rail && (
        <aside
          className={`sticky top-0 z-50 hidden h-[100dvh] shrink-0 flex-col overflow-y-auto border-e border-border bg-surface transition-[width] duration-[var(--motion-panel)] ease-[var(--motion-ease)] md:flex ${railCompact ? 'items-stretch gap-3 px-2 py-3' : 'gap-6 p-3.5 [@media(max-height:820px)_and_(pointer:fine)]:gap-3'} ${railWidth}`}
        >
          {rail}
        </aside>
      )}

      {drawer && drawerOpen && onDrawerClose && (
        <MobileDrawer label={drawerLabel} onClose={onDrawerClose}>{drawer}</MobileDrawer>
      )}

      {/*
        * `min-w-0` is load-bearing, not defensive.
        *
        * A flex item's default `min-width: auto` refuses to shrink below its content's intrinsic
        * width, so one wide table or one long unbroken string inside a page pushes this column past
        * the viewport and the WHOLE document scrolls sideways — the table's own `overflow-x` never
        * gets a chance to contain it. This is what keeps a dense portal page honest at 1280px and at
        * 375px alike.
        */}
      <div className="portal-col flex min-w-0 flex-1 flex-col">
        <SupportBanner />
        <ReviewBanner />
        <TwoStepBanner />
        {header}

        {/*
          * The column that fixes the dead space: `main` is the flex parent, the content box takes
          * the slack, the footer is last and therefore sits on the bottom edge of a short page.
          */}
        <main className="portal-main flex min-w-0 flex-1 flex-col">
          {/*
            UI-DENSITY-001 — the frame gives the work more of the screen.

            The owner: «يوجد هوامش ومساحات كبيرة بين اجزاء النظام يجب تقليص الابعاد بين الاجزاء».
            Measured before changing anything: 16px above the first block, 24px down each side and
            48px of dead space under the last one, with 20px between every section — on a 1440px
            desk that is a column of air around a product people read all day.

            Tightened at the frame rather than per page, so every surface moves together and no page
            drifts into its own rhythm. The side padding keeps a 12px floor on a phone, which is what
            stops text meeting the bezel.
          */}
          <div className={`portal-content mx-auto w-full min-w-0 flex-1 px-3 pb-8 pt-3 sm:px-4 lg:px-5 ${contentWidth}`}>
            {/* MEMBER-VISIBILITY-001 — said once, above whatever the page draws, for the project in view. */}
            <MoneyWithheldNote />
            {children}
          </div>
          {/*
            * The footer clears the tab bar, and only the footer does.
            *
            * It is the last thing on the page, so paying the bar's height here is enough for every
            * row above it; paying it on the content box as well would add a phone-sized gap between
            * the content and the footer on every page — the same dead space in a new place.
            */}
          <div className={`portal-foot px-4 sm:px-5 lg:px-6 ${hasTabs ? MOBILE_TAB_BAR_CLEARANCE : ''}`}>
            <div className={`mx-auto w-full ${contentWidth}`}><PortalFooter compact={fit} /></div>
          </div>
        </main>
      </div>

      {endPanel && (
        <aside
          data-testid="portal-end-panel"
          className="sticky top-0 hidden h-[100dvh] w-[320px] shrink-0 flex-col overflow-y-auto border-s border-border bg-surface p-3 lg:flex"
        >
          {endPanel}
        </aside>
      )}

      {hasTabs && <MobileTabBar tabs={tabs!} moreGroups={moreGroups} moreHeader={moreHeader} />}
    </div>
    </FitContext.Provider>
  )
}

/**
 * RAIL-SETTINGS-001 — the rail's middle. Only the sections scroll when the screen is short; what follows them (the settings and the
 * account) stays on the bottom edge, always in view. The flyouts are `position: fixed`, so this scroller does not clip them.
 */
export function RailSections({ children }: { children: ReactNode }) {
  return <div data-testid="rail-sections" className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 [scrollbar-width:none]">{children}</div>
}

/**
 * NOV-SIDEBAR-001 — the phone's navigation, a layer ABOVE the page and not a column beside it.
 *
 * Closed until the ☰ opens it. While open it owns the keyboard (Tab stays inside, Escape closes), the page
 * behind it does not scroll, a press on the backdrop closes it, and it keeps clear of the notch and the home
 * indicator (`env(safe-area-inset-*)`), which is what `viewport-fit=cover` makes the page responsible for.
 * It is `md:hidden`: from tablet width up the rail is the navigation, and a stale open state cannot show a
 * second one.
 */
function MobileDrawer({ label, onClose, children }: { label?: string; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLElement>(null)
  useFocusTrap(panel, true)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = previous }
  }, [onClose])

  return (
    <div className="fixed inset-0 z-[60] md:hidden" role="dialog" aria-modal="true" aria-label={label} data-testid="mobile-drawer">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} data-testid="mobile-drawer-backdrop" />
      <aside
        ref={panel}
        tabIndex={-1}
        className="absolute inset-y-0 start-0 flex h-full w-[min(300px,86vw)] flex-col gap-5 overflow-y-auto overscroll-contain border-e border-border bg-surface p-3.5 shadow-[var(--shadow-large)]"
        style={{
          paddingTop: 'max(0.875rem, env(safe-area-inset-top))',
          paddingBottom: 'max(0.875rem, env(safe-area-inset-bottom))',
          paddingInlineStart: 'max(0.875rem, env(safe-area-inset-left))',
        }}
      >
        {children}
      </aside>
    </div>
  )
}
