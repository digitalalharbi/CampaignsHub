/**
 * ADMIN-ALERT-STATUS-WORDS-001 — a status code quoted in an alert card's evidence line, said in words on screen.
 *
 * The line is written once on the server and also goes, unchanged, into the administrators' mail, which this does not touch.
 * Only a known code between «» is replaced; a gateway's own word (Moyasar's verbatim status) and anything unknown stay as sent.
 */
const WORDS: Record<string, { ar: string; en: string }> = {
  expired: { ar: 'انتهت صلاحيته', en: 'expired' },
  failed: { ar: 'تعذّر', en: 'failed' },
  pending: { ar: 'معلّقة', en: 'pending' },
  awaiting_provider_credentials: { ar: 'بانتظار مفاتيح المزوّد', en: 'waiting for the provider’s keys' },
  suppressed: { ar: 'العنوان موقوف عن الإرسال', en: 'address suppressed' },
  blocked_global_cap: { ar: 'تجاوز حد الإرسال العام', en: 'over the overall sending limit' },
  blocked_application_cap: { ar: 'تجاوز حد الطلب', en: 'over this application’s limit' },
}

// Only the «· status «code»» part of an item line; a gateway's sentence («ميسر أرسلت الحالة «…»») never matches.
const STATUS = /· (الحالة|status) «([a-z_]+)»/g

export function sayAlertStatus(line: string, ar: boolean): string {
  return line.replace(STATUS, (whole, label: string, code: string) => {
    const w = WORDS[code]
    return w ? `· ${label}: ${ar ? w.ar : w.en}` : whole
  })
}
