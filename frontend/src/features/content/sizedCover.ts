/**
 * COVER-THUMB-001 — Owner 2026-12-01, NASEL Riwaq link «التقرير ثقيل جدًا في التحميل».
 *
 * Our own cached covers (`/media/covers/…`) were drawn at their full size on every card: 0.6–1.5 MB PNGs in a tile about
 * 350 px wide. A card asks the server for a copy at `width` instead; a viewer the reader opened keeps the original.
 * Only our own covers are touched — a platform link, a `data:` URI or anything else is returned unchanged.
 */
export const COVER_WIDTHS = [320, 640, 960] as const

export function sizedCover(src: string, width: (typeof COVER_WIDTHS)[number]): string {
  if (!src.startsWith('/media/covers/') || src.includes('?')) return src
  return `${src}?w=${width}`
}
