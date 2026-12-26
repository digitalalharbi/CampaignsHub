import type { LibraryFile } from './api'

/** The file's kind, read from its extension or type: what the coloured mark says. Never a fabricated preview. */
export function kindOf(f: Pick<LibraryFile, 'name' | 'type'>): { label: string; tone: string } {
  const ext = (f.name.includes('.') ? f.name.split('.').pop() ?? '' : '').toLowerCase()
  const t = `${f.type ?? ''} ${ext}`.toLowerCase()
  if (/pdf/.test(t)) return { label: 'PDF', tone: 'bg-danger-soft text-danger' }
  if (/xlsx?\b|sheet|excel/.test(t)) return { label: 'XLSX', tone: 'bg-success-soft text-success' }
  if (/csv/.test(t)) return { label: 'CSV', tone: 'bg-success-soft text-success' }
  if (/png|jpe?g|webp|gif|image/.test(t)) return { label: 'IMG', tone: 'bg-info/15 text-info' }
  if (/mp4|mov|video/.test(t)) return { label: 'VID', tone: 'bg-warning-soft text-warning' }
  if (/docx?\b|word/.test(t)) return { label: 'DOC', tone: 'bg-brand-primary-soft text-brand-600' }
  return { label: ext === '' ? 'FILE' : ext.toUpperCase().slice(0, 4), tone: 'bg-surface-secondary text-text-secondary' }
}
