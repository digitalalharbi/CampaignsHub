/**
 * ADMIN-CONTROL-SAVE-001 — the reason every console change records, chosen in one press.
 *
 * Owner 2026-12-28: «لا يعمل الحفظ». The limit editor kept «حفظ» greyed until a free-text reason of five letters was typed in an
 * unlabelled box under a date field, and nothing said so. The reason stays required (it is what the audit trail is for), but the
 * usual ones are offered as choices, the box says it is required, and a press on «حفظ» without one says what is missing.
 */
const READY: Array<{ ar: string; en: string }> = [
  { ar: 'ترقية متفق عليها مع العميل', en: 'Upgrade agreed with the customer' },
  { ar: 'طلب من العميل', en: 'Requested by the customer' },
  { ar: 'تجربة مؤقتة', en: 'Temporary trial' },
  { ar: 'تخفيض حسب الاستخدام', en: 'Lowered to match usage' },
  { ar: 'تصحيح إعداد', en: 'Correcting a setting' },
]

const REASON_MIN = 5

export function ReasonPicker({ value, onChange, ar, missing, testid = 'reason', ready = READY, inputTestid, min = REASON_MIN }: {
  /** The box's own test id, where a page's earlier tests already name it; `${testid}-text` otherwise. */
  inputTestid?: string
  /** The shortest reason the endpoint takes; five unless that endpoint takes fewer. */
  min?: number
  value: string
  /** The usual reasons for this kind of change; workspace changes by default. */
  ready?: Array<{ ar: string; en: string }>
  onChange: (next: string) => void
  ar: boolean
  /** True after a save was pressed without a reason: the box says so instead of the button staying grey with no word. */
  missing?: boolean
  testid?: string
}) {
  return (
    <div data-testid={testid} className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-text-secondary">{ar ? 'السبب (مطلوب، يُسجَّل في السجل)' : 'Reason (required, recorded in the trail)'}</span>
      <div className="flex flex-wrap gap-1.5">
        {ready.map((r) => {
          const text = ar ? r.ar : r.en
          const on = value === text
          return (
            <button key={r.en} type="button" data-testid={`${testid}-ready`} aria-pressed={on} onClick={() => onChange(on ? '' : text)}
              className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${on ? 'border-brand-gold bg-brand-gold text-background' : 'border-border text-text-secondary hover:border-brand-gold/60 hover:text-text-primary'}`}>
              {text}
            </button>
          )
        })}
      </div>
      <input data-testid={inputTestid ?? `${testid}-text`} value={value} onChange={(e) => onChange(e.target.value)}
        placeholder={ar ? 'أو اكتب السبب' : 'Or type the reason'} aria-invalid={missing || undefined}
        className={`h-9 min-w-0 rounded-lg border bg-surface px-2 text-sm text-text-primary ${missing ? 'border-danger' : 'border-border'}`} />
      {missing && (
        <span data-testid={`${testid}-missing`} className="text-xs font-semibold text-danger">
          {ar ? `اختر سببًا أو اكتبه (${min} أحرف على الأقل)` : `Choose or type a reason (at least ${min} characters)`}
        </span>
      )}
    </div>
  )
}
