import { getData } from '@/lib/api/client'

/** A row in the unified files library. Mirrors backend FilesLibraryController (read-only, real stores). */
export interface LibraryFile {
  source: 'request' | 'report' | string
  id: string
  name: string
  type: string | null
  size: number | null
  visibility: 'client_visible' | 'internal' | string
  uploaded_at: string | null
  uploader: string | null
  client_id: string | null
  client_name: string | null
  /** FILES-PAGE-ONE-001 — `id` is the request or the report the file belongs to, so the row opens it. */
  related: { type: string; label: string | null; id?: string | null }
  /** The report's project, for a report export (a request attachment belongs to its client only). */
  project_id?: string | null
  project_name?: string | null
  download_url: string | null
}

export interface FilesLibrary {
  files: LibraryFile[]
  /** How many files exist, which is not how many arrived — the endpoint caps its response. */
  files_total?: number
  /** How many the cap left out. Zero when everything fitted. */
  files_withheld?: number
  drive_links: number
}

export const getFilesLibrary = () => getData<FilesLibrary>('/files/library')
