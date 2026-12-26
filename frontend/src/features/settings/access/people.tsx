/**
 * TEAM-PAGE-ONE-001 — a person drawn as a person: their initial on a tone of its own, and a few of them stacked.
 * Shared by the members board and «متابعة العملاء», so one name reads the same colour on both.
 */
const TONES = ['bg-brand-primary-soft text-brand-600', 'bg-success-soft text-success', 'bg-warning-soft text-warning', 'bg-[var(--info-background)] text-info', 'bg-surface-secondary text-text-primary']

export const toneOf = (seed: string) => TONES[[...seed].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length]

export const initialOf = (name: string) => name.trim().charAt(0).toUpperCase() || '?'

export interface Person { key: string; name: string }

/** Up to four faces, then «+N». The names are in the title, so a pointer reads them all. */
export function AvatarStack({ people, testid, max = 4 }: { people: Person[]; testid?: string; max?: number }) {
  if (people.length === 0) return null
  const shown = people.slice(0, max)
  const rest = people.length - shown.length

  return (
    <span className="flex shrink-0 items-center" data-testid={testid} title={people.map((p) => p.name).join('، ')}>
      {shown.map((p, i) => (
        <span key={p.key} aria-hidden className={`flex size-6 items-center justify-center rounded-full text-2xs font-extrabold ring-2 ring-surface ${toneOf(p.key)} ${i > 0 ? '-ms-1.5' : ''}`}>
          {initialOf(p.name)}
        </span>
      ))}
      {rest > 0 && <span className="-ms-1.5 flex size-6 items-center justify-center rounded-full bg-surface-secondary text-2xs font-bold text-text-secondary ring-2 ring-surface tnum">+{rest}</span>}
    </span>
  )
}
