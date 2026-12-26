import { useMemo, useState } from 'react'
import { ChevronLeft, Copy, Globe2, Lock, Pencil, Plus, RotateCcw, ShieldCheck, Trash2, Users } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Alert } from '@/components/ui/Alert'
import { Switch } from '@/components/ui/Switch'
import { toApiError } from '@/lib/api/client'
import { levelsOf, useAccessActions, type AccessData, type Category, type Level } from './accessApi'
import { AreaToggles, ChipPicker } from './AreaControls'
import { ViewStrip } from './MemberSees'
import { AvatarStack } from './people'
import { rolePagesOf, type AccessView } from '@/lib/accessSections'

export type Editing = { mode: 'new'; from: string } | { mode: 'edit'; cat: Category }

/** The ready-made role a new one starts from when nothing is picked: the narrowest, so nothing opens by accident. */
const DEFAULT_FROM = 'viewer'

/** What a role opens, as the rail would draw it for someone who holds it and nothing else (TEAM-ROLES-RAIL-001). */
export const roleView = (c: Category): AccessView => ({
  roleSlug: c.slug, isOwner: c.kind === 'owner', permissions: c.permissions ?? [], sections: undefined, pages: rolePagesOf(c.pages),
})

/*
 * One row a role, the same five columns as a member's row (TEAM-ROLES-RAIL-001, Owner 2026-12-26: «ما اعرف وش يظهر للفريق
 * … والاعدادات معقدة»): who it is, who holds it, the clients it reaches, the side menu it opens with its page count and money
 * mark, and its controls. The matrix of ten area icons it replaces was read cell by cell and named nothing a member sees.
 */
const ROLE_ROW = 'grid w-full min-w-0 grid-cols-2 items-center gap-x-3 gap-y-1.5 rounded-xl border px-3 py-2 transition-colors sm:gap-x-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_auto] [&>*]:min-w-0'

/**
 * TEAM-ROLES-NAMED-001 — «الأدوار» (Owner 2026-12-02: «الصلاحيات للفريق معقدة … تسميات الصلاحيات ابي اسمي آلي وأعطيه
 * خصائص أختارها مع وجود افتراضيات مثل الحالية»).
 *
 * One row per role, one column per area: a tick for manage, an eye for view, a dash for hidden. The workspace names
 * every role itself (the ready-made ones too — their routing stays), edits its boxes, and puts a ready-made one back
 * with one press. A role it makes starts from a ready-made one and is told what that one is told.
 */
/**
 * TEAM-ACCESS-TABS-001 — with `onPick`, a role's name is a button: the boxes of the picked role open under the matrix
 * (`RoleEditor`), page by page. One editor for a role, reached from the one list of roles.
 */
export function CategoriesPanel({ data, ar, picked = null, onPick }: { data: AccessData; ar: boolean; picked?: string | null; onPick?: (slug: string) => void }) {
  const { deleteCategory, resetCategory } = useAccessActions()
  const [editing, setEditing] = useState<Editing | null>(null)
  const [err, setErr] = useState('')
  const owner = data.me.is_owner
  /* ROLE-CONTROL-FULL-001 — «تعديل» opens the role in the one editor under the list, page by page, and brings it into view. */
  const openEditor = (slug: string) => {
    onPick?.(slug)
    requestAnimationFrame(() => document.querySelector('[data-testid="role-editor"]')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }))
  }
  const nameOf = (slug: string | null | undefined) => {
    const c = data.categories.find((x) => x.slug === slug)
    return c ? (ar ? c.name_ar : c.name_en) : null
  }

  const actions = (c: Category) => owner && (
    <span className="inline-flex shrink-0 items-center">
      <IconButton testId={`category-edit-${c.slug}`} label={ar ? 'تعديل' : 'Edit'} onClick={() => (onPick ? openEditor(c.slug) : setEditing({ mode: 'edit', cat: c }))}><Pencil size={14} /></IconButton>
      {c.kind !== 'owner' && (
        <IconButton testId={`category-duplicate-${c.slug}`} label={ar ? 'نسخ إلى دور جديد' : 'Copy to a new role'} onClick={() => setEditing({ mode: 'new', from: c.slug })}><Copy size={14} /></IconButton>
      )}
      {c.kind !== 'custom' && (c.renamed || c.edited) && (
        <IconButton testId={`category-reset-${c.slug}`} label={ar ? 'استعادة الافتراضي' : 'Back to the default'}
          onClick={() => resetCategory.mutateAsync(c.slug).catch((e) => setErr(toApiError(e).message))}><RotateCcw size={14} /></IconButton>
      )}
      {c.kind === 'custom' && (
        <IconButton testId={`category-delete-${c.slug}`} label={c.members + c.pending > 0 ? (ar ? 'مستخدم — انقل أعضاءه أولًا' : 'In use — move its members first') : (ar ? 'حذف' : 'Delete')}
          danger disabled={c.members + c.pending > 0}
          onClick={() => deleteCategory.mutateAsync(c.slug).catch((e) => setErr(toApiError(e).message))}><Trash2 size={14} /></IconButton>
      )}
    </span>
  )

  const name = (c: Category) => (
    <span className="flex min-w-0 items-center gap-1.5">
      {c.kind === 'owner' && <Lock size={13} className="shrink-0 text-text-muted" aria-label={ar ? 'كل الصلاحيات' : 'Every permission'} />}
      {onPick
        ? <button type="button" onClick={() => onPick(c.slug)} aria-pressed={picked === c.slug} data-testid={`category-pick-${c.slug}`}
            className={`min-w-0 truncate rounded px-1 text-start font-semibold underline-offset-4 hover:underline ${picked === c.slug ? 'text-brand-600' : 'text-text-primary'}`} title={ar ? c.name_ar : c.name_en}>{ar ? c.name_ar : c.name_en}</button>
        : <span className="min-w-0 truncate font-semibold text-text-primary" title={ar ? c.name_ar : c.name_en}>{ar ? c.name_ar : c.name_en}</span>}
      {c.kind === 'custom' && c.based_on && (
        <span className="inline-flex h-5 max-w-[50%] shrink-0 items-center truncate rounded-full bg-surface-secondary px-1.5 text-xs text-text-secondary" data-testid={`category-from-${c.slug}`}
          title={ar ? 'يصله ما يصل هذا الدور من تنبيهات وملخصات' : 'Receives what this role receives'}>
          {nameOf(c.based_on) ?? c.based_on}
        </span>
      )}
      {(c.renamed || c.edited) && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" title={ar ? 'معدّل عن الافتراضي' : 'Changed from the default'} data-testid={`category-changed-${c.slug}`} />}
    </span>
  )

  const people = (c: Category) => {
    const holders = data.members.filter((m) => m.audience === 'team' && m.category === c.slug).map((m) => ({ key: m.id, name: m.name }))
    const n = Math.max(c.members, holders.length)
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-xs" data-testid={`category-people-${c.slug}`}
        title={ar ? `${n} عضو${c.pending > 0 ? ` · ${c.pending} دعوة بانتظار القبول` : ''}` : `${n} members${c.pending > 0 ? ` · ${c.pending} pending invitations` : ''}`}>
        {holders.length > 0 ? <AvatarStack people={holders} max={3} /> : <Users size={13} className="shrink-0 text-text-muted" aria-hidden />}
        <span className={`tnum truncate ${n > 0 ? 'text-text-secondary' : 'text-text-muted'}`}>
          {n > 0 ? (ar ? `${n.toLocaleString('en-US')} عضو` : `${n.toLocaleString('en-US')} ${n === 1 ? 'member' : 'members'}`) : (ar ? 'لا أحد بعد' : 'Nobody yet')}
        </span>
        {c.pending > 0 && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" data-testid={`category-pending-${c.slug}`} aria-hidden />}
      </span>
    )
  }

  const clients = (c: Category) => (
    <span data-testid={`category-clients-${c.slug}`} data-all={c.all_clients || c.kind === 'owner' ? 'true' : 'false'}
      className={`inline-flex min-w-0 max-w-full items-center gap-1 justify-self-start rounded-full px-2 py-0.5 text-xs font-semibold ${c.all_clients || c.kind === 'owner' ? 'bg-brand-primary-soft text-brand-700' : 'bg-surface-secondary text-text-secondary'}`}>
      {c.all_clients || c.kind === 'owner' ? <Globe2 size={12} aria-hidden className="shrink-0" /> : <Users size={12} aria-hidden className="shrink-0" />}
      <span className="truncate">{c.all_clients || c.kind === 'owner' ? (ar ? 'كل العملاء' : 'Every client') : (ar ? 'عملاء محددون' : 'Chosen clients')}</span>
    </span>
  )

  return (
    <section data-testid="categories-panel" className="rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-text-primary">{ar ? 'الأدوار' : 'Roles'} <span className="tnum text-sm font-normal text-text-muted">{data.categories.length.toLocaleString('en-US')}</span></h2>
        {owner && <Button size="sm" onClick={() => setEditing({ mode: 'new', from: DEFAULT_FROM })} data-testid="category-new"><Plus size={14} aria-hidden /> {ar ? 'دور جديد' : 'New role'}</Button>}
      </div>
      {err && <div className="mb-2"><Alert severity="danger" title={err} /></div>}

      <ul className="grid gap-1.5" data-testid="roles-list">
        {data.categories.map((c) => {
          const on = picked === c.slug
          return (
            <li key={c.slug} data-testid={`category-${c.slug}`} aria-current={on ? 'true' : undefined}
              className={`${ROLE_ROW} ${on ? 'border-brand-500 bg-brand-primary-soft/30' : 'border-border hover:bg-surface-hover'}`}>
              <span className="col-span-2 flex min-w-0 items-center gap-2.5 lg:col-span-1">
                <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${c.kind === 'owner' ? 'bg-warning-soft text-warning' : 'bg-brand-primary-soft text-brand-600'}`} aria-hidden>
                  {c.kind === 'owner' ? <Lock size={15} /> : <ShieldCheck size={15} />}
                </span>
                {name(c)}
              </span>
              {people(c)}
              {clients(c)}
              <ViewStrip view={roleView(c)} ar={ar} />
              <span className="flex items-center justify-end gap-0.5">
                {actions(c)}
                {onPick && (
                  <button type="button" onClick={() => onPick(c.slug)} data-testid={`category-open-${c.slug}`} aria-label={ar ? 'افتح صفحاته' : 'Open its pages'}
                    className="touch-exempt inline-flex h-7 items-center gap-0.5 rounded-md px-1.5 text-xs font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary">
                    <span className="hidden sm:inline">{ar ? 'صفحاته' : 'Pages'}</span><ChevronLeft size={14} className="ltr:rotate-180" aria-hidden />
                  </button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {editing && <CategoryEditor editing={editing} data={data} ar={ar} onClose={() => setEditing(null)} onCreated={onPick ? openEditor : undefined} />}
    </section>
  )
}

function IconButton({ children, label, onClick, testId, danger = false, disabled = false }: { children: React.ReactNode; label: string; onClick: () => void; testId: string; danger?: boolean; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} data-testid={testId}
      className={`touch-exempt inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40 ${danger ? 'text-danger' : 'text-text-secondary hover:text-text-primary'}`}>
      {children}
    </button>
  )
}

export function CategoryEditor({ editing, data, ar, onClose, onCreated }: { editing: Editing; data: AccessData; ar: boolean; onClose: () => void; onCreated?: (slug: string) => void }) {
  const { createCategory, updateCategory, resetCategory } = useAccessActions()
  const isNew = editing.mode === 'new'
  const editCat = editing.mode === 'edit' ? editing.cat : null
  const ownerRole = editCat?.kind === 'owner'
  const startFrom = isNew ? (data.categories.some((c) => c.slug === editing.from) ? editing.from : '') : ''
  const [from, setFrom] = useState(startFrom)
  const fromCat = editCat ?? data.categories.find((c) => c.slug === from)
  const base = useMemo(() => levelsOf(fromCat?.areas), [fromCat])
  const [levels, setLevels] = useState<Record<string, Level>>(() => levelsOf(fromCat?.areas))
  const [name, setName] = useState(editCat ? (ar ? editCat.name_ar : editCat.name_en) : '')
  const [allClients, setAllClients] = useState(fromCat?.all_clients ?? false)
  const [err, setErr] = useState('')

  const chosen = { ...Object.fromEntries(data.areas.map((a) => [a.key, 'none' as Level])), ...levels }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    try {
      // ROLE-CONTROL-FULL-001 — a new role is named and started from one; its pages are then set in the role editor.
      if (isNew && onCreated) { const made = await createCategory.mutateAsync({ name, ...(from ? { from } : {}) }); onClose(); if (made?.slug) onCreated(made.slug); return }
      if (isNew) await createCategory.mutateAsync({ name, ...(from ? { from } : {}), areas: chosen, all_clients: allClients })
      else if (ownerRole && editCat) await updateCategory.mutateAsync({ slug: editCat.slug, name })
      else if (editCat) await updateCategory.mutateAsync({ slug: editCat.slug, name, areas: chosen, all_clients: allClients })
      onClose()
    } catch (e2) { setErr(toApiError(e2).message) }
  }

  const reset = async () => {
    if (!editCat) return
    setErr('')
    try { await resetCategory.mutateAsync(editCat.slug); onClose() } catch (e2) { setErr(toApiError(e2).message) }
  }

  return (
    <Modal open onClose={onClose} title={isNew ? (ar ? 'دور جديد' : 'New role') : (ar ? 'تعديل الدور' : 'Edit role')} size="lg">
      <form onSubmit={submit} className="space-y-3" data-testid="category-editor">
        {err && <Alert severity="danger" title={err} />}
        <label className="block text-sm font-bold text-text-primary">
          {ar ? 'الاسم' : 'Name'}
          <Input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} data-testid="category-name" className="mt-1" />
        </label>
        {isNew && (
          <div>
            <div className="mb-1 text-sm font-bold text-text-primary">{ar ? 'يبدأ من' : 'Starts from'}</div>
            <ChipPicker testId="category-from" label={ar ? 'يبدأ من' : 'Starts from'} value={from}
              onChange={(s) => { setFrom(s); const c = data.categories.find((x) => x.slug === s); setLevels(levelsOf(c?.areas)); setAllClients(c?.all_clients ?? false) }}
              options={data.categories.filter((c) => c.kind !== 'owner').map((c) => ({ value: c.slug, label: ar ? c.name_ar : c.name_en }))} />
          </div>
        )}
        {!ownerRole && !(isNew && onCreated) && (
          <>
            <AreaToggles areas={data.areas} levels={chosen} base={base} grantable={data.me.grantable} ar={ar} onChange={(area, lv) => setLevels((l) => ({ ...l, [area]: lv }))} />
            <Switch checked={allClients} onCheckedChange={setAllClients} disabled={!data.me.all_clients} label={ar ? 'كل العملاء' : 'Every client'} testId="category-all-clients" />
          </>
        )}
        <div className="flex items-center justify-between gap-2">
          {editCat && editCat.kind !== 'custom' && (editCat.renamed || editCat.edited) ? (
            <button type="button" onClick={() => void reset()} data-testid="category-editor-reset"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-text-secondary hover:text-text-primary">
              <RotateCcw size={14} aria-hidden />{ar ? 'استعادة الافتراضي' : 'Back to the default'}
            </button>
          ) : <span />}
          <Button type="submit" data-testid="category-save">{ar ? 'حفظ' : 'Save'}</Button>
        </div>
      </form>
    </Modal>
  )
}
