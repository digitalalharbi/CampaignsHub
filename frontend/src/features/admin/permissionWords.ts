/**
 * ADMIN-PERMISSIONS-WORDS-001 — a permission key said in words.
 *
 * The console's catalogue printed «ai.manage» and «alerts.view» under a group named «ai». A key is
 * `<area>.<action>`; the area is named as the product names it and the action as a verb. A key this file does not know
 * keeps its own spelling, so a new permission is still visible rather than hidden.
 */
const AREAS: Record<string, { ar: string; en: string }> = {
  clients: { ar: 'العملاء', en: 'Clients' },
  leads: { ar: 'العملاء المحتملون', en: 'Leads' },
  budget: { ar: 'حدود الصرف', en: 'Spend limits' },
  funding: { ar: 'الميزانيات', en: 'Budgets' },
  proposals: { ar: 'عروض الأسعار', en: 'Quotes' },
  campaigns: { ar: 'الحملات', en: 'Campaigns' },
  content: { ar: 'المحتوى', en: 'Content' },
  integrations: { ar: 'التكاملات', en: 'Integrations' },
  connections: { ar: 'الاتصالات', en: 'Connections' },
  analytics: { ar: 'التحليلات', en: 'Analytics' },
  reports: { ar: 'التقارير', en: 'Reports' },
  alerts: { ar: 'التنبيهات', en: 'Alerts' },
  branding: { ar: 'الهوية', en: 'Branding' },
  billing: { ar: 'الفواتير', en: 'Invoices' },
  subscriptions: { ar: 'الاشتراك', en: 'Subscription' },
  drive: { ar: 'الملفات', en: 'Files' },
  messaging: { ar: 'المحادثات', en: 'Conversations' },
  automations: { ar: 'الأتمتة', en: 'Automation' },
  users: { ar: 'الفريق', en: 'Team' },
  audit: { ar: 'سجل التدقيق', en: 'Audit log' },
  settings: { ar: 'الإعدادات', en: 'Settings' },
  workspaces: { ar: 'مساحات العمل', en: 'Workspaces' },
  projects: { ar: 'المشاريع', en: 'Projects' },
  ai: { ar: 'المساعد الذكي', en: 'AI assistant' },
  notifications: { ar: 'الإشعارات', en: 'Notifications' },
  tasks: { ar: 'المهام', en: 'Tasks' },
  influencers: { ar: 'المؤثرون', en: 'Influencers' },
  requests: { ar: 'الطلبات', en: 'Requests' },
  taxonomies: { ar: 'التصنيفات', en: 'Taxonomies' },
  options: { ar: 'خيارات التصنيفات', en: 'Taxonomy options' },
}

const ACTIONS: Record<string, { ar: string; en: string }> = {
  view: { ar: 'عرض', en: 'View' },
  view_all: { ar: 'عرض الكل', en: 'View all' },
  'view.all': { ar: 'عرض الكل', en: 'View all' },
  manage: { ar: 'إدارة', en: 'Manage' },
  create: { ar: 'إنشاء', en: 'Create' },
  update: { ar: 'تعديل', en: 'Edit' },
  delete: { ar: 'حذف', en: 'Delete' },
  archive: { ar: 'أرشفة', en: 'Archive' },
  restore: { ar: 'استعادة', en: 'Restore' },
  purge: { ar: 'حذف نهائي', en: 'Delete for good' },
  move: { ar: 'نقل', en: 'Move' },
  approve: { ar: 'اعتماد', en: 'Approve' },
  reject: { ar: 'رفض', en: 'Reject' },
  export: { ar: 'تصدير', en: 'Export' },
  share: { ar: 'مشاركة', en: 'Share' },
  launch: { ar: 'إطلاق', en: 'Launch' },
  pause: { ar: 'إيقاف', en: 'Pause' },
  link: { ar: 'ربط', en: 'Link' },
  'budget.change': { ar: 'تغيير الميزانية', en: 'Change the budget' },
  connect: { ar: 'ربط', en: 'Connect' },
  disconnect: { ar: 'فصل', en: 'Disconnect' },
  refund: { ar: 'استرداد', en: 'Refund' },
  invite: { ar: 'دعوة', en: 'Invite' },
  remove: { ar: 'إزالة', en: 'Remove' },
  use: { ar: 'استخدام', en: 'Use' },
  convert: { ar: 'تحويل', en: 'Convert' },
  assign: { ar: 'إسناد', en: 'Assign' },
  'pii.view': { ar: 'عرض بيانات التواصل', en: 'See contact details' },
  view_costs: { ar: 'عرض التكاليف', en: 'See costs' },
  manage_team: { ar: 'إدارة الفريق', en: 'Manage the team' },
  manage_files: { ar: 'إدارة الملفات', en: 'Manage files' },
  manage_settings: { ar: 'إدارة الإعدادات', en: 'Manage settings' },
  manage_members: { ar: 'إدارة الأعضاء', en: 'Manage members' },
  'members.manage': { ar: 'إدارة الأعضاء', en: 'Manage members' },
  view_analytics: { ar: 'عرض التحليلات', en: 'See analytics' },
  view_reports: { ar: 'عرض التقارير', en: 'See reports' },
  create_reports: { ar: 'إنشاء التقارير', en: 'Create reports' },
  share_reports: { ar: 'مشاركة التقارير', en: 'Share reports' },
  change_status: { ar: 'تغيير الحالة', en: 'Change the status' },
  change_priority: { ar: 'تغيير الأولوية', en: 'Change the priority' },
  comment_internal: { ar: 'تعليق داخلي', en: 'Internal comment' },
  comment_client: { ar: 'الرد على العميل', en: 'Reply to the client' },
  request_information: { ar: 'طلب معلومات', en: 'Ask for information' },
  manage_sla: { ar: 'إدارة المهلة', en: 'Manage the deadline' },
  reorder: { ar: 'إعادة الترتيب', en: 'Reorder' },
  merge: { ar: 'دمج', en: 'Merge' },
  deactivate: { ar: 'إيقاف', en: 'Turn off' },
  manage_system_labels: { ar: 'إدارة تسميات النظام', en: 'Manage system labels' },
}

/** The area a group key names, as the product names it. */
export function permissionArea(group: string, ar: boolean): string {
  const w = AREAS[group]
  return w ? (ar ? w.ar : w.en) : group
}

/** «إدارة التنبيهات» for `alerts.manage`; the key itself when its action is not known here. */
export function permissionWords(key: string, ar: boolean): string {
  const dot = key.indexOf('.')
  if (dot < 0) return key
  const area = key.slice(0, dot)
  const action = ACTIONS[key.slice(dot + 1)]
  if (!action) return key
  const verb = ar ? action.ar : action.en
  // An action that already names its object («إدارة الفريق») stands alone.
  if (/_|\./.test(key.slice(dot + 1))) return verb
  return `${verb} ${AREAS[area] ? (ar ? AREAS[area].ar : AREAS[area].en) : area}`
}
