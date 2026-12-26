import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { FilesLibraryPage } from './FilesLibraryPage'
import { kindOf } from './fileKind'
import type { FilesLibrary, LibraryFile } from './api'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'
import { useAgencyClient } from '@/stores/agencyClient'

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, getFilesLibrary: vi.fn() }
})
vi.mock('@/features/agency/scopeAddress', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, useAgencyListScope: vi.fn(() => ({ clientId: null, projectId: null, onlyProjectId: null })) }
})
vi.mock('@/features/projects/api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, listClientWorkspaces: vi.fn(async () => [{ id: 'c9', name: 'رزه أفينيو' }, { id: 'c1', name: 'نصل' }]) }
})

import { getFilesLibrary } from './api'
import { useAgencyListScope } from '@/features/agency/scopeAddress'

const req = (id: string, over: Partial<LibraryFile> = {}): LibraryFile => ({
  source: 'request', id, name: `brief-${id}.pdf`, type: 'application/pdf', size: 2048, visibility: 'client_visible',
  uploaded_at: '2026-12-01T10:00:00Z', uploader: 'O', client_id: 'c1', client_name: 'نصل',
  related: { type: 'request', label: `REQ-${id}`, id: `r-${id}` }, project_id: null, project_name: null, download_url: `/dl/${id}`, ...over,
})
const exp = (id: string, over: Partial<LibraryFile> = {}): LibraryFile => ({
  source: 'report', id, name: `report-${id}.csv`, type: 'csv', size: 512, visibility: 'internal',
  uploaded_at: '2026-12-20T10:00:00Z', uploader: null, client_id: 'c1', client_name: 'نصل',
  related: { type: 'report', label: `تقرير ${id}`, id: `rep-${id}` }, project_id: 'p1', project_name: 'رواق', download_url: `/dl/${id}`, ...over,
})
const library = (files: LibraryFile[], over: Partial<FilesLibrary> = {}): FilesLibrary => ({ files, files_total: files.length, files_withheld: 0, drive_links: 2, ...over })
const scope = (v: { clientId: string | null; onlyProjectId?: string | null }) =>
  vi.mocked(useAgencyListScope).mockReturnValue({ clientId: v.clientId, projectId: null, onlyProjectId: v.onlyProjectId ?? null })

describe('FILES-PAGE-ONE-001 — the files board', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    signInWith(['clients.manage_files', 'files.view'])
    scope({ clientId: null })
  })
  afterEach(() => signOut())

  it('draws each file as a row with its kind, who may see it and its download, and no list to pick from', async () => {
    vi.mocked(getFilesLibrary).mockResolvedValue(library([req('a'), exp('b')]))
    renderWithProviders(<FilesLibraryPage />, { route: '/agency/files', locale: 'ar' })

    const row = await screen.findByTestId('file-row-report-b')
    expect(within(row).getByTestId('file-kind-b')).toHaveTextContent('CSV')
    expect(within(row).getByTestId('file-visibility-b')).toHaveTextContent('داخلي')
    expect(within(row).getByTestId('file-download-b')).toHaveAttribute('href', '/dl/b')
    expect(screen.getByTestId('file-kind-a')).toHaveTextContent('PDF')
    expect(screen.getByTestId('file-visibility-a')).toHaveTextContent('للعميل')
    expect(document.querySelectorAll('select, [aria-haspopup="listbox"], table')).toHaveLength(0)
    expect(screen.getByTestId('files-tile-drive')).toHaveTextContent('2')
  })

  it('opens what a file belongs to: its request, or the reports, and the client', async () => {
    vi.mocked(getFilesLibrary).mockResolvedValue(library([req('a'), exp('b')]))
    renderWithProviders(<FilesLibraryPage />, { route: '/agency/files', locale: 'ar' })

    expect(await screen.findByTestId('file-related-a')).toHaveAttribute('href', '/agency/requests/r-a')
    expect(screen.getByTestId('file-related-b')).toHaveAttribute('href', '/agency/reports')
    expect(within(screen.getByTestId('file-row-request-a')).getByRole('link', { name: 'نصل' })).toHaveAttribute('href', '/agency/clients/c1')
  })

  it('the tiles are the source filter, and a second press clears it', async () => {
    vi.mocked(getFilesLibrary).mockResolvedValue(library([req('a'), req('c'), exp('b')]))
    renderWithProviders(<FilesLibraryPage />, { route: '/agency/files', locale: 'ar' })

    await screen.findByTestId('file-row-report-b')
    expect(screen.getByTestId('files-tile-request')).toHaveTextContent('2')
    expect(screen.getByTestId('files-tile-report')).toHaveTextContent('1')

    fireEvent.click(screen.getByTestId('files-tile-report'))
    expect(screen.getByTestId('files-tile-report')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByTestId('file-row-request-a')).toBeNull()
    expect(screen.getByTestId('file-row-report-b')).toBeInTheDocument()
    expect(screen.getByTestId('files-applied')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('files-tile-report'))
    expect(screen.getByTestId('file-row-request-a')).toBeInTheDocument()
  })

  it('who may see it is a row of pressed choices with counts', async () => {
    vi.mocked(getFilesLibrary).mockResolvedValue(library([req('a'), exp('b')]))
    renderWithProviders(<FilesLibraryPage />, { route: '/agency/files', locale: 'ar' })

    await screen.findByTestId('file-row-report-b')
    const group = screen.getByTestId('files-visibility')
    expect(group).toHaveAttribute('role', 'radiogroup')
    expect(screen.getByTestId('files-visibility-internal')).toHaveTextContent('1')

    fireEvent.click(screen.getByTestId('files-visibility-internal'))
    expect(screen.getByTestId('files-visibility-internal')).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByTestId('file-row-request-a')).toBeNull()
    expect(screen.getByTestId('file-row-report-b')).toBeInTheDocument()
  })

  it('orders by the newest, by name or by size', async () => {
    vi.mocked(getFilesLibrary).mockResolvedValue(library([
      req('m', { name: 'b.pdf', size: 10, uploaded_at: '2026-12-02T00:00:00Z' }),
      req('n', { name: 'a.pdf', size: 900, uploaded_at: '2026-12-01T00:00:00Z' }),
      req('o', { name: 'c.pdf', size: 50, uploaded_at: '2026-12-03T00:00:00Z' }),
    ]))
    renderWithProviders(<FilesLibraryPage />, { route: '/agency/files', locale: 'en' })

    await screen.findByTestId('file-row-request-m')
    const order = () => [...screen.getByTestId('files-list').querySelectorAll('li')].map((li) => li.getAttribute('data-testid'))
    expect(order()).toEqual(['file-row-request-o', 'file-row-request-m', 'file-row-request-n'])
    fireEvent.click(screen.getByTestId('files-order-name'))
    expect(order()).toEqual(['file-row-request-n', 'file-row-request-m', 'file-row-request-o'])
    fireEvent.click(screen.getByTestId('files-order-size'))
    expect(order()).toEqual(['file-row-request-n', 'file-row-request-o', 'file-row-request-m'])
  })

  it('a client with no file says so and offers every client, which clears the top bar', async () => {
    scope({ clientId: 'c9' })
    useAgencyClient.setState({ currentClientId: 'c9' })
    vi.mocked(getFilesLibrary).mockResolvedValue(library([req('a'), exp('b')]))
    renderWithProviders(<FilesLibraryPage />, { route: '/agency/files', locale: 'ar' })

    expect(await screen.findByTestId('files-scoped-empty')).toHaveTextContent('رزه أفينيو')
    expect(screen.queryByTestId('files-none')).toBeNull()
    const all = screen.getByTestId('files-scope-all')
    expect(all).toHaveTextContent('2')
    fireEvent.click(all)
    expect(useAgencyClient.getState().currentClientId).toBeNull()
  })

  it('a chosen project narrows its client\'s report exports to its own, and keeps the client\'s request attachments', async () => {
    scope({ clientId: 'c1', onlyProjectId: 'p1' })
    vi.mocked(getFilesLibrary).mockResolvedValue(library([req('a'), exp('b'), exp('x', { project_id: 'p2', project_name: 'آخر' }), exp('z', { client_id: 'c9' })]))
    renderWithProviders(<FilesLibraryPage />, { route: '/agency/files', locale: 'ar' })

    await screen.findByTestId('file-row-report-b')
    expect(screen.getByTestId('file-row-request-a')).toBeInTheDocument()
    expect(screen.queryByTestId('file-row-report-x')).toBeNull()
    expect(screen.queryByTestId('file-row-report-z')).toBeNull()
    expect(screen.getByTestId('files-tile-all')).toHaveTextContent('2')
  })

  it('names a project once: not again beside a client of the same name', async () => {
    vi.mocked(getFilesLibrary).mockResolvedValue(library([exp('b'), exp('n', { client_name: 'NASEL', project_name: 'Nasel ' })]))
    renderWithProviders(<FilesLibraryPage />, { route: '/agency/files', locale: 'ar' })

    expect(await screen.findByTestId('file-project-b')).toHaveTextContent('رواق')
    expect(screen.getByTestId('file-row-report-n')).toBeInTheDocument()
    expect(screen.queryByTestId('file-project-n')).toBeNull()
  })

  it('reads the kind from the name or the type', () => {
    expect(kindOf({ name: 'a.xlsx', type: null }).label).toBe('XLSX')
    expect(kindOf({ name: 'shot.png', type: 'image/png' }).label).toBe('IMG')
    expect(kindOf({ name: 'notes', type: null }).label).toBe('FILE')
  })
})
