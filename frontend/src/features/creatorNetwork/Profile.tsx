import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Share2 } from 'lucide-react'
import { localStill } from '@/features/content/providerMedia'
import { compact } from '@/features/influencers/compact'
import { toApiError } from '@/lib/api/client'
import { fetchCreator, type Audience, type Shares } from './api'
import { AddToList, Contact, Face, Partnership, PlatformDot, Skeletons } from './parts'

const top = (shares: Shares | undefined, n: number) => Object.entries(shares ?? {}).sort((a, b) => b[1] - a[1]).slice(0, n)

const GENDER: Record<string, { ar: string; en: string }> = { male: { ar: 'ذكور', en: 'Male' }, female: { ar: 'إناث', en: 'Female' }, other: { ar: 'غير محدد', en: 'Other' } }

function Bars({ title, rows }: { title: string; rows: Array<[string, number]> }) {
  if (rows.length === 0) return null

  return (
    <div className="cn-box">
      <p className="cn-label">{title}</p>
      <div className="mt-3">
        {rows.map(([label, value]) => (
          <div key={label} className="cn-bar">
            <span className="truncate">{label}</span>
            <span className="cn-track"><i style={{ width: `${Math.min(100, value)}%` }} /></span>
            <b className="tnum text-end" dir="ltr">{value}%</b>
          </div>
        ))}
      </div>
    </div>
  )
}

function Demographics({ audience, ar }: { audience: Audience; ar: boolean }) {
  const gender = top(audience.gender, 3).map(([k, v]): [string, number] => [GENDER[k] ? (ar ? GENDER[k].ar : GENDER[k].en) : k, v])
  const ages = top(audience.ages, 5)
  const countries = top(audience.countries, 5)
  const interests = top(audience.interests, 5)
  if (gender.length + ages.length + countries.length + interests.length === 0) return null

  return (
    <section className="flex flex-col gap-3" data-testid="cn-audience">
      <h2 className="cn-h2">{ar ? 'ديموغرافيا الجمهور المتفاعل' : 'Engaged Audience Demographics'}</h2>
      <div className="cn-bars">
        <Bars title={ar ? 'الجنس' : 'Gender'} rows={gender} />
        <Bars title={ar ? 'أعلى الفئات العمرية' : 'Top Age Ranges'} rows={ages} />
        <Bars title={ar ? 'أعلى الدول' : 'Top Countries'} rows={countries} />
        <Bars title={ar ? 'أعلى الاهتمامات' : 'Top Interests'} rows={interests} />
      </div>
    </section>
  )
}

/** CREATOR-NETWORK-001 — one creator. Only what exists is drawn: a missing figure has no card, never a zero. */
export function Profile({ id, ar, canManage, onBack }: { id: string; ar: boolean; canManage: boolean; onBack: () => void }) {
  const query = useQuery({ queryKey: ['creator-network', 'creator', id], queryFn: () => fetchCreator(id), retry: false })
  const [playing, setPlaying] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  if (query.isPending) return <Skeletons />
  if (query.isError) return <p role="alert">{toApiError(query.error).message}</p>

  const { creator, metrics, audience, accounts, work } = query.data
  const figures = [
    [ar ? 'المتابعون' : 'Followers', creator.followers],
    [ar ? 'المشاهدات' : 'View Count', creator.views_28d],
    [ar ? 'شريحة العائدين' : 'Returning User Rate Percentile', creator.returning_rate === null ? null : `${creator.returning_rate}%`],
    [ar ? 'مشاهدات القصص' : 'Story Views', metrics?.story_views ?? null],
    [ar ? 'مشاهدات سبوتلايت' : 'Spotlight Views', metrics?.spotlight_views ?? null],
    [ar ? 'متوسط المشاهدة' : 'Avg View Time', metrics?.avg_view_time === undefined ? null : `${metrics.avg_view_time}s`],
  ].filter(([, v]) => v !== null) as Array<[string, number | string]>
  const posts = accounts.flatMap((a) => a.posts.map((p) => ({ ...p, provider: a.provider })))
  const open = posts.find((p) => p.id === playing) ?? null

  return (
    <div className="flex flex-col gap-4" data-testid="cn-profile">
      <p className="cn-small cn-dim"><button type="button" className="cn-dim" onClick={onBack}>{ar ? 'اكتشف' : 'Discover'}</button> › {creator.name}</p>
      <header className="flex flex-wrap items-start gap-4">
        <Face url={creator.avatar_url} name={creator.name} large />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="cn-title truncate">{creator.name}</h2>
          {creator.handle && <p className="cn-dim"><span dir="ltr">@{creator.handle}</span></p>}
          <p className="flex flex-wrap items-center gap-3">{creator.platforms.map((p) => <PlatformDot key={p} platform={p} ar={ar} size={26} />)}</p>
          <Partnership creator={creator} ar={ar} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && <AddToList creatorId={creator.id} ar={ar} />}
          <button type="button" className="cn-btn" onClick={() => void navigator.clipboard?.writeText(window.location.href).then(() => setCopied(true))}>
            <Share2 size={14} aria-hidden />{copied ? (ar ? 'نُسخ الرابط' : 'Link copied') : (ar ? 'مشاركة' : 'Share')}
          </button>
          <Contact creator={creator} ar={ar} />
        </div>
      </header>

      {figures.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="cn-h2">{ar ? 'نظرة عامة على المؤشرات' : 'Insights Overview'}</h2>
          <div className="cn-metrics">
            {figures.map(([label, value]) => (
              <div key={label} className="cn-metric">
                <p className="cn-label">{label}</p>
                <b className="tnum" dir="ltr">{typeof value === 'number' ? compact(value) : value}</b>
              </div>
            ))}
          </div>
          <p className="cn-tiny cn-dim">
            {creator.source === 'connected' ? (ar ? 'من الحساب المرتبط' : 'From the connected account') : (ar ? 'مُدخلة أو مستوردة' : 'Entered or imported')}
            {metrics?.as_of && <span className="tnum" dir="ltr"> · {metrics.as_of}</span>}
          </p>
        </section>
      )}

      {posts.length > 0 && (
        <section className="cn-box">
          <h2 className="cn-h3">{ar ? 'أحدث المحتوى' : 'Recent Content'}</h2>
          <div className="cn-strip mt-2">
            {posts.slice(0, 12).map((post) => (
              <button key={post.id} type="button" className="min-w-0" onClick={() => setPlaying(post.id)}>
                {localStill(post.thumbnail_url)
                  ? <img src={localStill(post.thumbnail_url) ?? undefined} alt="" loading="lazy" referrerPolicy="no-referrer" className="cn-still" />
                  : <span className="cn-still">{post.caption ?? '—'}</span>}
              </button>
            ))}
          </div>
        </section>
      )}

      {audience && <Demographics audience={audience} ar={ar} />}

      {work.length > 0 && (
        <section className="cn-box">
          <h2 className="cn-h3">{ar ? 'أداؤه معك' : 'Work with you'}</h2>
          <ul className="mt-2 flex flex-col gap-1">
            {work.map((w) => <li key={w.id} className="cn-small">{w.title}{w.brand && <span className="cn-dim"> · {w.brand}</span>}</li>)}
          </ul>
        </section>
      )}

      {open && (
        <div className="cn-overlay" role="dialog" aria-modal="true" aria-label={ar ? 'المحتوى' : 'Content'} onClick={() => setPlaying(null)}>
          <div onClick={(e) => e.stopPropagation()}>
            <p><PlatformDot platform={open.provider} ar={ar} size={18} /></p>
            {localStill(open.thumbnail_url) && <img src={localStill(open.thumbnail_url) ?? undefined} alt="" referrerPolicy="no-referrer" className="mx-auto max-h-80 rounded-lg object-contain" />}
            {open.caption && <p className="cn-small">{open.caption}</p>}
            <div className="cn-metrics">
              {([[ar ? 'المشاهدات' : 'Views', open.views], [ar ? 'الإعجابات' : 'Likes', open.likes], [ar ? 'التعليقات' : 'Comments', open.comments], [ar ? 'المشاركات' : 'Shares', open.shares]] as const)
                .filter(([, v]) => v !== null).map(([l, v]) => (
                  <div key={l} className="cn-metric"><p className="cn-label">{l}</p><b className="tnum" dir="ltr">{(v as number).toLocaleString('en-US')}</b></div>
                ))}
            </div>
            {open.url && <a className="cn-btn" href={open.url} target="_blank" rel="noreferrer noopener">{ar ? 'افتح على المنصة' : 'Open on the platform'}</a>}
            <button type="button" className="cn-btn cn-btn-main" onClick={() => setPlaying(null)}>{ar ? 'إغلاق' : 'Close'}</button>
          </div>
        </div>
      )}
    </div>
  )
}
