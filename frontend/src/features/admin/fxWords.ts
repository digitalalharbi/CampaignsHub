const AUTHORITIES: Record<string, { ar: string; en: string }> = {
  SAMA: { ar: 'البنك المركزي السعودي', en: 'Saudi Central Bank' },
  CBUAE: { ar: 'مصرف الإمارات المركزي', en: 'Central Bank of the UAE' },
  QCB: { ar: 'مصرف قطر المركزي', en: 'Qatar Central Bank' },
  CBB: { ar: 'مصرف البحرين المركزي', en: 'Central Bank of Bahrain' },
  CBO: { ar: 'البنك المركزي العُماني', en: 'Central Bank of Oman' },
  CBJ: { ar: 'البنك المركزي الأردني', en: 'Central Bank of Jordan' },
}

/**
 * ADMIN-CODES-ON-SCREEN-001 — where a stored rate came from, in words. The row printed the ledger's value as stored:
 * «official-peg:SAMA», «manual:owner@…», «ecb_reference». An unknown source still shows as itself.
 */
export function rateSourceWord(source: string | null | undefined, ar: boolean): string {
  if (!source) return ''
  const [kind, rest = ''] = source.split(/:(.*)/s)
  if (kind === 'official-peg') {
    const a = AUTHORITIES[rest]
    return `${ar ? 'ربط رسمي' : 'Official peg'} — ${a ? (ar ? a.ar : a.en) : rest}`
  }
  if ((kind === 'manual' || kind === 'pegged') && rest !== '') return `${ar ? 'أدخله' : 'Entered by'} ${rest}`
  if (source === 'ecb_reference') return ar ? 'البنك المركزي الأوروبي' : 'European Central Bank'

  return source
}
