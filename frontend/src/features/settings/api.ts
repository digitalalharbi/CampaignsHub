import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getData, postData, putData, deleteData } from '@/lib/api/client'
import type { ResolvedDisclaimer } from '@/features/disclaimers/api'

// ---- General (organization) ---------------------------------------------------------------------

export interface OrgGeneral {
  account_type: string
  logo_url: string | null
  contact_email: string | null
  contact_phone: string | null
  country: string
  default_locale: 'ar' | 'en'
  default_currency: string
  timezone: string
  date_format: string
  number_format: string
  fiscal_year_start_month: number
  demo_mode: boolean
}
export interface OrgSettings {
  name: string
  slug: string
  general: OrgGeneral
  options: { account_types: string[]; date_formats: string[]; number_formats: string[] }
}

export function useOrgSettings() {
  return useQuery({ queryKey: ['settings', 'organization'], queryFn: () => getData<OrgSettings>('/settings/organization') })
}

export function useUpdateOrgSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { name: string; general: OrgGeneral }) => putData<OrgSettings>('/settings/organization', body),
    onSuccess: (data) => qc.setQueryData(['settings', 'organization'], data),
  })
}

// ---- Disclaimers management ----------------------------------------------------------------------

export type DisclaimerScope = 'organization' | 'client' | 'project'
export interface DisclaimerOverride {
  id: string
  scope: DisclaimerScope
  scope_id: string | null
  payload: Partial<ResolvedDisclaimer>
  version: number
  is_active: boolean
  effective_at: string | null
  updated_at: string
}
export interface DisclaimerSettings {
  defaults: ResolvedDisclaimer
  overrides: DisclaimerOverride[]
}

export function useDisclaimerSettings() {
  return useQuery({ queryKey: ['settings', 'disclaimers'], queryFn: () => getData<DisclaimerSettings>('/settings/disclaimers') })
}

export function useSaveDisclaimer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: {
      scope: DisclaimerScope
      scope_id?: string | null
      payload: Record<string, unknown>
      is_active?: boolean
      effective_at?: string | null
    }) => putData<DisclaimerOverride>('/settings/disclaimers', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings', 'disclaimers'] })
      qc.invalidateQueries({ queryKey: ['disclaimer'] })
    },
  })
}

// ---- Team ----------------------------------------------------------------------------------------

export interface TeamMember {
  id: string
  name: string
  email: string
  roles: { slug: string; name: string; is_system?: boolean }[]
  is_owner: boolean
  disabled: boolean
  last_login_at: string | null
  two_factor_enabled: boolean
}
/** Somebody invited who has not accepted yet — they hold no account and no membership. */
export interface TeamInvitation {
  id: string
  email: string
  role_slug: string
  delivery_status: string
  expires_at: string
  expired: boolean
}
export interface TeamData {
  members: TeamMember[]
  roles: { slug: string; name: string; is_system?: boolean }[]
  invitations: TeamInvitation[]
}

export function useTeam() {
  return useQuery({ queryKey: ['settings', 'team'], queryFn: () => getData<TeamData>('/settings/team') })
}
export function useTeamActions() {
  const qc = useQueryClient()
  const inv = () => qc.invalidateQueries({ queryKey: ['settings', 'team'] })
  return {
    // No name — TEAM-INVITE-001. The invited person names themselves at acceptance.
    invite: useMutation({ mutationFn: (b: { email: string; role: string }) => postData('/settings/team', b), onSuccess: inv }),
    revokeInvitation: useMutation({ mutationFn: (id: string) => deleteData(`/settings/team/invitations/${id}`), onSuccess: inv }),
    setRole: useMutation({ mutationFn: (b: { id: string; role: string }) => putData(`/settings/team/${b.id}/role`, { role: b.role }), onSuccess: inv }),
    toggle: useMutation({ mutationFn: (id: string) => postData(`/settings/team/${id}/toggle`), onSuccess: inv }),
    remove: useMutation({ mutationFn: (id: string) => deleteData(`/settings/team/${id}`), onSuccess: inv }),
  }
}

// ---- Roles & permissions (TEAM-ROLE-PRESETS-001) -------------------------------------------------

export interface RoleSection {
  key: string
  ar: string
  en: string
  /** The key that makes the page appear. */
  page: string
  actions: { key: string; ar: string; en: string }[]
}

export interface PresetRole {
  slug: string
  name_ar: string
  name_en: string
  /** The workspace manager: every key, never editable. */
  locked: boolean
  /** The ticked boxes — only keys that appear on the screen. */
  permissions: string[]
  members: number
}

export interface RolesData {
  sections: RoleSection[]
  roles: PresetRole[]
  /** What the reader may switch ON — they cannot grant what they do not hold. */
  grantable: string[]
}

/** What a save or a reset answers: the boxes now ticked, as committed. */
export interface SavedRole { slug: string; permissions: string[] }

export function useRoles() {
  return useQuery({ queryKey: ['settings', 'roles'], queryFn: () => getData<RolesData>('/settings/roles') })
}

export function useRoleActions() {
  const qc = useQueryClient()
  const inv = () => {
    void qc.invalidateQueries({ queryKey: ['settings', 'roles'] })
    void qc.invalidateQueries({ queryKey: ['settings', 'team'] })
  }
  return {
    save: useMutation({ mutationFn: (b: { slug: string; permissions: string[] }) => putData<SavedRole>(`/settings/roles/${b.slug}`, { permissions: b.permissions }), onSuccess: inv }),
    reset: useMutation({ mutationFn: (slug: string) => postData<SavedRole>(`/settings/roles/${slug}/reset`), onSuccess: inv }),
  }
}

// ---- Notification preferences --------------------------------------------------------------------

export type Rhythm = 'immediate' | 'daily' | 'weekly' | 'monthly'

/** The least severe finding somebody wants of a type — §17.4.1. Absent means every level. */
export type Importance = 'warning' | 'critical'

/** One message this product can send, as the server describes it — MAIL-011. */
export interface CatalogueType {
  key: string
  mandatory: boolean
  /** Empty for the digests, which ARE a rhythm. `['immediate']` for events nothing batches. */
  rhythms: Rhythm[]
  /** `daily` or `weekly` when this row is switched through the digest opt-ins instead of `types`. */
  /*
   * All THREE rhythms. `MessageCatalogue::DIGEST_SWITCH` maps daily, weekly AND monthly, and the
   * sender has dispatched the monthly since EMAIL-INTELLIGENCE-001 — this type had only two, so the
   * settings table's cadence column was written as a binary and told every monthly subscriber their
   * summary arrives «Weekly, Monday morning».
   */
  digest_switch: 'daily' | 'weekly' | 'monthly' | null
  sent_by: string
  /**
   * NOTIFICATION-CHANNELS-001 — what the PRODUCT does with this type, from the server's one policy:
   * whether there is a bell item at all, whether the email is a switch, a digest or a lock, and whether
   * WhatsApp is planned for it. Optional so an older payload still renders as before.
   */
  channels?: { in_app: boolean; email: 'immediate' | 'digest' | 'mandatory' | 'off'; whatsapp: 'planned' | 'never' }
}

export interface NotifPrefs {
  channels: { in_app: boolean; email: boolean }
  categories: Record<string, { in_app: boolean; email: boolean }>
  /**
   * EFFECTIVE per-type settings — what will actually happen, after mandatory types, the master
   * channel switch, the person's own choices and the catalogue defaults have been applied. The
   * screen renders these directly rather than re-deriving them, so there is one resolution order in
   * the product and it lives in PHP.
   */
  types: Record<string, { email: boolean; in_app: boolean; rhythm: Rhythm; min_severity?: Importance | null; whatsapp?: boolean }>
  /** Whether WhatsApp can be switched on by THIS person today. The number is only ever a hint (last four). */
  whatsapp?: { provider_configured: boolean; link_available?: boolean; opted_in: boolean; opted_out: boolean; number_hint: string | null }
  /** What this install has. SMS is listed and unavailable until an adapter is wired. */
  available_channels?: { key: string; available: boolean }[]
  catalogue: { key: string; types: CatalogueType[] }[]
  quiet_hours: { enabled: boolean; start: string; end: string }
  frequency: 'realtime' | 'hourly' | 'daily'
  project_ids: string[] | null
  projects: { id: string; name: string; client_name: string | null }[]
  /**
   * EMAIL-SETTINGS-DEPTH-001 — `recommendations` rides here beside the rhythm opt-ins rather than in
   * a column of its own, so a preferences row written before the setting existed simply has no key.
   * The API defaults it to `false`: an absent preference is not consent to put a colleague's approved
   * judgement into somebody's inbox.
   */
  digests: {
    daily: boolean
    weekly: boolean
    monthly: boolean
    alerts: boolean
    recommendations: boolean
    /**
     * DIGESTS-CADENCE-BUDGETS-001 — the report PER PROJECT, on each rhythm. `per_project` is the daily one; the weekly and
     * monthly follow it until set, which the server states (it always returns all three).
     */
    per_project?: boolean
    per_project_weekly?: boolean
    per_project_monthly?: boolean
    /** SPEND-SUMMARY-EXTERNAL-RECIPIENTS-001 — the weekly «ملخص الإنفاق». Off unless chosen. */
    spend_summary?: boolean
  }
  available_digests: string[]
  timezone: string
  locale: 'ar' | 'en'
  digest_hour: number
  /**
   * The day each summary lands on. ISO-8601 for the weekday, so 1 is Monday and 7 is Sunday.
   *
   * Both columns have been in the schema since «a weekly digest may choose its day» and read by the
   * sender the whole time; the endpoint only began to show and accept them here.
   */
  digest_weekday: number
  digest_monthday: number
  available_timezones: string[]
  available_categories: string[]
}

/**
 * What may be written back.
 *
 * Every key is optional and the server writes only what it receives. That is not a convenience: the
 * old client PUT a fixed body without `digests`, `timezone`, `locale` or `digest_hour`, and the old
 * server wrote them anyway from defaults — so saving a checkbox silently cleared somebody's digest.
 */
export type NotifPrefsInput = Partial<
  Pick<NotifPrefs, 'channels' | 'categories' | 'types' | 'quiet_hours' | 'frequency' | 'project_ids' | 'digests' | 'timezone' | 'locale' | 'digest_hour' | 'digest_weekday' | 'digest_monthday'>
>

export function useNotifPrefs() {
  return useQuery({ queryKey: ['settings', 'notifications'], queryFn: () => getData<NotifPrefs>('/settings/notifications') })
}
export type TestChannel = 'in_app' | 'email' | 'whatsapp'
export function useTestChannel() {
  return useMutation({ meta: { feedback: 'none' },
    mutationFn: (channel: TestChannel) => postData<{ channel: TestChannel; state: string }>('/settings/notifications/channel-test', { channel }),
  })
}
/** NOTIFICATION-ENROLMENT-001 — one real digest, or one marked sample alert, to the signed-in person's own address only. */
export type DigestKind = 'daily' | 'weekly' | 'monthly'
export function useSendDigestNow() {
  return useMutation({
    mutationFn: (kind: DigestKind) => postData<{ kind: DigestKind; state: string; reason: string | null }>(`/settings/notifications/digest-now/${kind}`),
  })
}
export function useSendSampleAlert() {
  return useMutation({ meta: { feedback: 'none' }, mutationFn: () => postData<{ state: string }>('/settings/notifications/sample-alert') })
}
export function useWhatsAppOptIn() {
  const qc = useQueryClient()
  const refresh = () => { qc.invalidateQueries({ queryKey: ['settings', 'notifications'] }) }
  return {
    start: useMutation({
      mutationFn: (b: { phone: string; consent: boolean }) =>
        postData<{ verification_id: string; delivery_status: string; resend_after: number; dev_code: string | null }>('/settings/notifications/whatsapp/start', b),
    }),
    confirm: useMutation({
      mutationFn: (b: { verification_id: string; code: string; consent: boolean }) => postData('/settings/notifications/whatsapp/confirm', b),
      onSuccess: refresh,
    }),
    withdraw: useMutation({ mutationFn: () => deleteData('/settings/notifications/whatsapp'), onSuccess: refresh }),
    /** WHATSAPP-AGENT-001 — a 10-minute code and the wa.me link that sends it from the person's own WhatsApp. */
    link: useMutation({
      meta: { feedback: 'none' },
      mutationFn: (b: { consent: boolean }) =>
        postData<{ state: 'code_issued' | 'awaiting_provider_credentials'; code?: string; url?: string; expires_at?: string }>('/settings/notifications/whatsapp/link', b),
    }),
  }
}
export function useSaveNotifPrefs() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: NotifPrefsInput) => putData<NotifPrefs>('/settings/notifications', b),
    onSuccess: (d) => qc.setQueryData(['settings', 'notifications'], d),
  })
}

// ---- Recipients outside the platform (SPEND-SUMMARY-EXTERNAL-RECIPIENTS-001) ------------------------

export type ExternalCadence = 'daily' | 'weekly' | 'monthly'
export interface ExternalRecipient {
  id: string
  email: string
  name: string | null
  cadence: ExternalCadence
  active: boolean
  project_ids: string[]
}
export interface ExternalRecipientInput {
  email?: string
  name?: string | null
  cadence?: ExternalCadence
  active?: boolean
  project_ids?: string[]
}

const EXTERNAL = '/settings/notifications/external-recipients'

export function useExternalRecipients() {
  return useQuery({ queryKey: ['settings', 'external-recipients'], queryFn: () => getData<ExternalRecipient[]>(EXTERNAL) })
}

/** The projects this member may bind (open AND see the money of) — the server's answer, not the member's own digest choice. */
export function useExternalBindableProjects() {
  return useQuery({ queryKey: ['settings', 'external-recipients', 'projects'], queryFn: () => getData<{ id: string; name: string }[]>(`${EXTERNAL}/projects`) })
}

export function useExternalRecipientActions() {
  const qc = useQueryClient()
  const inv = () => qc.invalidateQueries({ queryKey: ['settings', 'external-recipients'] })
  return {
    add: useMutation({ mutationFn: (b: ExternalRecipientInput) => postData<ExternalRecipient>(EXTERNAL, b), onSuccess: inv }),
    update: useMutation({ mutationFn: (b: { id: string } & ExternalRecipientInput) => putData<ExternalRecipient>(`${EXTERNAL}/${b.id}`, b), onSuccess: inv }),
    remove: useMutation({ mutationFn: (id: string) => deleteData(`${EXTERNAL}/${id}`), onSuccess: inv }),
    // «أرسل تجربة لي» — to the signed-in member's own address only.
    test: useMutation({ mutationFn: (b: { cadence: ExternalCadence; project_ids?: string[] }) => postData<{ state: string; projects: number }>(`${EXTERNAL}/test`, b) }),
  }
}

// ---- Security ------------------------------------------------------------------------------------

export interface SecurityActivity {
  history: { action: string; ip_address: string | null; user_agent: string | null; at: string | null }[]
  devices: { ip_address: string | null; user_agent: string | null; last_seen: string | null }[]
  two_factor_enabled: boolean
}
export function useSecurityActivity() {
  return useQuery({ queryKey: ['settings', 'security', 'activity'], queryFn: () => getData<SecurityActivity>('/settings/security/activity') })
}
export interface SecurityPolicy { session_timeout_minutes: number; alert_new_device: boolean; alert_failed_logins: boolean }
export function useSecurityPolicy() {
  return useQuery({ queryKey: ['settings', 'security', 'policy'], queryFn: () => getData<{ policy: SecurityPolicy }>('/settings/security/policy') })
}
export function useSecurityActions() {
  const qc = useQueryClient()
  const inv = () => { qc.invalidateQueries({ queryKey: ['settings', 'security'] }) }
  return {
    changePassword: useMutation({ meta: { feedback: 'none' }, mutationFn: (b: { current_password: string; password: string; password_confirmation: string }) => postData('/settings/security/password', b) }),
    savePolicy: useMutation({ mutationFn: (policy: SecurityPolicy) => putData('/settings/security/policy', { policy }), onSuccess: inv }),
  }
}

// ---- Branding ------------------------------------------------------------------------------------

export interface Branding {
  logo_url: string | null
  client_logo_url: string | null
  primary_color: string
  report_accent: string
  portal_name: string
  report_footer: string | null
}
export function useBranding() {
  return useQuery({ queryKey: ['settings', 'branding'], queryFn: () => getData<{ branding: Branding }>('/settings/branding') })
}
export function useSaveBranding() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (branding: Branding) => putData<{ branding: Branding }>('/settings/branding', { branding }),
    onSuccess: (d) => qc.setQueryData(['settings', 'branding'], d),
  })
}

// ---- Clients (workspaces) ------------------------------------------------------------------------

export interface ClientRow { id: string; name: string; mode: string; projects_count?: number }
export function useClients() {
  return useQuery({ queryKey: ['settings', 'clients'], queryFn: () => getData<ClientRow[]>('/client-workspaces') })
}
export function useClientActions() {
  const qc = useQueryClient()
  const inv = () => qc.invalidateQueries({ queryKey: ['settings', 'clients'] })
  return {
    create: useMutation({ mutationFn: (b: { name: string; mode: string }) => postData('/client-workspaces', { ...b, create_project: true }), onSuccess: inv }),
    update: useMutation({ mutationFn: (b: { id: string; name?: string; mode?: string }) => putData(`/client-workspaces/${b.id}`, b), onSuccess: inv }),
    archive: useMutation({ mutationFn: (id: string) => deleteData(`/client-workspaces/${id}`), onSuccess: inv }),
  }
}

// ---- Notification recipients (MAIL-010) -----------------------------------------------------------

/**
 * Who a manager has arranged to be told, and whether it is doing anything.
 *
 * `status` is resolved server-side on every read, against the person's LIVE access. A row whose
 * recipient has since been moved off the client comes back `eligible: false` — the screen must show
 * that, because a list that looks correct and mails nobody is worse than no list.
 */
export interface NotifRecipient {
  id: string
  user_id: number
  name: string | null
  email: string | null
  project_id: string | null
  project_name: string | null
  category: string | null
  status: { eligible: boolean; reason: string | null }
}

export interface AssignableRecipients {
  people: { user_id: number; name: string; email: string; project_ids: string[] }[]
  projects: { id: string; name: string; client_name: string | null }[]
  available_categories: string[]
}

export function useNotifRecipients() {
  return useQuery({
    queryKey: ['settings', 'notif-recipients'],
    queryFn: () => getData<{ recipients: NotifRecipient[]; available_categories: string[] }>('/settings/notifications/recipients'),
  })
}

export function useAssignableRecipients() {
  return useQuery({
    queryKey: ['settings', 'notif-assignable'],
    queryFn: () => getData<AssignableRecipients>('/settings/notifications/recipients/assignable'),
  })
}

export function useNotifRecipientActions() {
  const qc = useQueryClient()
  const inv = () => qc.invalidateQueries({ queryKey: ['settings', 'notif-recipients'] })
  return {
    add: useMutation({
      mutationFn: (b: { user_id: number; project_id: string | null; category: string | null }) =>
        postData('/settings/notifications/recipients', b),
      onSuccess: inv,
    }),
    remove: useMutation({
      mutationFn: (id: string) => deleteData(`/settings/notifications/recipients/${id}`),
      onSuccess: inv,
    }),
  }
}

// ---- Team notification status (MAIL-012) ---------------------------------------------------------

export interface TeamReach {
  channels: { in_app: boolean; email: boolean }
  groups: Record<string, { total: number; email: number; in_app: number }>
  digests: { daily: boolean; weekly: boolean; monthly: boolean; per_project: boolean; spend_summary: boolean }
  /** Budget notices are routed by role: `admin` (agency manager, head of projects), `pm`, `manager` (a project's account manager), `finance`. */
  budget: { via: ('admin' | 'pm' | 'manager' | 'finance')[]; chase: 'to' | 'cc' | null }
  quiet_hours: boolean
}

export interface TeamNotificationPerson {
  user_id: number
  name: string
  email: string | null
  roles: string[]
  /** `agency` · `client` · `advertiser` — a client contact receives notifications too. */
  portal: string
  /** Client-qualified, and only the projects the reader can reach themselves. */
  projects: string[]
  categories: string[]
  rhythms: { daily: boolean; weekly: boolean; alerts: boolean }
  arranged_by_manager: boolean
  last_message: { at: string | null; kind: string; status: string; source: string } | null
  /** TEAM-REACH-001 — what reaches this member, per category and channel, and why budget notices do. Absent on an older server. */
  reach?: TeamReach
  /** `silent` · `never_sent` · `sent` · `awaiting_credentials` · `failed` · `sandbox` */
  state: string
}

import type { DeliveryRow } from './deliveryLog'

export interface TeamNotifications {
  people: TeamNotificationPerson[]
  email_provider_configured: boolean
  available_categories: string[]
}

/**
 * EMAIL-SETTINGS-DEPTH-001 — the delivery log, from the ledgers that already record every attempt.
 *
 * Separate from the team board because it answers a different question: that one says who is
 * subscribed to what, this one says what actually left the building.
 */
export function useDeliveryLog() {
  return useQuery({
    queryKey: ['settings', 'notif-deliveries'],
    queryFn: () => getData<DeliveryRow[]>('/settings/notifications/deliveries'),
  })
}

export const fetchMailPreviews = () => getData<{ keys: string[]; locales: string[] }>('/settings/notifications/previews')

export const fetchMailPreview = (key: string, locale: string) =>
  getData<{ key: string; locale: string; html: string }>(`/settings/notifications/previews/${key}?locale=${locale}`)

/** TEAM-REACH-EDIT-001 — switch one kind on one channel, or one summary, for one member; the board refreshes. */
export type MemberReachChange = { category: string; channel: 'email' | 'in_app'; on: boolean } | { digest: 'daily' | 'weekly' | 'monthly'; on: boolean }
export function useUpdateMemberReach() {
  const qc = useQueryClient()
  return useMutation({
    meta: { feedback: 'none' },
    mutationFn: ({ userId, change }: { userId: number; change: MemberReachChange }) =>
      putData<{ user_id: number; reach: TeamReach }>(`/settings/notifications/team/${userId}`, change),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['settings', 'notif-team'] }),
  })
}

export function useTeamNotifications() {
  return useQuery({
    queryKey: ['settings', 'notif-team'],
    queryFn: () => getData<TeamNotifications>('/settings/notifications/team'),
  })
}
