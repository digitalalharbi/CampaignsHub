import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ChevronLeft, ChevronRight, Search, UserCheck } from 'lucide-react'
import { Pager } from '@/components/fit/Pager'
import { useFitRows } from '@/components/fit/useFitRows'
import { ChipPicker } from './AreaControls'
import { AvatarStack, initialOf, toneOf, type Person } from './people'

/**
 * TEAM-PAGE-ONE-001 (Owner 2026-12-26) — «متابعة العملاء» as one row a client: who manages it (a project manager on one of
 * its projects) and who on the team reaches it, as faces. A client nobody manages comes first, marked, with the way to it.
 *
 * «Reaches» counts the members who hold every client as well as the ones it is named for: the old list read «لا أحد» for a
 * client three unrestricted managers could open.
 */
export interface CoverageRow { id: string; name: string; managers: string[]; reach: Person[] }

type Show = 'all' | 'uncovered'

export function ClientsCoverage({ rows, ar, fitted, show, onShow, clientLink }: {
  rows: CoverageRow[]; ar: boolean; fitted: boolean; show: Show; onShow: (s: Show) => void; clientLink: (id: string) => string
}) {
  const [term, setTerm] = useState('')
  const [page, setPage] = useState(1)
  const fit = useFitRows({ rowHeight: 58, reserve: 44, min: 3, max: 40, fallback: 50 })
  const uncovered = rows.filter((r) => r.managers.length === 0).length

  const listed = useMemo(() => {
    const needle = term.trim().toLowerCase()
    return [...rows]
      .filter((r) => show === 'all' || r.managers.length === 0)
      .filter((r) => needle === '' || r.name.toLowerCase().includes(needle) || r.managers.some((m) => m.toLowerCase().includes(needle)))
      .sort((a, b) => Number(a.managers.length > 0) - Number(b.managers.length > 0) || a.name.localeCompare(b.name, 'ar'))
  }, [rows, show, term])

  const per = fitted ? fit.rows : listed.length || 1
  const pages = Math.max(1, Math.ceil(listed.length / per))
  useEffect(() => { if (page > pages) setPage(pages) }, [page, pages])
  useEffect(() => setPage(1), [show, term])
  const shown = listed.slice((page - 1) * per, page * per)
  const Open = ar ? ChevronLeft : ChevronRight

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2" data-testid="team-coverage" aria-label={ar ? 'متابعة العملاء' : 'Client coverage'}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex h-9 min-w-0 flex-1 basis-52 items-center sm:max-w-xs">
          <Search size={15} className="pointer-events-none absolute start-3 text-text-muted" aria-hidden />
          <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} data-testid="coverage-search"
            placeholder={ar ? 'ابحث باسم العميل أو المدير' : 'Search a client or a manager'} aria-label={ar ? 'بحث في العملاء' : 'Search clients'}
            className="h-9 w-full min-w-0 rounded-full border border-border bg-surface ps-9 pe-3 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-500 focus:outline-none" />
        </label>
        <ChipPicker<Show> testId="coverage-show" label={ar ? 'عرض' : 'Show'} value={show} onChange={onShow} options={[
          { value: 'all', label: ar ? 'كل العملاء' : 'Every client', count: rows.length },
          { value: 'uncovered', label: ar ? 'بلا مدير' : 'No manager', count: uncovered },
        ]} />
      </div>

      <div ref={fitted ? fit.ref : undefined} className="flex min-h-0 flex-1 flex-col">
        {shown.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-text-muted" data-testid="coverage-empty">
            {show === 'uncovered' ? (ar ? 'كل عميل له مدير مشروع.' : 'Every client has a project manager.') : (ar ? 'لا نتائج.' : 'Nothing matches.')}
          </p>
        ) : (
          <ul className="grid min-h-0 grid-cols-1 content-start gap-1.5 [&>li]:min-w-0" data-testid="coverage-list">
            {shown.map((r) => {
              const managed = r.managers.length > 0
              return (
                <li key={r.id} data-testid={`coverage-${r.id}`} data-managed={managed ? 'true' : 'false'}
                  className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border px-3 py-2 ${managed ? 'border-border' : 'border-warning/50 bg-warning/5'}`}>
                  <span className="flex min-w-0 flex-1 basis-44 items-center gap-2.5">
                    <span aria-hidden className={`flex size-9 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold ${toneOf(r.id)}`}>{initialOf(r.name)}</span>
                    <span className="truncate text-sm font-bold text-text-primary" title={r.name} data-untranslatable>{r.name}</span>
                  </span>
                  <span className="flex min-w-0 basis-44 items-center gap-1.5 text-xs">
                    {managed ? (
                      <>
                        <UserCheck size={14} className="shrink-0 text-success" aria-hidden />
                        <span className="truncate font-semibold text-text-primary" title={r.managers.join('، ')} data-untranslatable>{r.managers.join('، ')}</span>
                      </>
                    ) : (
                      <span data-testid={`coverage-flag-${r.id}`} className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 font-semibold text-warning">
                        <AlertTriangle size={12} aria-hidden />{ar ? 'بلا مدير مشروع' : 'No project manager'}
                      </span>
                    )}
                  </span>
                  <span className="flex min-w-0 basis-36 items-center gap-2 text-xs text-text-secondary" data-testid={`coverage-reach-${r.id}`}>
                    <AvatarStack people={r.reach} />
                    <span className="truncate">{r.reach.length === 0 ? (ar ? 'لا أحد يصل إليه' : 'Nobody reaches it') : (ar ? `يصل إليه ${r.reach.length}` : `${r.reach.length} reach it`)}</span>
                  </span>
                  <Link to={clientLink(r.id)} data-testid={`coverage-open-${r.id}`}
                    className={`ms-auto inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold ${managed ? 'text-text-secondary hover:bg-surface-hover hover:text-text-primary' : 'bg-warning/15 text-warning hover:bg-warning/25'}`}>
                    {ar ? 'افتح العميل' : 'Open client'}<Open size={14} aria-hidden />
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {fitted && <Pager testid="coverage-pager" ar={ar} page={page} pages={pages} total={listed.length} onPage={setPage} compact hideWhenSingle />}
    </section>
  )
}
