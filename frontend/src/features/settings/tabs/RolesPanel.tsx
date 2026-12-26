import { useMemo, useState } from 'react'
import { Check, Globe2, Lock, RotateCcw, ShieldCheck, Users } from 'lucide-react'
import { useRoleActions, useRoles, type PresetRole, type RoleSection, type SavedRole } from '../api'
import { Button } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/States'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { toApiError } from '@/lib/api/client'
import { useUi } from '@/stores/ui'
import { agencyNavGroups, agencySettingsGroup } from '@/layouts/agencyNav'
import type { NavGroup, NavLeaf } from '@/layouts/SidebarNav'
import { pageOpenFor, permissionOfPath, rolePageAllowed, sectionOfPath, type AccessView } from '@/lib/accessSections'
import { ViewStrip, seesMoney } from '../access/MemberSees'

/**
 * TEAM-ROLE-PRESETS-001 — «الأدوار والصلاحيات» (Owner, MASTER_FINAL Appendix A task 7).
 *
 * Ready-made roles, each edited with boxes: which page shows, and which action is allowed. The
 * screen decides nothing the server does not check again — every box is a permission key the routes
 * already enforce, and the server refuses a box the reader does not hold themselves. Those boxes are
 * drawn disabled rather than offered and then refused.
 */
export function RolesPanel({ slug: controlled, onSlug, fullKeys, onEditLevels }: {
  slug?: string
  onSlug?: (slug: string) => void
  /** TEAM-ROLES-RAIL-001 — every key the role holds, the ones this screen cannot tick included (they still open pages). */
  fullKeys?: string[]
  /** Opens the role's levels, where the keys this screen cannot tick are granted. */
  onEditLevels?: () => void
} = {}) {
  const ar = useUi((u) => u.locale) === 'ar'
  const roles = useRoles()
  const [own, setOwn] = useState<string>('project-manager')
  const slug = controlled ?? own
  const setSlug = (s: string) => { setOwn(s); onSlug?.(s) }

  if (roles.isLoading) return <Skeleton className="h-64" />
  if (roles.isError || !roles.data) {
    return <QueryFailure error={roles.error} ar={ar} testId="settings-roles-failure"
      fallbackTitle={ar ? 'تعذّر تحميل الأدوار.' : 'The roles could not be loaded.'} />
  }

  const role = roles.data.roles.find((r) => r.slug === slug) ?? roles.data.roles[0]

  return (
    <section data-testid="roles-panel" className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-small)]">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-bold text-text-primary"><ShieldCheck size={18} /> {onSlug ? `${ar ? 'صلاحيات' : 'Permissions of'} ${ar ? role.name_ar : role.name_en}` : (ar ? 'الأدوار والصلاحيات' : 'Roles & permissions')}</h2>
      {/* Controlled from the roles matrix, the matrix IS the list of roles: no second row of role chips. */}
      <div role="tablist" aria-label={ar ? 'الأدوار' : 'Roles'} className={`mb-4 flex-wrap gap-2 ${onSlug ? 'hidden' : 'flex'}`}>
        {roles.data.roles.map((r) => (
          <button
            key={r.slug}
            type="button"
            role="tab"
            aria-selected={r.slug === role.slug}
            data-testid={`role-chip-${r.slug}`}
            onClick={() => setSlug(r.slug)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${r.slug === role.slug ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-border text-text-secondary hover:text-text-primary'}`}
          >
            {r.locked && <Lock size={12} aria-hidden />}
            {ar ? r.name_ar : r.name_en}
            <span className="tnum rounded-full bg-surface-secondary px-1.5 text-xs text-text-muted">{r.members.toLocaleString('en-US')}</span>
          </button>
        ))}
      </div>
      <RoleEditor key={role.slug} role={role} sections={roles.data.sections} grantable={roles.data.grantable} fullKeys={fullKeys} onEditLevels={onEditLevels} ar={ar} />
    </section>
  )
}

const RAIL: readonly NavGroup[] = [...agencyNavGroups, agencySettingsGroup]

/** The key that opens a page, or what opens it when no key does: every member, or a switch each member carries. */
type Opener = { kind: 'key'; key: string } | { kind: 'free' } | { kind: 'member' }

const openerOf = (to: string): Opener => {
  const key = permissionOfPath(to)
  if (key) return { kind: 'key', key }
  return sectionOfPath(to) === 'tools' ? { kind: 'member' } : { kind: 'free' }
}

/** One line of a category: the pages one opener opens together, so ticking it says exactly which pages appear. */
interface Line { id: string; opener: Opener; pages: NavLeaf[] }

const linesOf = (group: NavGroup): Line[] => {
  const out: Line[] = []
  for (const leaf of group.leaves) {
    const opener = openerOf(leaf.to)
    const id = opener.kind === 'key' ? opener.key : opener.kind
    const line = out.find((l) => l.id === id)
    if (line) line.pages.push(leaf)
    else out.push({ id, opener, pages: [leaf] })
  }
  return out
}

/**
 * TEAM-ROLES-RAIL-001 (Owner 2026-12-26: «ما اعرف وش يظهر للفريق او لا والاعدادات معقدة … اجزاء كثيرة تم تطويرها
 * بالتصنيفات غير ظاهرة بالصلاحيات») — a role edited as the side menu it opens.
 *
 * Every category of the rail is a card and every page of it is listed, so a page the product adds appears here the day
 * it ships, under the category it sits in. A page is opened by a key (`permissionOfPath`, the rule the rail itself asks):
 * pages that share a key are one line, ticked together, so nobody ticks «المنصات» believing «المتجر» stays shut. A key
 * this screen hands out is a switch; a key it cannot hand out yet is shown as the role holds it, locked, with the way to
 * the levels that grant it; a page every member gets, or one each member carries as a switch, says so. The actions of a
 * page sit on its line. The card's count and the strip above are `pageOpenFor` over what is ticked, the rule the rail uses.
 */
function RoleEditor({ role, sections, grantable, fullKeys, onEditLevels, ar }: {
  role: PresetRole; sections: RoleSection[]; grantable: string[]; fullKeys?: string[]; onEditLevels?: () => void; ar: boolean
}) {
  const { save, reset } = useRoleActions()
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(role.permissions))
  const [saved, setSaved] = useState(false)

  // What the server last committed: the baseline «dirty» is measured against, replaced by each save's answer.
  const [committed, setCommitted] = useState<string[]>(role.permissions)
  const dirty = useMemo(() => [...ticked].sort().join(',') !== [...committed].sort().join(','), [ticked, committed])
  const done = (res: SavedRole) => { setCommitted(res.permissions); setTicked(new Set(res.permissions)); setSaved(true) }

  const editable = useMemo(() => new Set(sections.flatMap((s) => [s.page, ...s.actions.map((a) => a.key)])), [sections])
  // Keys the role holds that no box here changes: they still open pages, so the picture counts them.
  const fixed = useMemo(() => (fullKeys ?? []).filter((k) => !editable.has(k)), [fullKeys, editable])
  const sectionOfKey = useMemo(() => new Map(sections.map((s) => [s.page, s])), [sections])
  // A page key that is also listed as another page's action (the invoices) is ticked on its own line, not twice.
  const pageKeys = useMemo(() => new Set(RAIL.flatMap((g) => g.leaves.map((l) => permissionOfPath(l.to)).filter((k): k is string => k !== null))), [])

  if (role.locked) {
    return (
      <p data-testid="role-locked" className="flex items-center gap-2 rounded-xl bg-surface-secondary px-4 py-3 text-sm text-text-secondary">
        <Lock size={15} aria-hidden /> {ar ? 'كل الصفحات وكل الإجراءات. لا يُعدّل.' : 'Every page and every action. Not editable.'}
      </p>
    )
  }

  const keys = [...ticked, ...fixed]
  const view: AccessView = { roleSlug: role.slug, isOwner: false, permissions: keys, sections: undefined }
  const can = (key: string) => ticked.has(key) || grantable.includes(key)
  const flip = (key: string, on: boolean) => {
    setSaved(false)
    setTicked((prev) => {
      const next = new Set(prev)
      if (on) next.add(key)
      else {
        next.delete(key)
        // Hiding the page takes its actions with it: an action on a page nobody can open is noise.
        sectionOfKey.get(key)?.actions.forEach((a) => next.delete(a.key))
      }
      return next
    })
  }
  const seen = new Set<string>()
  const error = save.isError ? toApiError(save.error).message : reset.isError ? toApiError(reset.error).message : ''

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface-secondary/40 px-3 py-2" data-testid="role-sees">
        <span className="text-sm font-bold text-text-primary">{ar ? 'ما يظهر لهذا الدور' : 'What this role sees'}</span>
        <span className="min-w-0 flex-1"><ViewStrip view={view} ar={ar} /></span>
        <span data-testid="role-sees-clients" className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${ticked.has('clients.view_all') ? 'bg-brand-primary-soft text-brand-700' : 'bg-surface-secondary text-text-secondary'}`}>
          {ticked.has('clients.view_all') ? <Globe2 size={12} aria-hidden /> : <Users size={12} aria-hidden />}
          {ticked.has('clients.view_all') ? (ar ? 'كل العملاء' : 'Every client') : (ar ? 'العملاء المسندون فقط' : 'Assigned clients only')}
        </span>
        <span className="sr-only">{seesMoney(view) ? (ar ? 'يرى المبالغ' : 'Sees amounts') : (ar ? 'لا يرى المبالغ' : 'No amounts')}</span>
      </div>

      {/* TEAM-ROLES-RAIL-002 — the cards flow in columns, each its own height: a grid row held a one-line card at the height of its
          three-line neighbour, a block of empty space (read on Production 2026-12-26 21:31 Riyadh). */}
      <div className="gap-2.5 sm:columns-2 2xl:columns-3 [&>*]:mb-2.5 [&>*]:min-w-0 [&>*]:break-inside-avoid" data-testid="role-groups">
        {RAIL.map((group) => {
          const lines = linesOf(group)
          const open = group.leaves.filter((l) => pageOpenFor(view, l.to)).length
          return (
            <section key={group.key} data-testid={`role-group-${group.key}`} data-open={open}
              className={`rounded-xl border p-3 ${open > 0 ? 'border-brand-200 bg-brand-50/30' : 'border-border'}`}>
              <header className="mb-2 flex items-center gap-2">
                <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${open > 0 ? 'bg-brand-primary-soft text-brand-600' : 'bg-surface-secondary text-text-muted'}`}><group.icon size={14} aria-hidden /></span>
                <span className="min-w-0 flex-1 truncate text-sm font-bold text-text-primary">{ar ? group.ar : group.en}</span>
                <span className="tnum shrink-0 text-xs text-text-muted" data-testid={`role-group-count-${group.key}`}>{open} / {group.leaves.length}</span>
              </header>
              <ul className="space-y-1.5">
                {lines.map((line) => {
                  const pages = line.pages.filter((l) => rolePageAllowed(role.slug, l.to))
                  const shut = line.pages.filter((l) => !rolePageAllowed(role.slug, l.to))
                  const first = line.opener.kind === 'key' && !seen.has(line.opener.key)
                  if (line.opener.kind === 'key') seen.add(line.opener.key)
                  return (
                    <li key={line.id} className="min-w-0">
                      <PageLine line={line} pages={pages} shut={shut} first={first} ticked={ticked} fixed={fixed} editable={editable}
                        can={can} flip={flip} onEditLevels={onEditLevels} ar={ar} />
                      {line.opener.kind === 'key' && first && editable.has(line.opener.key) && (() => {
                        const pageKey = line.opener.key
                        const acts = (sectionOfKey.get(pageKey)?.actions ?? []).filter((a) => !pageKeys.has(a.key))
                        if (acts.length === 0) return null
                        return (
                          <div className="mt-1 flex flex-wrap gap-1 ps-6">
                            {acts.map((a) => {
                              const on = ticked.has(a.key)
                              return (
                                <button key={a.key} type="button" role="checkbox" aria-checked={on} data-testid={`perm-${a.key}`}
                                  disabled={!ticked.has(pageKey) || !can(a.key)} onClick={() => flip(a.key, !on)}
                                  className={`inline-flex h-7 items-center gap-1 rounded-full border px-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${on ? 'border-brand-500 bg-brand-primary-soft text-brand-700' : 'border-border text-text-secondary hover:text-text-primary'}`}>
                                  {on && <Check size={11} aria-hidden />}{ar ? a.ar : a.en}
                                </button>
                              )
                            })}
                          </div>
                        )
                      })()}
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          data-testid="role-save"
          disabled={!dirty || save.isPending}
          onClick={() => save.mutate({ slug: role.slug, permissions: [...ticked] }, { onSuccess: done })}
        >
          {save.isPending ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : (ar ? 'احفظ' : 'Save')}
        </Button>
        <Button type="button" variant="secondary" data-testid="role-reset" disabled={reset.isPending}
          onClick={() => reset.mutate(role.slug, { onSuccess: done })}>
          <RotateCcw size={14} aria-hidden /> {ar ? 'الافتراضي' : 'Default'}
        </Button>
        {saved && !dirty && <span role="status" data-testid="role-saved" className="text-xs text-success">{ar ? 'تم الحفظ' : 'Saved'}</span>}
        {error && <span role="alert" className="text-xs text-danger">{error}</span>}
      </div>
    </div>
  )
}

/** One line: the switch for the pages a key opens (or what opens them), its pages named, a page this role never opens marked. */
function PageLine({ line, pages, shut, first, ticked, fixed, editable, can, flip, onEditLevels, ar }: {
  line: Line; pages: NavLeaf[]; shut: NavLeaf[]; first: boolean; ticked: Set<string>; fixed: string[]; editable: Set<string>
  can: (k: string) => boolean; flip: (k: string, on: boolean) => void; onEditLevels?: () => void; ar: boolean
}) {
  const names = (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      {pages.map((l) => <span key={l.to} className="truncate">{ar ? l.ar : l.en}</span>).flatMap((el, i) => (i > 0 ? [<span key={`s${i}`} aria-hidden className="text-text-muted">·</span>, el] : [el]))}
      {shut.map((l) => (
        <span key={l.to} className="inline-flex items-center gap-0.5 text-text-muted line-through decoration-text-muted/50" title={ar ? 'لا يفتحها هذا النوع من الأدوار' : 'This kind of role never opens it'}>
          <Lock size={10} aria-hidden />{ar ? l.ar : l.en}
        </span>
      ))}
    </span>
  )
  const base = 'flex w-full min-w-0 items-start gap-2 rounded-lg px-2 py-1.5 text-start text-xs font-semibold'
  // Every page of the line is one this kind of role never opens: the key still answers the server, the menu shows nothing.
  const nowhere = pages.length === 0 && shut.length > 0 && (
    <span className="shrink-0 rounded-full bg-surface-secondary px-1.5 text-2xs text-text-muted" data-testid={`role-line-nowhere-${line.id}`}>
      {ar ? 'لا تظهر لهذا الدور' : 'Not shown to this role'}
    </span>
  )

  if (line.opener.kind !== 'key') {
    return (
      <div className={`${base} bg-surface-secondary/60 text-text-secondary`} data-testid={`role-line-${line.id}`}>
        <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-success-soft text-success"><Check size={10} aria-hidden /></span>
        <span className="min-w-0 flex-1">{names}</span>
        <span className="shrink-0 rounded-full bg-surface px-1.5 text-2xs text-text-muted">
          {line.opener.kind === 'member' ? (ar ? 'لكل عضو' : 'Per member') : (ar ? 'للجميع' : 'Everyone')}
        </span>
      </div>
    )
  }

  const key = line.opener.key
  if (!editable.has(key)) {
    const held = fixed.includes(key)
    return (
      <div className={`${base} border border-dashed border-border ${held ? 'text-text-primary' : 'text-text-muted'}`} data-testid={`role-fixed-${key}`} data-on={held ? 'true' : 'false'}>
        <span className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded ${held ? 'bg-success-soft text-success' : 'bg-surface-secondary'}`}>{held ? <Check size={10} aria-hidden /> : <Lock size={9} aria-hidden />}</span>
        <span className="min-w-0 flex-1">{names}</span>
        {nowhere}
        {onEditLevels && (
          <button type="button" onClick={onEditLevels} className="shrink-0 rounded-full px-1.5 text-2xs text-brand-600 hover:underline" data-testid={`role-fixed-levels-${key}`}>
            {ar ? 'من المستويات' : 'In the levels'}
          </button>
        )}
      </div>
    )
  }

  const on = ticked.has(key)
  return (
    <button type="button" role="checkbox" aria-checked={on} disabled={!can(key)} onClick={() => flip(key, !on)}
      data-testid={first ? `perm-${key}` : `perm-${key}-again`}
      className={`${base} border transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${on ? 'border-brand-500 bg-surface text-text-primary' : 'border-border text-text-muted hover:text-text-primary'}`}>
      <span className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded ${on ? 'bg-brand-500 text-white' : 'border border-border-strong'}`}>{on && <Check size={10} strokeWidth={3} aria-hidden />}</span>
      <span className={`min-w-0 flex-1 ${on ? '' : 'line-through decoration-text-muted/40'}`}>{names}</span>
      {nowhere}
    </button>
  )
}
