import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { saveAdRights, type Collaboration } from './api'
import { Button } from '@/components/ui/Button'
import { DateField } from '@/components/ui/DateField'
import { ProviderMark } from '@/components/ProviderMark'
import { toApiError } from '@/lib/api/client'
import { formatPeriodRange } from '@/lib/period/formatPeriodLabel'
import { PLATFORM_ORDER, platformLabel } from '@/lib/platforms'

const CHANNELS = PLATFORM_ORDER.filter((p) => p !== 'openai_ads')
const STATE = {
  none: { ar: 'بدون حقوق ترويج', en: 'No ad rights', tone: 'bg-surface-secondary text-text-muted' },
  upcoming: { ar: 'تبدأ لاحقًا', en: 'Upcoming', tone: 'bg-info/15 text-info' },
  active: { ar: 'سارية', en: 'Active', tone: 'bg-success/15 text-success' },
  expired: { ar: 'انتهت', en: 'Expired', tone: 'bg-warning/15 text-warning' },
}

/** PARTNERSHIP-RIGHTS-001 — whether this content may be run as an advertisement, where, and until when. */
export function AdRights({ c, ar, canManage }: { c: Collaboration; ar: boolean; canManage: boolean }) {
  const rights = c.ad_rights
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(rights?.from ?? '')
  const [until, setUntil] = useState(rights?.until ?? '')
  const [channels, setChannels] = useState<string[]>(rights?.channels ?? [])
  const [code, setCode] = useState('')
  const save = useMutation({
    mutationFn: () => saveAdRights(c.id, { from: from || null, until: until || null, channels, ...(code === '' ? {} : { partnership_code: code }) }),
    onSuccess: () => {
      setOpen(false)
      setCode('')
      void queryClient.invalidateQueries({ queryKey: ['influencers', 'collaborations'] })
    },
  })

  if (!rights) return null

  return (
    <div className="mt-3 border-t border-border pt-3 text-xs" data-testid={`ad-rights-${c.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-text-primary">{ar ? 'حقوق الترويج' : 'Ad rights'}</span>
        <span className={`rounded-full px-2 py-0.5 font-semibold ${STATE[rights.state].tone}`}>{ar ? STATE[rights.state].ar : STATE[rights.state].en}</span>
        {rights.from && rights.until && <span className="tnum text-text-muted">{formatPeriodRange(rights.from, rights.until, ar ? 'ar' : 'en')}</span>}
        {rights.channels.map((ch) => <ProviderMark key={ch} provider={ch} size={18} />)}
        {rights.has_code && <span className="rounded-full bg-surface-secondary px-2 py-0.5 font-semibold text-text-secondary">{ar ? 'كود الشراكة محفوظ' : 'Code saved'}</span>}
        {canManage && (
          <Button size="sm" variant="ghost" className="ms-auto" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid={`ad-rights-edit-${c.id}`}>
            {ar ? 'تعديل' : 'Edit'}
          </Button>
        )}
      </div>

      {open && (
        <form className="mt-2 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
          <div className="flex flex-wrap gap-2">
            <label className="flex flex-col gap-1 text-text-muted">{ar ? 'من' : 'From'}<DateField id={`rights-from-${c.id}`} value={from} onChange={setFrom} /></label>
            <label className="flex flex-col gap-1 text-text-muted">{ar ? 'إلى' : 'Until'}<DateField id={`rights-until-${c.id}`} value={until} onChange={setUntil} /></label>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={ar ? 'المنصات' : 'Platforms'}>
            {CHANNELS.map((ch) => {
              const on = channels.includes(ch)

              return (
                <button key={ch} type="button" aria-pressed={on} onClick={() => setChannels(on ? channels.filter((x) => x !== ch) : [...channels, ch])}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold ${on ? 'border-brand-600 text-text-primary' : 'border-border text-text-muted'}`}>
                  <ProviderMark provider={ch} size={16} bare />{platformLabel(ch, ar)}
                </button>
              )
            })}
          </div>
          <input type="text" value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" autoComplete="off"
            aria-label={ar ? 'كود الشراكة' : 'Partnership code'} placeholder={ar ? 'كود الشراكة (اختياري)' : 'Partnership code (optional)'}
            className="rounded-lg border border-border bg-surface px-3 py-1.5 text-text-primary" />
          {save.isError && <p role="alert" className="text-danger">{toApiError(save.error).message}</p>}
          <div><Button size="sm" type="submit" disabled={save.isPending} data-testid={`ad-rights-save-${c.id}`}>{ar ? 'حفظ' : 'Save'}</Button></div>
        </form>
      )}
    </div>
  )
}
