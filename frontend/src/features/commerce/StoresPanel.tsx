import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Check, Code2, Loader2, RefreshCw } from 'lucide-react'
import { getStoreTracker, listStoreProviders, syncStore, type StoreProvider, type StoreRow } from './api'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { SourceListRow } from '@/features/integrations/SourceListRow'
import { ProviderErrorNote } from '@/features/integrations/ProviderErrorNote'
import { readProviderError } from '@/features/integrations/providerError'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { platformLabel } from '@/lib/platforms'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'

/**
 * COMMERCE-001 / INTEG-PROJECT-LINK-STORES-GA4-001 — the stores THIS project reads.
 *
 * ## What this used to be, and why it is not any more
 *
 * It was the place a store was CONNECTED: a «belongs to client» dropdown, a connect button per platform
 * and, on every store, a «project» dropdown. Three places to decide what the project had already decided.
 * A store is linked from the project now — «المنصات» → سلة / زد → «ربط» → the platform's own page → the
 * store → «تم» — so this panel only shows what that journey produced: the project's own stores, their
 * figures, and «زامن الآن». With no store it draws nothing; the platform row above carries «ربط».
 *
 * It is asked for ONE project and renders only what the server returns for it. A store feeding another
 * project is not in the answer at all.
 */
function stamp(iso: string | null, ar: boolean): string {
  if (!iso) return ar ? 'لم تصل بيانات بعد' : 'No data yet'

  /*
   * `-u-nu-latn` because bare `ar-SA` yields Arabic-Indic digits, and every figure in this product is
   * Latin by a permanent requirement — see `lib/utils.ts`, which states the same rule.
   */
  return new Date(iso).toLocaleString(ar ? 'ar-SA-u-nu-latn' : 'en-GB', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  })
}

/** STORE-JOURNEY-001 — copies the store's tracking snippet (its Google Tag Manager or the platform's app snippets take it as it is). */
function TrackerCopy({ storeId, ar }: { storeId: string; ar: boolean }) {
  const [done, setDone] = useState(false)
  const copy = useMutation({
    mutationFn: () => getStoreTracker(storeId),
    onSuccess: (t) => { void navigator.clipboard?.writeText(t.snippet).then(() => { setDone(true); window.setTimeout(() => setDone(false), 2000) }) },
  })

  return (
    <Button size="sm" variant="secondary" onClick={() => copy.mutate()} disabled={copy.isPending} data-testid={`store-tracker-${storeId}`} title={ar ? 'يُلصق في Google Tag Manager للمتجر' : 'Paste it in the store’s Google Tag Manager'}>
      {copy.isPending ? <Loader2 size={13} className="animate-spin" /> : done ? <Check size={13} /> : <Code2 size={13} />}
      {done ? (ar ? 'نُسخ' : 'Copied') : (ar ? 'كود التتبع' : 'Tracking code')}
    </Button>
  )
}

function StoreCard({ store, provider, ar, onSync, syncing, onRelink }: {
  store: StoreRow
  provider: StoreProvider
  ar: boolean
  onSync: () => void
  syncing: boolean
  /** STORE-AUTH-REVOKED-001 — the platform's own sign-in for this store, offered when its authorisation was withdrawn. */
  onRelink?: () => void
}) {
  const run = store.last_run?.status
  const inFlight = run === 'queued' || run === 'running'
  /*
   * STORE-AUTH-REVOKED-001 — a store connection is `error` only when the platform withdrew its token (refused it, or refused
   * to refresh it). Nothing is read until it is reconnected, so the card says why in the reader's language and offers the
   * one step that fixes it; «زامن» would only be refused again.
   */
  const lost = provider.state === 'error'
  const lostReason = provider.connection_error ?? store.last_run?.error ?? null
  const locale = ar ? 'ar' : 'en'
  /*
   * STORE-RELINK-SYNC-001 — a refused-authorisation failure on a connection that is connected again is history: the new
   * consent answered it. Asking to «أعِد الربط» beside «زامن» told the reader to repeat what they had just done.
   */
  const refusalAnswered = !lost && run === 'failed'
    && ['authorisation_lost', 'app_uninstalled'].includes(readProviderError(store.last_run?.error, locale, provider.key)?.category ?? '')

  const note = lost
    ? lostReason
      ? <ProviderErrorNote error={lostReason} locale={locale} provider={provider.key} testId={`store-lost-${store.id}`} />
      : (
        <p data-testid={`store-lost-${store.id}`} className="text-danger">
          {ar ? 'توقّفت المنصة عن قبول هذا الربط. أعِد الربط لتُستأنف قراءة المتجر.' : 'The platform stopped accepting this authorisation. Reconnect to resume reading the store.'}
        </p>
      )
    : refusalAnswered
      ? <p data-testid={`store-relinked-${store.id}`} className="text-text-muted">{ar ? 'أُعيد الربط. اضغط «زامن» لقراءة المتجر الآن.' : 'Reconnected. Press «Sync» to read the store now.'}</p>
    : run === 'no_data'
      ? <p data-testid="store-no-data" className="text-text-muted">{ar ? 'لا بيانات للفترة.' : 'No data for the period.'}</p>
      : (run === 'partial_mapping' || run === 'failed') && store.last_run?.error
        ? <ProviderErrorNote error={store.last_run.error} locale={locale} provider={provider.key} testId={run === 'failed' ? 'store-failed' : 'store-partial'} />
        : null

  return (
    <SourceListRow testId={`store-${store.id}`} kind="store" platform={provider.key} provider={provider.key}
      name={store.name} attention={lost || (!refusalAnswered && (run === 'failed' || run === 'partial_mapping'))}
      subtitle={<>
        <span>{platformLabel(provider.key, ar)}</span>
        {store.domain && <Num className="min-w-0 max-w-full truncate" title={store.domain}>{store.domain}</Num>}
      </>}
      actions={<>
        {/* The store's own currency, or a stated absence: its money is withheld until the platform says. */}
        <span data-testid={`store-currency-${store.id}`} title={store.currency === null ? (ar ? 'العملة غير معروفة: المبالغ محجوبة' : 'Currency unknown: money withheld') : undefined}>
          <Badge tone={store.currency === null ? 'warning' : 'neutral'}><Num className="tnum">{store.currency ?? '?'}</Num></Badge>
        </span>
        {lost ? (onRelink && (
          <Button size="sm" onClick={onRelink} data-testid={`store-relink-${store.id}`}>
            <RefreshCw size={13} />
            {ar ? 'إعادة الربط' : 'Reconnect'}
          </Button>
        )) : (
          <Button size="sm" variant="secondary" onClick={onSync} disabled={syncing || inFlight} data-testid={`store-sync-${store.id}`}>
            {syncing || inFlight ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            {ar ? 'زامن' : 'Sync'}
          </Button>
        )}
        <TrackerCopy storeId={store.id} ar={ar} />
      </>}
      details={<>
      <dl className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-sm text-text-secondary">
        <div><dt className="inline text-text-muted">{ar ? 'المنتجات' : 'Products'}: </dt><dd className="tnum inline font-semibold">{store.counts.products.toLocaleString('en-US')}</dd></div>
        <div><dt className="inline text-text-muted">{ar ? 'الطلبات' : 'Orders'}: </dt><dd className="tnum inline font-semibold">{store.counts.orders.toLocaleString('en-US')}</dd></div>
        <div>
          <dt className="inline text-text-muted">{ar ? 'السلات المتروكة' : 'Abandoned carts'}: </dt>
          <dd className="inline font-semibold">
            {/* A platform with no cart data: a stated absence, never a zero that reads as a perfect checkout. */}
            {provider.supports_abandoned_carts
              ? <span className="tnum">{store.counts.abandoned_carts.toLocaleString('en-US')}</span>
              : <span data-testid="carts-unsupported" className="text-text-muted">—</span>}
          </dd>
        </div>
        <div><dt className="inline text-text-muted">{ar ? 'آخر مزامنة' : 'Last sync'}: </dt><dd className="tnum inline">{stamp(store.last_synced_at, ar)}</dd></div>
      </dl>

      {/* The platform's words stay one press away («التفاصيل التقنية»); the visible line is what to do, in the reader's language. */}
      {note && <div className="mt-1 text-sm">{note}</div>}
      </>}
    />
  )
}

export function StoresPanel({ projectId, onRelink, sourceId, providerKey, compact = false }: {
  sourceId?: string
  providerKey?: string
  compact?: boolean
  projectId: string
  /** STORE-AUTH-REVOKED-001 — this project's own link journey for a platform whose store authorisation was withdrawn. */
  onRelink?: (provider: StoreProvider) => void
}) {
  const ar = useUi((s) => s.locale) === 'ar'
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ['commerce-stores', projectId],
    queryFn: () => listStoreProviders(projectId),
    // While a store is being read the list is asked again, so the counts arrive without a reload.
    refetchInterval: (q) =>
      q.state.data?.some((p) => p.state === 'syncing' || p.stores.some((s) => s.last_run?.status === 'queued' || s.last_run?.status === 'running'))
        ? 5000
        : false,
  })

  const sync = useMutation({ meta: { feedback: 'none' },
    mutationFn: syncStore,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['commerce-stores'] }),
  })

  if (query.isLoading) return <Skeleton className="h-24" />
  if (query.isError) {
    return (
      <QueryFailure error={query.error} ar={ar} testId="stores-failure" onRetry={() => void query.refetch()}
        fallbackTitle={ar ? 'تعذّر تحميل المتاجر.' : 'The stores could not be loaded.'} />
    )
  }

  const providers = (query.data ?? []).filter((p) => !providerKey || p.key === providerKey).map((p) => ({ ...p, stores: p.stores.filter((store) => !sourceId || store.id === sourceId) })).filter((p) => p.stores.length > 0)
  // Nothing linked: nothing to show. The platform rows above carry «ربط».
  if (providers.length === 0) return null

  const actionError = sync.isError ? toApiError(sync.error) : null

  return (
    <section className="flex min-w-0 flex-col gap-2" data-testid="stores-panel">
      <h2 className="text-sm font-bold text-text-primary" data-testid="stores-heading">{ar ? 'المتاجر' : 'Stores'}</h2>

      {actionError && (
        <p data-testid="store-action-error" role="alert" className="rounded-[12px] bg-[var(--warning-background)] px-4 py-3 text-sm text-warning">
          {actionError.message}
        </p>
      )}

      <ul className={`grid min-w-0 grid-cols-1 ${compact ? 'gap-1.5' : 'gap-2'}`}>
        {providers.flatMap((provider) => provider.stores.map((store) => (
          <StoreCard
            key={store.id}
            store={store}
            provider={provider}
            ar={ar}
            syncing={sync.isPending && sync.variables === store.id}
            onSync={() => sync.mutate(store.id)}
            onRelink={onRelink ? () => onRelink(provider) : undefined}
          />
        )))}
      </ul>
    </section>
  )
}
