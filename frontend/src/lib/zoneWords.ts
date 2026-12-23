/**
 * A reporting clock said as its city — «بتوقيت الرياض» — never a raw IANA name such as «Asia/Riyadh» on a client surface
 * (Owner 2026-12-18: no technical lines; 2026-12-23: the zone printed raw in the store funnel, the heat map and the report footer).
 * The zone itself stays available to a reader in the element's title.
 */
const ZONE_CITY: Record<string, { ar: string; en: string }> = {
  'Asia/Riyadh': { ar: 'الرياض', en: 'Riyadh' }, 'Asia/Dubai': { ar: 'دبي', en: 'Dubai' }, 'Asia/Kuwait': { ar: 'الكويت', en: 'Kuwait' },
  'Asia/Qatar': { ar: 'الدوحة', en: 'Doha' }, 'Asia/Bahrain': { ar: 'المنامة', en: 'Manama' }, 'Asia/Muscat': { ar: 'مسقط', en: 'Muscat' },
  'Africa/Cairo': { ar: 'القاهرة', en: 'Cairo' }, 'Asia/Amman': { ar: 'عمّان', en: 'Amman' }, 'Europe/London': { ar: 'لندن', en: 'London' },
  UTC: { ar: 'UTC', en: 'UTC' }, 'Etc/UTC': { ar: 'UTC', en: 'UTC' },
}

export function zoneCity(zone: string, ar: boolean): string {
  return ZONE_CITY[zone]?.[ar ? 'ar' : 'en'] ?? zone.split('/').pop()?.replace(/_/g, ' ') ?? zone
}

export function zoneWords(zone: string, ar: boolean): string {
  const city = zoneCity(zone, ar)

  return ar ? `بتوقيت ${city}` : `${city} time`
}
