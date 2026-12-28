import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Minus } from 'lucide-react'
import { fetchTenantSections, setTenantSections } from './api'
import { toApiError } from '@/lib/api/client'
import { ReasonedSave } from './ReasonedSave'
import { InfoTip } from '@/components/fit/InfoTip'

const SECTION_REASONS = [
  { ar: 'لديهم إدارة مالية خاصة', en: 'They have their own finance department' },
  { ar: 'لا يحتاجون هذا القسم', en: 'They do not need this section' },
  { ar: 'طلب من العميل', en: 'Requested by the customer' },
  { ar: 'تصحيح إعداد', en: 'Correcting a setting' },
]

/**
 * WORKSPACE-SECTIONS-OFF-001 — Owner 2026-12-28: «سمارت كود هي وكالة لا تحتاج الفواتير! لان لديها ادارة مالية … فقط الميزانيات
 * للادخال من الادارة المالية والاعتماد».
 *
 * One workspace's sections, open or closed for everyone in it. A closed section leaves every member's rail (the owner's too) and
 * the server refuses its routes; the budgets stay whatever is closed. Nothing is written until «حفظ» with a reason.
 */
export function TenantSectionsPanel({ tenantId, ar }: { tenantId: string; ar: boolean }) {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ['admin', 'tenant-sections', tenantId], queryFn: () => fetchTenantSections(tenantId) })
  const saved = useMemo(() => (list.data?.sections ?? []).filter((s) => !s.open).map((s) => s.key).sort(), [list.data])
  const [off, setOff] = useState<string[]>(saved)
  const [reason, setReason] = useState('')
  useEffect(() => { setOff(saved) }, [saved])

  const save = useMutation({
    mutationFn: () => setTenantSections(tenantId, off, reason.trim()),
    onSuccess: (next) => {
      qc.setQueryData(['admin', 'tenant-sections', tenantId], next)
      setReason('')
    },
  })

  const changed = [...off].sort().join() !== saved.join()
  const toggle = (key: string) => setOff((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]))

  return (
    <section data-testid="tenant-sections" className="mt-5">
      <h3 className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
        {ar ? 'الأقسام' : 'Sections'}
        <InfoTip testid="tenant-sections-tip" text={ar ? 'القسم المغلق يختفي من قائمة كل عضو في المساحة، والمالك معهم، ويرفضه الخادم.' : 'A closed section leaves every member’s menu, the owner’s too, and the server refuses it.'} />
      </h3>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {(list.data?.sections ?? []).map((s) => {
          const open = !off.includes(s.key)
          const moved = open !== s.open
          return (
            <li key={s.key}>
              <button type="button" role="switch" aria-checked={open} data-testid={`tenant-section-${s.key}`} data-open={open}
                disabled={save.isPending} onClick={() => toggle(s.key)}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors disabled:opacity-40 ${open
                  ? 'border-[var(--positive-foreground)] bg-[var(--positive-background)] text-[var(--positive-foreground)]'
                  : 'border-danger bg-danger/10 text-danger line-through'} ${moved ? 'ring-2 ring-brand-gold/60' : ''}`}>
                {open ? <Check size={12} aria-hidden /> : <Minus size={12} aria-hidden />}
                {ar ? s.ar : s.en}
              </button>
            </li>
          )
        })}
      </ul>
      <div className="mt-2">
        <ReasonedSave ar={ar} reason={reason} onReason={setReason} onSave={() => save.mutate()} pending={save.isPending}
          error={save.isError ? toApiError(save.error).message : null} reasonTestid="sections-reason" saveTestid="sections-save"
          changed={changed} ready={SECTION_REASONS} showReason="when-changed" />
      </div>
    </section>
  )
}
