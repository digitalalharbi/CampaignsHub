# جرد الصفحات الفرعية — SUBPAGE-PARITY-001 (2026-12-20)

مستخرج من مسارات الراوتر البرمجية نفسها (`frontend/src/app/router.tsx`)، لا من القائمة الجانبية. «مكونات مشتركة» = الصفحة أو ما تستورده من مجلد ميزتها يستخدم المكونات التحليلية المشتركة (لوحات التحليلات والبطاقات والرسوم والبلاطات). الحالة آلية وتقريبية: تُظهر ما لا يستخدم أي مكوّن مشترك، ولا تحكم بجودة تصميم صفحة تستخدمها. الاستثناء من الرسوم التحليلية ليس استثناءً من جودة التصميم أو الفحص البصري؛ لا تُعتبر أي صفحة مقبولة بصرياً بمجرد وجود مكوّن مشترك.

- صفحات التفاصيل (مسار فيه `:param`): 33؛ على المكونات المشتركة: 12؛ استثناءات معلّلة (نماذج وتحويلات وتدفقات بلا أرقام): 21؛ **تحتاج تطويراً: 0**
- إجمالي الصفحات الموجّهة: 142

| الصفحة | المسارات | النوع | الحالة | الأسطر |
|---|---|---|---|---|
| AccountSettingsLayout | `account`<br>`account`<br>`account`<br>`account` | صفحة | يحتاج مراجعة | 78 |
| AccountStatusPage | `/signup/status` | صفحة | يحتاج مراجعة | 587 |
| AddonsPage | `addons` | صفحة | يحتاج مراجعة | 77 |
| AdminBillingPage | `billing` | صفحة | مكونات مشتركة | 665 |
| AdminNotificationsPage | `notifications` | صفحة | يحتاج مراجعة | 221 |
| AgencyInfluencersPage | `influencers` | صفحة | يحتاج مراجعة | 52 |
| AgencyProjectsIndexRedirect | `projects` | صفحة | يحتاج مراجعة | 0 |
| AgencyTeamPage | `team` | صفحة | يحتاج مراجعة | 512 |
| AgentCenterPage | `agents`<br>`agents` | صفحة | مكونات مشتركة | 128 |
| AgentProfilePage | `agents/team/:agentKey`<br>`agents/team/:agentKey` | تفاصيل | مكونات مشتركة | 201 |
| AgentsPerformancePage | `agents/performance`<br>`agents/performance` | صفحة | يحتاج مراجعة | 203 |
| AgentsTeamPage | `agents/team`<br>`agents/team` | صفحة | يحتاج مراجعة | 244 |
| AiConnectPage | `ai`<br>`ai`<br>`ai` | صفحة | يحتاج مراجعة | 316 |
| AiKeyPage | `settings/ai` | صفحة | يحتاج مراجعة | 268 |
| AlertsPage | `alerts`<br>`alerts` | صفحة | مكونات مشتركة | 1197 |
| AnalyticsPage | `analytics`<br>`analytics` | صفحة | مكونات مشتركة | 4182 |
| ApprovalsPage | `agents/approvals`<br>`agents/approvals` | صفحة | يحتاج مراجعة | 292 |
| AuditPage | `audit` | صفحة | يحتاج مراجعة | 136 |
| AutomationPage | `automation`<br>`automation` | صفحة | يحتاج مراجعة | 353 |
| BrandingCenterPage | `branding`<br>`branding` | صفحة | يحتاج مراجعة | 461 |
| BudgetsPage | `budgets`<br>`budgets` | صفحة | مكونات مشتركة | 318 |
| CampaignDetailPage | `campaigns/:projectId/:campaignId`<br>`campaigns/:projectId/:campaignId` | تفاصيل | مكونات مشتركة | 545 |
| CampaignsHome | `campaigns`<br>`campaigns` | صفحة | مكونات مشتركة | 18 |
| ClientApprovalsPage | `/portal/approvals`<br>`/portal/:clientSlug/approvals` | تفاصيل | استثناء: client portal workflow: approvals | 169 |
| ClientCampaignsPage | `/portal/campaigns`<br>`/portal/:clientSlug/campaigns` | تفاصيل | مكونات مشتركة | 185 |
| ClientCommandCenterPage | `clients/:clientId` | تفاصيل | مكونات مشتركة | 334 |
| ClientDashboardPage | `/portal/:clientSlug` | تفاصيل | مكونات مشتركة | 218 |
| ClientFilesPage | `/portal/files`<br>`/portal/:clientSlug/files` | تفاصيل | استثناء: client portal workflow: files | 160 |
| ClientInvoiceDetailPage | `/portal/invoices/:id`<br>`/portal/:clientSlug/invoices/:id` | تفاصيل | استثناء: client portal workflow: one invoice | 135 |
| ClientInvoicesPage | `/portal/invoices`<br>`/portal/:clientSlug/invoices` | تفاصيل | استثناء: client portal workflow: invoices | 87 |
| ClientMessagesPage | `/portal/messages`<br>`/portal/:clientSlug/messages` | تفاصيل | استثناء: client portal workflow: conversations | 123 |
| ClientNewRequestPage | `/portal/requests/new`<br>`/portal/:clientSlug/requests/new` | تفاصيل | استثناء: client portal workflow: a new request (form) | 203 |
| ClientPortalHomePage | `/portal` | صفحة | مكونات مشتركة | 53 |
| ClientProfilePage | `/portal/profile`<br>`/portal/:clientSlug/profile` | تفاصيل | استثناء: client portal workflow: the client profile | 70 |
| ClientQuoteDetailPage | `/portal/quotes/:id`<br>`/portal/:clientSlug/quotes/:id` | تفاصيل | استثناء: client portal workflow: one quote | 150 |
| ClientQuotesPage | `/portal/quotes`<br>`/portal/:clientSlug/quotes` | تفاصيل | استثناء: client portal workflow: quotes | 88 |
| ClientReportsPage | `/portal/reports`<br>`/portal/:clientSlug/reports` | تفاصيل | استثناء: client portal: the list of report links (the report itself is the shared PublicReport) | 109 |
| ClientReportViewPage | `/portal/reports/:reportId`<br>`/portal/:clientSlug/reports/:reportId` | تفاصيل | مكونات مشتركة | 30 |
| ClientRequestDetailPage | `/portal/requests/:reference`<br>`/portal/:clientSlug/requests/:reference` | تفاصيل | استثناء: client portal workflow: one request | 274 |
| ClientRequestsPage | `/portal/requests`<br>`/portal/:clientSlug/requests` | تفاصيل | استثناء: client portal workflow: requests | 72 |
| ClientSpacePickerPage | `/portal/spaces` | صفحة | يحتاج مراجعة | 93 |
| ClientsPortfolioPage | `clients` | صفحة | مكونات مشتركة | 502 |
| ClientThreadPage | `/portal/messages/:id`<br>`/portal/:clientSlug/messages/:id` | تفاصيل | استثناء: client portal workflow: one conversation | 122 |
| ContentHub | `content`<br>`content` | صفحة | مكونات مشتركة | 93 |
| CreativeDetailPage | `content/:creativeId`<br>`content/:creativeId` | تفاصيل | مكونات مشتركة | 740 |
| CreativeGroupsPage | `content/groups`<br>`content/groups` | صفحة | مكونات مشتركة | 618 |
| CreatorCollaborationPage | `:collaborationId` | تفاصيل | استثناء: influencers service, withdrawn by INFL-OFF-001 | 391 |
| CreatorNetworkPage | `network` | صفحة | مكونات مشتركة | 401 |
| CreatorShell | `me` | صفحة | يحتاج مراجعة | 130 |
| CurrencyRatesPage | `settings/currency-rates` | صفحة | يحتاج مراجعة | 385 |
| CutoverPage | `cutover` | صفحة | مكونات مشتركة | 331 |
| DataDeletionPage | `/data-deletion` | صفحة | يحتاج مراجعة | 344 |
| DeliverablesPage | `deliverables` | صفحة | يحتاج مراجعة | 251 |
| DeliveryOverviewPage | `delivery` | صفحة | مكونات مشتركة | 157 |
| DesignSystemPage | `design` | صفحة | يحتاج مراجعة | 198 |
| DevStatusPage | `/dev/status` | صفحة | يحتاج مراجعة | 149 |
| DrivePage | `files/drive`<br>`files/drive` | صفحة | مكونات مشتركة | 351 |
| EmailOperationsPage | `email` | صفحة | يحتاج مراجعة | 572 |
| ExecutiveOpsPage | `leads/executive` | صفحة | مكونات مشتركة | 238 |
| FailedActionsPage | `failed-actions`<br>`failed-actions` | صفحة | يحتاج مراجعة | 93 |
| FilesLibraryPage | `files`<br>`files` | صفحة | مكونات مشتركة | 304 |
| FollowUpPage | `followup`<br>`followup` | صفحة | يحتاج مراجعة | 74 |
| FollowUpWorkspacePage | `leads/workspace` | صفحة | مكونات مشتركة | 256 |
| ForgotPasswordPage | `/forgot-password` | صفحة | يحتاج مراجعة | 53 |
| FormBuilderPage | `forms/:formId`<br>`forms/:formId` | تفاصيل | استثناء: form builder (editing, no figures) | 351 |
| FormsPage | `forms`<br>`forms` | صفحة | يحتاج مراجعة | 150 |
| GoalsPage | `goals`<br>`goals` | صفحة | يحتاج مراجعة | 195 |
| HomeToDashboard | `home`<br>`home` | صفحة | يحتاج مراجعة | 0 |
| ImpactPage | `impact` | صفحة | مكونات مشتركة | 262 |
| IntegrationsPage | `integrations`<br>`integrations` | صفحة | مكونات مشتركة | 694 |
| InviteAcceptPage | `/invite/accept` | صفحة | يحتاج مراجعة | 92 |
| LaunchPage | `launch`<br>`launch` | صفحة | يحتاج مراجعة | 1049 |
| LeadsPage | `leads` | صفحة | مكونات مشتركة | 514 |
| LegacyClientSpaceRedirect | `/portal/clients/:clientSlug/*`<br>`/portal/clients/:clientSlug` | تفاصيل | استثناء: redirect to the client space (no page) | 0 |
| LegacyLoginRedirect | `/admin/login`<br>`/app/login`<br>`/agency/login`<br>`/portal/login`<br>`/influencers/login` | صفحة | يحتاج مراجعة | 33 |
| LevelRedirect | `accounts`<br>`ad-groups`<br>`ads`<br>`accounts`<br>`ad-groups`<br>`ads` | صفحة | يحتاج مراجعة | 15 |
| LoginPage | `/login` | صفحة | يحتاج مراجعة | 851 |
| McpConsentPage | `oauth/mcp` | صفحة | يحتاج مراجعة | 177 |
| MetaCandidatePage | `settings/integrations/meta-candidate` | صفحة | يحتاج مراجعة | 427 |
| MetaSaasPage | `settings/integrations/meta-saas` | صفحة | يحتاج مراجعة | 427 |
| Navigate | `/welcome`<br>`integrations/tools`<br>`connections`<br>`drive`<br>`branding`<br>`notifications`<br>`team`<br>`public-pages`<br>`portals`<br>`taxonomies`<br>`profile`<br>`password`<br>`security`<br>`preferences`<br>`notifications`<br>`*`<br>`integrations/tools` | صفحة | يحتاج مراجعة | 0 |
| NominationsPage | `nominations` | صفحة | مكونات مشتركة | 432 |
| NotFoundPage | `*` | صفحة | يحتاج مراجعة | 0 |
| OnboardingWizard | `onboarding` | صفحة | يحتاج مراجعة | 205 |
| PasswordPage | `password`<br>`password`<br>`password`<br>`password` | صفحة | يحتاج مراجعة | 91 |
| PaymentSettingsPage | `settings/integrations/payments` | صفحة | يحتاج مراجعة | 383 |
| PersonalNotificationsPage | `notifications`<br>`notifications`<br>`notifications` | صفحة | يحتاج مراجعة | 23 |
| PlanMigrationPage | `plan-migration`<br>`plan-migration` | صفحة | يحتاج مراجعة | 283 |
| PlannerPage | `planner`<br>`planner` | صفحة | مكونات مشتركة | 25 |
| PlatformFeaturesPage | `features` | صفحة | يحتاج مراجعة | 148 |
| PlatformInboxPage | `inbox` | صفحة | يحتاج مراجعة | 288 |
| PlatformLegalPage | `settings/platform` | صفحة | يحتاج مراجعة | 178 |
| PlatformWorkspacesPage | `workspaces` | صفحة | يحتاج مراجعة | 215 |
| PortfolioPage | `portfolio`<br>`portfolio` | صفحة | مكونات مشتركة | 643 |
| PreferencesPage | `preferences`<br>`preferences`<br>`preferences`<br>`preferences` | صفحة | يحتاج مراجعة | 76 |
| PrintReport | `/reports/print/:token` | تفاصيل | مكونات مشتركة | 564 |
| ProfilePage | `profile`<br>`profile`<br>`profile`<br>`profile` | صفحة | يحتاج مراجعة | 98 |
| ProjectIntegrationsPage | `projects/:projectId/integrations`<br>`projects/:projectId/integrations` | تفاصيل | مكونات مشتركة | 566 |
| ProjectOpenPage | `projects/:projectId`<br>`projects/:projectId` | تفاصيل | استثناء: project lifecycle: archive, restore, trash (a state screen, no figures) | 143 |
| ProjectsPage | `projects` | صفحة | مكونات مشتركة | 755 |
| ProjectTeamPage | `projects/:projectId/team`<br>`projects/:projectId/team` | تفاصيل | استثناء: team and permissions management (no figures) | 287 |
| ProviderReviewPage | `integrations/review` | صفحة | يحتاج مراجعة | 170 |
| ProviderSettingsPage | `settings/integrations` | صفحة | يحتاج مراجعة | 548 |
| PublicBudgetPlannerPage | `/tools/budget-planner`<br>`/b` | صفحة | مكونات مشتركة | 196 |
| PublicFormPage | `/f/:slug` | تفاصيل | استثناء: public lead form (intake, no figures) | 126 |
| PublicHomePage | `/` | صفحة | مكونات مشتركة | 511 |
| PublicNominationPage | `/ok/:code` | تفاصيل | استثناء: public nomination form (intake, no figures) | 132 |
| PublicReport | `/r/:token`<br>`/reports/share/:token` | تفاصيل | مكونات مشتركة | 384 |
| PublicServicesPage | `/services`<br>`/services/:category` | تفاصيل | استثناء: public services catalogue (marketing) | 230 |
| QuickToolPage | `/tools/:slug` | تفاصيل | مكونات مشتركة | 196 |
| RecommendationsPage | `recommendations`<br>`recommendations` | صفحة | مكونات مشتركة | 503 |
| RegisterPage | `/register` | صفحة | يحتاج مراجعة | 574 |
| RegistrationsPage | `registrations` | صفحة | يحتاج مراجعة | 439 |
| ReportsPage | `reports`<br>`reports` | صفحة | مكونات مشتركة | 2394 |
| RequestDetailPage | `requests/:requestId` | تفاصيل | مكونات مشتركة | 320 |
| RequestIntakePage | `/requests/new` | صفحة | يحتاج مراجعة | 619 |
| RequestsDashboardPage | `requests` | صفحة | مكونات مشتركة | 451 |
| RequestTrackPage | `/requests/track` | صفحة | يحتاج مراجعة | 159 |
| RequireAgencyPortal | `agency` | صفحة | يحتاج مراجعة | 73 |
| RequireInfluencerPortal | `` | صفحة | يحتاج مراجعة | 78 |
| RequireInfluencersEnabled | `/influencers/*` | صفحة | يحتاج مراجعة | 35 |
| RequirePlatformAdmin | `admin` | صفحة | يحتاج مراجعة | 24 |
| RequirePortal | `app` | صفحة | يحتاج مراجعة | 159 |
| ResetPasswordPage | `/reset-password` | صفحة | يحتاج مراجعة | 123 |
| RoleDashboardPage | `dashboard`<br>`dashboard` | صفحة | مكونات مشتركة | 118 |
| RosterPage | `roster` | صفحة | مكونات مشتركة | 165 |
| SecurityPage | `security`<br>`security`<br>`security`<br>`security` | صفحة | يحتاج مراجعة | 108 |
| ServiceRequestsPage | `requests` | صفحة | يحتاج مراجعة | 345 |
| SettingsLayout | `settings`<br>`settings` | صفحة | يحتاج مراجعة | 133 |
| SettingsPage | `workspace`<br>`permissions`<br>`workspace`<br>`permissions` | صفحة | يحتاج مراجعة | 166 |
| ShortLinksPage | `short-links`<br>`short-links` | صفحة | مكونات مشتركة | 716 |
| SpendLimitsPage | `spend-limits`<br>`spend-limits` | صفحة | مكونات مشتركة | 653 |
| StoreInstallPage | `store-install` | صفحة | يحتاج مراجعة | 74 |
| SystemSettingsPage | `settings` | صفحة | يحتاج مراجعة | 123 |
| SystemStatusPage | `system` | صفحة | يحتاج مراجعة | 110 |
| TasksPage | `tasks`<br>`tasks` | صفحة | مكونات مشتركة | 741 |
| TaxPage | `tax`<br>`tax` | صفحة | يحتاج مراجعة | 145 |
| TenantsPage | `tenants` | صفحة | يحتاج مراجعة | 366 |
| ToolsIndexPage | `/tools` | صفحة | مكونات مشتركة | 196 |
| UsageMetersPage | `usage`<br>`usage` | صفحة | يحتاج مراجعة | 103 |
| VerifyEmailPage | `/verify-email` | صفحة | يحتاج مراجعة | 93 |
| WorkspaceSwitcherPage | `switch` | صفحة | يحتاج مراجعة | 352 |
