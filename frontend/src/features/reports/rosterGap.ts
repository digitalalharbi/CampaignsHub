/**
 * REPORT-ROSTER-NO-DELIVERY-001 (Owner 2026-12-06, Razzah Avenue link) — what the count beside «كل ما نُشر خلال الفترة» leaves out.
 *
 * «1067 مادة إعلانية — معروض منها 227، و840 غير معروضة هنا» read as content the report was hiding. The 840 had no row at all in
 * the period: they did not run, and REPORT-CREATIVE-TRUTH-001 lists only what the period measured. Those are named «لم تعمل خلال
 * الفترة»; «غير معروضة هنا» stays for what a summary cut from a list that did run.
 */
export function rosterGap(listed: number, withheld: number, unmeasured: number, ar: boolean): string {
  const idle = Math.min(Math.max(0, unmeasured), withheld)
  const cut = withheld - idle
  if (ar) {
    return ` — معروض منها ${listed}` + (idle > 0 ? `، و${idle} لم تعمل خلال الفترة` : '') + (cut > 0 ? `، و${cut} غير معروضة هنا` : '')
  }

  return ` — ${listed} listed here` + (idle > 0 ? `, ${idle} had no delivery in this period` : '') + (cut > 0 ? `, ${cut} not shown` : '')
}
