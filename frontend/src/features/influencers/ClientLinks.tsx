import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Eye, MessageCircle, Send, Share2, Sparkles, X } from 'lucide-react'
import { closeNominationLink, createNominationLink, fetchNominationLinks, type NominationLink } from './api'
import { Button } from '@/components/ui/Button'
import { qrModules } from '@/features/shortLinks/ShortLinkQr'
import { toApiError } from '@/lib/api/client'
import { useUi } from '@/stores/ui'

const shown = (url: string): string => url.replace(/^https?:\/\//, '')

/** The bar that follows a selection: name it, decide whether fees show, and get one short link. */
export function SendToClient({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const [title, setTitle] = useState(ar ? 'مرشّحونا لكم' : 'Our picks for you')
  const [fees, setFees] = useState(false)
  const qc = useQueryClient()
  const create = useMutation({
    mutationFn: () => createNominationLink({ title: title.trim(), nomination_ids: ids, show_fees: fees }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['influencer-nomination-links'] }),
  })

  if (create.data) return <ShareCard url={create.data.url} title={create.data.title} ar={ar} onClose={onClose} />

  return (
    <form data-testid="send-bar" className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-brand-500 bg-surface p-3"
      onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
      <b className="tnum grid h-10 min-w-10 place-items-center rounded-full bg-brand-600 px-2 text-white">{ids.length}</b>
      <input aria-label={ar ? 'عنوان الرابط' : 'Link title'} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)}
        className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 text-sm text-text-primary" />
      <label className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary">
        <input type="checkbox" checked={fees} onChange={(e) => setFees(e.target.checked)} />{ar ? 'أظهر الأتعاب' : 'Show fees'}
      </label>
      <Button type="submit" size="sm" data-testid="make-link" disabled={ids.length === 0 || title.trim() === ''} loading={create.isPending}>
        <Send size={14} className="me-1" />{ar ? 'اصنع الرابط' : 'Make the link'}
      </Button>
      <Button type="button" size="sm" variant="secondary" onClick={onClose}>{ar ? 'إلغاء' : 'Cancel'}</Button>
      {create.isError && <p role="alert" className="w-full text-sm text-danger">{toApiError(create.error).message}</p>}
    </form>
  )
}

/** The link as a ticket. Its address is shown once — only its fingerprint is kept. */
function ShareCard({ url, title, ar, onClose }: { url: string; title: string; ar: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const message = `${title}\n${url}`

  return (
    <div role="dialog" aria-modal="true" aria-label={ar ? 'رابط العميل' : 'Client link'} className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/60 p-4" onClick={onClose}>
    <div data-testid="share-card" className="relative w-full max-w-md rounded-3xl bg-gradient-to-br from-brand-700 to-info p-5 text-white" onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label={ar ? 'إغلاق' : 'Close'} onClick={onClose} className="absolute end-3 top-3 rounded-full bg-white/15 p-1.5"><X size={15} aria-hidden /></button>
      <p className="flex items-center gap-1.5 text-xs font-semibold text-white/80"><Sparkles size={14} aria-hidden />{ar ? 'رابط العميل جاهز' : 'Client link ready'}</p>
      <p className="mt-1 font-heading text-lg font-extrabold">{title}</p>
      <ScanCode url={url} label={ar ? 'امسح للفتح' : 'Scan to open'} />
      <p dir="ltr" data-testid="share-url" className="mt-3 break-all rounded-2xl border border-dashed border-white/40 bg-white/10 px-4 py-3 text-center font-mono text-base font-bold sm:text-xl">{shown(url)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-bold text-brand-700"
          onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true))}>
          {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{copied ? (ar ? 'نُسخ' : 'Copied') : (ar ? 'نسخ' : 'Copy')}
        </button>
        <a className="flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-2 text-sm font-bold" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer noopener">
          <MessageCircle size={14} aria-hidden />{ar ? 'واتساب' : 'WhatsApp'}
        </a>
        {typeof navigator.share === 'function' && (
          <button type="button" className="flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-2 text-sm font-bold" onClick={() => void navigator.share({ title, url }).catch(() => undefined)}>
            <Share2 size={14} aria-hidden />{ar ? 'مشاركة' : 'Share'}
          </button>
        )}
      </div>
    </div>
    </div>
  )
}

/** The same address for a phone across the table. */
function ScanCode({ url, label }: { url: string; label: string }) {
  const modules = qrModules(url)
  const size = modules.length + 4

  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="mx-auto mt-3 h-32 w-32 rounded-2xl bg-white p-1">
      {modules.flatMap((row, r) => row.map((dark, c) => dark && <rect key={`${r}-${c}`} x={c + 2} y={r + 2} width={1} height={1} fill="#000" />))}
    </svg>
  )
}

/** What was sent, and how far the client got with each. */
export function SentLinks() {
  const ar = useUi((s) => s.locale) === 'ar'
  const qc = useQueryClient()
  const links = useQuery({ queryKey: ['influencer-nomination-links'], queryFn: fetchNominationLinks })
  const close = useMutation({ mutationFn: closeNominationLink, onSuccess: () => void qc.invalidateQueries({ queryKey: ['influencer-nomination-links'] }) })
  const open = Array.isArray(links.data) ? links.data.filter((l) => l.is_open) : []

  if (open.length === 0) return null

  return (
    <section aria-label={ar ? 'روابط العملاء' : 'Client links'} className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {open.map((l) => <SentLink key={l.id} link={l} ar={ar} onClose={() => close.mutate(l.id)} />)}
    </section>
  )
}

function SentLink({ link: l, ar, onClose }: { link: NominationLink; ar: boolean; onClose: () => void }) {
  const share = (n: number) => `${l.total === 0 ? 0 : Math.round((n / l.total) * 100)}%`

  return (
    <article data-testid="sent-link" className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-3">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-bold text-text-primary">{l.title}</span>
        {l.last_opened_at && <Eye size={14} className="text-success" aria-label={ar ? 'فتحه العميل' : 'Opened'} />}
        <button type="button" onClick={onClose} aria-label={ar ? 'أغلق الرابط' : 'Close the link'} title={ar ? 'أغلق الرابط' : 'Close the link'} className="text-text-muted hover:text-danger"><X size={14} aria-hidden /></button>
      </div>
      <div className="flex h-2 overflow-hidden rounded-full bg-surface-secondary">
        <span className="bg-success" style={{ width: share(l.approved) }} />
        <span className="bg-danger" style={{ width: share(l.rejected) }} />
      </div>
      <p className="tnum flex flex-wrap gap-x-3 text-xs text-text-muted">
        <span className="text-success">{ar ? 'اعتمد' : 'Approved'} {l.approved}</span><span className="text-danger">{ar ? 'غير مناسب' : 'Not a fit'} {l.rejected}</span>
        <span>{ar ? 'بانتظار الرد' : 'No answer'} {l.waiting}</span>
      </p>
    </article>
  )
}
