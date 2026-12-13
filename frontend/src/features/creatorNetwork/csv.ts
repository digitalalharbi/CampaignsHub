import type { ImportRow } from './api'

/** The columns of the template, in order. A header may be written in English or Arabic. */
export const COLUMNS = ['name', 'handle', 'platform', 'followers', 'views_28d', 'returning_rate', 'story_views', 'spotlight_views', 'avg_view_time', 'category', 'country', 'email'] as const

const ARABIC: Record<string, string> = {
  'الاسم': 'name', 'المعرف': 'handle', 'المعرّف': 'handle', 'المنصة': 'platform', 'المتابعون': 'followers', 'المشاهدات': 'views_28d',
  'المجال': 'category', 'الدولة': 'country', 'البريد': 'email',
}
const NUMERIC = new Set(['followers', 'views_28d', 'returning_rate', 'story_views', 'spotlight_views', 'avg_view_time'])
const PLATFORMS: Record<string, string> = { 'سناب': 'snapchat', 'سناب شات': 'snapchat', 'تيك توك': 'tiktok', 'انستقرام': 'instagram', 'إنستغرام': 'instagram', 'فيسبوك': 'facebook', 'يوتيوب': 'youtube', 'لينكدإن': 'linkedin', 'إكس': 'x' }

function cells(line: string, separator: string): string[] {
  const out: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { cell += '"'; i++ } else quoted = !quoted
    } else if (c === separator && !quoted) { out.push(cell); cell = '' } else cell += c
  }
  out.push(cell)

  return out.map((v) => v.trim())
}

/** «1.1M», «21.2K» and «1,100,000» all read as the number the person meant. */
export function number(value: string): number | undefined {
  const match = /^([\d.,]+)\s*([kmb])?%?$/i.exec(value.trim())
  if (!match) return undefined
  const n = Number(match[1]!.replace(/,/g, ''))
  if (!Number.isFinite(n)) return undefined
  const scale = { k: 1e3, m: 1e6, b: 1e9 }[(match[2] ?? '').toLowerCase()] ?? 1

  return Math.round(n * scale * 100) / 100
}

export function parseCreators(text: string): { rows: ImportRow[]; skipped: number } {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lines.length < 2) return { rows: [], skipped: 0 }
  const separator = lines[0]!.includes('\t') ? '\t' : lines[0]!.includes(';') && !lines[0]!.includes(',') ? ';' : ','
  const header = cells(lines[0]!, separator).map((h) => ARABIC[h] ?? h.toLowerCase())
  const rows: ImportRow[] = []
  let skipped = 0

  for (const line of lines.slice(1)) {
    const values = cells(line, separator)
    const row: Record<string, string | number> = {}
    header.forEach((key, i) => {
      const raw = values[i] ?? ''
      if (raw === '' || !(COLUMNS as readonly string[]).includes(key)) return
      if (NUMERIC.has(key)) {
        const n = number(raw)
        if (n !== undefined) row[key] = n
      } else row[key] = key === 'platform' ? PLATFORMS[raw] ?? raw.toLowerCase() : raw
    })
    if (row.name && row.handle && row.platform) rows.push(row as unknown as ImportRow)
    else skipped++
  }

  return { rows, skipped }
}
