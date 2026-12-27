import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom'
import { NotFoundPage } from './NotFoundPage'
import { billingRoutes } from '@/features/billing/billingRoutes'
import { messagingRoutes } from '@/features/messaging/messagingRoutes'
import { requestJourneyRoutes } from '@/features/requestJourney/requestJourneyRoutes'
import { subscriptionsRoutes } from '@/features/subscriptions/subscriptionsRoutes'
// Canonical pages (Integrations absorbs Connection Center + Drive connector; Branding lives under Settings).
import { features } from '@/lib/features'
import { HomeToDashboard, LegacyClientSpaceRedirect, legacyAgencyRedirects, legacyAppRedirects, legacyClientPortalRedirects, AgencyProjectsIndexRedirect } from './legacyRedirects'
import { lazyPage } from './lazyPage'
import { withViewTransition } from '@/lib/viewTransition'
import { NumKeepsLtr } from '@/components/ui/Num'

// PERF-RECOVERY-001 — every page and shell loads when its route is opened; `routerSplit.test.ts` holds it.
const LoginPage = lazyPage(() => import('@/features/auth/LoginPage'), 'LoginPage')
const McpConsentPage = lazyPage(() => import('@/features/auth/McpConsentPage'), 'McpConsentPage')
const RegisterPage = lazyPage(() => import('@/features/auth/RegisterPage'), 'RegisterPage')
const AccountStatusPage = lazyPage(() => import('@/features/signup/AccountStatusPage'), 'AccountStatusPage')
const ForgotPasswordPage = lazyPage(() => import('@/features/auth/ForgotPasswordPage'), 'ForgotPasswordPage')
const ResetPasswordPage = lazyPage(() => import('@/features/auth/ResetPasswordPage'), 'ResetPasswordPage')
const RequireAuth = lazyPage(() => import('@/features/auth/RequireAuth'), 'RequireAuth')
const CampaignDetailPage = lazyPage(() => import('@/features/campaigns/CampaignDetailPage'), 'CampaignDetailPage')
const RoleDashboardPage = lazyPage(() => import('@/features/roleDashboard/RoleDashboardPage'), 'RoleDashboardPage')
const LevelRedirect = lazyPage(() => import('@/features/campaigns/LevelRedirect'), 'LevelRedirect')
const CampaignsHome = lazyPage(() => import('@/features/campaigns/CampaignsHome'), 'CampaignsHome')
const AnalyticsPage = lazyPage(() => import('@/features/analytics/AnalyticsPage'), 'AnalyticsPage')
const RecommendationsPage = lazyPage(() => import('@/features/recommendations/RecommendationsPage'), 'RecommendationsPage')
const AgentCenterPage = lazyPage(() => import('@/features/agents/AgentCenterPage'), 'AgentCenterPage')
const AutomationPage = lazyPage(() => import('@/features/automation/AutomationPage'), 'AutomationPage')
const LaunchPage = lazyPage(() => import('@/features/launch/LaunchPage'), 'LaunchPage')
const FailedActionsPage = lazyPage(() => import('@/features/tasks/FailedActionsPage'), 'FailedActionsPage')
const GoalsPage = lazyPage(() => import('@/features/agents/GoalsPage'), 'GoalsPage')
const ApprovalsPage = lazyPage(() => import('@/features/agents/ApprovalsPage'), 'ApprovalsPage')
// OPS-V2-AGENTS-001 — the agents as a department, their performance, and one agent's file.
const AgentsTeamPage = lazyPage(() => import('@/features/agents/AgentsTeamPage'), 'AgentsTeamPage')
const AgentsPerformancePage = lazyPage(() => import('@/features/agents/AgentsPerformancePage'), 'AgentsPerformancePage')
const AgentProfilePage = lazyPage(() => import('@/features/agents/AgentProfilePage'), 'AgentProfilePage')
const FollowUpWorkspacePage = lazyPage(() => import('@/features/crm/FollowUpWorkspacePage'), 'FollowUpWorkspacePage')
const ExecutiveOpsPage = lazyPage(() => import('@/features/crm/ExecutiveOpsPage'), 'ExecutiveOpsPage')
const LeadsPage = lazyPage(() => import('@/features/crm/LeadsPage'), 'LeadsPage')
const ReportsPage = lazyPage(() => import('@/features/reports/ReportsPage'), 'ReportsPage')
const SettingsPage = lazyPage(() => import('@/features/settings/SettingsPage'), 'SettingsPage')
const PublicReport = lazyPage(() => import('@/features/reports/PublicReport'), 'PublicReport')
const PrintReport = lazyPage(() => import('@/features/reports/PrintReport'), 'PrintReport')
const DesignSystemPage = lazyPage(() => import('@/features/design/DesignSystemPage'), 'DesignSystemPage')
const SettingsLayout = lazyPage(() => import('@/features/account/SettingsLayout'), 'SettingsLayout')
const AccountSettingsLayout = lazyPage(() => import('@/features/account/AccountSettingsLayout'), 'AccountSettingsLayout')
const PreferencesPage = lazyPage(() => import('@/features/account/PreferencesPage'), 'PreferencesPage')
const PersonalNotificationsPage = lazyPage(() => import('@/features/account/PersonalNotificationsPage'), 'PersonalNotificationsPage')
const ProfilePage = lazyPage(() => import('@/features/account/ProfilePage'), 'ProfilePage')
const PasswordPage = lazyPage(() => import('@/features/account/PasswordPage'), 'PasswordPage')
const SecurityPage = lazyPage(() => import('@/features/account/SecurityPage'), 'SecurityPage')
const AiConnectPage = lazyPage(() => import('@/features/account/AiConnectPage'), 'AiConnectPage')
const ProjectIntegrationsPage = lazyPage(() => import('@/features/projects/ProjectIntegrationsPage'), 'ProjectIntegrationsPage')
const ProjectsPage = lazyPage(() => import('@/features/projects/ProjectsPage'), 'ProjectsPage')
// PROJECT-LIFECYCLE-001 §8 — «فتح»: an archived project opens view-only; a live one keeps its usual destination.
const ProjectOpenPage = lazyPage(() => import('@/features/projects/lifecycle/ProjectOpenPage'), 'ProjectOpenPage')
const ProjectTeamPage = lazyPage(() => import('@/features/projects/ProjectTeamPage'), 'ProjectTeamPage')
const SystemStatusPage = lazyPage(() => import('@/features/system/SystemStatusPage'), 'SystemStatusPage')
const PublicHomePage = lazyPage(() => import('@/features/marketing/PublicHomePage'), 'PublicHomePage')
const PublicInfoPage = lazyPage(() => import('@/features/marketing/PublicInfoPage'), 'PublicInfoPage')
const DataDeletionPage = lazyPage(() => import('@/features/marketing/DataDeletionPage'), 'DataDeletionPage')
const PublicServicesPage = lazyPage(() => import('@/features/marketing/PublicServicesPage'), 'PublicServicesPage')
const RequestIntakePage = lazyPage(() => import('@/features/requests/RequestIntakePage'), 'RequestIntakePage')
const RequestTrackPage = lazyPage(() => import('@/features/requests/RequestTrackPage'), 'RequestTrackPage')
const ClientRequestsPage = lazyPage(() => import('@/features/requests/portal/ClientRequestsPage'), 'ClientRequestsPage')
const ClientNewRequestPage = lazyPage(() => import('@/features/requests/portal/ClientNewRequestPage'), 'ClientNewRequestPage')
const ClientRequestDetailPage = lazyPage(() => import('@/features/requests/portal/ClientRequestDetailPage'), 'ClientRequestDetailPage')
const ClientDashboardPage = lazyPage(() => import('@/features/requests/portal/ClientDashboardPage'), 'ClientDashboardPage')
const ClientQuotesPage = lazyPage(() => import('@/features/requests/portal/ClientQuotesPage'), 'ClientQuotesPage')
const ClientApprovalsPage = lazyPage(() => import('@/features/requests/portal/ClientApprovalsPage'), 'ClientApprovalsPage')
const ClientQuoteDetailPage = lazyPage(() => import('@/features/requests/portal/ClientQuoteDetailPage'), 'ClientQuoteDetailPage')
const ClientInvoicesPage = lazyPage(() => import('@/features/requests/portal/ClientInvoicesPage'), 'ClientInvoicesPage')
const ClientInvoiceDetailPage = lazyPage(() => import('@/features/requests/portal/ClientInvoiceDetailPage'), 'ClientInvoiceDetailPage')
const ClientMessagesPage = lazyPage(() => import('@/features/requests/portal/ClientMessagesPage'), 'ClientMessagesPage')
const ClientThreadPage = lazyPage(() => import('@/features/requests/portal/ClientThreadPage'), 'ClientThreadPage')
const ClientProfilePage = lazyPage(() => import('@/features/requests/portal/ClientProfilePage'), 'ClientProfilePage')
const ClientFilesPage = lazyPage(() => import('@/features/requests/portal/ClientFilesPage'), 'ClientFilesPage')
const ClientCampaignsPage = lazyPage(() => import('@/features/requests/portal/ClientCampaignsPage'), 'ClientCampaignsPage')
const ClientReportsPage = lazyPage(() => import('@/features/requests/portal/ClientReportsPage'), 'ClientReportsPage')
const ClientReportViewPage = lazyPage(() => import('@/features/requests/portal/ClientReportViewPage'), 'ClientReportViewPage')
const ClientSpacePickerPage = lazyPage(() => import('@/features/requests/portal/ClientSpacePickerPage'), 'ClientSpacePickerPage')
const ClientPortalHomePage = lazyPage(() => import('@/features/requests/portal/ClientPortalHomePage'), 'ClientPortalHomePage')
const VerifyEmailPage = lazyPage(() => import('@/features/onboarding/VerifyEmailPage'), 'VerifyEmailPage')
const OnboardingWizard = lazyPage(() => import('@/features/onboarding/OnboardingWizard'), 'OnboardingWizard')
const OnboardingGate = lazyPage(() => import('@/features/onboarding/OnboardingGate'), 'OnboardingGate')
const InviteAcceptPage = lazyPage(() => import('@/features/onboarding/InviteAcceptPage'), 'InviteAcceptPage')
const RequestsDashboardPage = lazyPage(() => import('@/features/requests/RequestsDashboardPage'), 'RequestsDashboardPage')
const RequestDetailPage = lazyPage(() => import('@/features/requests/RequestDetailPage'), 'RequestDetailPage')
const ClientsPortfolioPage = lazyPage(() => import('@/features/clients/ClientsPortfolioPage'), 'ClientsPortfolioPage')
const PortfolioPage = lazyPage(() => import('@/features/projects/PortfolioPage'), 'PortfolioPage')
const ClientCommandCenterPage = lazyPage(() => import('@/features/clients/ClientCommandCenterPage'), 'ClientCommandCenterPage')
const AlertsPage = lazyPage(() => import('@/features/alerts/AlertsPage'), 'AlertsPage')
const FollowUpPage = lazyPage(() => import('@/features/notifications/FollowUpPage'), 'FollowUpPage')
const SpendLimitsPage = lazyPage(() => import('@/features/budget/SpendLimitsPage'), 'SpendLimitsPage')
const BudgetsPage = lazyPage(() => import('@/features/funding/BudgetsPage'), 'BudgetsPage')
const DeliveryOverviewPage = lazyPage(() => import('@/features/clients/delivery/DeliveryOverviewPage'), 'DeliveryOverviewPage')
const DevStatusPage = lazyPage(() => import('@/features/dev/DevStatusPage'), 'DevStatusPage')
const IntegrationsPage = lazyPage(() => import('@/features/integrations/IntegrationsPage'), 'IntegrationsPage')
const StoreInstallPage = lazyPage(() => import('@/features/integrations/StoreInstallPage'), 'StoreInstallPage')
const DrivePage = lazyPage(() => import('@/features/drive/DrivePage'), 'DrivePage')
const ShortLinksPage = lazyPage(() => import('@/features/shortLinks/ShortLinksPage'), 'ShortLinksPage')
const FormsPage = lazyPage(() => import('@/features/forms/FormsPage'), 'FormsPage')
const FormBuilderPage = lazyPage(() => import('@/features/forms/FormBuilderPage'), 'FormBuilderPage')
const PublicNominationPage = lazyPage(() => import('@/features/influencers/PublicNominationPage'), 'PublicNominationPage')
const PublicFormPage = lazyPage(() => import('@/features/forms/PublicFormPage'), 'PublicFormPage')
// BUDGET-PLANNER-001 / TOOLS-PUBLIC-001 — the budget planner in every workspace, and the hidden public tools.
const PlannerPage = lazyPage(() => import('@/features/planner/PlannerPage'), 'PlannerPage')
const ToolsIndexPage = lazyPage(() => import('@/features/planner/PublicToolsPages'), 'ToolsIndexPage')
const PublicBudgetPlannerPage = lazyPage(() => import('@/features/planner/PublicToolsPages'), 'PublicBudgetPlannerPage')
const QuickToolPage = lazyPage(() => import('@/features/planner/PublicToolsPages'), 'QuickToolPage')
const TasksPage = lazyPage(() => import('@/features/tasks/TasksPage'), 'TasksPage')
const ContentHub = lazyPage(() => import('@/features/content/ContentHub'), 'ContentHub')
const CreativeDetailPage = lazyPage(() => import('@/features/content/CreativeDetailPage'), 'CreativeDetailPage')
const CreativeGroupsPage = lazyPage(() => import('@/features/content/CreativeGroupsPage'), 'CreativeGroupsPage')
const FilesLibraryPage = lazyPage(() => import('@/features/files/FilesLibraryPage'), 'FilesLibraryPage')
const BrandingCenterPage = lazyPage(() => import('@/features/branding/BrandingCenterPage'), 'BrandingCenterPage')
const AppShell = lazyPage(() => import('@/layouts/AppShell'), 'AppShell')
const AgencyShell = lazyPage(() => import('@/layouts/AgencyShell'), 'AgencyShell')
const AdminShell = lazyPage(() => import('@/layouts/AdminShell'), 'AdminShell')
const RequirePlatformAdmin = lazyPage(() => import('@/features/admin/RequirePlatformAdmin'), 'RequirePlatformAdmin')
const RequirePortal = lazyPage(() => import('@/features/auth/RequirePortal'), 'RequirePortal')
const PlatformOverviewPage = lazyPage(() => import('@/features/admin/PlatformOverviewPage'), 'PlatformOverviewPage')
const PlatformWorkspacesPage = lazyPage(() => import('@/features/admin/PlatformWorkspacesPage'), 'PlatformWorkspacesPage')
const TenantsRedirect = lazyPage(() => import('@/features/admin/TenantsRedirect'), 'TenantsRedirect')
const RegistrationsPage = lazyPage(() => import('@/features/admin/RegistrationsPage'), 'RegistrationsPage')
const ServiceRequestsPage = lazyPage(() => import('@/features/admin/ServiceRequestsPage'), 'ServiceRequestsPage')
const PlatformInboxPage = lazyPage(() => import('@/features/admin/PlatformInboxPage'), 'PlatformInboxPage')
const PaymentSettingsPage = lazyPage(() => import('@/features/admin/PaymentSettingsPage'), 'PaymentSettingsPage')
const PlatformFeaturesPage = lazyPage(() => import('@/features/admin/PlatformFeaturesPage'), 'PlatformFeaturesPage')
const CurrencyRatesPage = lazyPage(() => import('@/features/admin/CurrencyRatesPage'), 'CurrencyRatesPage')
const AiKeyPage = lazyPage(() => import('@/features/admin/AiKeyPage'), 'AiKeyPage')
const ProviderSettingsPage = lazyPage(() => import('@/features/admin/ProviderSettingsPage'), 'ProviderSettingsPage')
const MetaCandidatePage = lazyPage(() => import('@/features/admin/MetaCandidatePage'), 'MetaCandidatePage')
const MetaSaasPage = lazyPage(() => import('@/features/admin/MetaCandidatePage'), 'MetaSaasPage')
const SystemSettingsPage = lazyPage(() => import('@/features/admin/SystemSettingsPage'), 'SystemSettingsPage')
const PlatformLegalPage = lazyPage(() => import('@/features/admin/PlatformLegalPage'), 'PlatformLegalPage')
const ProviderReviewPage = lazyPage(() => import('@/features/admin/ProviderReviewPage'), 'ProviderReviewPage')
const AdminBillingPage = lazyPage(() => import('@/features/admin/BillingPage'), 'BillingPage')
const AuditPage = lazyPage(() => import('@/features/admin/AuditPage'), 'AuditPage')
const AdminNotificationsPage = lazyPage(() => import('@/features/admin/AdminNotificationsPage'), 'AdminNotificationsPage')
const EmailOperationsPage = lazyPage(() => import('@/features/admin/EmailOperationsPage'), 'EmailOperationsPage')
const CutoverPage = lazyPage(() => import('@/features/admin/CutoverPage'), 'CutoverPage')
const AddonsPage = lazyPage(() => import('@/features/admin/AddonsPage'), 'AddonsPage')
const PlanMigrationPage = lazyPage(() => import('@/features/admin/PlanMigrationPage'), 'PlanMigrationPage')
const UsageMetersPage = lazyPage(() => import('@/features/admin/UsageMetersPage'), 'UsageMetersPage')
const TaxPage = lazyPage(() => import('@/features/admin/TaxPage'), 'TaxPage')
const RequireAgencyPortal = lazyPage(() => import('@/features/agency/RequireAgencyPortal'), 'RequireAgencyPortal')
const AgencyTeamPage = lazyPage(() => import('@/features/agency/AgencyTeamPage'), 'AgencyTeamPage')
const InfluencerShell = lazyPage(() => import('@/layouts/InfluencerShell'), 'InfluencerShell')
const RequireInfluencerPortal = lazyPage(() => import('@/features/influencers/RequireInfluencerPortal'), 'RequireInfluencerPortal')
const RequireInfluencersEnabled = lazyPage(() => import('@/features/influencers/RequireInfluencersEnabled'), 'RequireInfluencersEnabled')
const CollaborationsPage = lazyPage(() => import('@/features/influencers/CollaborationsPage'), 'CollaborationsPage')
const LegacyLoginRedirect = lazyPage(() => import('@/features/auth/LegacyLoginRedirect'), 'LegacyLoginRedirect')
const NominationsPage = lazyPage(() => import('@/features/influencers/NominationsPage'), 'NominationsPage')
const AgencyInfluencersPage = lazyPage(() => import('@/features/influencers/AgencyInfluencersPage'), 'AgencyInfluencersPage')
const RosterPage = lazyPage(() => import('@/features/influencers/RosterPage'), 'RosterPage')
const CreatorNetworkPage = lazyPage(() => import('@/features/creatorNetwork/CreatorNetworkPage'), 'CreatorNetworkPage')
const DeliverablesPage = lazyPage(() => import('@/features/influencers/DeliverablesPage'), 'DeliverablesPage')
const ImpactPage = lazyPage(() => import('@/features/influencers/ImpactPage'), 'ImpactPage')
const CreatorShell = lazyPage(() => import('@/layouts/CreatorShell'), 'CreatorShell')
const CreatorWorkPage = lazyPage(() => import('@/features/influencers/creator/CreatorWorkPage'), 'CreatorWorkPage')
const CreatorCollaborationPage = lazyPage(() => import('@/features/influencers/creator/CreatorCollaborationPage'), 'CreatorCollaborationPage')
const WorkspaceSwitcherPage = lazyPage(() => import('@/features/auth/WorkspaceSwitcherPage'), 'WorkspaceSwitcherPage')

/**
 * ROUTE-BOUNDARY-001 — every branch of the tree has somewhere to land when it throws.
 *
 * The `*` route carried an `errorElement` and nothing else did, so a render error anywhere in the
 * authenticated app bubbled past every route to React Router's DEFAULT boundary: «Unexpected
 * Application Error!» over a raw English stack trace, on a page a customer is looking at. That is
 * exactly how `0490892`'s funnel crash presented — the shape defect is fixed, but the presentation
 * was a property of the router, not of that one bug, and the next crash would have looked the same.
 *
 * Applied to the TOP-LEVEL routes rather than to each leaf: React Router bubbles an error up to the
 * nearest ancestor that has a boundary, so one per branch covers every page beneath it, and a route
 * that already declares its own keeps it.
 */
const withErrorBoundary = (routes: RouteObject[]): RouteObject[] =>
  routes.map((route) => (route.errorElement ? route : { ...route, errorElement: <NotFoundPage /> }))

export const router = withViewTransition(createBrowserRouter(withErrorBoundary([
  // Public marketing homepage — the primary conversion surface. The authenticated app lives under
  // its own paths (/dashboard, /campaigns, …); `/` is public and shows "back to dashboard" when signed in.
  { path: '/', element: <PublicHomePage /> },
  // Owner 2026-10-23: the legacy /welcome page is retired. Its address is still linked from search and chat results (with or without
  // a utm_source), so it lands on the homepage instead of a dead end.
  { path: '/welcome', element: <Navigate to="/" replace /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/register', element: <RegisterPage /> },
  /*
   * Where an application lives before it is an account (SIGNUP-002).
   *
   * Public, because an applicant has no session, and the same URL serves every pre-activation state:
   * awaiting email confirmation, awaiting an OTP, in a review queue, or owing a payment. The
   * confirmation link lands here too, with `?token=`.
   */
  { path: '/signup/status', element: <AccountStatusPage /> },
  { path: '/forgot-password', element: <ForgotPasswordPage /> },
  /*
   * Where the reset link lands, carrying `?token=` and `?email=` — MAIL-009.
   *
   * Public, and it has to be: the person opening it cannot sign in, which is why they are here. The
   * token in the URL is the authorisation, and the server refuses a stale or wrong one identically.
   */
  { path: '/reset-password', element: <ResetPasswordPage /> },
  { path: '/requests/new', element: <RequestIntakePage /> },
  { path: '/requests/track', element: <RequestTrackPage /> },
  // Public policy + company pages behind the footer links. One route with a slug so adding a page is a
  // content change, and an unknown slug renders a clear not-found state rather than a blank screen.
  ...[
    'privacy', 'terms', 'data-processing', 'cookies', 'security', 'about', 'contact', 'support', 'faq',
    // LEGAL-001 — the operational policies every OAuth review and every data subject asks for.
    'retention', 'subprocessors', 'account-deletion', 'data-requests', 'acceptable-use',
    'subscriptions-refunds', 'oauth-disclosure', 'system-status',
    // LEGAL-DISCLOSURE-001 — the documented business relationships, public and sessionless.
    'business-disclosure',
  ].map((slug) => ({ path: `/${slug}`, element: <PublicInfoPage /> })),

  // Public services catalogue, read from the taxonomy engine (never a bundled array).
  /*
   * LEGAL-DELETE-001 — the deletion URL every ad-platform review asks for.
   *
   * A page of its own rather than another `PublicInfoPage` slug, because this one is a FLOW: ask,
   * prove the address, look the request up. Public and sessionless by necessity — somebody asking to
   * be deleted has usually already lost access, or never had an account at all.
   */
  { path: '/data-deletion', element: <DataDeletionPage /> },

  // FORMS-HUB-001 — a published lead form, as a stranger meets it. No sign-in, no workspace chrome.
  { path: '/f/:slug', element: <PublicFormPage /> },
  // INFLUENCER-APPROVAL-LINK-001 — the short link a client answers nominations through; sessionless, the code is the proof.
  { path: '/ok/:code', element: <PublicNominationPage /> },
  { path: '/tools', element: <ToolsIndexPage /> },
  { path: '/tools/budget-planner', element: <PublicBudgetPlannerPage /> },
  // TOOLS-SHORT-LINK-001 — Owner 2026-12-03: the shortest address for the public planner, hidden like /tools.
  { path: '/b', element: <PublicBudgetPlannerPage /> },
  { path: '/tools/:slug', element: <QuickToolPage /> },
  { path: '/services', element: <PublicServicesPage /> },
  { path: '/services/:category', element: <PublicServicesPage /> },
  // ADR 0002: the request-tracking portal lives at /portal/*. It can still hold the older code cookie
  // session (see PORTAL-AUTH-001 — the auth engines are not merged yet); what moved is the URL
  // space, so all four portals are addressed the same way. Each page guards itself: a 401 from the
  // portal endpoints returns to `/login` with the page kept. The section nav lives in PortalShell.
  /*
   * LOGIN-UNIFIED-001 — every sign-in door is `/login`, and only `/login`.
   *
   * There used to be five: `/login` with a portal chooser on it, plus `/admin/login`,
   * `/app/login`, `/agency/login`, `/influencers/login` and `/portal/login`. Six addresses that all
   * answered the same question meant six places for the answer to drift, and the chooser asked the
   * visitor something only the server can know — a client who picked «إدارة الحملات» was shown a
   * password field their account has never had.
   *
   * So the doors are gone and the addresses redirect. `replace` matters: without it, Back from
   * `/login` returns to `/app/login`, which redirects forward again — a loop the visitor cannot
   * escape with the one control they reached for.
   *
   * `LegacyLoginRedirect` carries the query string through, so `?redirect=%2Fagency%2Fclients`
   * survives and the destination after authenticating is still the page they were heading for.
   */
  { path: '/admin/login', element: <LegacyLoginRedirect /> },
  { path: '/app/login', element: <LegacyLoginRedirect /> },
  { path: '/agency/login', element: <LegacyLoginRedirect /> },
  // LOGIN-SINGLE-DOOR-001 — reverses #943's separate contact page: the Owner's order is one door for everybody.
  { path: '/portal/login', element: <LegacyLoginRedirect /> },
  { path: '/influencers/login', element: <LegacyLoginRedirect /> },

  /*
   * …and the rest of the withdrawn tree, answered BEFORE authentication (INFL-OFF-001).
   *
   * The portal's pages live inside `RequireAuth`, so a signed-out visitor opening `/influencers`
   * met the sign-in gate first and was sent to `/login?redirect=%2Finfluencers` — asked to
   * authenticate for a portal that no longer exists, and, had they done so, delivered right back to
   * a redirect. Found by the audit walking it signed OUT; every check while signed in had passed.
   *
   * Mounted only while the service is off, so switching it back on removes this route entirely
   * rather than leaving a shadow that could swallow the real tree.
   */
  ...(features.influencersUgc
    ? []
    : [{ path: '/influencers/*', element: <RequireInfluencersEnabled /> }]),
  { path: '/portal/requests', element: <ClientRequestsPage /> },
  { path: '/portal/requests/new', element: <ClientNewRequestPage /> },
  { path: '/portal/requests/:reference', element: <ClientRequestDetailPage /> },
  { path: '/portal/approvals', element: <ClientApprovalsPage /> },
  { path: '/portal/quotes', element: <ClientQuotesPage /> },
  { path: '/portal/quotes/:id', element: <ClientQuoteDetailPage /> },
  { path: '/portal/invoices', element: <ClientInvoicesPage /> },
  { path: '/portal/invoices/:id', element: <ClientInvoiceDetailPage /> },
  { path: '/portal/messages', element: <ClientMessagesPage /> },
  { path: '/portal/messages/:id', element: <ClientThreadPage /> },
  { path: '/portal/profile', element: <ClientProfilePage /> },
  { path: '/portal/files', element: <ClientFilesPage /> },
  { path: '/portal/campaigns', element: <ClientCampaignsPage /> },
  { path: '/portal/reports', element: <ClientReportsPage /> },
  { path: '/portal/reports/:reportId', element: <ClientReportViewPage /> },
  // Pre-ADR-0002 paths. Kept alive rather than deleted: these are in clients' bookmarks and in
  // emails already sent, and a dead link there costs a support conversation.
  ...legacyClientPortalRedirects,

  // PORTAL-CLIENT-001: the isolated agency-client space. `/client/*` above still means "everything
  // this contact reaches"; a space narrows every read to ONE of the agency's clients, so a person
  // named on two brands sees two separate spaces rather than one merged list. The pages are the same
  // components — the boundary is the slug in the URL, which the server checks against the spaces the
  // contact actually owns.
  { path: '/portal', element: <ClientPortalHomePage /> },
  { path: '/portal/spaces', element: <ClientSpacePickerPage /> },
  // CP-ROUTING-001 — the old `/portal/clients/<slug>/…` form, redirected to the clean one so a bookmark
  // or an email already sent still lands on the right page.
  { path: '/portal/clients/:clientSlug/*', element: <LegacyClientSpaceRedirect /> },
  { path: '/portal/clients/:clientSlug', element: <LegacyClientSpaceRedirect /> },
  // The clean form. Static segments outrank `:clientSlug`, so `/portal/requests` stays the merged view.
  { path: '/portal/:clientSlug', element: <ClientDashboardPage /> },
  { path: '/portal/:clientSlug/requests', element: <ClientRequestsPage /> },
  { path: '/portal/:clientSlug/requests/new', element: <ClientNewRequestPage /> },
  { path: '/portal/:clientSlug/requests/:reference', element: <ClientRequestDetailPage /> },
  // CLIENT-PORTAL-THREE-SECTIONS-001 — «بانتظار اعتمادك». Every page above keeps its path.
  { path: '/portal/:clientSlug/approvals', element: <ClientApprovalsPage /> },
  { path: '/portal/:clientSlug/quotes', element: <ClientQuotesPage /> },
  { path: '/portal/:clientSlug/quotes/:id', element: <ClientQuoteDetailPage /> },
  { path: '/portal/:clientSlug/invoices', element: <ClientInvoicesPage /> },
  { path: '/portal/:clientSlug/invoices/:id', element: <ClientInvoiceDetailPage /> },
  { path: '/portal/:clientSlug/messages', element: <ClientMessagesPage /> },
  { path: '/portal/:clientSlug/messages/:id', element: <ClientThreadPage /> },
  { path: '/portal/:clientSlug/campaigns', element: <ClientCampaignsPage /> },
  { path: '/portal/:clientSlug/files', element: <ClientFilesPage /> },
  { path: '/portal/:clientSlug/reports', element: <ClientReportsPage /> },
  { path: '/portal/:clientSlug/reports/:reportId', element: <ClientReportViewPage /> },
  { path: '/portal/:clientSlug/profile', element: <ClientProfilePage /> },

  /*
   * SHARE-SHORT-001 — the short public path, and the long one it replaces.
   *
   * `/r/<22 chars>` is what a client is sent now: readable, and short enough that WhatsApp and Outlook
   * do not wrap it across two lines — which is how a client ends up pasting half a link and reporting
   * that the report is broken. The old `/reports/share/<48>` route stays for every link already in
   * somebody's inbox; a shared link that stops working because we tidied a URL is a broken promise.
   */
  { path: '/r/:token', element: <PublicReport /> },
  { path: '/reports/share/:token', element: <PublicReport /> },
  { path: '/reports/print/:token', element: <PrintReport /> },
  // Email verification is public (the link can be opened on any device; the token verify endpoint is public).
  { path: '/verify-email', element: <VerifyEmailPage /> },
  // Invitation accept is public (the invitee has no account yet).
  { path: '/invite/accept', element: <InviteAcceptPage /> },
  // Development-only environment status (backend hard-blocks it in production).
  { path: '/dev/status', element: <DevStatusPage /> },
  // Pre-ADR-0002 paths, kept alive after the advertiser portal moved under /app/*.
  ...legacyAppRedirects,
  // REG-001 paths: the sections that moved from /app to /agency. Ahead of the guarded /app tree on
  // purpose — see `legacyAgencyRedirects`.
  ...legacyAgencyRedirects,

  {
    element: <RequireAuth />,
    children: [
      // Onboarding runs authenticated but OUTSIDE the AppShell + entitlement gate (no redirect loop).
      { path: 'onboarding', element: <OnboardingWizard /> },
      // ADR 0002: the portal/workspace switcher, for users who belong to more than one. Outside the
      // AppShell because it is the screen that decides WHICH shell the user is about to enter.
      { path: 'switch', element: <WorkspaceSwitcherPage /> },
      { path: 'oauth/mcp', element: <McpConsentPage /> },
      {
        element: <OnboardingGate />,
        children: [{
        // ADR 0002: the advertiser portal owns /app/*. Every section below is relative to it, so the
        // tree can no longer be half at the root and half prefixed.
        //
        // LOGIN-002: gated like every other portal. This tree was the one without a guard, so an
        // agency operator could open it and meet a rail filtered down to whatever the two portals
        // shared — no menu item promised anything false, and the page was still not theirs.
        path: 'app',
        element: <RequirePortal portal="app" />,
        children: [{
        element: <AppShell />,
        children: [
          /*
           * ANALYTICS-AS-DASHBOARD-001 — «لوحة التحكم» and «التحليلات» are one board.
           *
           * They had converged on the same filters over the same KPI strip, differing only in what
           * each drew underneath — so a reader could ask one question on two screens and be answered
           * twice, from two code paths, with nothing reconciling them. MOUNTED under both paths per
           * ADR 0002 rather than copied: a second copy is how they diverged in the first place.
           *
           * `surface` only prefixes the filter testids, so the suite's assertions against
           * `/app/dashboard` keep addressing the controls they always did.
           */
          /*
           * `/app` itself is an address people reach — a bookmark, a typed URL, a link that dropped
           * its last segment — and it rendered a blank screen, because this tree had every child
           * except an index. The agency tree has carried the equivalent redirect since ADR 0002;
           * the advertiser portal simply never got one.
           */
          /*
           * AF1 — the landing IS the role dashboard (Owner: «يظهر أول ما يدخل المستخدم»). `/app` and `/agency` are where
           * the server sends a person after sign-in, onboarding and an accepted invitation, and `Portal::landingPath`
           * now names `/…/home` itself; this redirect only keeps the bare address and old bookmarks working. The detailed
           * board stays at `/…/dashboard`, one tap away in the rail («لوحة التحليلات»).
           */
          { index: true, element: <Navigate to="/app/dashboard" replace /> },
          // ROLE-DASHBOARD-001 — the page per role, at its own address. `dashboard` below stays the detailed board it always was.
          // DASHBOARD-PATH-001 — Owner 2026-11-20: the landing is «Dashboard». `home` stays only for old bookmarks.
          { path: 'dashboard', element: <RoleDashboardPage portal="app" /> },
          { path: 'home', element: <HomeToDashboard portal="app" /> },
          { path: 'analytics', element: <AnalyticsPage /> },
          /*
           * RECOMMENDATIONS-001 — this address answered 404 while the records existed.
           *
           * Every recommendation carried a priority, an owner, a due date and an evidence line, and
           * was reachable only by opening its campaign. The field was written and never acted on.
           */
          { path: 'recommendations', element: <RecommendationsPage /> },
          { path: 'automation', element: <AutomationPage /> },
          { path: 'agents', element: <AgentCenterPage /> },
          { path: 'agents/approvals', element: <ApprovalsPage /> },
          { path: 'agents/team', element: <AgentsTeamPage /> },
          { path: 'agents/team/:agentKey', element: <AgentProfilePage /> },
          { path: 'agents/performance', element: <AgentsPerformancePage /> },
          { path: 'goals', element: <GoalsPage /> },
          { path: 'failed-actions', element: <FailedActionsPage /> },
          { path: 'system', element: <SystemStatusPage /> },
          /*
           * PORTFOLIO-SCOPE-001 §13 — «جميع المشاريع» has an ADDRESS, and that is the point.
           *
           * The agency scope is a decision somebody makes, and a decision with no URL cannot be
           * deep-linked, bookmarked or arrived at by Back — which is how «all projects» ends up
           * being inferred from an empty project selector instead of chosen.
           */
          { path: 'portfolio', element: <PortfolioPage /> },
          { path: 'projects', element: <ProjectsPage /> },
          { path: 'projects/:projectId', element: <ProjectOpenPage /> },
          { path: 'projects/:projectId/integrations', element: <ProjectIntegrationsPage /> },
          { path: 'projects/:projectId/team', element: <ProjectTeamPage /> },
                    { path: 'design', element: <DesignSystemPage /> },
          { path: 'campaigns', element: <CampaignsHome /> },
          /* ADS-MANAGER-007 — the accounts, ad groups and ads are levels of the Ads Manager; old addresses redirect there. */
          /* LAUNCH-001 — a real multi-platform launch, not the internal draft form. */
          { path: 'launch', element: <LaunchPage /> },
          { path: 'accounts', element: <LevelRedirect level="accounts" /> },
          { path: 'ad-groups', element: <LevelRedirect level="ad_sets" /> },
          { path: 'ads', element: <LevelRedirect level="ads" /> },
          { path: 'campaigns/:projectId/:campaignId', element: <CampaignDetailPage /> },
          /*
           * REG-001: the multi-client surfaces MOVED to /agency — they were never the advertiser's.
           *
           * A client roster, an inbound requests inbox, invoices raised TO a client, and client
           * conversations all presuppose that you run campaigns for other people. Mounted here they
           * turned «كل حملاتك الإعلانية المدفوعة في مكان واحد» into an agency console, which is what
           * made all five portals feel like the same product.
           *
           * Redirects rather than deletions: these paths are in bookmarks and in links already sent,
           * and the agency portal's own gate answers honestly — an operator who holds an agency
           * membership carries on to the page, and one who does not is told plainly instead of
           * meeting a blank screen. Nothing is removed from the product; it lives in one place now.
           */
          // The moved sections' redirects are registered at the TOP LEVEL (see
          // `legacyAgencyRedirects`), not here — they must resolve for someone who does not hold the
          // advertiser portal, and inside this tree the guard above would turn them away first.
          // Alerts management (the alerts engine's operator surface).
          { path: 'alerts', element: <AlertsPage /> },
          // NOTIF-V2-FOLLOWUP-001 — ONE page for every workspace type; the portal prefix only decides the path.
          { path: 'followup', element: <FollowUpPage /> },
          // FIN-LOOP-001 — the approved budget of each project (money the client put in), apart from the limits below.
          { path: 'budgets', element: <NumKeepsLtr><BudgetsPage /></NumKeepsLtr> },
          /*
           * BUDGET-GOVERNANCE-001 — the workspace's own limits, which are not the platforms'.
           *
           * Its own destination rather than a tab on a metrics page: it is configuration an operator
           * enters deliberately, and it must not be read as another view of the provider budgets the
           * dashboard already paces against.
           */
          { path: 'spend-limits', element: <NumKeepsLtr><SpendLimitsPage /></NumKeepsLtr> },
          // Expansion internal surfaces. Integrations is CANONICAL at /app/integrations and absorbs the
          // Connection Center + the Google Drive connector; Branding lives under Settings. Legacy/duplicate
          // routes redirect (see docs/ROUTE_REDIRECT_MAP.md) — no dead links, one engine per function.
          ...requestJourneyRoutes,
          ...subscriptionsRoutes,
          { path: 'integrations', element: <IntegrationsPage /> },
          // The separate tools page is withdrawn (Owner 2026-12-12): an old address lands on Integrations.
          { path: 'integrations/tools', element: <Navigate to=".." relative="path" replace /> },
          // SALLA-INSTALL-001 — a store installed from Salla's side, claimed into this workspace.
          { path: 'store-install', element: <StoreInstallPage /> },
          { path: 'files', element: <FilesLibraryPage /> },
          /*
           * INTEG-RUNTIME §2 — Drive is a FILE source, not one of the eight providers.
           *
           * It used to live at `/integrations/drive`, which put a ninth provider on the integrations
           * surface. Its folder links feed the files library and the client portal's attachments, so
           * the capability stays; what moves is the claim that it is an integration.
           */
          { path: 'files/drive', element: <DrivePage /> },
          { path: 'connections', element: <Navigate to="/app/integrations" replace /> },
          { path: 'drive', element: <Navigate to="/app/files/drive" replace /> },
          { path: 'branding', element: <Navigate to="/app/settings/branding" replace /> },
          { path: 'content', element: <ContentHub /> },
          /*
           * §15.6 — one creative's own address, so it can be linked, refreshed and returned to.
           *
           * No project id: the library spans projects and a card does not carry one, so a route that
           * required it could not be linked to from the page that lists them. The ceiling is the
           * membership's, applied on the server to the lookup itself.
           */
          // Before `content/:creativeId` in the file for legibility; React Router ranks the static
          // segment above the dynamic one either way, so `/app/content/groups` is the groups page and
          // never a creative whose id is the word "groups".
          { path: 'content/groups', element: <CreativeGroupsPage portal="app" /> },
          { path: 'content/:creativeId', element: <CreativeDetailPage portal="app" /> },
          { path: 'reports', element: <ReportsPage /> },
          { path: 'tasks', element: <TasksPage /> },
          { path: 'short-links', element: <ShortLinksPage /> },
          { path: 'planner', element: <PlannerPage /> },
          // FORMS-HUB-001 — the project's lead forms and their builder.
          { path: 'forms', element: <FormsPage /> },
          { path: 'forms/:formId', element: <FormBuilderPage /> },
          /*
           * `approvals`, `tracking`, `optimization` and `opportunities` are GONE (REVIEW-001).
           *
           * Each rendered a card saying the module was «part of a later phase» while claiming the
           * foundation was in place — product copy about the roadmap, served as if it were a page.
           * None was linked from any nav or any other page, so the only way to reach one was to type
           * its URL, and what you got was a screen that looked built and did nothing.
           *
           * A route that does not exist now answers as a route that does not exist. That is the
           * honest state of an unbuilt module, and it is what `NotFoundPage` is for.
           */

          // …but notifications DID have a real destination all along. The placeholder sat in front
          // of a working page instead of leading to it.
          { path: 'notifications', element: <Navigate to="/app/account/notifications" replace /> },
          /*
           * `team` is a section this portal offers — `Portal::App::sections()` says so, and the
           * server sends it in `account.nav` — but the advertiser's team lives inside Settings
           * rather than on the rail, deliberately (an advertiser has one workspace; an agency has
           * clients to scope people to, which is why `/agency/team` is its own page).
           *
           * So the address existed in the catalogue and answered 404, while the identical address in
           * the other portal worked. A moved section redirects: ADR 0002 decision 5.
           */
          { path: 'team', element: <Navigate to="/app/settings/permissions" replace /> },
          // User account settings (self). Workspace/org settings live under /settings/workspace.
          {
            // SYSTEM settings (sidebar). Workspace-wide only — no personal settings here.
            path: 'settings',
            element: <SettingsLayout />,
            children: [
              { index: true, element: <Navigate to="/app/settings/workspace" replace /> },
              { path: 'workspace', element: <SettingsPage only={['general', 'clients', 'projects', 'notifications', 'security']} navigation={false} /> },
              { path: 'permissions', element: <SettingsPage only={['team']} title="الفريق والصلاحيات" subtitle="من يدخل، بأي دور، وما يظهر لكل عضو" /> },
              // PLATFORM-level, moved to /admin/settings (ADMIN-001): the public marketing site is
              // the platform's, not one tenant's, and a tenant administrator could edit it here.
              { path: 'public-pages', element: <Navigate to="/admin/settings" replace /> },
              { path: 'portals', element: <Navigate to="/admin/settings" replace /> },
              // Identity/Branding lives INSIDE Settings (canonical — not a standalone nav section).
              { path: 'branding', element: <BrandingCenterPage /> },
              { path: 'taxonomies', element: <Navigate to="/admin/settings" replace /> },
              // Personal settings moved to /account — keep old links working.
              { path: 'profile', element: <Navigate to="/account/profile" replace /> },
              { path: 'password', element: <Navigate to="/account/password" replace /> },
              { path: 'security', element: <Navigate to="/account/security" replace /> },
              { path: 'preferences', element: <Navigate to="/account/preferences" replace /> },
              { path: 'notifications', element: <Navigate to="/account/notifications" replace /> },
            ],
          },
          {
            // USER settings — reachable ONLY from the account menu in the top bar.
            path: 'account',
            element: <AccountSettingsLayout />,
            children: [
              { index: true, element: <Navigate to="/app/account/profile" replace /> },
              { path: 'profile', element: <ProfilePage /> },
              { path: 'password', element: <PasswordPage /> },
              { path: 'security', element: <SecurityPage /> },
              { path: 'preferences', element: <PreferencesPage /> },
              { path: 'notifications', element: <PersonalNotificationsPage /> },
              // MCP-SERVER-001
              { path: 'ai', element: <AiConnectPage /> },
            ],
          },
          // Sales CRM (behind sales_crm_enabled; routes always exist, nav is gated).
          { path: 'leads', element: <LeadsPage /> },
          /*
           * LEAD-OPERATIONS-001 — the follow-up workspace.
           *
           * A child of `leads` rather than a rail entry of its own: the rail is gated by an
           * entitlement key and there is no `leads` one, so inventing a key to hang a link on would
           * put a nav decision inside a feature commit. It is reached from the leads screen, which
           * is where a reader asking «what is overdue» already is.
           */
          { path: 'leads/workspace', element: <FollowUpWorkspacePage /> },
          // EXECUTIVE-OPS-DASHBOARD-001 — spend, leads and follow-up joined; reached from the leads screen.
          { path: 'leads/executive', element: <ExecutiveOpsPage /> },
        ],
        }],
      },
      // ADR 0002: the agency portal owns /agency/*. It is a portal, not a menu variant — its own
      // shell, its own landing, its own entry gate. Several sections below are the SAME engines the
      // advertiser portal uses, mounted here rather than copied, because the business rules must not
      // exist twice; the rows they show are narrowed on the server by the membership's client scope.
      // Their internal links resolve through `usePortalPath()`, so following one keeps the operator
      // inside /agency instead of dropping them into /app mid-journey.
      // ADR 0002 / ADMIN-001: the platform owner's console. Not a tenant — it administers them.
      // Gated on `is_platform_admin`, never on a membership: giving the owner a membership to reach
      // this would place them inside one of the workspaces they administer.
      {
        path: 'admin',
        element: <RequirePlatformAdmin />,
        children: [{
          element: <AdminShell />,
          children: [
            { index: true, element: <PlatformOverviewPage /> },
            // PLATFORM-OWNER-ACCESS-001 — «اختر المساحة»: the step after the owner signs in; every workspace, entered as its owner.
            { path: 'workspaces', element: <PlatformWorkspacesPage /> },
            /*
             * ADMIN-ACCOUNT-001 — the platform owner's OWN profile, password and security (two-step, sessions), inside the
             * console and behind RequirePlatformAdmin. The admin menu pointed at `/app/account/*`, which refused him and
             * bounced him to `/admin`, so he could not change his password. Notifications and MCP stay out: their server
             * routes are workspace-scoped.
             */
            {
              path: 'account',
              element: <AccountSettingsLayout />,
              children: [
                { index: true, element: <Navigate to="/admin/account/profile" replace /> },
                { path: 'profile', element: <ProfilePage /> },
                { path: 'password', element: <PasswordPage /> },
                { path: 'security', element: <SecurityPage /> },
                { path: 'preferences', element: <PreferencesPage /> },
                { path: '*', element: <Navigate to="/admin/account/profile" replace /> },
              ],
            },
            // ADMIN-WORKSPACES-002 — «المستأجرون» and «دخول المساحات» are one page now; an old link keeps its search.
            { path: 'tenants', element: <TenantsRedirect /> },
            // SIGNUP-003 — applications that have NOT become tenants yet, which is why this is its
            // own entry rather than a tab inside Tenants.
            { path: 'registrations', element: <RegistrationsPage /> },
            // PLATFORM-SERVICE-INBOX-001 — services ordered from the official site. Platform-owned, never a
            // subscriber's requests: those stay in that subscriber's own `/agency/requests`.
            { path: 'requests', element: <ServiceRequestsPage /> },
            { path: 'inbox', element: <PlatformInboxPage /> },
            { path: 'billing', element: <AdminBillingPage /> },
            { path: 'addons', element: <AddonsPage /> },
            { path: 'plan-migration', element: <PlanMigrationPage /> },
            { path: 'usage', element: <UsageMetersPage /> },
            { path: 'tax', element: <TaxPage /> },
            { path: 'plan-migration', element: <PlanMigrationPage /> },
            { path: 'usage', element: <UsageMetersPage /> },
            { path: 'tax', element: <TaxPage /> },
            { path: 'settings', element: <SystemSettingsPage /> },
            // PAYSET-001 — the gateways. Its own page rather than a tab, because it is the surface an
            // operator opens when money is not moving.
            { path: 'settings/integrations/payments', element: <PaymentSettingsPage /> },
            { path: 'features', element: <PlatformFeaturesPage /> },
            // PROVCFG-001 — the ad and commerce providers' OAuth apps. Its own page rather than a tab
            // inside System settings, because it is the surface an operator opens when a customer
            // cannot connect a platform, and it is the only place these keys can be written.
            { path: 'settings/integrations', element: <ProviderSettingsPage /> },
            // META-CANDIDATE-001 — the one isolated Candidate Meta app and its round-trip checklist.
            // The Candidate OAuth callback returns here with `?outcome=`.
            { path: 'settings/integrations/meta-candidate', element: <MetaCandidatePage /> },
            { path: 'settings/integrations/meta-saas', element: <MetaSaasPage /> },
            // LEGAL-001 — the operator's own legal identity, as printed on the public policies.
            { path: 'settings/platform', element: <PlatformLegalPage /> },
            /*
             * FX-FEED-001 — where exchange rates come from.
             *
             * On the platform console because one USD→SAR quote converts every tenant's spend on the
             * same day: a tenant able to set it could move their own reported ROAS by editing a number.
             */
            { path: 'settings/currency-rates', element: <CurrencyRatesPage /> },
            // AI-PLATFORM-KEY-001
            { path: 'settings/ai', element: <AiKeyPage /> },
            // REVIEW-001 — per-provider platform-review readiness, eight distinct checklists.
            { path: 'integrations/review', element: <ProviderReviewPage /> },
            { path: 'cutover', element: <CutoverPage /> },
            // MAIL-014 — the mail ledger and the message gallery. Its own entry rather than a tab
            // inside Audit: it is the surface an operator opens when a customer says an email never
            // arrived, and the audit trail is about people's actions rather than the mailer's.
            { path: 'email', element: <EmailOperationsPage /> },
            // NOTIF-V2-SETTINGS-UI-001 — the platform's notification layer: catalog, texts, plan features, footprint, statistics.
            { path: 'notifications', element: <AdminNotificationsPage /> },
            { path: 'audit', element: <AuditPage /> },
          ],
        }],
      },
      {
        path: 'agency',
        element: <RequireAgencyPortal />,
        children: [{
          element: <AgencyShell />,
          children: [
            // The landing is the role dashboard (see the `/app` index above).
            { index: true, element: <Navigate to="/agency/dashboard" replace /> },
            { path: 'dashboard', element: <RoleDashboardPage portal="agency" /> },
            { path: 'home', element: <HomeToDashboard portal="agency" /> },
            { path: 'clients', element: <ClientsPortfolioPage /> },
            { path: 'clients/:clientId', element: <ClientCommandCenterPage /> },
            { path: 'requests', element: <RequestsDashboardPage /> },
            { path: 'requests/:requestId', element: <RequestDetailPage /> },
            { path: 'portfolio', element: <PortfolioPage /> },
            // CLIENT-UNIT-001 — the project directory is merged into the clients; old links land on the client.
            { path: 'projects', element: <AgencyProjectsIndexRedirect /> },
            // PROJECT-LIFECYCLE-001 §8 — still lands on the client for a live project; an archived one opens view-only.
            { path: 'projects/:projectId', element: <ProjectOpenPage /> },
            { path: 'projects/:projectId/integrations', element: <ProjectIntegrationsPage /> },
            { path: 'projects/:projectId/team', element: <ProjectTeamPage /> },
            /*
             * CONNECT-001 — the agency's own connect surface.
             *
             * It existed only under `/app`, so an agency operator — the reader who connects platforms
             * on behalf of five clients, and therefore the one who needs it most — had no page to
             * reach at all. The API has always accepted them (`portal:app,agency` on every
             * integrations route); it was only the URL that was missing.
             *
             * MOUNTED, not copied. Same component as `/app/integrations`, per ADR 0002.
             */
            { path: 'integrations', element: <IntegrationsPage /> },
            // The separate tools page is withdrawn (Owner 2026-12-12): an old address lands on Integrations.
            { path: 'integrations/tools', element: <Navigate to=".." relative="path" replace /> },
              /*
             * The analytics page, missing from this portal for exactly the reason `/agency/integrations`
             * was.
             *
             * Every metrics route is `portal:app,agency` on the server and always has been — the API
             * has never refused an agency operator. Only the URL was absent, so the reader who runs
             * media for five clients, and is therefore the one who most needs «أساس الأرقام» and the
             * attribution block, had no page to open. `/agency/analytics` answered 404.
             *
             * MOUNTED, not copied — same component as `/app/analytics`, per ADR 0002. A second copy is
             * how two portals start disagreeing about what a figure means.
             */
            { path: 'analytics', element: <AnalyticsPage /> },
            { path: 'campaigns', element: <CampaignsHome /> },
            /* ADS-MANAGER-007 — the accounts, ad groups and ads are levels of the Ads Manager; old addresses redirect there. */
            /* LAUNCH-001 — a real multi-platform launch, not the internal draft form. */
            { path: 'launch', element: <LaunchPage /> },
            { path: 'accounts', element: <LevelRedirect level="accounts" /> },
            { path: 'ad-groups', element: <LevelRedirect level="ad_sets" /> },
            { path: 'ads', element: <LevelRedirect level="ads" /> },
            { path: 'campaigns/:projectId/:campaignId', element: <CampaignDetailPage /> },
            /* INFL-ACCESS-001 — the page itself sends a reader away while the service is off. */
            { path: 'influencers', element: <AgencyInfluencersPage /> },
            { path: 'content', element: <ContentHub /> },
            // MOUNTED, not copied — the same page, told which portal to return to (ADR 0002).
            { path: 'content/groups', element: <CreativeGroupsPage portal="agency" /> },
            { path: 'content/:creativeId', element: <CreativeDetailPage portal="agency" /> },
            { path: 'reports', element: <ReportsPage /> },
            { path: 'alerts', element: <AlertsPage /> },
            { path: 'followup', element: <FollowUpPage /> },
            /*
             * AGENCY-DECISION-SURFACES-001 — the two decision pages existed only under `/app`.
             *
             * An agency operator running media for five clients had no Recommendations and no Spend
             * limits: `/agency/recommendations` answered the not-found page while the API accepted
             * agency operators on both routes. MOUNTED, not copied — the same pages, which already
             * resolve their own portal for every link they draw.
             */
            { path: 'recommendations', element: <RecommendationsPage /> },
            { path: 'automation', element: <AutomationPage /> },
            { path: 'agents', element: <AgentCenterPage /> },
            { path: 'agents/approvals', element: <ApprovalsPage /> },
            { path: 'agents/team', element: <AgentsTeamPage /> },
            { path: 'agents/team/:agentKey', element: <AgentProfilePage /> },
            { path: 'agents/performance', element: <AgentsPerformancePage /> },
            { path: 'goals', element: <GoalsPage /> },
            { path: 'failed-actions', element: <FailedActionsPage /> },
            { path: 'budgets', element: <NumKeepsLtr><BudgetsPage /></NumKeepsLtr> },
            { path: 'spend-limits', element: <NumKeepsLtr><SpendLimitsPage /></NumKeepsLtr> },
            { path: 'delivery', element: <DeliveryOverviewPage /> },
            { path: 'tasks', element: <TasksPage /> },
          { path: 'short-links', element: <ShortLinksPage /> },
          { path: 'planner', element: <PlannerPage /> },
            { path: 'forms', element: <FormsPage /> },
            { path: 'forms/:formId', element: <FormBuilderPage /> },
            { path: 'files', element: <FilesLibraryPage /> },
          /*
           * INTEG-RUNTIME §2 — Drive is a FILE source, not one of the eight providers.
           *
           * It used to live at `/integrations/drive`, which put a ninth provider on the integrations
           * surface. Its folder links feed the files library and the client portal's attachments, so
           * the capability stays; what moves is the claim that it is an integration.
           */
          { path: 'files/drive', element: <DrivePage /> },
            { path: 'team', element: <AgencyTeamPage /> },
            ...messagingRoutes,
            ...billingRoutes,
            // The agency's own plan with CampaignsHub — distinct from the invoices it raises to its
            // clients, which is what `billingRoutes` above is.
            ...subscriptionsRoutes,
            /*
             * The agency's WORKSPACE settings (LOGIN-002).
             *
             * The agency portal had none: every settings link led to `/app/settings`, so configuring
             * an agency meant leaving the agency portal for the advertiser one — and, once /app was
             * guarded, meant being refused. Workspace settings belong inside the workspace's own
             * portal, which is what the five-portal structure says.
             *
             * Same engine as the advertiser's, mounted here rather than copied. Personal and
             * security settings are NOT here — those live under the account menu, in one place, for
             * every portal.
             */
            {
              path: 'settings',
              element: <SettingsLayout />,
              children: [
                { index: true, element: <Navigate to="/agency/settings/workspace" replace /> },
                { path: 'workspace', element: <SettingsPage only={['general', 'clients', 'projects', 'notifications', 'security']} navigation={false} /> },
                { path: 'permissions', element: <SettingsPage only={['team']} title="الفريق والصلاحيات" subtitle="من يدخل، بأي دور، وما يظهر لكل عضو" /> },
                { path: 'branding', element: <BrandingCenterPage /> },
              ],
            },
            {
              // Personal settings, reachable ONLY from the account menu — same rule in every portal.
              path: 'account',
              element: <AccountSettingsLayout />,
              children: [
                { index: true, element: <Navigate to="/agency/account/profile" replace /> },
                { path: 'profile', element: <ProfilePage /> },
                { path: 'password', element: <PasswordPage /> },
                { path: 'security', element: <SecurityPage /> },
                { path: 'preferences', element: <PreferencesPage /> },
                { path: 'notifications', element: <PersonalNotificationsPage /> },
                // MCP-SERVER-001
                { path: 'ai', element: <AiConnectPage /> },
              ],
            },
          ],
        }],
      },
      // ADR 0002 / INFL-001: the influencers & UGC portal. Its two halves have different boundaries
      // and that is the point — the roster is agency-wide, while collaborations carry the client and
      // narrow with the same client-scope ceiling every other client-bound surface uses.
      /*
       * The influencers portal tree — MOUNTED ONLY while the service is offered (INFL-OFF-001).
       *
       * Guarding it from inside was not enough: these routes live under `RequireAuth`, and they are
       * more specific than the `/influencers/*` catch above, so a signed-out visitor met the sign-in
       * gate first and was sent to `/login?redirect=%2Finfluencers` — asked to authenticate for a
       * portal that no longer exists. Unmounting the tree lets the catch answer instead.
       *
       * The tree itself is untouched below. Flipping the flag mounts it again, whole.
       */
      ...(features.influencersUgc ? [{
        path: 'influencers',
        /*
         * INFL-OFF-001 wraps the portal guard rather than replacing it.
         *
         * The outer guard asks "is this service being offered?" and the inner one asks "does this
         * person hold it?" — in that order, so a membership grants nothing while the sub-system is
         * closed. Nothing below is deleted; flipping the flag restores the portal whole.
         */
        element: <RequireInfluencersEnabled />,
        children: [{
          path: '',
          element: <RequireInfluencerPortal />,
          children: [
          /*
           * Personal settings, in THIS portal (LOGIN-002).
           *
           * Both influencer shells render the account menu, and until now it had nowhere to go here:
           * a creator clicking "Profile" was sent to `/app/account/profile`, another portal's copy,
           * which the guard then refused. Personal settings belong to the person and must exist
           * wherever that person signs in.
           */
          {
            path: 'account',
            element: <AccountSettingsLayout />,
            children: [
              { index: true, element: <Navigate to="/influencers/account/profile" replace /> },
              { path: 'profile', element: <ProfilePage /> },
              { path: 'password', element: <PasswordPage /> },
              { path: 'security', element: <SecurityPage /> },
              { path: 'preferences', element: <PreferencesPage /> },
              { path: 'notifications', element: <PersonalNotificationsPage /> },
              // MCP-SERVER-001
              { path: 'ai', element: <AiConnectPage /> },
            ],
          },
          /*
           * The CREATOR's side (INFL-002) — its own shell, deliberately outside InfluencerShell.
           *
           * Same portal, opposite party to the agreement, so it is not the operator's tree with
           * items hidden: a creator has one destination, and the shell here has no rail because
           * there is nothing to navigate between. Reusing InfluencerShell would have put a roster
           * link in front of every creator, leading to a page the API refuses.
           */
          {
            path: 'me',
            element: <CreatorShell />,
            children: [
              { index: true, element: <CreatorWorkPage /> },
              { path: ':collaborationId', element: <CreatorCollaborationPage /> },
            ],
          },
          {
            element: <InfluencerShell />,
            children: [
              { index: true, element: <CollaborationsPage /> },
              { path: 'roster', element: <RosterPage /> },
              { path: 'network', element: <CreatorNetworkPage /> },
              // The shortlist and its decisions (INFL-003) — the half of the contract that records
              // what was ASKED, including the answers that were no.
              { path: 'nominations', element: <NominationsPage /> },
              { path: 'deliverables', element: <DeliverablesPage /> },
              // INFLUENCER-IMPACT-001 — inside the tree that is unmounted while the service is withdrawn.
              { path: 'impact', element: <ImpactPage /> },
            ],
          },
          ],
        }],
      }] : []),
      ],
      },
    ],
  },
  /*
   * The catch-all. Without it React Router rendered its default boundary for any unmatched URL —
   * a blank white page with the error only in the console, which reads as the product being broken
   * rather than as a wrong address. Last in the list, so it can only ever match what nothing else did.
   */
  { path: '*', element: <NotFoundPage />, errorElement: <NotFoundPage /> },
])))
