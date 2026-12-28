import { useEffect, useMemo, useState } from 'react'
import { Tags } from 'lucide-react'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { TAX_COPY } from './taxonomyCopy'
import { DefinitionList } from './DefinitionList'
import { OptionsPanel } from './OptionsPanel'
import { useTaxonomyDefinitions } from './taxonomyApi'

/**
 * Settings → Taxonomies & Options. Left rail lists classification fields (grouped by module,
 * searchable); the right pane manages the selected field's options — reorder, edit, set-default,
 * add, merge/reassign, deactivate — all permission-aware. Arabic-first, RTL, light/dark.
 *
 * ADMIN-SETTINGS-BOARDS-001 — mounted only as a tab of /admin/settings, which already carries the title, so it draws no
 * header of its own. `only` narrows it to definitions whose key starts with a prefix: the «الخدمات» tab is
 * `only="request."`, the service catalogue itself.
 */
export function TaxonomyManagerPage({ only }: { only?: string } = {}) {
  const locale = useUi((s) => s.locale)
  const c = TAX_COPY[locale]
  const q = useTaxonomyDefinitions()

  const definitions = useMemo(() => (q.data ?? []).filter((d) => !only || d.key.startsWith(only)), [q.data, only])
  const [selectedKey, setSelectedKey] = useState<string | null>(null)

  // Auto-select the first definition once loaded (nothing selected yet).
  useEffect(() => {
    if (!selectedKey && definitions.length > 0) setSelectedKey(definitions[0].key)
  }, [definitions, selectedKey])

  const selected = definitions.find((d) => d.key === selectedKey) ?? null

  return (
    <div className="flex flex-col gap-5">
      {q.isPending ? (
        <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
          <div className="flex flex-col gap-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
          <div className="flex flex-col gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
        </div>
      ) : q.isError ? (
        <ErrorState error={q.error} title={c.loadError} onRetry={() => q.refetch()} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
          <aside className="lg:sticky lg:top-4 lg:h-fit">
            <DefinitionList definitions={definitions} selectedKey={selectedKey} onSelect={setSelectedKey} />
          </aside>
          <section className="min-w-0 rounded-2xl border border-border bg-surface/40 p-4 md:p-5">
            {selected ? (
              <OptionsPanel key={selected.key} definition={selected} />
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border py-16 text-center">
                <Tags size={26} className="text-text-muted" />
                <h4 className="text-sm font-bold text-text-primary">{c.selectDefinition}</h4>
                <p className="max-w-xs text-xs text-text-secondary">{c.selectDefinitionHint}</p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
