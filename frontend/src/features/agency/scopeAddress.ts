import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { listProjects } from '@/features/projects/api'
import { useAgencyClient } from '@/stores/agencyClient'
import { useProject } from '@/stores/project'

/**
 * SCOPE-DRIVES-PAGE-001 (Owner 2026-12-21: «الفلتر العلوي للمشروع عند التغيير لا تتحدث الصفحة») — the scope control and the page
 * under it always name the same client.
 *
 * A page that reads the stores follows a choice by itself. A page whose ADDRESS names its client, project or record did not:
 * the bar read «ديوان القهوة» over Karam Alnakhil's page. For those, a choice is a navigation:
 *
 * - a page that exists for every client or project (the client's page, a project's integrations and team) opens for the new one;
 * - a record that belongs to one client (a campaign, a content item, a request, a form) goes back to its list, read for the new one;
 * - the clients list opens the chosen client;
 * - an open budget card (`?project=`) closes with the choice, since it belongs to the project left behind.
 *
 * Returns the address to open, or null when the page already follows the stores.
 */
export interface ScopeChoice { clientId: string | null; projectId: string | null }

const RECORD_LISTS: ReadonlyArray<readonly [record: RegExp, list: string]> = [
  [/^\/agency\/campaigns\/[^/]+\/[^/]+/, '/agency/campaigns'],
  [/^\/agency\/content\/(?!groups(?:\/|$))[^/]+/, '/agency/content'],
  [/^\/agency\/requests\/[^/]+/, '/agency/requests'],
  [/^\/agency\/forms\/[^/]+/, '/agency/forms'],
]

/** The period travels with the reader; everything else in the address belonged to the page left behind. */
const keepPeriod = (search: string): string => {
  const from = new URLSearchParams(search)
  const kept = new URLSearchParams()
  for (const key of ['from', 'to', 'preset', 'range']) {
    const v = from.get(key)
    if (v !== null) kept.set(key, v)
  }
  const out = kept.toString()

  return out === '' ? '' : `?${out}`
}

export function addressForScope(pathname: string, search: string, choice: ScopeChoice): string | null {
  const path = pathname.replace(/\/+$/, '')
  const clientHome = choice.clientId === null ? '/agency/clients' : `/agency/clients/${choice.clientId}`

  if (path === '/agency/clients') return choice.clientId === null ? null : clientHome
  if (/^\/agency\/clients\/[^/]+$/.test(path)) return path === clientHome ? null : `${clientHome}${keepPeriod(search)}`

  const project = /^\/agency\/projects\/([^/]+)(?:\/(integrations|team))?$/.exec(path)
  if (project) {
    if (choice.projectId === null || project[2] === undefined) return clientHome
    return project[1] === choice.projectId ? null : `/agency/projects/${choice.projectId}/${project[2]}`
  }

  for (const [record, list] of RECORD_LISTS) {
    if (record.test(path)) return `${list}${keepPeriod(search)}`
  }

  if (path === '/agency/budgets') {
    const params = new URLSearchParams(search)
    if (!params.has('project')) return null
    params.delete('project')
    const rest = params.toString()

    return `${path}${rest === '' ? '' : `?${rest}`}`
  }

  return null
}

/** Called by every control that changes the scope by a person's hand, after the stores are written. */
export function useOpenScope(): (choice: ScopeChoice) => void {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()

  return useCallback((choice) => {
    const to = addressForScope(pathname, search, choice)
    if (to !== null) navigate(to)
  }, [navigate, pathname, search])
}

export interface AgencyListScope {
  /** The client chosen on the bar, or null for every client (and always null outside the agency portal). */
  clientId: string | null
  /** The project, only where the client has several and one is chosen: then the bar names the project and the list is its own. */
  projectId: string | null
  /** What a project-keyed list is read for: the chosen project, or a one-project client's only project. */
  onlyProjectId: string | null
}

const EVERYONE: AgencyListScope = { clientId: null, projectId: null, onlyProjectId: null }

/** The bar's choice as a list reads it, so the operations lists (alerts, tasks, requests, files…) narrow like every other page. */
export function useAgencyListScope(): AgencyListScope {
  const agency = useLocation().pathname.startsWith('/agency')
  const clientId = useAgencyClient((s) => s.currentClientId)
  const currentProjectId = useProject((s) => s.currentProjectId)
  const projects = useQuery({ queryKey: ['projects', 'list'], queryFn: () => listProjects(false), enabled: agency && clientId !== null, staleTime: 60_000 })

  if (!agency || clientId === null) return EVERYONE
  const own = (projects.data ?? []).filter((p) => String(p.client_workspace_id) === clientId)
  const chosen = own.find((p) => p.id === currentProjectId)?.id ?? null

  return { clientId, projectId: own.length > 1 ? chosen : null, onlyProjectId: own.length === 1 ? own[0]!.id : chosen }
}
