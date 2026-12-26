import { useMemo, useState } from 'react'
import { Check, Eye, EyeOff, Lock, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Alert } from '@/components/ui/Alert'
import { Switch } from '@/components/ui/Switch'
import { toApiError } from '@/lib/api/client'
import { pageId, rolePagesOf, type AccessView } from '@/lib/accessSections'
import { useRoles } from '../api'
import { useAccessActions, type AccessData, type Category } from './accessApi'
import { ViewStrip } from './MemberSees'
import {
  ALWAYS_SHOWN, isMemberLine, levelOf, pagesToSave, roleCards, setLevel, setPage, shownFor,
  type LineLevel, type RoleLine, type RoleState,
} from './roleTree'

const sameKeys = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((k) => b.has(k))

/**
 * ROLE-CONTROL-FULL-001 — the one editor of a role: its name, every page of the side menu with what it shows and what it may
 * change, and the clients it reaches. The rules are in `roleTree.ts`; this draws them and saves through the access center.
 */
export function RoleEditor({ cat, data, ar }: { cat: Category; data: AccessData; ar: boolean }) {
  const roles = useRoles()
  const { updateCategory, resetCategory } = useAccessActions()
  const owner = cat.kind === 'owner'
  const editable = data.me.is_owner
  const cards = useMemo(() => roleCards(roles.data?.sections ?? []), [roles.data?.sections])

  const initial = (): RoleState => ({ keys: new Set(cat.permissions ?? []), pages: rolePagesOf(cat.pages) })
  const [st, setSt] = useState<RoleState>(initial)
  const [committed, setCommitted] = useState<RoleState>(initial)
  const baseName = ar ? cat.name_ar : cat.name_en
  const [name, setName] = useState(baseName)
  const [savedName, setSavedName] = useState(baseName)
  const [saved, setSaved] = useState(false)
  const [err, setErr] = useState('')

  const grantable = useMemo(() => new Set(roles.data?.grantable ?? []), [roles.data?.grantable])
  const can = (key: string) => committed.keys.has(key) || grantable.has(key)
  const change = (next: RoleState) => { setSt(next); setSaved(false) }

  const pagesNow = JSON.stringify(pagesToSave(cat.slug, st.pages))
  const dirty = name.trim() !== savedName || !sameKeys(st.keys, committed.keys) || pagesNow !== JSON.stringify(pagesToSave(cat.slug, committed.pages))
  const view: AccessView = { roleSlug: cat.slug, isOwner: owner, permissions: [...st.keys], sections: undefined, pages: st.pages }
  const allClients = owner || st.keys.has('clients.view_all')

  const save = async () => {
    setErr('')
    try {
      if (owner) await updateCategory.mutateAsync({ slug: cat.slug, name: name.trim() })
      else await updateCategory.mutateAsync({ slug: cat.slug, name: name.trim(), keys: [...st.keys].sort(), pages: pagesToSave(cat.slug, st.pages) })
      setCommitted(st); setSavedName(name.trim()); setSaved(true)
    } catch (e) { setErr(toApiError(e).message) }
  }
  const reset = async () => {
    setErr('')
    try { await resetCategory.mutateAsync(cat.slug); setSaved(true) } catch (e) { setErr(toApiError(e).message) }
  }

  return (
    <section data-testid="role-editor" data-role={cat.slug} className="rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2" data-testid="role-sees">
        <Input value={name} onChange={(e) => { setName(e.target.value); setSaved(false) }} disabled={!editable} aria-label={ar ? 'اسم الدور' : 'Role name'}
          data-testid="role-name" maxLength={60} className="h-9 w-full font-bold sm:w-56" />
        <span className="min-w-0 flex-1"><ViewStrip view={view} ar={ar} /></span>
        {!owner && (
          <Switch checked={allClients} disabled={!editable || (!allClients && !can('clients.view_all'))} label={ar ? 'كل العملاء' : 'Every client'} testId="role-all-clients"
            onCheckedChange={(on) => { const keys = new Set(st.keys); if (on) keys.add('clients.view_all'); else keys.delete('clients.view_all'); change({ ...st, keys }) }} />
        )}
        {editable && (
          <span className="flex items-center gap-2">
            {cat.kind === 'builtin' && (cat.renamed || cat.edited) && (
              <Button size="sm" variant="secondary" onClick={() => void reset()} disabled={resetCategory.isPending} data-testid="role-reset">
                <RotateCcw size={14} aria-hidden /> {ar ? 'الافتراضي' : 'Default'}
              </Button>
            )}
            <Button size="sm" onClick={() => void save()} disabled={!dirty || name.trim().length < 2 || updateCategory.isPending} data-testid="role-save">
              {updateCategory.isPending ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : (ar ? 'حفظ' : 'Save')}
            </Button>
          </span>
        )}
        {saved && !dirty && <span role="status" data-testid="role-saved" className="text-xs text-success">{ar ? 'تم الحفظ' : 'Saved'}</span>}
      </div>
      {err && <div className="mb-3"><Alert severity="danger" title={err} /></div>}

      {owner ? (
        <p data-testid="role-locked" className="flex items-center gap-2 rounded-xl bg-surface-secondary px-4 py-3 text-sm text-text-secondary">
          <Lock size={15} aria-hidden /> {ar ? 'كل الصفحات وكل الإجراءات. يتغيّر اسمه فقط.' : 'Every page and every action. Only its name changes.'}
        </p>
      ) : (
        <div className="gap-2.5 sm:columns-2 2xl:columns-3 [&>*]:mb-2.5 [&>*]:min-w-0 [&>*]:break-inside-avoid" data-testid="role-groups">
          {cards.map(({ group, lines }) => {
            const open = group.leaves.filter((l) => levelOf(cat.slug, lines.find((x) => x.pages.includes(l))!, st) !== 'none' && shownFor(cat.slug, st, l)).length
            return (
              <section key={group.key} data-testid={`role-group-${group.key}`} data-open={open}
                className={`rounded-xl border p-2.5 ${open > 0 ? 'border-brand-200 bg-brand-50/30' : 'border-border'}`}>
                <header className="mb-1.5 flex items-center gap-2">
                  <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${open > 0 ? 'bg-brand-primary-soft text-brand-600' : 'bg-surface-secondary text-text-muted'}`}><group.icon size={14} aria-hidden /></span>
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-text-primary">{ar ? group.ar : group.en}</span>
                  <span className="tnum shrink-0 text-xs text-text-muted" data-testid={`role-group-count-${group.key}`}>{open} / {group.leaves.length}</span>
                </header>
                <ul className="space-y-1">
                  {lines.map((line) => (
                    <Line key={line.id} line={line} level={levelOf(cat.slug, line, st)} st={st} slug={cat.slug} ar={ar} editable={editable} can={can}
                      onLevel={(lv) => change(setLevel(cat.slug, cards, st, line, lv, can))}
                      onPage={(leaf, shown) => change(setPage(cat.slug, cards, st, line, leaf, shown, can))}
                      onAction={(key, on) => { const keys = new Set(st.keys); if (on) keys.add(key); else keys.delete(key); change({ ...st, keys }) }} />
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}
    </section>
  )
}

const LEVEL_LABEL: Record<LineLevel, { ar: string; en: string }> = {
  none: { ar: 'مخفي', en: 'Hidden' },
  view: { ar: 'عرض', en: 'View' },
  manage: { ar: 'إدارة', en: 'Manage' },
}

function Line({ line, level, st, slug, ar, editable, can, onLevel, onPage, onAction }: {
  line: RoleLine; level: LineLevel; st: RoleState; slug: string; ar: boolean; editable: boolean; can: (k: string) => boolean
  onLevel: (lv: LineLevel) => void; onPage: (leaf: RoleLine['pages'][number], shown: boolean) => void; onAction: (key: string, on: boolean) => void
}) {
  const fixed = line.pages.every((p) => ALWAYS_SHOWN.has(pageId(p.to)))
  // A line of three states owns its key and its actions; every other line shows or hides its own pages.
  const three = line.primary && line.key !== null
  const options: LineLevel[] = three ? ['none', 'view', 'manage'] : ['none', 'view']
  const disabledOf = (lv: LineLevel) => !editable || (lv === 'manage' && (line.actions.length === 0 || !line.actions.some((a) => can(a.key))))
    || (lv !== 'none' && line.key !== null && !st.keys.has(line.key) && !can(line.key))
  const label = (lv: LineLevel) => (lv === 'view' && !three ? (ar ? 'ظاهر' : 'Shown') : ar ? LEVEL_LABEL[lv].ar : LEVEL_LABEL[lv].en)
  const many = line.pages.length > 1

  return (
    <li data-testid={`role-line-${line.id}`} data-level={level} className={`rounded-lg px-1.5 py-1 ${level === 'none' ? 'opacity-70' : ''}`}>
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-xs font-semibold">
          {line.pages.map((p, i) => {
            const shown = level !== 'none' && shownFor(slug, st, p)
            return many && level !== 'none' && editable ? (
              <button key={p.to} type="button" aria-pressed={shown} data-testid={`role-page-${pageId(p.to)}`} onClick={() => onPage(p, !shown)}
                title={shown ? (ar ? 'اضغط لإخفاء هذه الصفحة' : 'Press to hide this page') : (ar ? 'اضغط لإظهار هذه الصفحة' : 'Press to show this page')}
                className={`inline-flex max-w-full items-center gap-1 truncate rounded-full border px-1.5 py-0.5 transition-colors ${shown ? 'border-brand-200 text-text-primary' : 'border-dashed border-border text-text-muted line-through decoration-text-muted/50'}`}>
                {shown ? <Eye size={11} aria-hidden /> : <EyeOff size={11} aria-hidden />}{ar ? p.ar : p.en}
              </button>
            ) : (
              // Several pages of one line read as a list, never as one run-on name.
              <span key={p.to} className="inline-flex min-w-0 items-center gap-1">
                {many && i > 0 && <span aria-hidden className="text-text-muted">·</span>}
                <span className={`truncate ${level === 'none' ? 'text-text-muted line-through decoration-text-muted/40' : 'text-text-primary'}`}>{ar ? p.ar : p.en}</span>
              </span>
            )
          })}
          {isMemberLine(line) && <span className="rounded-full bg-surface-secondary px-1.5 text-2xs text-text-muted" title={ar ? 'ويُطفأ لعضو بعينه من صفحته' : 'Also switched off per member'}>{ar ? 'لكل عضو' : 'Per member'}</span>}
        </span>
        {fixed ? (
          <span className="shrink-0 rounded-full bg-surface-secondary px-2 py-0.5 text-2xs text-text-muted" data-testid={`role-line-fixed-${line.id}`}>{ar ? 'دائمًا' : 'Always'}</span>
        ) : (
          <span role="radiogroup" aria-label={line.pages.map((p) => (ar ? p.ar : p.en)).join(' · ')} className="inline-flex shrink-0 overflow-hidden rounded-lg border border-border">
            {options.map((lv) => (
              <button key={lv} type="button" role="radio" aria-checked={level === lv} data-testid={`role-level-${line.id}-${lv}`} disabled={disabledOf(lv)}
                onClick={() => onLevel(lv)}
                className={`h-7 px-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${level === lv
                  ? lv === 'none' ? 'bg-surface-secondary text-text-primary' : 'bg-brand-500 text-white'
                  : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}>
                {label(lv)}
              </button>
            ))}
          </span>
        )}
      </div>
      {three && level === 'manage' && line.actions.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1 ps-1">
          {line.actions.map((a) => {
            const on = st.keys.has(a.key)
            return (
              <button key={a.key} type="button" role="checkbox" aria-checked={on} data-testid={`role-action-${a.key}`} disabled={!editable || (!on && !can(a.key))}
                onClick={() => onAction(a.key, !on)}
                className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-2xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${on ? 'border-brand-500 bg-brand-primary-soft text-brand-700' : 'border-border text-text-secondary hover:text-text-primary'}`}>
                {on && <Check size={10} aria-hidden />}{ar ? a.ar : a.en}
              </button>
            )
          })}
        </div>
      )}
    </li>
  )
}
