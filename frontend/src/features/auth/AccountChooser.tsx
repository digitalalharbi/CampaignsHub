import { useState } from 'react'
import { ChevronLeft, ChevronRight, Pencil, Plus, ShieldCheck, X } from 'lucide-react'
import type { KnownAccount } from './knownAccounts'

/**
 * LOGIN-ACCOUNT-CHOOSER-001 (Owner, 2026-11-29) — the sign-in page opens on the accounts this browser knows, the way Salla's does.
 *
 * Step one is a list of account cards and «إضافة حساب آخر»; picking a card opens the password step for that account, with the
 * card on top and a pencil to go back. Nothing signs in by itself: a card carries the email, the name and the workspace the
 * person already saw on screen, never a password or a token (see `knownAccounts.ts`).
 *
 * Removing an account is a deliberate act: the control shows on hover or focus (always on touch screens) and asks once.
 */

function initial(account: KnownAccount): string {
  return (account.name !== '' ? account.name : account.email).trim().charAt(0).toUpperCase()
}

function Avatar({ account }: { account: KnownAccount }) {
  return (
    <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-600/15 font-heading text-base font-bold text-brand-600">
      {initial(account)}
    </span>
  )
}

/** Name, email and workspace — the same three lines on the list and on the password step. */
function Identity({ account, ar, current }: { account: KnownAccount; ar: boolean; current?: boolean }) {
  const label = account.name !== '' ? account.name : account.email

  return (
    <span className="min-w-0 flex-1">
      <span className="flex items-center gap-1.5 text-[15px] font-bold text-text-primary">
        <span className="truncate">{label}</span>
        {account.isAdmin && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-600/10 px-2 py-0.5 text-[11px] font-semibold text-brand-600">
            <ShieldCheck size={12} /> {ar ? 'لوحة الإدارة' : 'Admin'}
          </span>
        )}
        {current && (
          <span data-testid="account-current" className="inline-flex shrink-0 items-center rounded-full bg-brand-600/10 px-2 py-0.5 text-[11px] font-semibold text-brand-600">
            {ar ? 'الحالي' : 'Current'}
          </span>
        )}
      </span>
      {account.name !== '' && (
        <span dir="ltr" className="mt-0.5 block truncate text-[13px] text-text-secondary" style={{ textAlign: ar ? 'right' : 'left' }}>{account.email}</span>
      )}
      {account.workspace !== '' && (
        <span data-testid="account-workspace" className="mt-0.5 block truncate text-xs text-text-muted">{account.workspace}</span>
      )}
    </span>
  )
}

export function AccountChooser({
  ar,
  accounts,
  currentEmail,
  onPick,
  onRemove,
  onAdd,
}: {
  ar: boolean
  accounts: KnownAccount[]
  /** The account signed in now, when this list is opened to switch. */
  currentEmail?: string | null
  onPick: (account: KnownAccount) => void
  onRemove: (email: string) => void
  onAdd: () => void
}) {
  const [confirming, setConfirming] = useState<string | null>(null)
  const Chevron = ar ? ChevronLeft : ChevronRight
  const current = currentEmail?.trim().toLowerCase() ?? null

  return (
    <div data-testid="login-account-chooser" className="mt-6">
      <ul className="grid gap-3">
        {accounts.map((a) => (
          <li key={a.email} className="group relative">
            {confirming === a.email ? (
              <div data-testid="login-account-remove-confirm" className="flex min-h-[76px] flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3">
                <span className="min-w-0 flex-1 text-sm text-text-primary">
                  {ar ? 'إزالة هذا الحساب من هذا الجهاز؟' : 'Remove this account from this device?'}
                  <span dir="ltr" className="block truncate text-xs text-text-muted" style={{ textAlign: ar ? 'right' : 'left' }}>{a.email}</span>
                </span>
                <button
                  type="button"
                  data-testid="login-account-remove-yes"
                  onClick={() => { setConfirming(null); onRemove(a.email) }}
                  className="rounded-lg px-3 py-1.5 text-sm font-semibold text-danger hover:bg-surface-hover"
                >
                  {ar ? 'إزالة' : 'Remove'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(null)}
                  className="rounded-lg px-3 py-1.5 text-sm font-semibold text-text-secondary hover:bg-surface-hover"
                >
                  {ar ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="login-known-account"
                  onClick={() => onPick(a)}
                  className="flex min-h-[76px] w-full items-center gap-3 rounded-2xl border border-border bg-surface py-3 pe-14 ps-4 text-start transition-colors hover:border-brand-500 focus-visible:border-brand-500 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-500/15"
                >
                  <Avatar account={a} />
                  <Identity account={a} ar={ar} current={current === a.email} />
                </button>
                <span aria-hidden className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 text-text-muted transition-opacity group-hover:opacity-0 group-focus-within:opacity-0 [@media(hover:none)]:hidden">
                  <Chevron size={18} />
                </span>
                <button
                  type="button"
                  data-testid="login-known-account-remove"
                  onClick={() => setConfirming(a.email)}
                  aria-label={ar ? `إزالة ${a.email} من هذا الجهاز` : `Remove ${a.email} from this device`}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 rounded-lg p-2 text-text-muted opacity-0 transition-opacity hover:bg-surface-hover hover:text-text-primary focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                >
                  <X size={15} />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>

      <button
        type="button"
        data-testid="login-add-account"
        onClick={onAdd}
        className="mt-3 flex min-h-[64px] w-full items-center gap-3 rounded-2xl border border-brand-500/60 bg-transparent px-4 text-start text-[15px] font-semibold text-text-primary transition-colors hover:border-brand-500 hover:bg-brand-600/5"
      >
        <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-brand-500 text-brand-600">
          <Plus size={18} />
        </span>
        {ar ? 'إضافة حساب آخر' : 'Add another account'}
      </button>
    </div>
  )
}

/** The chosen account on the password step, with the pencil that goes back to the list. */
export function ChosenAccountCard({ ar, account, onEdit }: { ar: boolean; account: KnownAccount; onEdit: () => void }) {
  return (
    <div data-testid="login-chosen-account" className="flex items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3">
      <Avatar account={account} />
      <Identity account={account} ar={ar} />
      <button
        type="button"
        data-testid="login-change-account"
        onClick={onEdit}
        aria-label={ar ? 'تغيير الحساب' : 'Change account'}
        className="shrink-0 rounded-lg p-2 text-brand-600 hover:bg-surface-hover"
      >
        <Pencil size={17} />
      </button>
    </div>
  )
}
