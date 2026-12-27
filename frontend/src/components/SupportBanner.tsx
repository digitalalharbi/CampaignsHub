import { useState } from 'react'
import { LifeBuoy } from 'lucide-react'
import { endSupportSession } from '@/features/admin/api'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'

/**
 * SUPERADMIN-SUPPORT-ACCESS-001 — shown across every portal while a platform admin is inside a workspace for support.
 *
 * Says whose workspace it is, that it is read-only and when it ends, and offers the way back. Leaving reloads into the console so
 * nothing of the visited workspace stays in the client's caches. A full visit (PLATFORM-OWNER-ACCESS-001) says «صلاحيات كاملة» and
 * offers «تبديل المساحة», which reloads into the chooser.
 */
export function SupportBanner() {
  const support = useAuth((s) => s.user?.support)
  const ar = useUi((s) => s.locale) === 'ar'
  const [leaving, setLeaving] = useState(false)
  if (!support) return null

  const until = new Date(support.expires_at).toLocaleTimeString(ar ? 'ar-SA-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit' })
  // PLATFORM-OWNER-ACCESS-001 — the owner working inside the workspace, not a read-only support look.
  const full = support.mode === 'full'

  const leave = async () => {
    setLeaving(true)
    try {
      const r = await endSupportSession()
      window.location.assign(r.return_path)
    } catch {
      window.location.assign('/admin/workspaces')
    }
  }

  return (
    <div
      role="status"
      data-testid="support-banner"
      className="flex flex-wrap items-center justify-center gap-2 border-b border-info/40 bg-info/10 px-4 py-1.5 text-xs font-semibold text-text-primary"
    >
      <LifeBuoy size={14} aria-hidden className="shrink-0 text-info" />
      <span>
        {full
          ? (ar ? `مالك المنصة — ${support.tenant_name ?? ''}` : `Platform owner — ${support.tenant_name ?? ''}`)
          : (ar ? `وضع الدعم — ${support.tenant_name ?? ''}` : `Support mode — ${support.tenant_name ?? ''}`)}
      </span>
      <span className="font-normal text-text-secondary">
        {full
          ? (ar ? `· صلاحيات كاملة · ينتهي ${until}` : `· full access · ends ${until}`)
          : (ar ? `· قراءة فقط · ينتهي ${until}` : `· read-only · ends ${until}`)}
      </span>
      {full && (
        <a
          href="/admin/workspaces"
          data-testid="support-switch"
          className="rounded-lg border border-border bg-surface px-2.5 py-0.5 font-semibold text-text-primary hover:bg-surface-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
        >
          {ar ? 'تبديل المساحة' : 'Switch workspace'}
        </a>
      )}
      <button
        type="button"
        data-testid="support-exit"
        disabled={leaving}
        onClick={() => void leave()}
        className="rounded-lg border border-border bg-surface px-2.5 py-0.5 font-semibold text-text-primary hover:bg-surface-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
      >
        {ar ? 'العودة للأدمن' : 'Back to admin'}
      </button>
    </div>
  )
}
