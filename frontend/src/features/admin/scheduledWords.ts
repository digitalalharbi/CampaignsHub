import { countedAr, minutes as countedMinutes, hours as countedHours } from '@/lib/counted'

/**
 * ADMIN-SCHEDULED-BOARD-001 — a scheduled command said in words, and the part of the system it serves.
 *
 * The board printed the command's signature («notifications:v2-review-sweep») and its cron expression («*\/5 * * * *») as
 * the row's name. Both stay one hover away for whoever reads them; the name is what the command does. A command this
 * file does not know is shown by its signature, never hidden, so a new one is still visible.
 */
export type ScheduledArea = 'sync' | 'notify' | 'reports' | 'money' | 'agents' | 'upkeep'

export const AREA_WORDS: Record<ScheduledArea, { ar: string; en: string }> = {
  sync: { ar: 'المزامنة', en: 'Sync' },
  notify: { ar: 'التنبيهات والإشعارات', en: 'Alerts & notices' },
  reports: { ar: 'التقارير والتحليلات', en: 'Reports & analytics' },
  money: { ar: 'المالية والاشتراكات', en: 'Money & subscriptions' },
  agents: { ar: 'الوكلاء والأتمتة', en: 'Agents & automation' },
  upkeep: { ar: 'الصيانة والتنظيف', en: 'Upkeep' },
}

const W = (area: ScheduledArea, ar: string, en: string) => ({ area, ar, en })

const COMMANDS: Record<string, { area: ScheduledArea; ar: string; en: string }> = {
  'integrations:sync': W('sync', 'مزامنة المنصات الإعلانية', 'Sync the ad platforms'),
  'integrations:sync-structure': W('sync', 'مزامنة هيكل الحملات', 'Sync the campaign structure'),
  'integrations:refresh-tokens': W('sync', 'تجديد تفويضات المنصات', 'Renew platform authorisations'),
  'integrations:close-abandoned-runs': W('sync', 'إغلاق المزامنات المعلّقة', 'Close stalled sync runs'),
  'integrations:sweep-abandoned': W('sync', 'إخفاء الربط غير المكتمل', 'Hide unfinished connections'),
  'measurement:sync': W('sync', 'مزامنة بيانات الموقع', 'Sync website measurement'),
  'social:sync': W('sync', 'مزامنة الحسابات الاجتماعية', 'Sync social accounts'),
  'commerce:sync': W('sync', 'مزامنة المتاجر', 'Sync the stores'),
  'commerce:read-order-sources': W('sync', 'قراءة مصادر الطلبات', 'Read order sources'),
  'webhooks:reconcile': W('sync', 'مطابقة طلبات المتاجر', 'Reconcile store orders'),
  'fx:rates': W('sync', 'جلب أسعار الصرف', 'Fetch exchange rates'),
  'geoip:refresh': W('sync', 'تحديث قاعدة المواقع الجغرافية', 'Refresh the location database'),

  'alerts:evaluate': W('notify', 'فحص التنبيهات', 'Evaluate alerts'),
  'notifications:send-alerts': W('notify', 'إرسال التنبيهات العاجلة', 'Send urgent alerts'),
  'notifications:send-digests': W('notify', 'إرسال الملخصات الدورية', 'Send the periodic digests'),
  'notifications:send-spend-summaries': W('notify', 'إرسال ملخص الإنفاق', 'Send the spend summary'),
  'notifications:retry-failed': W('notify', 'إعادة إرسال الملخصات المتعثرة', 'Retry failed digests'),
  'notifications:flush-deferred-push': W('notify', 'إرسال الإشعارات المؤجلة', 'Send held push notices'),
  'notifications:v2-send': W('notify', 'إرسال دفعة الإشعارات', 'Send a batch of notices'),
  'notifications:v2-digests': W('notify', 'تجهيز ملخصات المستلمين الخارجيين', 'Queue external digests'),
  'notifications:v2-external-events': W('notify', 'رصد أحداث المشاريع للمستلمين الخارجيين', 'Detect events for external recipients'),
  'notifications:v2-consent-sweep': W('notify', 'متابعة موافقات المستلمين الخارجيين', 'Follow up external consent'),
  'notifications:v2-review-sweep': W('notify', 'تجاوز الرسائل التي لم تُراجع', 'Skip unreviewed held messages'),
  'notifications:v2-internal-scan': W('notify', 'رصد ما يحتاج متابعة داخلية', 'Scan for internal follow-ups'),
  'notifications:v2-morning-brief': W('notify', 'إرسال الموجز الصباحي', 'Send the morning brief'),
  'notifications:v2-grace-heads-up': W('notify', 'تنبيه قرب انتهاء مهلة الباقة', 'Warn of an ending plan grace'),
  'platform:payment-alerts': W('notify', 'تنبيهات الدفع والتسجيل للمنصة', 'Payment and sign-up alerts'),
  'requests:evaluate-sla': W('notify', 'مراقبة مهلة الطلبات', 'Watch request deadlines'),
  'delivery:remind': W('notify', 'تذكير مراجعي التسليم', 'Remind delivery reviewers'),

  'reports:dispatch-scheduled': W('reports', 'إرسال التقارير المجدولة', 'Send scheduled reports'),
  'reports:send-mail-schedules': W('reports', 'إرسال تقارير البريد المجدولة', 'Send scheduled report mail'),
  'reports:warm-live-links': W('reports', 'تجهيز الروابط الحية مسبقًا', 'Warm the live report links'),
  'analytics:build-snapshots': W('reports', 'تجهيز لقطات التحليلات', 'Build analytics snapshots'),
  'store:warm-answers': W('reports', 'تجهيز إجابات المتجر مسبقًا', 'Warm the store answers'),
  'delivery:prepare-weekly': W('reports', 'تجهيز التسليم الأسبوعي', 'Prepare the weekly delivery'),
  'creatives:backfill-covers': W('reports', 'استكمال أغلفة المحتوى', 'Backfill content covers'),

  'funding:refresh': W('money', 'تحديث صرف الميزانيات', 'Refresh budget spend'),
  'funding:close-month': W('money', 'إقفال شهر الميزانيات', 'Close the budget month'),
  'subscriptions:lifecycle': W('money', 'تجديد الاشتراكات وانتهاؤها', 'Renew and end subscriptions'),
  'subscriptions:reconcile-payments': W('money', 'مطابقة المدفوعات', 'Reconcile payments'),
  'seats:reconcile': W('money', 'مطابقة مقاعد الحسابات الإعلانية', 'Reconcile ad-account seats'),
  'fx:monitor': W('money', 'مراقبة أسعار الصرف', 'Watch exchange rates'),

  'automation:evaluate': W('agents', 'تطبيق قواعد الأتمتة', 'Apply automation rules'),
  'agents:run-routines': W('agents', 'تشغيل مهام الوكلاء', 'Run agent routines'),
  'agents:protect-budgets': W('agents', 'حماية الميزانيات', 'Protect budgets'),
  'agents:optimize-continuously': W('agents', 'التحسين المستمر للحملات', 'Optimise continuously'),
  'agents:advance-rebalances': W('agents', 'متابعة خطط إعادة التوزيع', 'Advance rebalance plans'),
  'agents:expire-proposals': W('agents', 'إنهاء الاقتراحات المنتهية', 'Expire stale proposals'),

  'integrations:prune-raw': W('upkeep', 'تنظيف البيانات الخام القديمة', 'Prune old raw data'),
  'lifecycle:purge-expired': W('upkeep', 'حذف المشاريع المنتهية من المحذوفات', 'Purge expired trashed projects'),
  'requests:prune-uploads': W('upkeep', 'تنظيف مرفقات الطلبات', 'Prune request uploads'),
  'forms:purge-evidence': W('upkeep', 'تنظيف مرفقات النماذج', 'Purge form evidence'),
  'commerce:purge-uninstalled': W('upkeep', 'حذف بيانات المتاجر المُزالة', 'Purge uninstalled stores'),
  'agents:purge-chat': W('upkeep', 'تنظيف محادثات المساعد', 'Purge assistant chats'),
  'ops:perf-check': W('upkeep', 'فحص سرعة النظام', 'Check system speed'),
}

/** What the command does, in words; its signature when this build does not know it. */
export function commandName(command: string, ar: boolean): string {
  const w = COMMANDS[command]
  return w ? (ar ? w.ar : w.en) : command
}

/** The part of the system a command serves; upkeep for one this build does not know. */
export function commandArea(command: string): ScheduledArea {
  return COMMANDS[command]?.area ?? 'upkeep'
}

/**
 * «كل 5 دقائق», not «*\/5 * * * *». The shapes the schedule actually uses; anything else is returned as written, so an
 * unusual expression is shown rather than misread.
 */
export function cadenceWords(expression: string, ar: boolean): string {
  const [m, h, dom, mon, dow] = expression.trim().split(/\s+/)
  if ([m, h, dom, mon, dow].some((x) => x === undefined)) return expression
  const every = (x: string) => /^\*\/(\d+)$/.exec(x)?.[1]
  const fixed = (x: string) => /^\d+$/.test(x)
  const any = (x: string) => x === '*'

  if (any(m) && any(h) && any(dom) && any(mon) && any(dow)) return ar ? 'كل دقيقة' : 'Every minute'
  const em = every(m)
  if (em && any(h) && any(dom) && any(mon) && any(dow)) {
    const n = Number(em)
    return ar ? `كل ${countedMinutes(n, 'ar')}` : `Every ${n} minutes`
  }
  // «7,22,37,52 * * * *» is every 15 minutes: an even list of minutes across the hour.
  const list = (x: string) => (/^\d+(,\d+)+$/.test(x) ? x.split(',').map(Number) : null)
  const lm = list(m)
  if (lm && any(h) && any(dom) && any(mon) && any(dow)) {
    const step = 60 / lm.length
    if (Number.isInteger(step) && lm.every((v, i) => i === 0 || v - lm[i - 1] === step)) {
      return ar ? `كل ${countedMinutes(step, 'ar')}` : `Every ${step} minutes`
    }
  }
  if (fixed(m) && any(h) && any(dom) && any(mon) && any(dow)) return ar ? 'كل ساعة' : 'Hourly'
  const lh = list(h)
  if (fixed(m) && lh && any(dom) && any(mon) && any(dow)) {
    return ar ? `${countedAr(lh.length, { one: 'مرة', two: 'مرتان', few: 'مرات', many: 'مرة' })} يوميًا` : `${lh.length} times a day`
  }
  const eh = every(h)
  if (fixed(m) && eh && any(dom) && any(mon) && any(dow)) {
    const n = Number(eh)
    return ar ? `كل ${countedHours(n, 'ar')}` : `Every ${n} hours`
  }
  if (fixed(m) && fixed(h) && any(dom) && any(mon) && any(dow)) return ar ? 'يوميًا' : 'Daily'
  if (fixed(m) && fixed(h) && any(dom) && any(mon) && fixed(dow)) return ar ? 'أسبوعيًا' : 'Weekly'
  if (fixed(m) && fixed(h) && fixed(dom) && any(mon) && any(dow)) return ar ? 'شهريًا' : 'Monthly'

  return expression
}
