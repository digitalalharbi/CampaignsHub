import { useState } from 'react'
import { Clapperboard, LayoutGrid } from 'lucide-react'
import { Skeleton } from '@/components/ui/States'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/Input'
import { localStill } from '@/features/content/providerMedia'
import type { CreativeOption } from '@/features/campaigns/providerWrites'
import { useTikTokIdentities, useTikTokPosts, type TikTokIdentity, type TikTokIdentityRef } from './api'

type Tiktok = { ad_text?: string; call_to_action: string; item_id?: string | null; identity?: TikTokIdentityRef | null }

const sameIdentity = (a: TikTokIdentityRef | null | undefined, b: TikTokIdentity) => a?.type === b.type && a.id === b.id

/**
 * LAUNCH-IDENTITY-001 (Owner 2026-12-25 «اختيار الملف التعريفي والمحتوى من الحساب») — TikTok's own two steps: the profile the ad is
 * published under, then its content — a post of that profile (a Spark ad, its own caption shown) or a video the account already ran.
 * The profiles and posts are read live from TikTok; nothing is chosen for the person.
 */
export function TikTokAdFields({ ar, projectId, accountId, tiktok, creativeId, creatives, onTiktok, onCreative, onPicked, cta, upload = null }: {
  ar: boolean
  projectId: string
  accountId: string | null
  tiktok: Tiktok
  creativeId: string | null
  creatives: CreativeOption[]
  onTiktok: (t: Tiktok) => void
  onCreative: (id: string | null) => void
  /** What the preview shows: the chosen content's still and the profile's name. */
  onPicked: (still: string | null, name: string | null) => void
  cta: React.ReactNode
  /** LAUNCH-UPLOAD-001 — a file dropped into the launcher: a video runs on TikTok under the account's own profile. */
  upload?: { kind: 'image' | 'video'; still: string | null } | null
}) {
  const identities = useTikTokIdentities(projectId, accountId)
  const list = identities.data?.identities ?? []
  const chosen = tiktok.identity ?? null
  const posts = useTikTokPosts(projectId, accountId, chosen)
  const [source, setSource] = useState<'posts' | 'library'>(tiktok.item_id || !creativeId ? 'posts' : 'library')
  const name = (i: TikTokIdentity) => i.name ?? (i.type === 'TT_USER' ? (ar ? 'حساب TikTok المرتبط' : 'Linked TikTok account') : i.type === 'BC_AUTH_TT' ? (ar ? 'حساب مصرَّح لمركز الأعمال' : 'Business Center account') : (ar ? 'صانع محتوى مصرِّح' : 'Authorised creator'))
  const kindText = (i: TikTokIdentity) => i.type === 'TT_USER' ? (ar ? 'مرتبط بالحساب الإعلاني' : 'Linked to the ad account') : i.type === 'BC_AUTH_TT' ? (ar ? 'مصرَّح عبر مركز الأعمال' : 'Authorised through Business Center') : (ar ? 'منشورات مصرَّح بها' : 'Authorised posts')
  // The account's own profiles lead; creators who authorised posts (often dozens) wait behind one line, searchable.
  const own = list.filter((i) => i.type !== 'AUTH_CODE')
  const creators = list.filter((i) => i.type === 'AUTH_CODE')
  const current = list.find((i) => sameIdentity(chosen, i)) ?? null
  const [picking, setPicking] = useState(false)
  // An uploaded video replaces the posts and the library on TikTok, unless a post or a library video was chosen.
  const usesUpload = upload?.kind === 'video' && !tiktok.item_id && !creativeId
  // Open by default only when the account has no profile of its own to offer; the person's own toggle wins after that.
  const [creatorsOpen, setCreatorsOpen] = useState<boolean | null>(null)
  const showCreators = creatorsOpen ?? own.length === 0
  const [search, setSearch] = useState('')
  const needle = search.trim().toLowerCase()
  const shownCreators = needle === '' ? creators : creators.filter((i) => (i.name ?? '').toLowerCase().includes(needle))
  const avatar = (i: TikTokIdentity) => i.avatar
    ? <img src={i.avatar} alt="" referrerPolicy="no-referrer" className="size-9 shrink-0 rounded-full object-cover" />
    : <span className="size-9 shrink-0 rounded-full bg-surface-secondary" />
  const identityRow = (i: TikTokIdentity) => {
    const on = sameIdentity(chosen, i)
    return (
      <li key={`${i.type}-${i.id}`}>
        <button type="button" role="radio" aria-checked={on} data-testid={`launch-tiktok-identity-${i.id}`}
          onClick={() => { onTiktok({ ...tiktok, identity: { type: i.type, id: i.id, bc: i.bc }, item_id: null }); onPicked(null, name(i)); setSource('posts'); setPicking(false) }}
          className={`flex w-full items-center gap-3 rounded-xl border p-2 text-start ${on ? 'border-brand-500 bg-brand-500/10' : 'border-border hover:border-brand-400'}`}>
          {avatar(i)}
          <span className="min-w-0">
            <bdi className="block truncate text-sm font-semibold text-text-primary">{name(i)}</bdi>
            <span className="block text-[11px] text-text-muted">{kindText(i)}</span>
          </span>
        </button>
      </li>
    )
  }

  return (
    <div className="space-y-4" data-testid="launch-tiktok-ad">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-text-secondary">{ar ? 'الملف التعريفي — الحساب الذي يُنشر الإعلان باسمه' : 'Profile — the account the ad is published under'}</p>
        {identities.isPending ? <Skeleton className="h-14" /> : list.length === 0 ? (
          <p className="text-xs text-warning" data-testid="launch-tiktok-identities-empty">{identities.data?.message ?? (ar ? 'لم تُرجع تيك توك أي ملف تعريفي لهذا الحساب. اربط حساب TikTok به في مركز الأعمال.' : 'TikTok returned no profile for this account. Link a TikTok account to it in Business Center.')}</p>
        ) : current && !picking ? (
          <div className="flex items-center gap-3 rounded-xl border border-brand-500 bg-brand-500/10 p-2" data-testid="launch-tiktok-identity-chosen">
            {avatar(current)}
            <span className="min-w-0 flex-1">
              <bdi className="block truncate text-sm font-semibold text-text-primary">{name(current)}</bdi>
              <span className="block text-[11px] text-text-muted">{kindText(current)}</span>
            </span>
            <button type="button" onClick={() => setPicking(true)} data-testid="launch-tiktok-identity-change" className="rounded-lg px-2 py-1 text-xs font-bold text-brand-600 hover:bg-surface-hover">{ar ? 'تغيير' : 'Change'}</button>
          </div>
        ) : (
          <div className="space-y-2">
            <ul role="radiogroup" aria-label={ar ? 'الملف التعريفي' : 'Profile'} className="grid grid-cols-1 gap-2 sm:grid-cols-2 [&>*]:min-w-0" data-testid="launch-tiktok-identities">
              {own.map(identityRow)}
            </ul>
            {creators.length > 0 && !usesUpload && (
              <div className="space-y-2 rounded-xl border border-border p-2" data-testid="launch-tiktok-creators">
                <button type="button" onClick={() => setCreatorsOpen(!showCreators)} aria-expanded={showCreators} data-testid="launch-tiktok-creators-toggle"
                  className="flex w-full items-center justify-between gap-2 text-xs font-bold text-text-secondary">
                  <span>{ar ? 'صنّاع محتوى صرّحوا بمنشوراتهم' : 'Creators who authorised their posts'} <span className="rounded-full bg-surface-secondary px-1.5 tabular-nums">{creators.length}</span></span>
                  <span className="text-brand-600">{showCreators ? (ar ? 'إخفاء' : 'Hide') : (ar ? 'عرض' : 'Show')}</span>
                </button>
                {showCreators && (
                  <>
                    {creators.length > 6 && (
                      <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={ar ? 'ابحث باسم صانع المحتوى' : 'Search a creator'} data-testid="launch-tiktok-creators-search" />
                    )}
                    <ul role="radiogroup" aria-label={ar ? 'صنّاع المحتوى' : 'Creators'} className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2 [&>*]:min-w-0">
                      {shownCreators.map(identityRow)}
                    </ul>
                    {shownCreators.length === 0 && <p className="text-xs text-text-muted">{ar ? 'لا اسم يطابق البحث.' : 'No name matches.'}</p>}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {usesUpload ? (
        <p className="rounded-lg bg-surface-secondary/60 p-2 text-xs text-text-secondary" data-testid="launch-tiktok-upload-note">{ar ? 'يُنشر الفيديو المرفوع باسم الملف التعريفي المختار، مع نص الإعلان والزر.' : 'The uploaded video is published under the chosen profile, with the ad text and button.'}</p>
      ) : upload?.kind === 'image' && !tiktok.item_id && !creativeId ? (
        <p className="rounded-lg bg-warning/10 p-2 text-xs text-warning" data-testid="launch-tiktok-upload-image">{ar ? 'تيك توك يعرض فيديو هنا — اختر منشورًا أو فيديو من المكتبة، أو ارفع فيديو.' : 'TikTok runs a video here — choose a post or a library video, or upload a video.'}</p>
      ) : null}
      {!usesUpload && <div className="space-y-2">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-secondary p-1" role="tablist" aria-label={ar ? 'مصدر المحتوى' : 'Content source'}>
          {([['posts', Clapperboard, ar ? 'منشورات TikTok' : 'TikTok posts'], ['library', LayoutGrid, ar ? 'مكتبة الإعلانات' : 'Ads library']] as const).map(([id, Icon, label]) => (
            <button key={id} type="button" role="tab" aria-selected={source === id} onClick={() => setSource(id)} data-testid={`launch-tiktok-source-${id}`}
              className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-bold ${source === id ? 'bg-surface text-text-primary' : 'text-text-muted hover:text-text-primary'}`}>
              <Icon size={14} aria-hidden /> {label}
            </button>
          ))}
        </div>

        {source === 'posts' ? (
          chosen === null ? <p className="text-xs text-text-muted">{ar ? 'اختر الملف التعريفي أولًا لتظهر منشوراته.' : 'Choose the profile first to see its posts.'}</p>
            : posts.isPending ? <Skeleton className="h-40" />
              : (posts.data?.posts ?? []).length === 0 ? <p className="text-xs text-warning" data-testid="launch-tiktok-posts-empty">{posts.data?.message ?? (ar ? 'لم تُرجع تيك توك منشورات لهذا الملف.' : 'TikTok returned no posts for this profile.')}</p>
                : (
                  <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 [&>*]:min-w-0" data-testid="launch-tiktok-posts">
                    {(posts.data?.posts ?? []).map((post) => {
                      const on = tiktok.item_id === post.item_id
                      return (
                        <li key={post.item_id}>
                          <button type="button" aria-pressed={on} data-testid={`launch-tiktok-post-${post.item_id}`}
                            onClick={() => { onTiktok({ ...tiktok, item_id: post.item_id }); onCreative(null); onPicked(post.poster, list.find((i) => sameIdentity(chosen, i)) ? name(list.find((i) => sameIdentity(chosen, i))!) : null) }}
                            className={`relative flex w-full flex-col gap-1 rounded-xl border p-1.5 text-start ${on ? 'border-brand-500 bg-brand-500/10' : 'border-border hover:border-brand-400'}`}>
                            {post.poster ? <img src={post.poster} alt="" referrerPolicy="no-referrer" className="aspect-[9/16] w-full rounded-lg object-cover" /> : <div className="aspect-[9/16] w-full rounded-lg bg-surface-secondary" />}
                            {post.duration !== null && <span className="absolute end-2.5 top-2.5 rounded bg-black/60 px-1 text-[10px] font-semibold text-white" dir="ltr">{`0:${String(Math.round(post.duration)).padStart(2, '0')}`}</span>}
                            <span className="line-clamp-2 text-[11px] text-text-secondary">{post.text ?? ''}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )
        ) : (
          creatives.length === 0 ? <p className="text-xs text-text-muted">{ar ? 'لا فيديوهات سبق نشرها من هذا الحساب.' : 'No videos this account already ran.'}</p> : (
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 [&>*]:min-w-0">
              {creatives.map((c) => {
                const on = creativeId === c.id
                const still = localStill(c.thumbnail_url)
                return (
                  <li key={c.id}>
                    <button type="button" aria-pressed={on} data-testid={`launch-creative-${c.id}`}
                      onClick={() => { onCreative(c.id); onTiktok({ ...tiktok, item_id: null }); onPicked(still, null) }}
                      className={`flex w-full flex-col gap-1 rounded-xl border p-1.5 text-start ${on ? 'border-brand-500 bg-brand-500/10' : 'border-border hover:border-brand-400'}`}>
                      {still ? <img src={still} alt="" className="aspect-[9/16] w-full rounded-lg object-cover" /> : <div className="aspect-[9/16] w-full rounded-lg bg-surface-secondary" />}
                      <span className="truncate text-[11px] font-semibold text-text-primary">{c.name ?? c.id}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )
        )}
      </div>}

      {tiktok.item_id ? (
        <p className="rounded-lg bg-surface-secondary/60 p-2 text-xs text-text-secondary" data-testid="launch-tiktok-spark-note">{ar ? 'إعلان Spark: يظهر المنشور بنصه واسم الملف التعريفي كما هو على TikTok.' : 'Spark ad: the post shows with its own caption and the profile’s name, as on TikTok.'}</p>
      ) : (
        <Field label={ar ? 'نص الإعلان' : 'Ad text'}>
          <Input maxLength={100} value={tiktok.ad_text ?? ''} onChange={(e) => onTiktok({ ...tiktok, ad_text: e.target.value })} data-testid="launch-tiktok-text" />
        </Field>
      )}
      {cta}
      {source === 'library' && creativeId && <p className="text-xs text-text-muted">{ar ? 'فيديو من المكتبة يُنشر باسم الملف الذي نشره أول مرة.' : 'A library video is published under the profile that first ran it.'}</p>}
    </div>
  )
}
