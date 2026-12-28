import { useQuery } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { fetchApprovedNotes, type ApprovedNoteText } from './api'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { InfoTip } from '@/components/fit/InfoTip'
import { useUi } from '@/stores/ui'

/**
 * ADMIN-PORTAL-NOTES-001 — «ملاحظات البوابات» in the platform console: the approved notes themselves, read-only.
 *
 * The tab mounted the workspace's disclaimer editor. With no workspace in the session the server refused it and the tab
 * stayed a grey skeleton for ever; during a visit it edited the visited workspace's override while looking like a platform
 * setting. These texts are the Owner's approved wording (docs/rules/approved-notes.md), changed only in code, and each
 * workspace overrides them for its own clients from its own settings — so the console shows them, where each one is read,
 * and changes nothing.
 */
const NAMES: Record<string, { ar: string; en: string; whereAr: string; whereEn: string }> = {
  full: { ar: 'الملاحظة الكاملة', en: 'Full note', whereAr: 'التقارير المشتركة وملفات PDF', whereEn: 'Shared reports and PDFs' },
  short: { ar: 'الملاحظة المختصرة', en: 'Short note', whereAr: 'اللوحات والتحليلات والروابط الحية', whereEn: 'Dashboards, analytics and live links' },
  freshness: { ar: 'ملاحظة تحديث البيانات', en: 'Data freshness', whereAr: 'بجانب آخر مزامنة', whereEn: 'Beside the last sync' },
  methodology: { ar: 'المنهجية', en: 'Methodology', whereAr: 'صفحة المنهجية في التقرير', whereEn: 'The report’s methodology' },
  operational: { ar: 'الملاحظة التشغيلية', en: 'Operational note', whereAr: 'ختام رسائل الملخصات والتنبيهات', whereEn: 'Closing digests and alerts' },
  figures_notes: { ar: 'ملاحظات الأرقام المالية', en: 'Money figures notes', whereAr: 'كل ملخص ورسالة وملف فيه مبالغ', whereEn: 'Every summary, mail and file with money' },
  money_unit: { ar: 'عملة المبالغ', en: 'Money unit', whereAr: 'الرسائل التشغيلية', whereEn: 'Operational messages' },
  objectives: { ar: 'ملاحظات حسب الهدف', en: 'Notes by objective', whereAr: 'تقارير الهدف المطابق فقط', whereEn: 'Matching objective reports only' },
}
const OBJECTIVES: Record<string, { ar: string; en: string }> = {
  sales: { ar: 'المبيعات', en: 'Sales' },
  awareness: { ar: 'الوعي', en: 'Awareness' },
  leads: { ar: 'العملاء المحتملون', en: 'Leads' },
  traffic: { ar: 'الزيارات', en: 'Traffic' },
  app_installs: { ar: 'تثبيت التطبيق', en: 'App installs' },
}
const SLOTS: Record<string, { ar: string; en: string }> = {
  what: { ar: 'اسم الملف أو الرسالة', en: 'the file or message' },
  sources: { ar: 'المنصات', en: 'the platforms' },
}

type Text = { ar?: ApprovedNoteText; en?: ApprovedNoteText }
const isText = (v: unknown): v is Text => typeof v === 'object' && v !== null && ('ar' in v || 'en' in v)

/** A line with its placeholders («{sources}») drawn as a small chip that says what fills them. */
function Line({ text, ar }: { text: string; ar: boolean }) {
  return (
    <>
      {text.split(/(\{\w+\})/).map((part, i) => {
        const slot = /^\{(\w+)\}$/.exec(part)?.[1]
        if (!slot) return <span key={i}>{part}</span>
        const w = SLOTS[slot]
        return <span key={i} className="mx-0.5 rounded bg-brand-primary-soft px-1.5 py-0.5 text-xs font-semibold text-brand-600">{w ? (ar ? w.ar : w.en) : slot}</span>
      })}
    </>
  )
}

function Body({ value, dir, ar }: { value: ApprovedNoteText | undefined; dir: 'rtl' | 'ltr'; ar: boolean }) {
  if (value === undefined) return null
  const lines = Array.isArray(value) ? value : [value]
  return (
    <div dir={dir} className="flex flex-col gap-1 rounded-xl bg-surface-secondary px-3 py-2 text-sm leading-7 text-text-primary">
      {lines.map((l, i) => <p key={i}><Line text={l} ar={ar} /></p>)}
    </div>
  )
}

export function PortalNotesTab() {
  const ar = useUi((s) => s.locale) === 'ar'
  const query = useQuery({ queryKey: ['admin', 'approved-notes'], queryFn: fetchApprovedNotes })

  if (query.isPending) return <div className="grid gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>
  if (query.isError || !query.data) {
    return <ErrorState error={query.error} ar={ar} title={ar ? 'تعذّر تحميل الملاحظات.' : 'The notes could not be loaded.'} onRetry={() => void query.refetch()} />
  }

  const entries = Object.entries(query.data.sections)

  return (
    <div className="flex flex-col gap-4" data-testid="portal-notes">
      <p className="inline-flex w-fit items-center gap-1 rounded-full bg-surface-secondary px-3 py-1 text-xs font-semibold text-text-secondary">
        <Lock size={13} aria-hidden />
        {ar ? 'نصوص معتمدة — للقراءة فقط' : 'Approved wording — read only'}
        <InfoTip testid="portal-notes-readonly" label={ar ? 'لماذا لا تُعدَّل من هنا' : 'Why they are not edited here'}
          text={ar
            ? 'هذه صياغة المالك المعتمدة، وتتغير في النظام نفسه بقراره. كل مساحة عمل تخصص ملاحظاتها لعملائها ومشاريعها من إعداداتها.'
            : 'This is the Owner’s approved wording, changed in the product itself by his decision. Each workspace adjusts its notes for its own clients and projects in its own settings.'} />
      </p>

      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 [&>*]:min-w-0 md:[&>*:last-child:nth-child(odd)]:col-span-2">
        {entries.map(([key, value]) => {
          const name = NAMES[key]
          return (
            <li key={key} data-testid={`portal-note-${key}`} className={`flex flex-col gap-2.5 rounded-2xl border border-border bg-surface p-4 ${key === 'objectives' ? 'md:col-span-2' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-heading text-sm font-bold text-text-primary">{name ? (ar ? name.ar : name.en) : key}</h3>
                {name && <span className="rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-semibold text-text-secondary">{ar ? name.whereAr : name.whereEn}</span>}
              </div>
              {isText(value) ? (
                <>
                  <Body value={value.ar} dir="rtl" ar={ar} />
                  <Body value={value.en} dir="ltr" ar={ar} />
                </>
              ) : (
                <div className="grid grid-cols-1 gap-2 lg:grid-cols-2 [&>*]:min-w-0">
                  {Object.entries(value).filter(([, v]) => isText(v)).map(([sub, v]) => (
                    <div key={sub} data-testid={`portal-note-${key}-${sub}`} className="flex flex-col gap-1.5">
                      <p className="text-xs font-semibold text-text-muted">{OBJECTIVES[sub] ? (ar ? OBJECTIVES[sub].ar : OBJECTIVES[sub].en) : sub}</p>
                      <Body value={(v as Text)[ar ? 'ar' : 'en']} dir={ar ? 'rtl' : 'ltr'} ar={ar} />
                    </div>
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
