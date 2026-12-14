import { useState } from 'react'
import type { Audience, Shares } from './api'

const sorted = (shares: Shares | undefined) => Object.entries(shares ?? {}).sort((a, b) => b[1] - a[1])

const GENDERS = [
  { key: 'female', ar: 'نساء', en: 'Women', color: 'var(--cn-women)' },
  { key: 'male', ar: 'رجال', en: 'Men', color: 'var(--cn-men)' },
  { key: 'other', ar: 'غير محدد', en: 'Other', color: 'var(--cn-other)' },
]

function country(code: string, ar: boolean): string {
  if (!/^[A-Z]{2}$/.test(code)) return code

  return new Intl.DisplayNames([ar ? 'ar' : 'en'], { type: 'region' }).of(code) ?? code
}

/** Five rows, and the rest behind one tap. */
function Ranking({ title, rows, ar }: { title: string; rows: Array<[string, number]>; ar: boolean }) {
  const [all, setAll] = useState(false)
  if (rows.length === 0) return null

  return (
    <div className="cn-box">
      <p className="cn-label">{title}</p>
      <div className="mt-3">
        {rows.slice(0, all ? rows.length : 5).map(([label, value]) => (
          <div key={label} className="cn-bar">
            <span className="truncate" title={label}>{label}</span>
            <span className="cn-track"><i style={{ width: `${Math.min(100, value)}%` }} /></span>
            <b className="tnum text-end" dir="ltr">{value}%</b>
          </div>
        ))}
      </div>
      {rows.length > 5 && <button type="button" className="cn-more" onClick={() => setAll((v) => !v)}>{all ? (ar ? 'أقل' : 'Less') : (ar ? 'المزيد' : 'See more')}</button>}
    </div>
  )
}

function Donut({ shares, ar }: { shares: Shares; ar: boolean }) {
  const parts = GENDERS.filter((g) => (shares[g.key] ?? 0) > 0)
  if (parts.length === 0) return null
  const lead = [...parts].sort((a, b) => shares[b.key] - shares[a.key])[0]
  let turned = 0

  return (
    <div className="cn-box">
      <p className="cn-label">{ar ? 'الجنس' : 'Gender'}</p>
      <div className="mt-3 flex items-center gap-4">
        <svg viewBox="0 0 42 42" className="h-24 w-24 shrink-0 -rotate-90" role="img" aria-label={parts.map((p) => `${ar ? p.ar : p.en} ${shares[p.key]}%`).join('، ')}>
          {parts.map((p) => {
            const slice = <circle key={p.key} cx="21" cy="21" r="15.915" fill="none" stroke={p.color} strokeWidth="6" strokeDasharray={`${shares[p.key]} ${100 - shares[p.key]}`} strokeDashoffset={-turned} />
            turned += shares[p.key]

            return slice
          })}
          <text x="21" y="21" transform="rotate(90 21 21)" textAnchor="middle" dominantBaseline="central" className="cn-donut-text">{Math.round(shares[lead.key])}%</text>
        </svg>
        <ul className="flex flex-col gap-1">
          {parts.map((p) => <li key={p.key} className="cn-small flex items-center gap-2"><i className="cn-dot" style={{ background: p.color }} />{ar ? p.ar : p.en} <b className="tnum" dir="ltr">{shares[p.key]}%</b></li>)}
        </ul>
      </div>
    </div>
  )
}

function AgeGender({ rows, ar }: { rows: Record<string, Shares>; ar: boolean }) {
  const ages = Object.keys(rows).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
  const top = Math.max(0, ...ages.flatMap((age) => Object.values(rows[age])))
  const [shown, setShown] = useState<string | null>(null)
  if (ages.length === 0 || top === 0) return null

  return (
    <div className="cn-box">
      <p className="cn-label">{ar ? 'العمر والجنس' : 'Age and Gender'}</p>
      <div className="cn-columns">
        {ages.map((age) => (
          <button key={age} type="button" aria-pressed={shown === age} onMouseEnter={() => setShown(age)} onFocus={() => setShown(age)} onMouseLeave={() => setShown(null)} onClick={() => setShown(age)}
            aria-label={`${age}: ${GENDERS.filter((g) => rows[age][g.key]).map((g) => `${ar ? g.ar : g.en} ${rows[age][g.key]}%`).join('، ')}`}>
            <span aria-hidden>{GENDERS.filter((g) => rows[age][g.key] !== undefined).map((g) => <i key={g.key} style={{ height: `${(rows[age][g.key] / top) * 100}%`, background: g.color }} />)}</span>
            <bdi className="tnum cn-tiny" dir="ltr">{age}</bdi>
          </button>
        ))}
      </div>
      <p className="cn-small cn-legend" aria-live="polite">
        {GENDERS.map((g) => {
          const value = shown ? rows[shown]?.[g.key] : ages.reduce((sum, a) => sum + (rows[a][g.key] ?? 0), 0)
          if (!value) return null

          return <span key={g.key}><i className="cn-dot" style={{ background: g.color }} />{ar ? g.ar : g.en} <b className="tnum" dir="ltr">{Math.round(value * 10) / 10}%</b></span>
        })}
        {shown && <bdi className="tnum cn-dim" dir="ltr">{shown}</bdi>}
      </p>
    </div>
  )
}

export function AudienceSection({ audience, ar }: { audience: Audience; ar: boolean }) {
  const countries = sorted(audience.countries).map(([k, v]): [string, number] => [country(k, ar), v])
  const ages = sorted(audience.ages)
  const interests = sorted(audience.interests)
  const gender = audience.gender ?? {}
  if (Object.keys(gender).length + ages.length + countries.length + interests.length === 0) return null

  return (
    <section className="flex flex-col gap-3" data-testid="cn-audience">
      <h2 className="cn-h2">{ar ? 'الجمهور' : 'Audience'}</h2>
      <div className="cn-bars">
        <Donut shares={gender} ar={ar} />
        <Ranking title={ar ? 'الأعمار' : 'Ages'} rows={ages} ar={ar} />
        <Ranking title={ar ? 'الدول' : 'Top Countries'} rows={countries} ar={ar} />
        <Ranking title={ar ? 'الاهتمامات' : 'Top Interests'} rows={interests} ar={ar} />
      </div>
      {audience.age_gender && <AgeGender rows={audience.age_gender} ar={ar} />}
    </section>
  )
}
