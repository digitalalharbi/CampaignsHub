import { useInAdvertiserPortal } from '@/app/portalPath'
import { useState } from 'react'
import { Archive, Building2, FolderKanban, Pencil, Plus, Search } from 'lucide-react'
import { useClients, useClientActions, type ClientRow } from '../api'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Button } from '@/components/ui/Button'
import { Alert } from '@/components/ui/Alert'
import { EmptyState, Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { useUi } from '@/stores/ui'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { confirmDialog, promptDialog } from '@/stores/dialogs'

const MODES = [
  { value: 'managed', ar: 'مُدار', en: 'Managed' },
  { value: 'collaborative', ar: 'تعاوني', en: 'Collaborative' },
  { value: 'self_service', ar: 'خدمة ذاتية', en: 'Self-service' },
]

/*
 * ENSURE-PORTAL-SESSION-001 — `/client-workspaces` is agency-scoped and is served from the AGENCY's tenant. From the
 * advertiser portal it answers 403 to somebody holding only that, and to somebody holding both it would list, and accept
 * writes to, another workspace's clients on a page naming this one. So the page does not ask.
 */
export function ClientsTab() {
  const ar = useUi((u) => u.locale) === 'ar'

  if (useInAdvertiserPortal()) {
    return (
      <div data-testid="settings-clients-agency-only">
        <Alert severity="info" title={ar ? 'العملاء من بوابة الوكالة' : 'Clients belong to the agency portal'}>
          {ar ? 'تُدار قائمة العملاء من بوابة الوكالة، وليست جزءًا من مساحة العمل هذه.' : 'The client list is managed from the agency portal and is not part of this workspace.'}
        </Alert>
      </div>
    )
  }

  return <AgencyClients />
}

function AgencyClients() {
  const ar = useUi((u) => u.locale) === 'ar'
  const { data, error, isLoading, isError } = useClients()
  const { create, update, archive } = useClientActions()
  const [form, setForm] = useState({ name: '', mode: 'managed' })
  const [err, setErr] = useState('')
  const [term, setTerm] = useState('')

  if (isLoading) return <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-48" /></div>
  if (isError) {
    return <QueryFailure error={error} ar={ar} testId="settings-clients-failure"
      fallbackTitle={ar ? 'تعذّر تحميل العملاء.' : 'The clients could not be loaded.'} />
  }

  const rows: ClientRow[] = Array.isArray(data) ? data : []
  const needle = term.trim().toLowerCase()
  const shown = needle === '' ? rows : rows.filter((c) => c.name.toLowerCase().includes(needle))
  const doCreate = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('')
    try { await create.mutateAsync(form); setForm({ name: '', mode: 'managed' }) } catch (e2) { setErr(toApiError(e2).message) }
  }
  const guard = (p: Promise<unknown>) => p.catch((e) => setErr(toApiError(e).message))

  return (
    <div className="space-y-3">
      <form onSubmit={doCreate} className="rounded-2xl border border-border bg-surface p-4">
        <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-text-primary"><span className="flex size-7 items-center justify-center rounded-lg bg-brand-primary-soft text-brand-600"><Plus size={15} aria-hidden /></span> {ar ? 'عميل جديد' : 'New client'}</h2>
        {err && <div className="mb-3"><Alert severity="danger" title={ar ? 'تعذّر تنفيذ الإجراء' : 'That action could not be completed'}>{err}</Alert></div>}
        <div className="grid gap-3 sm:grid-cols-[1fr_200px_auto]">
          <Field label={ar ? 'اسم العميل' : 'Client name'} htmlFor="cl-name"><Input id="cl-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
          <Field label={ar ? 'النمط' : 'Mode'} htmlFor="cl-mode"><Select id="cl-mode" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} options={MODES.map((m) => ({ value: m.value, label: ar ? m.ar : m.en }))} /></Field>
          <div className="flex items-end"><Button type="submit" disabled={create.isPending}>{ar ? 'إنشاء' : 'Create'}</Button></div>
        </div>
      </form>

      {/* SETTINGS-CLIENTS-002 — one row per client: its mark, its mode, its projects, and the two actions as icons. */}
      <section className="rounded-2xl border border-border bg-surface p-3" data-testid="settings-clients">
        {rows.length === 0 ? <div className="p-3"><EmptyState title={ar ? 'لا عملاء بعد' : 'No clients yet'} description={ar ? 'أنشئ أول عميل لبدء ربط المشاريع.' : 'Create the first client to start attaching projects.'} /></div> : (
          <>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <label className="relative flex h-9 min-w-0 flex-1 basis-52 items-center sm:max-w-xs">
                <Search size={15} className="pointer-events-none absolute start-3 text-text-muted" aria-hidden />
                <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} data-testid="settings-clients-search" placeholder={ar ? 'ابحث عن عميل' : 'Find a client'} aria-label={ar ? 'بحث' : 'Search'}
                  className="h-9 w-full min-w-0 rounded-full border border-border bg-surface ps-9 pe-3 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-500 focus:outline-none" />
              </label>
              <span className="ms-auto text-xs text-text-muted"><span className="tnum">{shown.length}</span> / <span className="tnum">{rows.length}</span></span>
            </div>
            <ul className="grid grid-cols-1 gap-1.5 md:grid-cols-2 [&>li]:min-w-0 md:[&>li:last-child:nth-child(odd)]:col-span-2" data-testid="settings-clients-list">
              {shown.map((c) => {
                const mode = MODES.find((x) => x.value === c.mode)
                return (
                  <li key={c.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-border px-3 py-2" data-testid={`settings-client-${c.id}`}>
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-primary-soft text-sm font-extrabold text-brand-600" aria-hidden>{c.name.trim().charAt(0)}</span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-center gap-1.5"><Building2 size={13} className="shrink-0 text-text-muted" aria-hidden /><span className="truncate text-sm font-semibold text-text-primary" title={c.name}>{c.name}</span></span>
                      <span className="flex items-center gap-2 text-xs text-text-muted">
                        <span className="rounded-full bg-surface-secondary px-1.5 py-0.5">{mode ? (ar ? mode.ar : mode.en) : c.mode}</span>
                        <span className="inline-flex items-center gap-1"><FolderKanban size={11} aria-hidden /><span className="tnum">{c.projects_count ?? 0}</span> {ar ? 'مشروع' : 'projects'}</span>
                      </span>
                    </span>
                    <button type="button" aria-label={ar ? 'تعديل' : 'Edit'} title={ar ? 'تعديل' : 'Edit'} data-testid={`settings-client-edit-${c.id}`}
                      onClick={async () => { const name = await promptDialog({ title: ar ? 'عدّل العميل' : 'Edit the client', label: ar ? 'اسم العميل' : 'Client name', initial: c.name }); if (name && name !== c.name) guard(update.mutateAsync({ id: c.id, name })) }}
                      className="flex size-8 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-hover hover:text-text-primary"><Pencil size={14} aria-hidden /></button>
                    <button type="button" aria-label={ar ? 'أرشفة' : 'Archive'} title={ar ? 'أرشفة' : 'Archive'} data-testid={`settings-client-archive-${c.id}`}
                      onClick={async () => { if (await confirmDialog({ title: ar ? 'أرشف العميل؟' : 'Archive this client?', confirmLabel: ar ? 'أرشف' : 'Archive', danger: true })) guard(archive.mutateAsync(c.id)) }}
                      className="flex size-8 shrink-0 items-center justify-center rounded-lg text-danger hover:bg-danger-soft"><Archive size={14} aria-hidden /></button>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}
