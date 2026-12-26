import { Building2, Check, EyeOff, Lock, Wallet } from 'lucide-react'
import { agencyNavGroups, agencySettingsGroup } from '@/layouts/agencyNav'
import type { NavGroup, NavLeaf } from '@/layouts/SidebarNav'
import { pageOpenFor, rolePagesOf, type AccessView } from '@/lib/accessSections'
import { clients as countedClients, pages as countedPages } from '@/lib/counted'
import type { AccessInvitation, AccessMember } from './accessApi'

/**
 * TEAM-SEES-001 (Owner 2026-12-25: «الصلاحيات للفريق لدرجة اني ما ادري وش آلي يظهر لهم او لا») — what one person's
 * side menu shows, drawn as that menu: each category with the pages it opens for them and the ones it hides.
 *
 * It is not a description. The pages are the rail's own (`agencyNavGroups`), and each is decided by `pageOpenFor` — the
 * function the rail asks for the signed-in person — with this member's role, owner flag, held keys and section
 * switches, as the access center returns them. So the picture is the rail they get on their next page load.
 */
type Row = AccessMember | AccessInvitation

const RAIL: readonly NavGroup[] = [...agencyNavGroups, agencySettingsGroup]

export function viewOf(row: Row): AccessView {
  const owner = 'is_owner' in row && row.is_owner
  const sections = row.sections ? Object.entries(row.sections).filter(([, on]) => on).map(([k]) => k) : undefined

  return { roleSlug: row.category, isOwner: owner, permissions: row.permissions ?? [], sections, pages: rolePagesOf(row.role_pages) }
}

export interface SeenGroup { group: NavGroup; open: NavLeaf[]; closed: NavLeaf[] }

export function seenRail(view: AccessView): SeenGroup[] {
  return RAIL.map((group) => ({
    group,
    open: group.leaves.filter((l) => pageOpenFor(view, l.to)),
    closed: group.leaves.filter((l) => !pageOpenFor(view, l.to)),
  }))
}

/** The money a member reads: budgets and the figures beside campaigns follow `budget.view`. */
export const seesMoney = (view: AccessView) => view.isOwner || (view.permissions ?? []).includes('budget.view')

/**
 * A row's reading of the side menu they get (TEAM-PAGE-ONE-001, Owner 2026-12-26: «بدائية ومعقدة جدا وغير واضحة»): one
 * slim bar, a segment per rail category lit when it opens a page for them, the count of pages in words, and whether they
 * read money. The twenty icons it replaced said the same thing and nobody could read them.
 */
export function SeesStrip({ row, ar }: { row: Row; ar: boolean }) {
  if (row.audience !== 'team') {
    return <span className="text-xs text-text-muted" data-testid="sees-strip-portal">{ar ? 'بوابة العميل فقط' : 'Client portal only'}</span>
  }

  return <ViewStrip view={viewOf(row)} ar={ar} />
}

/** The same strip for any access view — a member's, or a role's before anyone holds it (TEAM-ROLES-RAIL-001). */
export function ViewStrip({ view, ar }: { view: AccessView; ar: boolean }) {
  const rail = seenRail(view)
  const open = rail.reduce((a, g) => a + g.open.length, 0)
  const total = rail.reduce((a, g) => a + g.open.length + g.closed.length, 0)
  const hidden = rail.filter((g) => g.open.length === 0).map((g) => (ar ? g.group.ar : g.group.en))
  const money = seesMoney(view)
  const locale = ar ? 'ar' : 'en'

  return (
    <span className="flex min-w-0 items-center gap-1.5 sm:gap-2" data-testid="sees-strip" data-open={open}
      title={hidden.length > 0 ? `${ar ? 'مخفي' : 'Hidden'}: ${hidden.join('، ')}` : undefined}>
      <span className="flex h-2 w-10 shrink-0 gap-px sm:w-20 overflow-hidden rounded-full" aria-hidden>
        {rail.map(({ group, open: pagesOpen }) => (
          <span key={group.key} data-testid={`sees-group-${group.key}`} data-open={pagesOpen.length > 0 ? 'true' : 'false'}
            className={`h-full flex-1 ${pagesOpen.length > 0 ? 'bg-brand-500' : 'bg-surface-secondary'}`} />
        ))}
      </span>
      <span className="min-w-0 truncate whitespace-nowrap text-xs text-text-secondary" data-testid="sees-pages">
        {open === total ? (ar ? 'كل الصفحات' : 'Every page') : `${open} / ${countedPages(total, locale)}`}
      </span>
      <span data-testid="sees-money-mark" data-on={money ? 'true' : 'false'} title={money ? (ar ? 'يرى المبالغ' : 'Sees amounts') : (ar ? 'لا يرى المبالغ' : 'No amounts')}
        className={`flex size-6 shrink-0 items-center justify-center rounded-full ${money ? 'bg-success-soft text-success' : 'bg-surface-secondary text-text-muted'}`}>
        {money ? <Wallet size={12} aria-hidden /> : <EyeOff size={12} aria-hidden />}
      </span>
    </span>
  )
}

/** The whole picture: their side menu as it will be drawn, what it hides, which clients they reach and whether they read money. */
export function MemberSees({ row, ar }: { row: Row; ar: boolean }) {
  if (row.audience !== 'team') {
    return (
      <section className="rounded-xl border border-border bg-surface-secondary/40 p-3 text-sm text-text-secondary" data-testid="member-sees">
        {ar ? 'يدخل بوابة العميل فقط: تقاريره وطلباته ومحتواه — لا يرى قائمة الوكالة.' : 'Enters the client portal only: their reports, requests and content — never the agency menu.'}
      </section>
    )
  }
  const view = viewOf(row)
  const scope = row.scope
  const clients = view.isOwner || scope.all ? (ar ? 'كل العملاء' : 'Every client')
    : scope.clients.length === 0 ? (ar ? 'لا عملاء' : 'No clients')
      : scope.clients.length === 1 ? scope.clients[0].name : countedClients(scope.clients.length, ar ? 'ar' : 'en')

  return <RailPreview view={view} ar={ar} clients={clients} testid="member-sees" title={ar ? 'ما يظهر له' : 'What they see'} />
}

/**
 * The rail one set of facts draws. Used for a member (their keys and switches) and, live, for a role while its boxes are
 * ticked (the role's own keys, no personal switches) — so changing a box shows at once which pages appear or go.
 */
export function RailPreview({ view, ar, clients, testid, title }: { view: AccessView; ar: boolean; clients?: string; testid: string; title: string }) {
  const rail = seenRail(view)
  const visible = rail.filter((g) => g.open.length > 0)
  const hidden = rail.flatMap((g) => g.closed)

  return (
    <section className="rounded-xl border border-border p-3" data-testid={testid}>
      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="me-auto text-sm font-bold text-text-primary">{title}</span>
        {clients && <Fact testid="sees-clients" icon={<Building2 size={12} aria-hidden />} on>{clients}</Fact>}
        <Fact testid="sees-money" icon={seesMoney(view) ? <Wallet size={12} aria-hidden /> : <EyeOff size={12} aria-hidden />} on={seesMoney(view)}>
          {seesMoney(view) ? (ar ? 'يرى المبالغ' : 'Sees amounts') : (ar ? 'لا يرى المبالغ' : 'No amounts')}
        </Fact>
      </div>

      {/* The rail: one line per category it shows, the pages as chips. */}
      <ul className="grid gap-1" data-testid="sees-rail">
        {visible.map(({ group, open }) => (
          <li key={group.key} className="flex min-w-0 items-start gap-2 rounded-lg bg-surface-secondary/50 px-2 py-1.5" data-testid={`sees-rail-${group.key}`}>
            <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-brand-primary-soft text-brand-600"><group.icon size={13} aria-hidden /></span>
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
              <span className="me-1 text-xs font-bold text-text-primary">{ar ? group.ar : group.en}</span>
              {open.map((l) => (
                <span key={l.to} className={`inline-flex items-center gap-0.5 rounded-full border border-border bg-surface px-1.5 py-0.5 text-xs text-text-secondary ${open.length === 1 && (ar ? l.ar === group.ar : l.en === group.en) ? 'sr-only' : ''}`}
                  data-testid={`sees-page-${l.to.replace('/agency/', '')}`}>
                  <Check size={10} className="text-success" aria-hidden />{ar ? l.ar : l.en}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>

      {hidden.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1" data-testid="sees-hidden">
          <span className="me-1 inline-flex items-center gap-1 text-xs font-semibold text-text-muted"><Lock size={11} aria-hidden />{ar ? 'مخفي' : 'Hidden'}</span>
          {hidden.map((l) => (
            <span key={l.to} className="rounded-full bg-surface-secondary px-1.5 py-0.5 text-xs text-text-muted line-through decoration-text-muted/50" data-testid={`sees-hidden-${l.to.replace('/agency/', '')}`}>{ar ? l.ar : l.en}</span>
          ))}
        </div>
      )}
    </section>
  )
}

function Fact({ children, icon, on, testid }: { children: React.ReactNode; icon: React.ReactNode; on: boolean; testid: string }) {
  return (
    <span data-testid={testid} data-on={on ? 'true' : 'false'}
      className={`inline-flex max-w-full items-center gap-1 truncate rounded-full px-2 py-0.5 font-semibold ${on ? 'bg-success-soft text-success' : 'bg-surface-secondary text-text-muted'}`}>
      {icon}{children}
    </span>
  )
}
