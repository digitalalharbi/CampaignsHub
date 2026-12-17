/**
 * CLIENT-NAME-ONE-001 — the interface's copy of the server's NameKey: two client or project names are one name when
 * they differ only by how they were typed (hamza forms of alef, ta marbuta, alef maqsura, tatweel, vowel marks, Arabic
 * digits, case, spaces, invisible direction marks). The server decides; this only lets the screen say so before saving.
 * Written with code points so no Arabic-Indic digit sits in the source (NUMBER-PRESENTATION-001).
 */
const ALEF = /[\u0623\u0625\u0622\u0671]/g // أ إ آ ٱ → ا
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u0640\u064B-\u065F\u0670]/g

export function nameKey(name: string | null | undefined): string {
  return (name ?? '')
    .replace(INVISIBLE, '')
    .replace(ALEF, '\u0627')
    .replace(/\u0629/g, '\u0647') // ة → ه
    .replace(/\u0649/g, '\u064A') // ى → ي
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  const k = nameKey(a)
  return k !== '' && k === nameKey(b)
}
