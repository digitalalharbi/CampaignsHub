import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, BellRing, Mail, Moon } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { getData, putData } from '@/lib/api/client'
import { listDeliveries, type NotificationDeliveryRow } from '@/features/notifications/api'
import { fmt, type Copy } from './alertWords'

/**
 * ALERTS-ONE-PAGE-001 (Owner, 2026-12-21) — the alerts' own settings in a pop-up, opened from the page's title row, not a view of
 * the page: the channels an alert reaches and the quiet hours. The delivery log is its own pop-up beside it. Both are the same
 * endpoints the two former views read; nothing about what is saved changed.
 */
interface NotifPrefs {
  channels: { in_app: boolean; email: boolean }
  quiet_hours: { enabled: boolean; start: string; end: string }
  categories: Record<string, { in_app: boolean; email: boolean }>
  available_categories?: string[]
}

export function AlertSettingsModal({ c, onClose }: { c: Copy; onClose: () => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['settings', 'notifications'], queryFn: () => getData<NotifPrefs>('/settings/notifications') })
  const saveM = useMutation({
    mutationFn: (p: NotifPrefs) => putData('/settings/notifications', p),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['settings', 'notifications'] }),
  })
  const p = q.data
  const set = (patch: Partial<NotifPrefs>) => p && saveM.mutate({ ...p, ...patch })
  const chip = (on: boolean) => `flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors ${on ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border text-text-secondary hover:bg-surface-hover'}`

  return (
    <Modal open onClose={onClose} title={c.prefs_title} size="sm"
      footer={<div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-success" aria-live="polite">{saveM.isSuccess ? c.saved : ''}</span>
        <button type="button" onClick={onClose} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700">{c.done}</button>
      </div>}>
      {!p ? <p className="p-6 text-center text-sm text-text-secondary">…</p> : (
        <div data-testid="alert-settings" className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <label className={chip(p.channels.in_app)}>
              <span className="flex items-center gap-2"><BellRing size={15} aria-hidden /> {c.ch_in_app}</span>
              <input type="checkbox" role="switch" className="h-4 w-4 accent-brand-600" checked={p.channels.in_app} onChange={(e) => set({ channels: { ...p.channels, in_app: e.target.checked } })} />
            </label>
            <label className={chip(p.channels.email)}>
              <span className="flex items-center gap-2"><Mail size={15} aria-hidden /> {c.ch_email}</span>
              <input type="checkbox" role="switch" className="h-4 w-4 accent-brand-600" checked={p.channels.email} onChange={(e) => set({ channels: { ...p.channels, email: e.target.checked } })} />
            </label>
          </div>
          <div className="flex flex-col gap-2 border-t border-border pt-4">
            <label className={chip(p.quiet_hours.enabled)}>
              <span className="flex items-center gap-2"><Moon size={15} aria-hidden /> {c.quiet_enabled}</span>
              <input type="checkbox" role="switch" className="h-4 w-4 accent-brand-600" checked={p.quiet_hours.enabled} onChange={(e) => set({ quiet_hours: { ...p.quiet_hours, enabled: e.target.checked } })} />
            </label>
            <div className={`grid grid-cols-2 gap-2 ${p.quiet_hours.enabled ? '' : 'opacity-60'}`}>
              <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">{c.from}
                <input type="time" lang="en-CA" dir="ltr" value={p.quiet_hours.start} onChange={(e) => set({ quiet_hours: { ...p.quiet_hours, start: e.target.value } })}
                  className="rounded-lg border border-border bg-background px-2 py-1.5 text-sm text-text-primary" />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">{c.to}
                <input type="time" lang="en-CA" dir="ltr" value={p.quiet_hours.end} onChange={(e) => set({ quiet_hours: { ...p.quiet_hours, end: e.target.value } })}
                  className="rounded-lg border border-border bg-background px-2 py-1.5 text-sm text-text-primary" />
              </label>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}

export function AlertDeliveriesModal({ c, onClose }: { c: Copy; onClose: () => void }) {
  const q = useQuery({ queryKey: ['notification-deliveries'], queryFn: listDeliveries, refetchInterval: 30_000 })
  const rows = q.data ?? []

  return (
    <Modal open onClose={onClose} title={c.deliveries} size="lg">
      <div data-testid="alert-deliveries" className="flex flex-col gap-3">
        <p className="flex items-center gap-2 rounded-lg bg-surface-hover px-3 py-2 text-xs text-text-secondary">
          <AlertTriangle size={14} className="shrink-0 text-warning" aria-hidden /> {c.delivery_note}
        </p>
        <div className="max-h-[60vh] overflow-auto rounded-xl border border-border">
          <table className="stack-rows w-full text-sm">
            <thead className="bg-surface-hover text-xs text-text-secondary">
              <tr>
                <th className="p-2.5 text-start font-semibold">{c.dl_type}</th>
                <th className="p-2.5 text-start font-semibold">{c.dl_channel}</th>
                <th className="p-2.5 text-start font-semibold">{c.dl_status}</th>
                <th className="p-2.5 text-start font-semibold">{c.dl_when}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r: NotificationDeliveryRow) => (
                <tr key={r.id} className="border-t border-border">
                  <td data-label={c.dl_type} className="p-2.5 text-text-primary">{r.title || r.type}</td>
                  <td data-label={c.dl_channel} className="p-2.5 text-text-secondary">{r.channel === 'email' ? c.ch_email : r.channel === 'whatsapp' ? c.ch_whatsapp : c.ch_in_app}</td>
                  <td data-label={c.dl_status} className="p-2.5"><DeliveryStatus status={r.status} c={c} /></td>
                  <td data-label={c.dl_when} className="p-2.5 text-xs text-text-muted"><span className="tnum">{fmt(r.created_at)}</span></td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={4} className="p-8 text-center text-text-secondary">{c.none}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  )
}

function DeliveryStatus({ status, c }: { status: string; c: Copy }) {
  const map: Record<string, { label: string; cls: string }> = {
    sent: { label: c.st_sent, cls: 'bg-success/15 text-success' },
    awaiting_credentials: { label: c.st_awaiting, cls: 'bg-warning/15 text-warning' },
    suppressed: { label: c.st_suppressed, cls: 'bg-surface-hover text-text-secondary' },
    suppressed_by_quiet_hours: { label: c.st_quiet, cls: 'bg-surface-hover text-text-secondary' },
    suppressed_by_preference: { label: c.st_pref, cls: 'bg-surface-hover text-text-secondary' },
    failed: { label: c.st_failed, cls: 'bg-danger/15 text-danger' },
    queued: { label: c.st_queued, cls: 'bg-surface-hover text-text-secondary' },
    pending: { label: c.st_queued, cls: 'bg-surface-hover text-text-secondary' },
    claimed: { label: c.st_sending, cls: 'bg-surface-hover text-text-secondary' },
    retrying: { label: c.st_retrying, cls: 'bg-warning/15 text-warning' },
    deferred: { label: c.st_deferred, cls: 'bg-surface-hover text-text-secondary' },
    skipped: { label: c.st_skipped, cls: 'bg-surface-hover text-text-secondary' },
    held_for_review: { label: c.st_held, cls: 'bg-warning/15 text-warning' },
    held_for_privacy: { label: c.st_held, cls: 'bg-warning/15 text-warning' },
    blocked_by_plan: { label: c.st_plan, cls: 'bg-surface-hover text-text-secondary' },
    refused_out_of_reach: { label: c.st_reach, cls: 'bg-surface-hover text-text-secondary' },
    cancelled: { label: c.st_cancelled, cls: 'bg-surface-hover text-text-secondary' },
  }
  // A status code never reaches the screen (ALERTS-ONE-PAGE-001): one the map does not know reads «غير معروفة».
  const s = map[status] ?? { label: c.st_other, cls: 'bg-surface-hover text-text-secondary' }
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.cls}`}>{s.label}</span>
}
