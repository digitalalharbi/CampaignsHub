/**
 * ADMIN-OVERVIEW-002 — what the console did, in words.
 *
 * The overview printed the audit code itself — «support.request» ten times in a row, in English, in an Arabic-first page.
 * A known code reads as a short action; an unknown one falls back to its family (a visit, a platform change), and the code
 * stays available to the reader in the row's tooltip, never as the row's text.
 */

type Words = { ar: string; en: string }

const EXACT: Record<string, Words> = {
  'support.request': { ar: 'طلب دخول لمساحة', en: 'Workspace visit requested' },
  'support.session.started': { ar: 'بدء دخول لمساحة', en: 'Workspace visit started' },
  'support.session.ended': { ar: 'إنهاء دخول لمساحة', en: 'Workspace visit ended' },
  'support.refused': { ar: 'رُفض دخول لمساحة', en: 'Workspace visit refused' },
  'support.write': { ar: 'تعديل أثناء الدخول', en: 'Change during a visit' },
  'platform.tenant.status_changed': { ar: 'تغيير حالة مساحة', en: 'Workspace status changed' },
  'platform.tenant.owner_invitation_reissued': { ar: 'إعادة إصدار دعوة المالك', en: 'Owner invitation reissued' },
  'platform.tenant.limit_set': { ar: 'تعديل حدّ مساحة', en: 'Workspace limit set' },
  'platform.tenant.capability_set': { ar: 'تعديل خاصية مساحة', en: 'Workspace feature set' },
  'platform.tenant.addon_granted': { ar: 'منح إضافة لمساحة', en: 'Add-on granted' },
  'platform.member.added': { ar: 'إضافة عضو', en: 'Member added' },
  'platform.member.invitation_reissued': { ar: 'إعادة إصدار دعوة عضو', en: 'Member invitation reissued' },
  'platform.plan.updated': { ar: 'تعديل خطة', en: 'Plan updated' },
  'platform.plan.capability_set': { ar: 'تعديل خصائص خطة', en: 'Plan features set' },
  'platform.plan_migration.scheduled': { ar: 'جدولة نقل باقة', en: 'Plan migration scheduled' },
  'platform.plan_migration.withdrawn': { ar: 'سحب نقل باقة', en: 'Plan migration withdrawn' },
  'platform.settings.updated': { ar: 'تعديل إعدادات النظام', en: 'System settings updated' },
  'platform.portal_conflict.resolved': { ar: 'حل تعارض بوابة', en: 'Portal conflict resolved' },
  'platform.ai_key.updated': { ar: 'تعديل مفتاح الذكاء الاصطناعي', en: 'AI key updated' },
  'platform.ai_key.generated': { ar: 'إنشاء مفتاح خادم الذكاء الاصطناعي', en: 'AI server key generated' },
  'platform.ai_allowance.updated': { ar: 'تعديل حصة الذكاء الاصطناعي', en: 'AI allowance updated' },
  'platform.credits.adjusted': { ar: 'تعديل رصيد استخدام', en: 'Usage credit adjusted' },
  'platform.addon.updated': { ar: 'تعديل إضافة', en: 'Add-on updated' },
  'platform.usage_meter.updated': { ar: 'تعديل عدّاد استخدام', en: 'Usage meter updated' },
  'platform.tax.edition_updated': { ar: 'تعديل ضريبة القيمة المضافة', en: 'VAT updated' },
}

/** Longest prefix first, so `platform.integration.meta` wins over `platform.integration`. */
const FAMILIES: Array<[string, Words]> = [
  ['platform.integration.meta', { ar: 'تعديل تطبيق ميتا', en: 'Meta app changed' }],
  ['platform.integration.provider', { ar: 'تعديل مزوّد تكامل', en: 'Integration provider changed' }],
  ['platform.integration', { ar: 'تعديل تكامل', en: 'Integration changed' }],
  ['platform.tenant.addon_', { ar: 'تعديل إضافة لمساحة', en: 'Workspace add-on changed' }],
  ['platform.tenant', { ar: 'تعديل مساحة', en: 'Workspace changed' }],
  ['platform.subscription', { ar: 'تعديل اشتراك', en: 'Subscription changed' }],
  ['platform.member', { ar: 'تعديل عضوية', en: 'Membership changed' }],
  ['platform.user', { ar: 'تعديل وصول مستخدم', en: 'User access changed' }],
  ['platform.capability', { ar: 'تعديل خاصية', en: 'Feature changed' }],
  ['platform.plan', { ar: 'تعديل خطة', en: 'Plan changed' }],
  ['support', { ar: 'دخول لمساحة', en: 'Workspace visit' }],
  ['platform', { ar: 'إجراء في المنصة', en: 'Platform change' }],
]

export function consoleActionLabel(code: string, ar: boolean): string {
  const exact = EXACT[code]
  if (exact) return ar ? exact.ar : exact.en
  const family = FAMILIES.find(([prefix]) => code.startsWith(prefix))
  if (family) return ar ? family[1].ar : family[1].en

  return code
}

/** Visits are a family of their own on the board: they carry a different mark from a change to the platform. */
export const isVisit = (code: string) => code.startsWith('support.')
