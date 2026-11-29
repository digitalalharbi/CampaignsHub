import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Plus, Search, Undo2 } from 'lucide-react'

export interface NameOption { id: string; name: string }

/**
 * FIN-ADD-PICKER-001 — choose from the full list, or add a new name, in the same box.
 *
 * Closed: a field showing the chosen name. Open: a search box, «+ {addLabel}» at the top, then every option filtered
 * by what is typed. «+ add» turns the same box into a text field for the new name (with a way back to the list); the
 * name is sent as typed and the server creates it once, or reuses an existing one with the same name.
 *
 * Plain elements only (button, input, ul/li with listbox roles), logical start/end for RTL and LTR, and no APIs beyond
 * what every current browser has.
 */
export function NamePicker({
  id,
  value,
  onChange,
  options,
  placeholder,
  addLabel,
  newBadge,
  searchPlaceholder,
  emptyLabel,
  backLabel,
  disabled,
  loading,
  testid,
}: {
  id: string
  value: string
  onChange: (name: string) => void
  options: NameOption[]
  placeholder: string
  addLabel: string
  newBadge: string
  searchPlaceholder: string
  emptyLabel: string
  backLabel: string
  disabled?: boolean
  loading?: boolean
  testid: string
}) {
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const newInput = useRef<HTMLInputElement>(null)
  const listId = useId()

  const known = useMemo(() => options.some((o) => o.name.trim().toLowerCase() === value.trim().toLowerCase()), [options, value])
  // A typed name that is not in the list is the «new» one, whichever way it was entered.
  const isNew = value.trim() !== '' && !known && !loading

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const sorted = [...options].sort((a, b) => a.name.localeCompare(b.name, 'ar'))
    return q === '' ? sorted : sorted.filter((o) => o.name.toLowerCase().includes(q))
  }, [options, query])

  // Close on a click outside or Escape.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('touchstart', onDown) }
  }, [open])

  useEffect(() => { if (open) { setQuery(''); setActive(0); requestAnimationFrame(() => search.current?.focus()) } }, [open])
  useEffect(() => { if (adding) requestAnimationFrame(() => newInput.current?.focus()) }, [adding])

  const pick = (name: string) => { onChange(name); setOpen(false) }
  const startAdding = () => { setAdding(true); setOpen(false); onChange(query.trim()) }

  const onListKey = (e: React.KeyboardEvent) => {
    // Row 0 is «+ add», rows 1… are the options.
    const last = filtered.length
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(last, a + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (active === 0) startAdding(); else { const o = filtered[active - 1]; if (o) pick(o.name) } }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false) }
  }

  const badge = isNew && (
    <span className="inline-flex shrink-0 rounded-[var(--radius-pill)] bg-brand-600/10 px-2 py-0.5 text-[11px] font-bold text-brand-700" data-testid={`${testid}-new`}>{newBadge}</span>
  )

  if (adding) {
    return (
      <div className="flex min-w-0 flex-col gap-1">
        <div className="relative">
          <input
            ref={newInput}
            id={id}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            autoComplete="off"
            disabled={disabled}
            placeholder={placeholder}
            data-testid={`${testid}-input`}
            className="h-11 w-full min-w-0 rounded-[11px] border border-border bg-surface ps-3 pe-24 text-sm font-semibold text-text-primary outline-none focus:border-brand-500"
          />
          <span className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2">{badge}</span>
        </div>
        <button type="button" onClick={() => { setAdding(false); onChange(''); setOpen(true) }} className="inline-flex w-fit items-center gap-1 text-[11px] font-bold text-brand-700 touch-exempt" data-testid={`${testid}-back`}>
          <Undo2 className="h-3 w-3" aria-hidden /> {backLabel}
        </button>
      </div>
    )
  }

  return (
    <div ref={root} className="relative min-w-0">
      <button
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        data-testid={`${testid}-toggle`}
        className={`flex h-11 w-full min-w-0 items-center justify-between gap-2 rounded-[11px] border bg-surface px-3 text-start text-sm font-semibold outline-none transition-colors disabled:opacity-50 ${open ? 'border-brand-500' : 'border-border hover:border-border-strong'}`}
      >
        <span className={`min-w-0 truncate ${value ? 'text-text-primary' : 'text-text-muted'}`}>{value || placeholder}</span>
        <span className="flex shrink-0 items-center gap-1.5">{badge}<ChevronDown className={`h-4 w-4 text-text-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden /></span>
      </button>

      {open && (
        <div className="absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-[12px] border border-border bg-surface shadow-[var(--shadow-large)]" data-testid={`${testid}-panel`}>
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search className="h-4 w-4 shrink-0 text-text-muted" aria-hidden />
            <input
              ref={search}
              value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(filtered.length > 0 ? 1 : 0) }}
              onKeyDown={onListKey}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              aria-controls={listId}
              aria-activedescendant={`${listId}-${active}`}
              autoComplete="off"
              data-testid={`${testid}-search`}
              className="h-10 w-full min-w-0 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
            />
          </div>
          <ul id={listId} role="listbox" className="max-h-56 overflow-y-auto overscroll-contain py-1">
            <li
              id={`${listId}-0`}
              role="option"
              aria-selected={active === 0}
              onMouseDown={(e) => e.preventDefault()}
              onClick={startAdding}
              onMouseEnter={() => setActive(0)}
              data-testid={`${testid}-add`}
              className={`flex cursor-pointer items-center gap-2 border-b border-border px-3 py-2 text-sm font-extrabold text-brand-700 ${active === 0 ? 'bg-brand-600/10' : ''}`}
            >
              <Plus className="h-4 w-4" aria-hidden />
              {addLabel}{query.trim() ? <span className="min-w-0 truncate font-semibold text-text-secondary">«{query.trim()}»</span> : null}
            </li>
            {filtered.map((o, i) => (
              <li
                key={o.id}
                id={`${listId}-${i + 1}`}
                role="option"
                aria-selected={o.name === value}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o.name)}
                onMouseEnter={() => setActive(i + 1)}
                data-testid={`${testid}-option`}
                className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm ${active === i + 1 ? 'bg-surface-hover' : ''} ${o.name === value ? 'font-bold text-text-primary' : 'text-text-secondary'}`}
              >
                <span className="min-w-0 truncate">{o.name}</span>
                {o.name === value && <Check className="h-4 w-4 shrink-0 text-brand-600" aria-hidden />}
              </li>
            ))}
            {filtered.length === 0 && <li className="px-3 py-3 text-center text-xs text-text-muted">{loading ? '…' : emptyLabel}</li>}
          </ul>
        </div>
      )}
    </div>
  )
}
