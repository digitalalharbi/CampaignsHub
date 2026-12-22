import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { Building2, Check, ChevronsUpDown, FolderKanban, Search } from 'lucide-react'
import { listClientWorkspaces, listProjects, type Project } from '@/features/projects/api'
import { useAgencyClient } from '@/stores/agencyClient'
import { pickClientProject } from './clientProject'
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
 * Both lists are the server's, already narrowed to the member's reach. Drawn on the page (a portal) so the sticky bar never clips it.
 *
 * SCOPE-PROJECT-REACH-001 (Owner 2026-12-16, «ويم ماركت» under «ديوان القهوة 1kcoffee») — the project is the unit of work, so the
 * list reaches it directly: a client with several projects lists them under it, the search finds a project by its own name, and
 * picking one sets its client and the project together. The bar then leads with the project, the client under it.
 */
/** A name compared the way people read it: case and outer spaces aside. */
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
/** How many clients the open list draws at once; the search reaches the rest. */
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
  const all = projects.data ?? []
  const client = current !== null ? list.find((c) => String(c.id) === current) ?? null : null

  const byClient = useMemo(() => {
    const m = new Map<string, Project[]>()
    for (const p of projects.data ?? []) m.set(String(p.client_workspace_id), [...(m.get(String(p.client_workspace_id)) ?? []), p])
    return m
  }, [projects.data])
  const own = (id: string) => byClient.get(id) ?? []
  const q = query.trim().toLowerCase()
  const matches = useMemo(
    () => list.filter((c) => q === '' || c.name.toLowerCase().includes(q) || (byClient.get(String(c.id)) ?? []).some((p) => p.name.toLowerCase().includes(q))),
    [list, q, byClient],
  )
  /* A client's project rows: all of them when it has several; in a search that found the project and not the client, the ones found. */
  const projectRows = (c: (typeof list)[number]): Project[] => {
    const mine = own(String(c.id))
    if (q !== '' && !c.name.toLowerCase().includes(q)) return mine.filter((p) => p.name.toLowerCase().includes(q))
    return mine.length > 1 ? mine : []
  }
  /* The bar leads with the chosen project when its client has several (the project is the unit of work), the client under it. */
  const chosenProject = client !== null && own(String(client.id)).length > 1
    ? own(String(client.id)).find((p) => p.id === currentProjectId) ?? null
    : null
  const recentRows = q === '' ? recent.map((id) => list.find((c) => String(c.id) === id)).filter((c): c is NonNullable<typeof c> => c !== undefined) : []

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

  const pick = (id: string | null) => {
    setClient(id)
    // The client's own project follows: the only one when there is one; otherwise the rail's auto-select picks it.
    const own = id === null ? [] : all.filter((p) => String(p.client_workspace_id) === id)
    setCurrentProjectId(own.length === 1 ? own[0]!.id : null)
    if (id !== null) { pushRecent(id); setRecent(readRecent()) }
    setOpen(false)
    // SCOPE-DRIVES-PAGE-001 — a page whose address names the client left behind opens for this one.
    openScope({ clientId: id, projectId: pickClientProject(all, id) })
  }

  const pickProject = (p: Project) => {
    const clientId = String(p.client_workspace_id)
    setClient(clientId)
    setCurrentProjectId(p.id)
    pushRecent(clientId); setRecent(readRecent())
    setOpen(false)
    openScope({ clientId, projectId: p.id })
  }

  const row = (c: (typeof list)[number], prefix: string) => {
    const rows = prefix === 'client' ? projectRows(c) : []
    const projectChosen = current === String(c.id) && rows.some((p) => p.id === currentProjectId)

    return (
      <div key={`${prefix}-${c.id}`}>
        <Row onClick={() => pick(String(c.id))} active={current === String(c.id) && !projectChosen} testid={`${base}-${prefix}-${c.id}`}>
          <ClientAvatar name={c.name} logo={c.logo_url} size={30} />
          <span className="truncate">{c.name}</span>
        </Row>
        {rows.map((p) => (
          <Row key={p.id} onClick={() => pickProject(p)} active={current === String(c.id) && currentProjectId === p.id} testid={`${base}-project-${p.id}`} nested>
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-surface-secondary text-text-secondary"><FolderKanban size={13} aria-hidden /></span>
            <span dir="auto" className="truncate">{p.name}</span>
          </Row>
        ))}
      </div>
    )
  }

  return (
    <>
      {field ? (
        <div>
          <span className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-text-muted"><Building2 size={14} aria-hidden />{ar ? 'العميل' : 'Client'}</span>
          <button
            ref={button}
            type="button"
            data-testid="agency-scope-client"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={ar ? 'العميل' : 'Client'}
            onClick={() => { setOpen((v) => !v); setQuery('') }}
            className="flex h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-border bg-surface-secondary px-2.5 text-start transition-colors hover:border-border-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
          >
            {client ? <ClientAvatar name={client.name} logo={client.logo_url} size={26} /> : <span className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full bg-surface text-text-muted"><Building2 size={13} aria-hidden /></span>}
            <span dir="auto" className={`min-w-0 flex-1 truncate text-sm font-bold ${client ? 'text-text-primary' : 'text-text-muted'}`} data-testid="agency-scope-client-current">{client?.name ?? (ar ? 'اختر عميلًا' : 'Select a client')}</span>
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
        {client ? <ClientAvatar name={client.name} logo={client.logo_url} size={28} /> : <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-surface-secondary text-text-secondary"><Building2 size={14} aria-hidden /></span>}
        {chosenProject !== null && client !== null && !sameName(chosenProject.name, client.name) ? (
          <span className="flex min-w-0 flex-col leading-tight">
            <span dir="auto" className="truncate text-sm font-extrabold text-text-primary" data-testid="client-scope-project">{chosenProject.name}</span>
            <span dir="auto" className="truncate text-[11px] font-semibold text-text-secondary" data-testid="client-scope-current">{client.name}</span>
          </span>
        ) : (
          <span className="truncate text-sm font-extrabold text-text-primary" data-testid="client-scope-current">{client?.name ?? (ar ? 'كل العملاء' : 'All clients')}</span>
        )}
        <ChevronsUpDown size={14} aria-hidden className="shrink-0 text-text-muted" />
      </button>
      )}

      {open && at && createPortal(
        <div
          ref={panel}
          role="dialog"
          aria-label={ar ? 'اختر العميل' : 'Choose a client'}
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
              placeholder={ar ? 'ابحث باسم العميل أو المشروع…' : 'Search clients or projects…'}
              data-testid={`${base}-search`}
              className="min-w-0 flex-1 border-0 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
            />
          </label>
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5" data-testid={`${base}-list`}>
            {q === '' && (
              <Row onClick={() => pick(null)} active={current === null} testid={`${base}-all`}>
                <span className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full bg-surface-secondary text-text-secondary"><Building2 size={15} aria-hidden /></span>
                {ar ? 'كل العملاء' : 'All clients'}
              </Row>
            )}
            {recentRows.length > 0 && (
              <>
                <p className="px-2.5 pb-1 pt-2.5 text-xs font-semibold text-text-muted">{ar ? 'الأخيرة' : 'Recent'}</p>
                {recentRows.map((c) => row(c, 'recent'))}
              </>
            )}
            {q === '' && <p className="px-2.5 pb-1 pt-2.5 text-xs font-semibold text-text-muted">{ar ? 'كل العملاء' : 'All clients'}</p>}
            {matches.slice(0, SHOWN).map((c) => row(c, 'client'))}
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

function Row({ children, onClick, active, testid, nested }: { children: React.ReactNode; onClick: () => void; active: boolean; testid: string; nested?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testid}
      aria-current={active ? 'true' : undefined}
      className={`flex w-full min-w-0 items-center gap-2.5 rounded-xl py-2 text-start text-sm font-semibold text-text-primary transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none ${nested ? 'pe-2.5 ps-11' : 'px-2.5'} ${active ? 'bg-brand-600/10' : ''}`}
    >
      {children}
      {active && <Check size={15} aria-hidden className="ms-auto shrink-0 text-brand-600" />}
    </button>
  )
}
