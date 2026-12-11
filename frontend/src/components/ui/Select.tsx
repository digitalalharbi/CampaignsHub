import { Children, Fragment, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent, type ReactElement, type ReactNode, type SelectHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import { controlClass } from './Field'

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

/**
 * NO-SELECT-SHARED-001 (Owner: no dropdown list anywhere in the product — every choice is something you press).
 *
 * Same props and the same `onChange(event)` contract the native select had, so no caller changes shape:
 *  - a short list (up to {@link CHIP_LIMIT} options) is a row of chips, the chosen one pressed;
 *  - a longer list is one pill that opens a panel of press-able choices under it (a sheet on a phone), closed by a pick,
 *    a press outside, Escape or a scroll — never the browser's own list.
 */
export const CHIP_LIMIT = 5

interface SelectProps {
  options: SelectOption[]
  placeholder?: string
  value?: string | number
  defaultValue?: string | number
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void
  id?: string
  name?: string
  disabled?: boolean
  required?: boolean
  className?: string
  title?: string
  dir?: 'ltr' | 'rtl' | 'auto'
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-invalid'?: boolean | 'true' | 'false'
  'data-testid'?: string
}

/** The event a caller of the old native select reads: `e.target.value` and `e.target.name`. */
function changeEvent(value: string, name: string | undefined): ChangeEvent<HTMLSelectElement> {
  const target = { value, name: name ?? '' }
  return { target, currentTarget: target, type: 'change' } as unknown as ChangeEvent<HTMLSelectElement>
}

function useChoice(props: SelectProps) {
  const controlled = props.value !== undefined
  const [inner, setInner] = useState(String(props.defaultValue ?? ''))
  const current = controlled ? String(props.value) : inner
  const pick = (v: string) => {
    if (props.disabled) return
    if (!controlled) setInner(v)
    props.onChange?.(changeEvent(v, props.name))
  }
  return { current, pick }
}

/** A `<label for=id>` names the group the way it named the native select. */
function useLabelledBy(id: string | undefined, explicit: string | undefined) {
  const [labelled, setLabelled] = useState<string | undefined>(explicit)
  useEffect(() => {
    if (explicit || !id) return
    const label = document.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(id)}"]`)
    if (!label) return
    if (!label.id) label.id = `${id}-label`
    setLabelled(label.id)
  }, [id, explicit])
  return labelled
}

export function Select(props: SelectProps) {
  const { options, placeholder, className = '', disabled, name, id, title, dir } = props
  const { current, pick } = useChoice(props)
  const generated = useId()
  const labelledBy = useLabelledBy(id, props['aria-labelledby'])
  const testid = props['data-testid']
  const hidden = name ? <input type="hidden" name={name} value={current} readOnly /> : null

  if (options.length <= CHIP_LIMIT) {
    return (
      <div
        id={id}
        role="radiogroup"
        dir={dir}
        title={title}
        aria-label={props['aria-label']}
        aria-labelledby={labelledBy}
        aria-invalid={props['aria-invalid']}
        aria-disabled={disabled || undefined}
        data-testid={testid}
        className={`flex flex-wrap items-center gap-1.5 ${className}`}
      >
        {hidden}
        {options.map((o) => {
          const on = o.value === current
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              data-value={o.value}
              data-testid={testid ? `${testid}-${o.value}` : undefined}
              onClick={() => pick(o.value)}
              className={`min-h-[40px] rounded-full border px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${on ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border bg-surface text-text-secondary hover:border-border-strong hover:text-text-primary'}`}
            >
              {o.label}
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <PillSelect
      triggerId={id ?? generated}
      options={options}
      placeholder={placeholder}
      current={current}
      pick={pick}
      disabled={disabled}
      className={className}
      title={title}
      dir={dir}
      testid={testid}
      ariaLabel={props['aria-label']}
      ariaLabelledBy={props['aria-labelledby']}
      invalid={props['aria-invalid']}
    >
      {hidden}
    </PillSelect>
  )
}

interface Place { top: number; left: number; width: number; sheet: boolean; up: boolean }

/** One pill, one panel of buttons. Shared by `Select` and every place that used to draw its own native list. */
export function PillSelect({
  triggerId, options, placeholder, current, pick, disabled, className = '', title, dir, testid, ariaLabel, ariaLabelledBy, invalid, variant = 'field', children,
}: {
  triggerId: string
  options: SelectOption[]
  placeholder?: string
  current: string
  pick: (v: string) => void
  disabled?: boolean
  className?: string
  title?: string
  dir?: 'ltr' | 'rtl' | 'auto'
  testid?: string
  ariaLabel?: string
  ariaLabelledBy?: string
  invalid?: boolean | 'true' | 'false'
  /** `field` is a form field; `compact` a small pill (rows per page); `bare` leaves every look to `className` (filter bars). */
  variant?: 'field' | 'compact' | 'bare'
  children?: ReactNode
}) {
  const btn = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<Place | null>(null)
  const open = place !== null
  const chosen = options.find((o) => o.value === current)

  const measure = useCallback(() => {
    const el = btn.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    if (vw < 640) { setPlace({ top: 0, left: 12, width: vw - 24, sheet: true, up: false }); return }
    const w = Math.max(r.width, 200)
    const rtl = getComputedStyle(el).direction === 'rtl'
    const start = rtl ? r.right - w : r.left
    const left = Math.max(8, Math.min(start, vw - w - 8))
    const below = vh - r.bottom
    setPlace({ top: below < 260 && r.top > below ? r.top : r.bottom, left, width: Math.min(w, vw - 16), sheet: false, up: below < 260 && r.top > below })
  }, [])

  const close = useCallback(() => setPlace(null), [])

  // A `change` event on the control (assistive tools, form restore, a test driving it) picks that value, the way it did on the
  // native select; the button's own `value` is the current choice, so a read of `.value` still answers.
  const latest = useRef({ pick, current })
  latest.current = { pick, current }
  useEffect(() => {
    const el = btn.current
    if (!el) return
    const onChange = () => { if (el.value !== latest.current.current) latest.current.pick(el.value) }
    el.addEventListener('change', onChange)
    return () => el.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    if (!open) return
    const away = (e: Event) => {
      const n = e.target as Node
      if (!btn.current?.contains(n) && !panel.current?.contains(n)) close()
    }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    // The page scrolling under an open panel moves the panel with the pill, it does not close it (a click scrolls its target into view).
    const scroll = (e: Event) => { if (!panel.current?.contains(e.target as Node)) measure() }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc)
      window.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', close)
    }
  }, [open, close, measure])

  // Bring the chosen choice into view when the panel opens.
  useLayoutEffect(() => {
    if (open) panel.current?.querySelector('[aria-checked="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [open])

  const sizeClass = variant === 'compact'
    ? 'min-h-[32px] rounded-full border border-border bg-surface px-3 text-sm font-semibold text-text-primary hover:border-border-strong'
    : variant === 'bare' ? '' : `${controlClass} justify-between text-start`

  return (
    <>
      <button
        ref={btn}
        id={triggerId}
        type="button"
        dir={dir}
        title={title}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${triggerId}-listbox` : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={invalid}
        data-testid={testid}
        value={current}
        data-value={current}
        onClick={() => (open ? close() : measure())}
        className={`flex cursor-pointer items-center gap-2 ${sizeClass} ${className}`}
      >
        <span className={`min-w-0 flex-1 truncate ${chosen ? '' : 'text-text-muted'}`}>{chosen ? chosen.label : placeholder ?? ''}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-text-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {children}
      {open && place && createPortal(
        <div
          ref={panel}
          className="fixed z-[80]"
          style={place.sheet ? { left: place.left, width: place.width, bottom: 12 } : { left: place.left, width: place.width, ...(place.up ? { bottom: window.innerHeight - place.top } : { top: place.top }) }}
        >
          <div id={`${triggerId}-listbox`} role="listbox" aria-labelledby={triggerId} dir={dir} className="max-h-[60vh] overflow-y-auto rounded-xl border border-border bg-surface p-1">
            {options.map((o) => {
              const on = o.value === current
              return (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={on}
                  aria-checked={on}
                  data-value={o.value}
                  data-testid={testid ? `${testid}-${o.value}` : undefined}
                  disabled={o.disabled}
                  onClick={() => { pick(o.value); close() }}
                  className={`flex w-full disabled:cursor-not-allowed disabled:opacity-50 min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-semibold ${on ? 'bg-brand-500/10 text-text-primary' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}
                >
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {on && <Check className="h-4 w-4 shrink-0 text-brand-500" aria-hidden />}
                </button>
              )
            })}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

/** The text of an `<option>`'s children: strings and numbers joined, elements ignored. */
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children)
  return ''
}

/** `<option>` / `<optgroup>` children, fragments and mapped arrays, read as plain options. */
function optionsOf(children: ReactNode): SelectOption[] {
  const out: SelectOption[] = []
  const walk = (nodes: ReactNode) => {
    Children.forEach(nodes, (child) => {
      if (!isValidElement(child)) return
      const el = child as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>
      if (el.type === 'option') {
        const label = textOf(el.props.children)
        out.push({ value: el.props.value === undefined ? label : String(el.props.value), label, disabled: el.props.disabled })
      } else if (el.type === 'optgroup' || el.type === Fragment) walk(el.props.children)
    })
  }
  walk(children)
  return out
}

type ChoiceProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size' | 'multiple'>

/**
 * NO-SELECT-SHARED-001 — the native `<ChoiceSelect>` of a page, drawn as one pill and a panel of buttons, with the page's own
 * `<option>` children, `value` and `onChange(e)` untouched. The pill keeps the select's own `className`, so layout holds.
 */
export function ChoiceSelect({ children, value, defaultValue, onChange, className = '', id, name, disabled, title, dir, ...rest }: ChoiceProps) {
  const options = optionsOf(children)
  const generated = useId()
  const controlled = value !== undefined
  const [inner, setInner] = useState(String(defaultValue ?? options[0]?.value ?? ''))
  const current = controlled ? String(value) : inner
  const pick = (v: string) => {
    if (disabled) return
    if (!controlled) setInner(v)
    onChange?.(changeEvent(v, name))
  }
  const labelledBy = useLabelledBy(id, rest['aria-labelledby'])
  return (
    <PillSelect
      variant="bare"
      triggerId={id ?? generated}
      options={options}
      current={current}
      pick={pick}
      disabled={disabled}
      className={`min-w-0 ${className}`}
      title={title}
      dir={dir === 'ltr' || dir === 'rtl' || dir === 'auto' ? dir : undefined}
      testid={rest['data-testid' as keyof typeof rest] as string | undefined}
      ariaLabel={rest['aria-label']}
      ariaLabelledBy={labelledBy}
      invalid={rest['aria-invalid'] === 'grammar' || rest['aria-invalid'] === 'spelling' ? true : rest['aria-invalid']}
    >
      {name ? <input type="hidden" name={name} value={current} readOnly /> : null}
    </PillSelect>
  )
}
