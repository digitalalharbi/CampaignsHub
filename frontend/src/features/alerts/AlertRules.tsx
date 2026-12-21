import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ListChecks, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { ChoiceSelect } from '@/components/ui/Select'
import { ErrorSummary, MultiSelectField, SelectField, type FieldError, type Option } from '@/components/forms'
import { useTaxonomyOptions } from '@/features/taxonomy/taxonomyApi'
import { listProjects } from '@/features/projects/api'
import { toApiError } from '@/lib/api/client'
import { confirmDialog } from '@/stores/dialogs'
import {
  createAlertRule, deleteAlertRule, listAlertRules, listRuleRecipients, updateAlertRule,
  type AlertRule, type AlertRulePatch, type AlertType, type NewAlertRule,
} from './api'
import { RulePresets } from './RulePresets'
import { sevLabel, typeLabel, type Copy } from './alertWords'

/**
 * ALERTS-ONE-PAGE-001 (Owner, 2026-12-21) — the rules on the alerts page itself, as a table in the automation rules' logic: a
 * switch to turn each on or off, the rule and its type, when it fires, how often, who it reaches, its project, and its edit and
 * delete. «قاعدة جديدة» and «عدّل» open the same form in a pop-up; the ready-made rules open in another.
 *
 * ALERT-RULES-MANAGE-001 is unchanged underneath: the type is locked while editing (the server refuses it), only what changed is
 * sent, removing asks first in the in-app dialog, and pause is its own request so a refused switch never lands in the form.
 */
const EMPTY_RULE: NewAlertRule = { type: 'budget_risk', name: '', severity: 'warning', cooldown_minutes: 720, channels: ['in_app', 'email'], create_task: false, active: true, project_id: null, recipients: null }

const sevDot: Record<AlertRule['severity'], string> = { info: 'bg-info', warning: 'bg-warning', critical: 'bg-danger' }
const sevBadge: Record<AlertRule['severity'], string> = {
  critical: 'bg-[var(--negative-background)] text-danger', warning: 'bg-[var(--warning-background)] text-warning', info: 'bg-[var(--info-background)] text-info',
}

/** The one number a rule's threshold box shows: the stored value, whichever key the type reads. */
function thresholdText(threshold: Record<string, number> | null): string {
  const v = threshold ? Object.values(threshold)[0] : undefined
  return v === undefined ? '' : String(v)
}

/** «عند 20%» / «بعد 3 أيام» — the threshold in words, by the key the type stores it under. */
function whenWords(threshold: Record<string, number> | null, ar: boolean, fallback: string): string {
  if (!threshold) return fallback
  const [key, v] = Object.entries(threshold)[0] ?? []
  if (key === undefined || v === undefined) return fallback
  switch (key) {
    case 'pct': return ar ? `عند ${v}%` : `At ${v}%`
    case 'ratio': return ar ? `عند ${Math.round(Number(v) * 100)}%` : `At ${Math.round(Number(v) * 100)}%`
    case 'days': return ar ? `بعد ${v} ${Number(v) === 1 ? 'يوم' : 'أيام'}` : `After ${v} day${Number(v) === 1 ? '' : 's'}`
    case 'hours': return ar ? `بعد ${v} ساعة` : `After ${v} h`
    case 'minutes': return ar ? `بعد ${v} دقيقة` : `After ${v} min`
    default: return `${v}`
  }
}

function parseThreshold(raw: string, type: AlertType): Record<string, number> | undefined {
  const n = Number(raw)
  if (!raw.trim() || Number.isNaN(n)) return undefined
  if (type === 'token_expiry' || type === 'no_results') return { days: n }
  if (type === 'roas_drop' || type === 'cpa_increase' || type === 'cpl_increase') return { pct: n }
  /* LEAD-SLA-NOTIFICATION-001 — the follow-up SLAs are counted in MINUTES. */
  if (type === 'lead_unassigned' || type === 'lead_no_contact') return { minutes: n }
  // EMAIL-ALERT-MEASUREMENT-OUTAGE-001 — the box is hours: how long without a successful GA4 sync.
  if (type === 'measurement_outage') return { hours: n }
  // TRACKING-HEALTH-001 — the page's own findings carry their own severity and numbers; there is nothing for a person to set.
  if (type === 'lead_follow_up_overdue' || type === 'tracking_health' || type === 'launch_advance') return undefined
  return { ratio: n }
}

/**
 * One channel key, named by the taxonomy the picker is fed from. Falls back to the key rather than to nothing: an option the
 * engine has not been given yet is a gap somebody should see on the row.
 */
function channelLabel(key: string, options: Option[], locale: 'ar' | 'en'): string {
  const option = options.find((o) => o.value === key)
  if (option === undefined) return key
  return (locale === 'ar' ? option.label_ar : option.label_en) ?? key
}

export function AlertRules({ c, locale }: { c: Copy; locale: 'ar' | 'en' }) {
  const ar = locale === 'ar'
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['alert-rules'], queryFn: listAlertRules })
  const channelTax = useTaxonomyOptions('alert.channel')
  const projectsQ = useQuery({ queryKey: ['projects', 'list'], queryFn: () => listProjects(false), retry: false })
  const [editing, setEditing] = useState<AlertRule | 'new' | null>(null)
  const [presets, setPresets] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['alert-rules'] })

  const createM = useMutation({ mutationFn: (rule: NewAlertRule) => createAlertRule(rule), onSuccess: () => { void refresh() } })
  // Pause / resume is its own mutation, so a refused toggle on one row never lands in the edit form's errors.
  const toggleM = useMutation({ mutationFn: ({ id, active }: { id: string; active: boolean }) => updateAlertRule(id, { active }), onSuccess: () => { void refresh() } })
  const deleteM = useMutation({ mutationFn: (id: string) => deleteAlertRule(id), onSuccess: () => { void refresh() } })

  const rules = q.data?.rules ?? []
  /* The server bounds this list (newest first). A truncated list presented as the whole set sends somebody looking for a rule
     that exists and concluding it was deleted. */
  const total = q.data?.total ?? rules.length
  const capped = total > rules.length
  const projects = projectsQ.data ?? []
  const projectName = (id: string | null) => (id ? projects.find((p) => p.id === id)?.name ?? '' : c.account_wide)
  const busyRow = (id: string) => (toggleM.isPending && toggleM.variables?.id === id) || (deleteM.isPending && deleteM.variables === id)
  const recipientsLine = (r: AlertRule): string => {
    const x = r.recipients
    if (!x || (!x.project_manager && x.user_ids.length === 0)) return c.rcpt_default
    return [x.project_manager ? c.rcpt_manager : null, x.user_ids.length > 0 ? `${c.rcpt_people} (${x.user_ids.length})` : null].filter(Boolean).join(' + ')
  }
  const remove = async (r: AlertRule) => {
    if (await confirmDialog({ title: c.remove_title, body: `«${r.name}» — ${c.remove_body}`, confirmLabel: c.remove, danger: true })) deleteM.mutate(r.id)
  }
  const th = 'px-3 py-2 text-start font-semibold'

  return (
    <section data-testid="alert-rules" className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-3 sm:p-4">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="me-auto flex items-center gap-2 text-base font-bold text-text-primary">
          <ListChecks size={17} aria-hidden /> {c.rules_title}
          <span className="tnum rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-bold text-text-secondary">{total}</span>
        </h2>
        <button type="button" data-testid="alert-rules-presets" onClick={() => setPresets(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary">
          <Sparkles size={14} aria-hidden /> {c.ready_rules}
        </button>
        <button type="button" data-testid="alert-rule-new" onClick={() => setEditing('new')}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-sm font-bold text-white hover:bg-brand-700">
          <Plus size={15} aria-hidden /> {c.new_rule}
        </button>
      </header>

      {capped && (
        <span data-testid="alert-rules-capped" title={ar ? `تُعرض أحدث ${rules.length} قاعدة من ${total}.` : `Showing the most recent ${rules.length} of ${total} rules.`}
          className="tnum self-start rounded-full bg-surface-secondary px-2.5 py-0.5 text-xs font-semibold text-text-secondary">
          {ar ? `${rules.length} من ${total}` : `${rules.length} of ${total}`}
        </span>
      )}

      {q.isSuccess && rules.length === 0 ? (
        /*
         * AUTOMATION-FIRST-OPERATIONS-001 — an empty RULE list means the monitoring is off, unlike an empty EVENT ledger, which is
         * good news. The suggestion is the one type that can be offered as a finished rule (it needs no threshold), and it creates
         * on a click, never on load.
         */
        <div data-testid="alert-rules-empty" className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border p-6 text-center">
          <p className="text-sm text-text-secondary">{c.no_rules}</p>
          <p className="max-w-prose text-xs text-text-muted">{c.suggest_anomaly_why}</p>
          <button type="button" data-testid="alert-rules-suggest-anomaly" disabled={createM.isPending}
            onClick={() => createM.mutate({ type: 'metric_anomaly', name: c.suggest_anomaly_name, severity: 'warning', cooldown_minutes: 1440, channels: ['in_app'], create_task: false, active: true })}
            className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {c.suggest_anomaly}
          </button>
        </div>
      ) : rules.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-border">
          <table className="stack-rows w-full table-fixed text-sm" data-testid="alert-rules-list">
            <colgroup>
              <col className="w-[72px]" /><col /><col className="w-[14%]" /><col className="w-[13%]" /><col className="w-[22%]" /><col className="w-[84px]" />
            </colgroup>
            <thead className="bg-surface-secondary text-xs text-text-secondary">
              <tr>
                <th className={th}>{c.col_on}</th><th className={th}>{c.col_rule}</th><th className={th}>{c.col_when}</th>
                <th className={th}>{c.col_every}</th><th className={th}>{c.col_to}</th><th className={th}><span className="sr-only">{c.edit}</span></th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id} data-testid={`alert-rule-${r.id}`} className={`border-t border-border align-top first:border-t-0 ${r.active ? '' : 'opacity-70'}`}>
                  <td data-label={c.col_on} className="px-3 py-2.5">
                    <span className="flex items-center gap-1.5">
                      <button type="button" role="switch" aria-checked={r.active} aria-label={r.active ? c.pause : c.resume} title={r.active ? c.pause : c.resume}
                        data-testid={`alert-rule-toggle-${r.id}`} disabled={busyRow(r.id)} onClick={() => toggleM.mutate({ id: r.id, active: !r.active })}
                        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50 ${r.active ? 'bg-success' : 'bg-border'}`}>
                        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${r.active ? 'start-[18px]' : 'start-0.5'}`} />
                      </button>
                      <span className="text-[11px] font-semibold text-text-muted md:sr-only">{r.active ? c.running : c.paused}</span>
                    </span>
                  </td>
                  <td data-label={c.col_rule} className="min-w-0 px-3 py-2.5">
                    <p className="flex min-w-0 items-center gap-1.5">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${sevDot[r.severity]}`} aria-hidden />
                      <span className="truncate font-semibold text-text-primary" title={r.name}>{r.name}</span>
                    </p>
                    <p className="mt-1 flex flex-wrap gap-1">
                      <span className="rounded-full bg-surface-secondary px-1.5 py-0.5 text-[11px] font-semibold text-text-secondary">{typeLabel(r.type, locale)}</span>
                      <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${sevBadge[r.severity]}`}>{sevLabel(r.severity, c)}</span>
                      <span className="truncate rounded-full bg-surface-secondary px-1.5 py-0.5 text-[11px] text-text-muted" title={projectName(r.project_id)}>{projectName(r.project_id)}</span>
                    </p>
                  </td>
                  <td data-label={c.col_when} className="px-3 py-2.5 text-xs text-text-secondary">
                    <span className="tnum">{whenWords(r.threshold, ar, c.when_default)}</span>
                  </td>
                  <td data-label={c.col_every} className="px-3 py-2.5 text-xs text-text-secondary">
                    <span className="tnum" title={`${c.cooldown}: ${r.cooldown_minutes}`}>{c.every(r.cooldown_minutes)}</span>
                  </td>
                  <td data-label={c.col_to} className="min-w-0 px-3 py-2.5 text-xs text-text-secondary">
                    {/* The channels in the reader's language, from the engine that feeds the picker — never the raw option keys. */}
                    <p className="flex flex-wrap gap-1">
                      {(r.channels ?? []).map((k) => <span key={k} className="rounded-full bg-brand-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-brand-700">{channelLabel(k, channelTax.options, locale)}</span>)}
                      {r.create_task && <span className="rounded-full bg-surface-secondary px-1.5 py-0.5 text-[11px] font-semibold text-text-secondary">{c.create_task_toggle}</span>}
                    </p>
                    <p className="mt-1 truncate text-text-muted" title={recipientsLine(r)}>{recipientsLine(r)}</p>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="flex items-center gap-1">
                      <button type="button" data-testid={`alert-rule-edit-${r.id}`} aria-label={`${c.edit} ${r.name}`} title={c.edit} disabled={busyRow(r.id)} onClick={() => setEditing(r)}
                        className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-hover disabled:opacity-50"><Pencil size={15} /></button>
                      <button type="button" data-testid={`alert-rule-delete-${r.id}`} aria-label={`${c.remove} ${r.name}`} title={c.remove} disabled={busyRow(r.id)} onClick={() => void remove(r)}
                        className="rounded-lg p-1.5 text-danger hover:bg-surface-hover disabled:opacity-50"><Trash2 size={15} /></button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing !== null && (
        <RuleForm c={c} rule={editing === 'new' ? null : editing} projects={projects} onSaved={() => { void refresh(); setEditing(null) }} onClose={() => setEditing(null)} />
      )}
      <Modal open={presets} onClose={() => setPresets(false)} title={c.ready_rules} size="lg">
        <RulePresets rules={rules} busy={createM.isPending} ar={ar} onAdd={(rule) => createM.mutate(rule)} bare />
      </Modal>
    </section>
  )
}

/** The rule's form, in a pop-up: the same fields and the same save paths as before, one rule at a time. */
function RuleForm({ c, rule, projects, onSaved, onClose }: {
  c: Copy; rule: AlertRule | null; projects: { id: string; name: string }[]; onSaved: () => void; onClose: () => void
}) {
  const [form, setForm] = useState<NewAlertRule>(() => rule === null ? EMPTY_RULE : {
    type: rule.type as AlertType, name: rule.name, severity: rule.severity, cooldown_minutes: rule.cooldown_minutes,
    // A rule stored without channels uses the default (in-app + email); an edit must not turn that into «none».
    channels: rule.channels ?? ['in_app', 'email'], create_task: rule.create_task, active: rule.active, project_id: rule.project_id, recipients: rule.recipients ?? null,
  })
  const [thresholdRaw, setThresholdRaw] = useState(() => (rule ? thresholdText(rule.threshold) : ''))
  // Type / severity / channels are fed by the taxonomy engine (alert.type / alert.severity / alert.channel).
  const typeTax = useTaxonomyOptions('alert.type')
  const severityTax = useTaxonomyOptions('alert.severity')
  const channelTax = useTaxonomyOptions('alert.channel')
  const recipientsQ = useQuery({ queryKey: ['alert-rule-recipients', form.project_id ?? null], queryFn: () => listRuleRecipients(form.project_id ?? null), retry: false })
  const createM = useMutation({ mutationFn: (r: NewAlertRule) => createAlertRule(r), onSuccess: onSaved })
  const updateM = useMutation({ mutationFn: ({ id, patch }: { id: string; patch: AlertRulePatch }) => updateAlertRule(id, patch), onSuccess: onSaved })

  const formError = rule ? updateM.error : createM.error
  const summaryErrors: FieldError[] = formError
    ? (() => { const api = toApiError(formError); return api.errors ? Object.entries(api.errors).flatMap(([f, m]) => (m?.length ? [{ field: f === 'name' ? 'rule-name' : f, message: m[0] }] : [])) : [] })()
    : []
  const saving = createM.isPending || updateM.isPending
  const people = recipientsQ.data ?? []
  const peopleOptions: Option[] = people.map((p) => ({ value: String(p.id), label: `${p.name} · ${p.email}`, label_ar: `${p.name} · ${p.email}`, label_en: `${p.name} · ${p.email}` }))
  const rcpt = form.recipients ?? { project_manager: false, user_ids: [] }
  const setRcpt = (next: { project_manager: boolean; user_ids: number[] }) =>
    setForm((f) => ({ ...f, recipients: !next.project_manager && next.user_ids.length === 0 ? null : next }))

  const submit = () => {
    if (rule) {
      /* Only what changed is sent: a person who had since lost the project turned «rename» into a refusal about somebody nobody edited. */
      const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
      const threshold = parseThreshold(thresholdRaw, form.type) ?? null
      const patch: AlertRulePatch = {}
      if (form.name !== rule.name) patch.name = form.name
      if (form.severity !== rule.severity) patch.severity = form.severity
      if (form.cooldown_minutes !== rule.cooldown_minutes) patch.cooldown_minutes = form.cooldown_minutes
      if (!same(form.channels, rule.channels ?? ['in_app', 'email'])) patch.channels = form.channels
      if (form.create_task !== rule.create_task) patch.create_task = form.create_task
      if ((form.project_id ?? null) !== rule.project_id) patch.project_id = form.project_id ?? null
      if (!same(form.recipients, rule.recipients)) patch.recipients = form.recipients ?? null
      if (!same(threshold, rule.threshold)) patch.threshold = threshold
      if (Object.keys(patch).length === 0) { onClose(); return }
      updateM.mutate({ id: rule.id, patch })
    } else {
      createM.mutate({ ...form, threshold: parseThreshold(thresholdRaw, form.type) })
    }
  }
  const input = 'rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-text-primary'
  const label = 'flex flex-col gap-1 text-xs font-semibold text-text-secondary'

  return (
    <Modal open onClose={onClose} title={rule ? c.edit_rule : c.new_rule} size="md">
      <form data-testid="alert-rule-form" onSubmit={(ev) => { ev.preventDefault(); submit() }} className="flex min-w-0 flex-col gap-2.5">
        <h3 className="sr-only">{rule ? c.edit_rule : c.new_rule}</h3>
        {summaryErrors.length > 0 && <ErrorSummary errors={summaryErrors} title={c.err_title} />}
        <label className={label} htmlFor="rule-name">
          {c.rule_name}
          <input id="rule-name" data-autofocus required minLength={2} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className={input} />
        </label>
        <SelectField label={c.rule_type} value={form.type} onChange={(v) => v && setForm((f) => ({ ...f, type: v as AlertType }))}
          options={typeTax.options} loading={typeTax.isPending} optionsError={typeTax.error} onRetry={() => typeTax.refetch()}
          clearable={false} disabled={rule !== null} hint={rule ? c.type_locked : undefined} />
        <div className="grid grid-cols-2 gap-2">
          <label className={label}>
            {c.threshold}
            <input value={thresholdRaw} onChange={(e) => setThresholdRaw(e.target.value)} placeholder="0.9" inputMode="decimal" dir="ltr" className={input} />
          </label>
          <label className={label}>
            {c.cooldown}
            <input type="number" min={5} value={form.cooldown_minutes} dir="ltr" onChange={(e) => setForm((f) => ({ ...f, cooldown_minutes: Number(e.target.value) }))} className={input} />
          </label>
        </div>
        <span className="-mt-1 text-xs font-normal text-text-muted">{c.threshold_hint}</span>
        <SelectField label={c.severity} value={form.severity ?? 'warning'} onChange={(v) => v && setForm((f) => ({ ...f, severity: v as 'info' | 'warning' | 'critical' }))}
          options={severityTax.options} loading={severityTax.isPending} optionsError={severityTax.error} onRetry={() => severityTax.refetch()} clearable={false} />
        <MultiSelectField label={c.channels} value={form.channels ?? []} onChange={(v) => setForm((f) => ({ ...f, channels: v }))}
          options={channelTax.options} loading={channelTax.isPending} optionsError={channelTax.error} onRetry={() => channelTax.refetch()} />
        <label className={label}>
          {c.rule_project}
          <ChoiceSelect data-testid="alert-rule-project" value={form.project_id ?? ''}
            onChange={(e) => {
              const project_id = e.target.value || null
              // The people list is per project; a choice made for another project is not carried over.
              setForm((f) => ({ ...f, project_id, recipients: null }))
            }}
            className={input}>
            <option value="">{c.account_wide}</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </ChoiceSelect>
        </label>
        <fieldset className="flex flex-col gap-1.5 rounded-xl border border-border p-2.5" data-testid="alert-rule-recipients">
          <legend className="px-1 text-xs font-semibold text-text-secondary">{c.recipients}</legend>
          <label className="flex items-center gap-2 text-xs text-text-secondary">
            <input type="checkbox" data-testid="alert-rule-rcpt-manager" disabled={!form.project_id} checked={rcpt.project_manager}
              onChange={(e) => setRcpt({ ...rcpt, project_manager: e.target.checked })} />
            {c.rcpt_manager}{!form.project_id && <span className="text-xs text-text-muted">({c.rcpt_manager_hint})</span>}
          </label>
          <MultiSelectField label={c.rcpt_people} value={rcpt.user_ids.map(String)} onChange={(v) => setRcpt({ ...rcpt, user_ids: v.map(Number) })}
            options={peopleOptions} loading={recipientsQ.isPending} optionsError={recipientsQ.error} onRetry={() => recipientsQ.refetch()} maxSelections={20} bulkActions={false} />
          {form.recipients === null || form.recipients === undefined ? <span className="text-xs text-text-muted">{c.rcpt_default}</span> : null}
        </fieldset>
        <label className="flex items-center gap-2 text-xs font-semibold text-text-secondary">
          <input type="checkbox" checked={form.create_task} onChange={(e) => setForm((f) => ({ ...f, create_task: e.target.checked }))} />
          {c.create_task_toggle}
        </label>
        <div className="flex gap-2">
          <button type="submit" disabled={saving} data-testid="alert-rule-save" className="flex-1 rounded-lg bg-brand-600 px-3 py-2 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50">{c.save}</button>
          <button type="button" onClick={onClose} disabled={saving} data-testid="alert-rule-cancel" className="rounded-lg border border-border px-3 py-2 text-sm font-semibold text-text-secondary hover:bg-surface-hover disabled:opacity-50">{c.cancel}</button>
        </div>
      </form>
    </Modal>
  )
}
