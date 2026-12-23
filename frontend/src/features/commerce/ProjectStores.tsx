import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Store } from 'lucide-react'
import { assignStore, listStoreProviders, type StoreProvider, type StoreRow } from './api'
import { readProviderError } from '@/features/integrations/providerError'
import { Button } from '@/components/ui/Button'
import { SourceListRow } from '@/features/integrations/SourceListRow'
import { platformLabel } from '@/lib/platforms'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'

/**
 * COMMERCE-ASSIGN-001 — the connected stores, on the page that manages a project's data sources.
 *
 * Ad accounts are chosen on this page's «Manage data sources»; a store was reachable only from the
 * integrations board, so a project page could not say that its shop was connected, or that a connected
 * shop belonged to nobody. This lists the stores that feed THIS project, and the ones nobody has
 * assigned yet with a one-press «use for this project».
 */
/** A withdrawn authorisation first (nothing is read until it is reconnected), else the last failed read; null when all is well. */
function problemOf(s: StoreRow & { provider: StoreProvider }, ar: boolean): string | null {
  const raw = s.provider.state === 'error'
    ? s.provider.connection_error ?? s.last_run?.error ?? null
    : s.last_run?.status === 'failed' ? s.last_run.error : null

  return readProviderError(raw, ar ? 'ar' : 'en', s.provider.key)?.message ?? null
}

export function ProjectStores({ projectId }: { projectId: string }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const queryClient = useQueryClient()
  // INTEG-PROJECT-LINK-STORES-GA4-001 — asked for THIS project: another project's store is not fetched, let alone drawn.
  const stores = useQuery({ queryKey: ['commerce-stores', projectId], queryFn: () => listStoreProviders(projectId), retry: false })
  const assign = useMutation({
    mutationFn: ({ storeId, project }: { storeId: string; project: string | null }) => assignStore(storeId, project),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['commerce-stores'] }),
  })

  const all = (stores.data ?? []).flatMap((p) => p.stores.map((s) => ({ ...s, provider: p })))
  const mine = all.filter((s) => s.project_id === projectId)
  const free = all.filter((s) => s.project_id === null)

  if (all.length === 0) return null

  const row = (s: StoreRow & { provider: StoreProvider }, assigned: boolean) => {
    const problem = problemOf(s, ar)
    return (
      <SourceListRow key={s.id} testId={`project-store-${s.id}`} kind="store" platform={s.provider.key}
        provider={s.provider.key} name={s.name} attention={problem !== null}
        subtitle={<>
          <span>{platformLabel(s.provider.key, ar)}</span>
          {s.domain && <Num className="min-w-0 max-w-full truncate" title={s.domain}>{s.domain}</Num>}
        </>}
        actions={<>
          <span className="tnum rounded-full bg-surface-secondary px-2 py-0.5 text-sm font-semibold text-text-secondary">
            {ar ? 'المنتجات' : 'Products'} {s.counts.products.toLocaleString('en-US')}
          </span>
          <span className="tnum rounded-full bg-surface-secondary px-2 py-0.5 text-sm font-semibold text-text-secondary">
            {ar ? 'الطلبات' : 'Orders'} {s.counts.orders.toLocaleString('en-US')}
          </span>
          {assigned
            ? <Button size="sm" variant="secondary" disabled={assign.isPending} onClick={() => assign.mutate({ storeId: s.id, project: null })}>{ar ? 'فصل' : 'Detach'}</Button>
            : <Button size="sm" data-testid={`project-store-use-${s.id}`} disabled={assign.isPending} onClick={() => assign.mutate({ storeId: s.id, project: projectId })}>{ar ? 'استخدمه لهذا المشروع' : 'Use for this project'}</Button>}
        </>}
        details={problem && <span className="block break-words text-sm text-danger" data-testid={`project-store-problem-${s.id}`}>{problem}</span>}
      />
    )
  }

  return (
    <section className="min-w-0 rounded-2xl border border-border bg-surface-secondary/40 p-3" data-testid="project-stores">
      <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-base font-bold text-text-primary"><Store size={15} aria-hidden /> {ar ? 'المتاجر المتصلة' : 'Connected stores'}</h2>
        <Link to="/app/integrations" className="text-sm font-semibold text-brand-700 hover:underline">
          {ar ? 'إدارة المتاجر' : 'Manage stores'}
        </Link>
      </div>

      {mine.length === 0 ? (
        <p className="text-sm text-text-muted" data-testid="project-stores-none">
          {ar ? 'لا متجر يغذّي هذا المشروع بعد.' : 'No store feeds this project yet.'}
        </p>
      ) : (
        <ul className="grid min-w-0 gap-1.5">
          {mine.map((s) => row(s, true))}
        </ul>
      )}

      {free.length > 0 && (
        <div className="mt-2 flex min-w-0 flex-col gap-1.5" data-testid="project-stores-free">
          <h3 className="text-sm font-semibold text-text-muted">{ar ? 'متاجر بلا مشروع' : 'Stores without a project'}</h3>
          <ul className="grid min-w-0 gap-1.5">{free.map((s) => row(s, false))}</ul>
        </div>
      )}
    </section>
  )
}
