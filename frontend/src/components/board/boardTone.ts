/** VISUAL-BOARD-001 — the board's tones and row layouts (see Board.tsx). */
export type BoardTone = 'danger' | 'warning' | 'success' | 'info' | 'blue' | 'muted'

export const BOARD_TONE: Record<BoardTone, { text: string; soft: string; bar: string }> = {
  danger: { text: 'text-danger', soft: 'bg-danger-soft', bar: 'bg-danger' },
  warning: { text: 'text-warning', soft: 'bg-warning-soft', bar: 'bg-warning' },
  success: { text: 'text-success', soft: 'bg-success-soft', bar: 'bg-success' },
  info: { text: 'text-brand-500', soft: 'bg-brand-50', bar: 'bg-brand-500' },
  /** OPS-V2-AUTOMATION-BOARD-001 — what waits for a person, apart from the brand's green. */
  blue: { text: 'text-info', soft: 'bg-info/10', bar: 'bg-info' },
  muted: { text: 'text-text-muted', soft: 'bg-surface-secondary', bar: 'bg-text-muted' },
}

/**
 * The rows of a board: tiles in even columns, then the charts in up to three. Two tiles a row from the phone up: one a row made
 * four full-width cards (about 600px) before anything the page is for (OPS-V2-PHONE-001).
 */
export const TILE_ROW = 'grid grid-cols-2 gap-3 xl:grid-cols-4'
export const CHART_ROW = 'grid grid-cols-1 gap-3 lg:grid-cols-3'
