import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BarChart3, ChevronDown, Copy, Handshake, MessageCircle, Play, Plus, Users } from 'lucide-react'
import { PlatformMark, hasPlatformMark } from '@/components/brand/PlatformMark'
import { localStill } from '@/features/content/providerMedia'
import { compact } from '@/features/influencers/compact'
import { toApiError } from '@/lib/api/client'
import { PLATFORM_ORDER, platformLabel } from '@/lib/platforms'
import { addToList, createList, fetchLists, type CreatorCard } from './api'
import { Num } from '@/components/ui/Num'

/** The paid platforms in the product's one order, less the two nobody creates on, plus YouTube. */
export const PLATFORMS: Array<{ key: string; ar: string; en: string }> = [...PLATFORM_ORDER.filter((p) => p !== 'google' && p !== 'openai_ads'), 'youtube']
  .map((key) => ({ key, ar: platformLabel(key, true), en: platformLabel(key, false) }))

export const platformName = (key: string, ar: boolean): string => {
  const p = PLATFORMS.find((x) => x.key === key)

  return p ? (ar ? p.ar : p.en) : key
}

/** A platform by its mark, never spelled out; the name stays for assistive technology and the tooltip. */
export function PlatformDot({ platform, ar, size = 20 }: { platform: string; ar: boolean; size?: number }) {
  return (
    <span title={platformName(platform, ar)} data-platform={platform} className="cn-mark inline-flex items-center">
      {hasPlatformMark(platform) ? <PlatformMark platform={platform} size={size} /> : <Play size={size} aria-hidden />}
      <span className="sr-only">{platformName(platform, ar)}</span>
    </span>
  )
}

export function Face({ url, name, large = false }: { url: string | null; name: string; large?: boolean }) {
  const src = localStill(url)
  const cls = `cn-face${large ? ' cn-face-lg' : ''}`

  return src
    ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className={cls} />
    : <span aria-hidden className={cls} data-tint={name.length % 5}>{name.trim().slice(0, 1)}</span>
}

/** «Contact» opens on hover or focus, never a select. Only the ways the roster holds are offered. */
export function Contact({ creator, ar }: { creator: CreatorCard; ar: boolean }) {
  const [copied, setCopied] = useState(false)
  const phone = creator.phone?.replace(/[^\d]/g, '') ?? ''
  if (!creator.email && phone === '') return null

  return (
    <div className="cn-menu" onClick={(e) => e.stopPropagation()}>
      <button type="button" className="cn-btn w-full" aria-haspopup="menu">{ar ? 'تواصل' : 'Contact'}<ChevronDown size={14} aria-hidden /></button>
      <ul role="menu">
        {phone !== '' && <li><a role="menuitem" href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer noopener"><MessageCircle size={14} aria-hidden />{ar ? 'واتساب' : 'WhatsApp'}</a></li>}
        {creator.email && (
          <li><button type="button" role="menuitem" onClick={() => void navigator.clipboard?.writeText(creator.email ?? '').then(() => setCopied(true))}>
            <Copy size={14} aria-hidden />{copied ? (ar ? 'نُسخ' : 'Copied') : (ar ? 'نسخ البريد' : 'Copy email')}
          </button></li>
        )}
      </ul>
    </div>
  )
}

export function AddToList({ creatorId, ar, short = false }: { creatorId: string; ar: boolean; short?: boolean }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const client = useQueryClient()
  const lists = useQuery({ queryKey: ['creator-network', 'lists'], queryFn: fetchLists, enabled: open })
  const add = useMutation({
    mutationFn: async (list: string | null) => {
      const id = list ?? (await createList(name.trim())).id
      await addToList(id, creatorId)

      return id
    },
    onSuccess: (id) => { setDone(id); setName(''); void client.invalidateQueries({ queryKey: ['creator-network'] }) },
  })

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <button type="button" className="cn-btn w-full" aria-label={ar ? 'أضف إلى قائمة' : 'Add to List'} onClick={() => setOpen(true)}><Plus size={14} aria-hidden />{short ? (ar ? 'قائمة' : 'List') : (ar ? 'أضف إلى قائمة' : 'Add to List')}</button>
      {open && (
        <div className="cn-overlay" role="dialog" aria-modal="true" aria-label={ar ? 'أضف إلى قائمة' : 'Add to list'} onClick={() => setOpen(false)}>
          <div onClick={(e) => e.stopPropagation()}>
            <p className="cn-h3">{ar ? 'أضف إلى قائمة' : 'Add to list'}</p>
            <div className="cn-chips">
              {lists.data?.map((l) => (
                <button key={l.id} type="button" className="cn-chip" aria-pressed={done === l.id} disabled={add.isPending} onClick={() => add.mutate(l.id)}>{l.name}</button>
              ))}
            </div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add.mutate(null) }}>
              <input className="cn-field flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder={ar ? 'قائمة جديدة' : 'New list'} aria-label={ar ? 'اسم القائمة' : 'List name'} />
              <button type="submit" className="cn-btn cn-btn-main" disabled={add.isPending || name.trim() === ''}>{ar ? 'إنشاء' : 'Create'}</button>
            </form>
            {add.isError && <p role="alert" className="cn-small">{toApiError(add.error).message}</p>}
            <button type="button" className="cn-btn" onClick={() => setOpen(false)}>{ar ? 'تم' : 'Done'}</button>
          </div>
        </div>
      )}
    </div>
  )
}

export function Partnership({ creator, ar }: { creator: CreatorCard; ar: boolean }) {
  if (!creator.partnership) return null

  return (
    <>
      <span className="cn-pill self-start"><Handshake size={13} aria-hidden />{ar ? 'خبرة شراكات' : 'Partnership Experience'}</span>
      {creator.partnership.brand && (
        <p className="cn-small cn-dim truncate">
          {ar ? 'تعاون مع' : 'Partnered with'} {creator.partnership.brand}
          {creator.partnership.others > 0 && (ar ? ` و${creator.partnership.others} غيرها` : ` & ${creator.partnership.others} others`)}
        </p>
      )}
    </>
  )
}

/** A creator in a tile small enough to scan many at once: who, where, how big. The rest is one tap away. */
export function Card({ creator, ar, canManage, onOpen }: { creator: CreatorCard; ar: boolean; canManage: boolean; onOpen: (id: string) => void }) {
  const stills = creator.stills.filter((s) => localStill(s))
  const partnered = creator.partnership
    ? [ar ? 'خبرة شراكات' : 'Partnership Experience', creator.partnership.brand && `${ar ? 'تعاون مع' : 'Partnered with'} ${creator.partnership.brand}`].filter(Boolean).join(' · ')
    : null
  const figures = [
    creator.followers !== null && { icon: <Users size={11} aria-hidden />, value: compact(creator.followers), label: ar ? 'المتابعون' : 'Followers' },
    creator.views_28d !== null && { icon: <Play size={11} aria-hidden />, value: compact(creator.views_28d), label: ar ? 'المشاهدات (28 يوم)' : '28d View Count' },
    creator.returning_rate !== null && { icon: <BarChart3 size={11} aria-hidden />, value: `${creator.returning_rate}%`, label: ar ? 'شريحة العائدين' : 'Returning User Rate Percentile' },
  ].filter((f) => !!f)

  return (
    <article className="cn-card" data-testid={`cn-card-${creator.id}`} onClick={() => onOpen(creator.id)}>
      <div className="cn-card-body">
        <Face url={creator.avatar_url} name={creator.name} />
        <button type="button" className="cn-name" onClick={(e) => { e.stopPropagation(); onOpen(creator.id) }}>{creator.name}</button>
        {creator.handle && <p className="cn-tiny cn-dim cn-clip"><Num>@{creator.handle}</Num></p>}
        {creator.platforms.length > 0 && <p className="flex justify-center gap-2 py-0.5">{creator.platforms.map((p) => <PlatformDot key={p} platform={p} ar={ar} size={15} />)}</p>}
        {figures.length > 0 && (
          <p className="cn-figs">
            {figures.map((f) => <span key={f.label} title={f.label}>{f.icon}<b className="tnum" dir="ltr">{f.value}</b><span className="sr-only">{f.label}</span></span>)}
          </p>
        )}
        {partnered && <span className="cn-pill" title={partnered}><Handshake size={11} aria-hidden />{ar ? 'شراكات' : 'Partner'}</span>}
        {stills.length > 0 && <div className="cn-stills">{stills.map((s) => <img key={s} src={s} alt="" loading="lazy" referrerPolicy="no-referrer" className="cn-still" />)}</div>}
      </div>
      {(canManage || creator.email || creator.phone) && (
        <div className="cn-card-foot">
          {canManage && <AddToList creatorId={creator.id} ar={ar} short />}
          <Contact creator={creator} ar={ar} />
        </div>
      )}
    </article>
  )
}

export function Skeletons() {
  return <div className="cn-grid" data-testid="cn-loading">{[0, 1, 2, 3].map((i) => <div key={i} className="cn-card animate-pulse" style={{ height: 140, background: 'var(--cn-rule)' }} />)}</div>
}
