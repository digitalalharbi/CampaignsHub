import type { ReactNode } from 'react'
import { ProviderMark } from '@/components/ProviderMark'

/**
 * Shared source row for the project workbench and both commerce surfaces. The identity, responsive
 * action rail, rounded hover surface and detail line have one geometry; each caller owns its data/actions.
 */
export function SourceListRow({ provider, name, subtitle, nameBadge, actions, details, onOpen, openLabel, selected, attention, testId, kind, platform }: {
  provider: string
  name: string
  subtitle?: ReactNode
  nameBadge?: ReactNode
  actions?: ReactNode
  details?: ReactNode
  onOpen?: () => void
  openLabel?: string
  selected?: boolean
  attention?: boolean
  testId: string
  kind?: string
  platform?: string
}) {
  const identity = <>
    <ProviderMark provider={provider} size={22} />
    <span className="min-w-0 flex-1">
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="min-w-0 truncate text-base font-bold text-text-primary" title={name}>{name}</span>
        {nameBadge}
      </span>
      {subtitle && <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm text-text-muted">{subtitle}</span>}
    </span>
  </>
  const identityClass = 'flex min-w-0 flex-1 basis-40 items-center gap-2 text-start'

  return (
    <li data-testid={testId} data-kind={kind} data-platform={platform} data-source-row="true"
      className={`min-w-0 rounded-xl border p-2 transition-colors hover:bg-surface-hover ${selected ? 'border-brand-600 bg-brand-primary-soft' : attention ? 'border-warning/40 bg-surface' : 'border-border bg-surface'}`}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {onOpen
          ? <button type="button" onClick={onOpen} aria-pressed={selected} aria-label={openLabel} className={`${identityClass} rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600`}>{identity}</button>
          : <div className={identityClass}>{identity}</div>}
        {actions && <div className="flex min-w-0 flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
      {details && <div className="mt-1 min-w-0 border-t border-border/60 pt-1">{details}</div>}
    </li>
  )
}
