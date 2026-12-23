import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronsUpDown, FolderKanban, Search } from 'lucide-react'
import { listClientWorkspaces, listProjects, type Project } from '@/features/projects/api'
import { useAgencyClient } from '@/stores/agencyClient'
import { useOpenScope } from './scopeAddress'
import { useProject } from '@/stores/project'
import { useUi } from '@/stores/ui'

/**
 * CLIENT-SCOPE-TOP-001 / CLIENT-SWITCHER-X-001 — the client switcher at the top of every agency page, the way X's ads manager does it.
 *
 * Owner 2026-11-20: ONE name per row. Every client's account belongs to the agency, so «client» over «project» was a double label
 * for one thing: the bar and the list name the client only, with its own logo where one was set and its initial until then. A
 * search box, «الأخيرة» (the last clients picked here) and every client under it. Picking a client narrows every section that
 * reads the scope (`useAgencyClient`); its project follows by itself — the only one when there is one, the rail's choice otherwise.
 *
 * PROJECT-IS-THE-UNIT-001 (Owner 2026-12-23) — «كل مشروع هو الأساس»: every row is a PROJECT, led by its own name, with its client under
 * it where the two differ. This replaces «one client per row»: a client with two projects used to be one row, and the second
 * project («ويم ماركت», «رحاب الحرمين») was only found by whoever knew to look under it.
 *
 * Both lists are the server's, already narrowed to the member's reach. Drawn on the page (a portal) so the sticky bar never clips it.
 *
 * SCOPE-PROJECT-REACH-001 (Owner 2026-12-16, «ويم ماركت» under «ديوان القهوة 1kcoffee») — the project is the unit of work, so the
 * list reaches it directly: a client with several projects lists them under it, the search finds a project by its own name, and
 * picking one sets its client and the project together. The bar then leads with the project, the client under it.
 */
/** A name compared the way people read it: case and outer spaces aside. */
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** One choice of the list: a project with its client, or a client that has no project yet. */
interface Entry { key: string; clientId: string; project: Project | null; name: string; client: string | null; logo?: string | null; several: boolean }
/** How many rows the open list draws at once; the search reaches the rest. */
const SHOWN = 40
const RECENT_KEY = 'ch.clientScope.recent'
const RECENT_MAX = 3

const readRecent = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [] } catch { return [] }
}
const pushRecent = (id: string) => {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((x) => x !== id)].slice(0, RECENT_MAX))) } catch { /* storage unavailable */ }
}

/** The client's mark: its own logo, or its initial on a tinted tile. */
export function ClientAvatar({ name, logo, size = 28 }: { name: string; logo?: string | null; size?: number }) {
  const [broken, setBroken] = useState(false)
  const initial = name.trim().charAt(0).toUpperCase() || '؟'
  if (logo && !broken) {
    return <img src={logo} alt="" onError={() => setBroken(true)} className="shrink-0 rounded-full border border-border bg-white object-contain" style={{ width: size, height: size }} />
  }

  return <span aria-hidden className="grid shrink-0 place-items-center rounded-full bg-brand-600/15 font-extrabold text-brand-600" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>{initial}</span>
}

export function ClientScopeChip() {
  return <ClientPicker variant="bar" />
}

/**
 * The one client picker, drawn two ways: on the top bar (`bar`) and as the rail's «العميل» field (`field`). Same list, same
 * search, same «الأخيرة», same marks — the rail used to be a native select and the bar a client-over-project tree.
 */
export function ClientPicker({ variant }: { variant: 'bar' | 'field' }) {
  const field = variant === 'field'
  const base = field ? 'agency-scope-client' : 'client-scope'
  const ar = useUi((s) => s.locale) === 'ar'
  const current = useAgencyClient((s) => s.currentClientId)
  const setClient = useAgencyClient((s) => s.setCurrentClientId)
  const { currentProjectId, setCurrentProjectId } = useProject()
  const openScope = useOpenScope()
  const clients = useQuery({ queryKey: ['agency-scope', 'clients'], queryFn: listClientWorkspaces, staleTime: 60_000 })
  const projects = useQuery({ queryKey: ['projects', 'list'], queryFn: () => listProjects(false), staleTime: 60_000 })
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [recent, setRecent] = useState<string[]>(() => readRecent())
  const button = useRef<HTMLButtonElement | null>(null)
  const panel = useRef<HTMLDivElement | null>(null)
  const [at, setAt] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null)

  const list = useMemo(() => clients.data ?? [], [clients.data])
  const client = current !== null ? list.find((c) => String(c.id) === current) ?? null : null

  /*
   * PROJECT-IS-THE-UNIT-001 — one row per project, named by the project; its client is the second line, only where it says something
   * new. A client that has no project yet keeps a row of its own, so it stays reachable.
   */
  const entries = useMemo<Entry[]>(() => {
    const byClient = new Map<string, Project[]>()
    for (const p of projects.data ?? []) byClient.set(String(p.client_workspace_id), [...(byClient.get(String(p.client_workspace_id)) ?? []), p])

    return list.flatMap((c): Entry[] => {
      const id = String(c.id)
      const own = byClient.get(id) ?? []
      if (own.length === 0) return [{ key: id, clientId: id, project: null, name: c.name, client: null, logo: c.logo_url, several: false }]

      return own.map((p) => ({
        key: own.length > 1 ? p.id : id, clientId: id, project: p, name: p.name,
        client: sameName(p.name, c.name) ? null : c.name,
        // One client's logo on two of its projects would read as one project twice: it stays with the project that carries its name.
        logo: own.length === 1 || sameName(p.name, c.name) ? c.logo_url : null,
        several: own.length > 1,
      }))
    })
  }, [list, projects.data])
  const q = query.trim().toLowerCase()
  const matches = useMemo(() => (q === '' ? entries : entries.filter((e) => e.name.toLowerCase().includes(q) || (e.client ?? '').toLowerCase().includes(q))), [entries, q])
  const isChosen = (e: Entry) => current === e.clientId && (!e.several || e.project?.id === currentProjectId)
  /* The bar and the field name the chosen project. Between a client's choice and its project's (one render) they name the client. */
  const chosen = entries.find(isChosen) ?? null
  const chosenName = chosen?.name ?? client?.name ?? null
  const recentRows = q === '' ? recent.map((key) => entries.find((e) => e.key === key)).filter((e): e is Entry => e !== undefined) : []

  useEffect(() => {
    if (!open) return
    const place = () => {
      const r = button.current?.getBoundingClientRect()
      if (!r) return
      /*
       * RAIL-PICKER-FIT-001 (Owner 2026-12-01, «اختر المشروع مقصوصة») — the list is held inside the screen: it opens below
       * the control when there is room for a usable list, above it otherwise, and never runs past the window's edge.
       * Opened from the collapsed rail it is as wide as the uncollapsed one (320px), so names are not cut.
       */
      const width = Math.min(Math.max(field ? r.width : 0, 320), 360, window.innerWidth - 16)
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, ar ? r.right - width : r.left))
      const below = window.innerHeight - r.bottom - 14
      const above = r.top - 14
      const up = below < 280 && above > below
      const maxHeight = Math.max(200, Math.min(560, up ? above : below))
      setAt({ top: up ? Math.max(8, r.top - 6 - maxHeight) : r.bottom + 6, left, width, maxHeight })
    }
    place()
    const away = (e: MouseEvent) => {
      const t = e.target as Node
      if (!panel.current?.contains(t) && !button.current?.contains(t)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus() } }
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)

    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open, ar, field])

  if (!field && list.length < 2) return null

  const pickAll = () => {
    setClient(null)
    setCurrentProjectId(null)
    setOpen(false)
    // SCOPE-DRIVES-PAGE-001 — a page whose address names the client left behind opens for this one.
    openScope({ clientId: null, projectId: null })
  }

  const pick = (e: Entry) => {
    setClient(e.clientId)
    setCurrentProjectId(e.project?.id ?? null)
    pushRecent(e.key); setRecent(readRecent())
    setOpen(false)
    openScope({ clientId: e.clientId, projectId: e.project?.id ?? null })
  }

  const row = (e: Entry, prefix: 'recent' | 'client') => (
    <Row key={`${prefix}-${e.key}`} onClick={() => pick(e)} active={isChosen(e)} testid={`${base}-${prefix === 'client' && e.several ? 'project' : prefix}-${e.key}`}>
      <ClientAvatar name={e.name} logo={e.logo} size={30} />
      <span className="flex min-w-0 flex-col leading-tight">
        <span dir="auto" className="truncate">{e.name}</span>
        {e.client !== null && <span dir="auto" className="truncate text-xs font-medium text-text-muted">{e.client}</span>}
      </span>
    </Row>
  )

  return (
    <>
      {field ? (
        <div>
          <span className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-text-muted"><FolderKanban size={14} aria-hidden />{ar ? 'المشروع' : 'Project'}</span>
          <button
            ref={button}
            type="button"
            data-testid="agency-scope-client"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={ar ? 'اختر المشروع' : 'Choose a project'}
            onClick={() => { setOpen((v) => !v); setQuery('') }}
            className="flex h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-border bg-surface-secondary px-2.5 text-start transition-colors hover:border-border-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
          >
            {chosenName !== null ? <ClientAvatar name={chosenName} logo={chosen ? chosen.logo : client?.logo_url} size={26} /> : <span className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full bg-surface text-text-muted"><FolderKanban size={13} aria-hidden /></span>}
            <span dir="auto" className={`min-w-0 flex-1 truncate text-sm font-bold ${chosenName !== null ? 'text-text-primary' : 'text-text-muted'}`} data-testid="agency-scope-client-current">{chosenName ?? (ar ? 'اختر مشروعًا' : 'Select a project')}</span>
            <ChevronsUpDown size={14} aria-hidden className="shrink-0 text-text-muted" />
          </button>
        </div>
      ) : (
      <button
        ref={button}
        type="button"
        data-testid="client-scope-chip"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => { setOpen((v) => !v); setQuery('') }}
        className={`hidden h-10 min-w-0 max-w-72 items-center gap-2 rounded-xl border px-2.5 text-start transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 sm:inline-flex ${
          client ? 'border-brand-600/40 bg-brand-600/10' : 'border-border bg-surface hover:bg-surface-hover'
        }`}
      >
        {chosenName !== null ? <ClientAvatar name={chosenName} logo={chosen ? chosen.logo : client?.logo_url} size={28} /> : <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-surface-secondary text-text-secondary"><FolderKanban size={14} aria-hidden /></span>}
        {chosen !== null && chosen.client !== null ? (
          <span className="flex min-w-0 flex-col leading-tight">
            <span dir="auto" className="truncate text-sm font-extrabold text-text-primary" data-testid="client-scope-project">{chosen.name}</span>
            <span dir="auto" className="truncate text-[11px] font-semibold text-text-secondary" data-testid="client-scope-current">{chosen.client}</span>
          </span>
        ) : (
          <span className="truncate text-sm font-extrabold text-text-primary" data-testid="client-scope-current">{chosenName ?? (ar ? 'كل المشاريع' : 'All projects')}</span>
        )}
        <ChevronsUpDown size={14} aria-hidden className="shrink-0 text-text-muted" />
      </button>
      )}

      {open && at && createPortal(
        <div
          ref={panel}
          role="dialog"
          aria-label={ar ? 'اختر المشروع' : 'Choose a project'}
          data-testid={`${base}-panel`}
          dir={ar ? 'rtl' : 'ltr'}
          style={{ top: at.top, left: at.left, width: at.width, maxHeight: at.maxHeight }}
          className="fixed z-[70] flex flex-col overflow-hidden rounded-2xl border border-border bg-surface"
        >
          <label className="flex items-center gap-2 border-b border-border px-3 py-2.5">
            <Search size={15} aria-hidden className="shrink-0 text-text-muted" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ar ? 'ابحث باسم المشروع أو العميل…' : 'Search projects or clients…'}
              data-testid={`${base}-search`}
              className="min-w-0 flex-1 border-0 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
            />
          </label>
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5" data-testid={`${base}-list`}>
            {q === '' && (
              <Row onClick={pickAll} active={current === null} testid={`${base}-all`}>
                <span className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full bg-surface-secondary text-text-secondary"><FolderKanban size={15} aria-hidden /></span>
                {ar ? 'كل المشاريع' : 'All projects'}
              </Row>
            )}
            {recentRows.length > 0 && (
              <>
                <p className="px-2.5 pb-1 pt-2.5 text-xs font-semibold text-text-muted">{ar ? 'الأخيرة' : 'Recent'}</p>
                {recentRows.map((e) => row(e, 'recent'))}
              </>
            )}
            {q === '' && <p className="px-2.5 pb-1 pt-2.5 text-xs font-semibold text-text-muted">{ar ? 'المشاريع' : 'Projects'}</p>}
            {matches.slice(0, SHOWN).map((e) => row(e, 'client'))}
            {/* SCALE-1000-001 — a thousand clients is a search, not a scroll: the list draws the first page and says so. */}
            {matches.length > SHOWN && (
              <p className="px-3 py-3 text-center text-xs text-text-muted" data-testid={`${base}-more`}>
                {ar ? `يُعرض ${SHOWN} من ${matches.length} — اكتب للبحث` : `Showing ${SHOWN} of ${matches.length} — type to search`}
              </p>
            )}
            {matches.length === 0 && (
              <p className="px-3 py-6 text-center text-sm text-text-muted" data-testid={`${base}-empty`}>{ar ? 'لا نتائج' : 'No results'}</p>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

function Row({ children, onClick, active, testid }: { children: React.ReactNode; onClick: () => void; active: boolean; testid: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testid}
      aria-current={active ? 'true' : undefined}
      className={`flex w-full min-w-0 items-center gap-2.5 rounded-xl py-2 text-start text-sm font-semibold text-text-primary transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none px-2.5 ${active ? 'bg-brand-600/10' : ''}`}
    >
      {children}
      {active && <Check size={15} aria-hidden className="ms-auto shrink-0 text-brand-600" />}
    </button>
  )
}
