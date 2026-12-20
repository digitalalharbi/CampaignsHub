import { useQuery } from '@tanstack/react-query'
import type { ConnectableProvider } from './api'
import { listStoreProviders } from '@/features/commerce/api'
import { listMeasurementProviders } from '@/features/measurement/api'
import { Check } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ProviderMark } from '@/components/ProviderMark'
import { platformLabel } from '@/lib/platforms'
import { PlatformName, latest } from './PlatformCategory'

/**
 * INTEG-PROJECT-LINK-STORES-GA4-001 (Owner 2026-11-06) — سلة, زد and GA4 as rows of the project's «المنصات»,
 * beside the ad platforms and linked the same way: one «ربط», which opens this project's own journey.
 *
 * The rows replace the older connect step — the «belongs to client» and «select for project» dropdowns and
 * the list of every property a sign-in could see. The project is the one the reader is standing in; what is
 * chosen is chosen inside the journey, from what that sign-in can read.
 *
 * A provider the platform operator has not finished setting up has nothing to press: it says so in one chip.
 */
export function SourcePlatformRows({ projectId, ar, onLink, kind }: {
  projectId: string
  ar: boolean
  /** INTEG-CATEGORIES-001 — the category these rows sit under: the stores, or the sites and measurement. */
  kind?: 'commerce' | 'measurement'
  onLink: (provider: ConnectableProvider) => void
}) {
  const stores = useQuery({ queryKey: ['commerce-stores', projectId], queryFn: () => listStoreProviders(projectId), retry: false })
  const measurement = useQuery({ queryKey: ['measurement-properties', projectId], queryFn: () => listMeasurementProviders(projectId), retry: false })

  const rows = [
    ...(stores.data ?? []).map((p) => ({ key: p.key, label: p.label, label_ar: platformLabel(p.key, true), kind: 'commerce' as const, state: p.state as string, linked: p.stores.length, updated: latest(p.stores.map((s) => s.last_synced_at)) })),
    ...(measurement.data ?? []).map((p) => ({ key: p.key, label: p.label, label_ar: p.label_ar, kind: 'measurement' as const, state: p.state as string, linked: p.properties.length, updated: null as string | null })),
  ].filter((row) => kind === undefined || row.kind === kind)

  return (
    <>
      {rows.map((row) => {
        const startable = row.state !== 'awaiting_credentials' && row.state !== 'unavailable'
        const needsRelink = row.linked > 0 && row.state === 'error'
        return (
          <li
            key={row.key}
            className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2"
            data-testid={`hub-platform-${row.key}`}
            data-kind={row.kind}
            data-state={row.state}
          >
            <ProviderMark provider={row.key} size={26} />
            <PlatformName name={platformLabel(row.key, ar)} updated={row.updated} ar={ar} testId={`hub-platform-updated-${row.key}`} />
            {row.linked > 0 && (
              <>
                <span className="tnum rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-bold text-text-secondary" data-testid={`hub-platform-linked-${row.key}`}>
                  {row.linked.toLocaleString('en-US')}
                </span>
                {/*
                  STORE-AUTH-REVOKED-001 — «متصل» only while the platform still accepts the authorisation. A withdrawn one
                  (`error`) asks for an action, said the way the ad-platform tiles say it, and «إعادة الربط» becomes the step.
                */}
                {needsRelink
                  ? <span data-testid={`hub-platform-attention-${row.key}`}><Badge tone="warning">{ar ? 'يحتاج إعادة الربط' : 'Needs reconnecting'}</Badge></span>
                  : <span data-testid={`hub-platform-connected-${row.key}`}><Badge tone="success"><Check size={12} aria-hidden /> {ar ? 'متصل' : 'Connected'}</Badge></span>}
              </>
            )}
            {startable ? (
              <Button
                size="sm"
                variant={row.linked > 0 && !needsRelink ? 'secondary' : 'primary'}
                onClick={() => onLink({ key: row.key, label: row.label, label_ar: row.label_ar, kind: row.kind, has_parent: false, auth: 'oauth' })}
                data-testid={`hub-platform-link-${row.key}`}
              >
                {row.linked > 0 ? (ar ? 'إعادة الربط' : 'Re-link') : (ar ? 'ربط' : 'Link')}
              </Button>
            ) : (
              <span data-testid={`hub-platform-unavailable-${row.key}`}><Badge tone="neutral">{ar ? 'غير متاح' : 'Unavailable'}</Badge></span>
            )}
          </li>
        )
      })}
    </>
  )
}
