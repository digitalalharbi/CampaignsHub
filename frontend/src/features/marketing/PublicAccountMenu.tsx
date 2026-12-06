import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type PointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { LayoutDashboard, LogOut, Users } from 'lucide-react'
import { signOutCompletely } from '@/features/auth/signOut'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'
import type { AuthUser } from '@/lib/api/types'

/**
 * PUBLIC-ACCOUNT-MENU-001 — the public site knows who is signed in, and lets them leave (Owner, 2026-12-01).
 *
 * A signed-in visitor on `/` saw «الرئيسية» and nothing else: no name, no way to change account, no sign-out. Every
 * product the Owner measures against puts the account behind an avatar in the header. This is that avatar.
 *
 * Deliberately NOT the portal `AccountMenu`: its entries are portal-relative (`/account/…` resolved against the URL),
 * and outside a portal they resolve to `/app`, which an agency member cannot open. Here every entry is portal-free:
 * `/dashboard` (the resolver sends each reader to their own portal, ROUTE-HOME-001), the sign-in page in its switching
 * mode (`/login?switch=1`, the saved-account chooser — switching never signs anyone out), and the one sign-out every
 * portal uses (`signOutCompletely`: server session ended, local state cleared, saved accounts kept). After it the
 * reader lands back on this page as a visitor.
 *
 * PUBLIC-SWITCH-ACCOUNT-001 (Owner, 2026-12-06): «تبديل الحساب» pointed at `/switch`, the WORKSPACE switcher, which sends
 * a reader holding one workspace straight on to their dashboard — so switching account landed on «الرئيسية». It opens
 * the account chooser now, the same page the switcher's «إضافة حساب آخر» opens.
 *
 * Opens on hover and closes when the pointer leaves (Owner standard for menus); a tap toggles it for touch. A mouse click
 * on the avatar only opens it: the hover has already opened it, and toggling there closed the menu under the pointer.
 * No shadow (NO-SHADOW-001): the panel is drawn with a border.
 */
export const SWITCH_ACCOUNT_PATH = '/login?switch=1'

function initialsOf(user: AuthUser | null): string {
  if (user?.initials) return user.initials
  const src = (user?.name || user?.email || '?').trim()
  const parts = src.split(/\s+/)
  return (parts.length >= 2 ? parts[0][0] + parts[parts.length - 1][0] : src.slice(0, 2)).toUpperCase()
}

const ITEM = 'flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-start text-sm font-semibold transition-colors'

export function PublicAccountMenu() {
  const ar = useUi((s) => s.locale) === 'ar'
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<number | undefined>(undefined)
  // The pointer that pressed the avatar last: a mouse click must not undo the hover that opened the menu.
  const pressedWith = useRef<string>('')
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  const enter = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    window.clearTimeout(closeTimer.current)
    setOpen(true)
  }
  // A short grace so crossing the gap between the avatar and the panel does not close it.
  const leave = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setOpen(false), 150)
  }

  const signOut = async () => {
    if (leaving) return
    setLeaving(true)
    await signOutCompletely(queryClient, '/')
  }

  if (!user) return null

  return (
    <div ref={rootRef} className="relative" onPointerEnter={enter} onPointerLeave={leave} data-testid="public-account-menu">
      <button
        type="button"
        onPointerDown={(e) => { pressedWith.current = e.pointerType }}
        onClick={() => {
          const mouse = pressedWith.current === 'mouse'
          pressedWith.current = ''
          setOpen((v) => (mouse ? true : !v))
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={ar ? 'قائمة الحساب' : 'Account menu'}
        data-testid="public-account-toggle"
        className="flex h-11 w-11 items-center justify-center rounded-full sm:h-9 sm:w-9"
      >
        <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border border-border bg-brand-100 text-xs font-bold text-brand-700">
          {user.avatar_url ? <img src={user.avatar_url} alt="" className="h-full w-full object-cover" /> : initialsOf(user)}
        </span>
      </button>

      {open && (
        // `top-full` with padding-top, not a margin: the panel touches the button, so the pointer never crosses dead space.
        <div id={menuId} className="absolute end-0 top-full z-50 pt-2">
          <div className="w-[280px] max-w-[86vw] overflow-hidden rounded-2xl border border-border bg-surface-elevated">
            <div className="flex items-center gap-3 border-b border-border bg-surface-secondary p-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand-100 text-sm font-bold text-brand-700">
                {user.avatar_url ? <img src={user.avatar_url} alt="" className="h-full w-full object-cover" /> : initialsOf(user)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-text-primary">{user.name}</div>
                <div className="truncate text-xs text-text-secondary" title={user.email} dir="ltr">{user.email}</div>
                {user.workspace_name && <div className="mt-0.5 truncate text-[11px] text-text-muted">{user.workspace_name}</div>}
              </div>
            </div>

            <div className="p-1.5" role="menu">
              <Link role="menuitem" to="/dashboard" onClick={() => setOpen(false)} className={`${ITEM} text-text-secondary hover:bg-surface-hover hover:text-text-primary`}>
                <LayoutDashboard size={16} className="shrink-0 text-text-muted" />
                {ar ? 'الرئيسية' : 'Dashboard'}
              </Link>
              <Link role="menuitem" to={SWITCH_ACCOUNT_PATH} data-testid="public-switch-account" onClick={() => setOpen(false)} className={`${ITEM} text-text-secondary hover:bg-surface-hover hover:text-text-primary`}>
                <Users size={16} className="shrink-0 text-text-muted" />
                {ar ? 'تبديل الحساب' : 'Switch account'}
              </Link>
            </div>

            <div className="border-t border-border p-1.5" role="menu">
              <button
                type="button"
                role="menuitem"
                onClick={signOut}
                disabled={leaving}
                data-testid="public-sign-out"
                className={`${ITEM} text-danger hover:bg-[var(--negative-background)] disabled:opacity-60`}
              >
                <LogOut size={16} className="shrink-0" />
                {ar ? 'تسجيل الخروج' : 'Sign out'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
