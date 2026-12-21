import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useUi } from '@/stores/ui'
import { useProject } from '@/stores/project'
import { useAgencyClient } from '@/stores/agencyClient'
import { listClientWorkspaces, listProjects } from '@/features/projects/api'
import { listCampaigns } from '@/features/campaigns/api'
import { usePortalBase } from '@/app/portalPath'
import type { NavGroup, NavLeaf } from '@/layouts/navGroupTypes'
import { pushRecent, rank, readRecent, recentItems, useCommandPalette, type PaletteItem } from './paletteState'

/**
 * NAV-PALETTE-001 (Owner 2026-12-11) — one box that goes anywhere and does the common things.
 *
 * Ctrl/⌘ + K (or the top-bar button) opens it. It lists what the rail lists, only what this person may open (the shell
 * passes the same filter the rail uses), the quick actions, and — read from the product's own lists the moment it opens —
 * the agency's clients and projects. Typing two letters or more also looks for campaigns in the project being read.
 * Choosing a client or a project makes it the scope, then opens the page that fits: it never invents an address.
 */
const GROUP_LABEL: Record<PaletteItem['group'], { ar: string; en: string }> = {
  recent: { ar: 'الأخيرة', en: 'Recent' },
  pages: { ar: 'الصفحات', en: 'Pages' },
  actions: { ar: 'إجراءات', en: 'Actions' },
  clients: { ar: 'العملاء', en: 'Clients' },
  projects: { ar: 'المشاريع', en: 'Projects' },
  campaigns: { ar: 'الحملات', en: 'Campaigns' },
}
const ORDER: PaletteItem['group'][] = ['recent', 'actions', 'pages', 'clients', 'projects', 'campaigns']
const LIMIT_PER_GROUP = 6

export function useGlobalPaletteShortcut() {
  const toggle = useCommandPalette((s) => s.toggle)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        toggle()
      }
    }
    window.addEventListener('keydown', onKey)

    return () => window.removeEventListener('keydown', onKey)
  }, [toggle])
}

export function CommandPaletteButton({ ar }: { ar: boolean }) {
  const setOpen = useCommandPalette((s) => s.setOpen)

  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      data-testid="palette-open"
      aria-label={ar ? 'بحث وانتقال سريع' : 'Search and jump'}
      className="hidden h-9 items-center gap-2 rounded-lg px-2.5 text-text-secondary hover:bg-surface-hover md:flex"
    >
      <Search size={17} aria-hidden />
      <kbd className="tnum hidden rounded border border-border px-1.5 text-xs font-semibold text-text-muted lg:inline">Ctrl K</kbd>
    </button>
  )
}

interface Props {
  groups: readonly NavGroup[]
  allow: (leaf: NavLeaf) => boolean
  /** Quick actions the shell offers, already filtered by what the person may do. */
  actions?: ReadonlyArray<{ id: string; ar: string; en: string; to: string }>
  /** Clients and projects are an agency's axis; an advertiser's palette skips the clients list. */
  withClients?: boolean
}

export function CommandPalette({ groups, allow, actions = [], withClients = true }: Props) {
  const open = useCommandPalette((s) => s.open)
  const setOpen = useCommandPalette((s) => s.setOpen)
  useGlobalPaletteShortcut()
  if (!open) return null

  return createPortal(<Palette groups={groups} allow={allow} actions={actions} withClients={withClients} onClose={() => setOpen(false)} />, document.body)
}

function Palette({ groups, allow, actions, withClients, onClose }: Required<Props> & { onClose: () => void }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const navigate = useNavigate()
  const base = usePortalBase()
  const setProject = useProject((s) => s.setCurrentProjectId)
  const projectId = useProject((s) => s.currentProjectId)
  const setClient = useAgencyClient((s) => s.setCurrentClientId)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [cursor, setCursor] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => { input.current?.focus() }, [])
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 220)

    return () => clearTimeout(t)
  }, [query])

  const clients = useQuery({ queryKey: ['client-workspaces'], queryFn: listClientWorkspaces, enabled: withClients, staleTime: 300_000, retry: false })
  const projects = useQuery({ queryKey: ['projects', 'list'], queryFn: () => listProjects(false), staleTime: 300_000, retry: false })
  const found = useQuery({
    queryKey: ['palette', 'campaigns', projectId, debounced],
    queryFn: () => listCampaigns(projectId as string, { search: debounced, per_page: 6 }),
    enabled: Boolean(projectId) && debounced.length >= 2,
    staleTime: 30_000,
    retry: false,
  })

  const go = (to: string) => { onClose(); navigate(to) }

  const items = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = []
    for (const a of actions) out.push({ id: `a-${a.id}`, group: 'actions', label: ar ? a.ar : a.en, run: () => go(a.to) })
    for (const g of groups) {
      for (const l of g.leaves) {
        if (!allow(l)) continue
        out.push({ id: `p-${l.to}`, group: 'pages', label: ar ? l.ar : l.en, hint: ar ? g.ar : g.en, keywords: `${l.ar} ${l.en}`, run: () => go(l.to) })
      }
    }
    for (const c of clients.data ?? []) {
      out.push({
        id: `c-${c.id}`, group: 'clients', label: c.name,
        hint: ar ? 'افتح عميلًا' : 'Open client',
        run: () => { setClient(c.id); setProject(null); go(`${base}/clients/${c.id}`) },
      })
    }
    for (const p of projects.data ?? []) {
      out.push({
        id: `j-${p.id}`, group: 'projects', label: p.name, hint: p.client_name ?? undefined,
        run: () => { if (p.client_workspace_id) setClient(p.client_workspace_id); setProject(p.id); go(`${base}/dashboard`) },
      })
    }
    for (const c of found.data?.campaigns ?? []) {
      out.push({ id: `k-${c.id}`, group: 'campaigns', label: c.name, hint: c.client_display_name ?? undefined, run: () => go(`${base}/campaigns/${c.project_id}/${c.id}`) })
    }

    return out.map((i) => ({ ...i, run: () => { if (i.group !== 'actions') pushRecent(i.id); i.run() } }))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions, groups, allow, clients.data, projects.data, found.data, ar, base])

  const shown = useMemo(() => {
    const ranked = rank(items, query)
    if (!query.trim()) ranked.unshift(...recentItems(items, readRecent()))
    const grouped = ORDER.map((g) => ({ g, rows: ranked.filter((i) => i.group === g).slice(0, query.trim() ? LIMIT_PER_GROUP : g === 'pages' ? 8 : g === 'recent' ? 5 : 3) }))

    return grouped.filter((x) => x.rows.length > 0)
  }, [items, query])
  const flat = shown.flatMap((x) => x.rows)

  useEffect(() => { setCursor(0) }, [query])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(flat.length - 1, c + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(0, c - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); flat[cursor]?.run() }
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center bg-black/40 px-3 pt-[12vh]" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }} data-testid="palette">
      <div role="dialog" aria-modal="true" aria-label={ar ? 'بحث وانتقال سريع' : 'Search and jump'} onKeyDown={onKey} className="w-full max-w-[560px] overflow-hidden rounded-2xl border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-4">
          <Search size={18} className="shrink-0 text-text-muted" aria-hidden />
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            data-testid="palette-input"
            placeholder={ar ? 'ابحث عن صفحة أو عميل أو مشروع أو حملة…' : 'Search a page, client, project or campaign…'}
            className="h-14 min-w-0 flex-1 bg-transparent text-base text-text-primary outline-none placeholder:text-text-muted"
          />
          <kbd className="tnum rounded border border-border px-1.5 text-xs font-semibold text-text-muted">Esc</kbd>
        </div>
        <div role="listbox" aria-label={ar ? 'النتائج' : 'Results'} className="max-h-[56vh] overflow-y-auto p-2">
          {flat.length === 0 && (
            <p className="px-3 py-8 text-center text-sm text-text-muted" data-testid="palette-empty">{ar ? 'ما لقيت شيء بهذا الاسم' : 'Nothing matches that'}</p>
          )}
          {shown.map(({ g, rows }) => (
            <div key={g} className="mb-1">
              <p className="px-3 pb-1 pt-2 text-xs font-bold uppercase tracking-wide text-text-muted">{ar ? GROUP_LABEL[g].ar : GROUP_LABEL[g].en}</p>
              {rows.map((r) => {
                const index = flat.indexOf(r)
                const on = index === cursor

                return (
                  <button
                    key={r.id}
                    type="button"
                    role="option"
                    aria-selected={on}
                    data-testid={`palette-item-${r.id}`}
                    onMouseEnter={() => setCursor(index)}
                    onClick={r.run}
                    className={`flex w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm ${on ? 'bg-[var(--brand-background)] text-text-primary' : 'text-text-secondary'}`}
                  >
                    <span className="min-w-0 flex-1 truncate font-semibold">{r.label}</span>
                    {r.hint && <span className="min-w-0 max-w-[40%] truncate text-xs text-text-muted">{r.hint}</span>}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
