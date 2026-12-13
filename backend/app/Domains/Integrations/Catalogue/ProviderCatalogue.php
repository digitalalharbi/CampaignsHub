<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Catalogue;

use App\Support\AdPlatforms;
use InvalidArgumentException;

/**
 * PROVCFG-001 — the eight providers this product integrates with, each described as itself.
 *
 * Order is the product's own (`AdPlatforms::ORDER`) for the six advertising platforms, then the two
 * commerce platforms. Every entry below states what the PROVIDER requires, not what would be
 * convenient for a shared form:
 *
 * | Provider  | The difference that would break a generic model                                    |
 * |-----------|------------------------------------------------------------------------------------|
 * | Snapchat  | ad accounts hang off an ORGANISATION; a valid token with no org id lists nothing    |
 * | TikTok    | `app_id`/`secret`/`auth_code`, and HTTP 200 with `code != 0` is a refusal           |
 * | Meta      | no refresh token — a long-lived EXCHANGE; and webhooks with `X-Hub-Signature-256`   |
 * | Google    | Cloud-project API access; refresh only with offline+consent                         |
 * | X         | PKCE is mandatory, so `code_verifier` must survive the whole round trip             |
 * | LinkedIn  | every REST call is pinned to a monthly `LinkedIn-Version`; unpinned calls are 426   |
 * | Salla     | a store, not an ad account; webhooks signed with `x-salla-signature`                |
 * | Zid       | TWO tokens — `Authorization: Bearer` AND `X-Manager-Token` on every call            |
 *
 * ## What this file is not
 *
 * It is not a claim that any of this has been exercised. No install in this repository holds keys for
 * any of the eight. These are the published requirements the adapters were written against; the state
 * of any given install is answered by `ProviderConfigurationService`, never by the presence of a row
 * here. See `docs/AD_PLATFORM_INTEGRATIONS_AUDIT.md`.
 */
final class ProviderCatalogue
{
    private const SANDBOX = 'sandbox';

    /** @var array<string, ProviderDefinition>|null */
    private static ?array $definitions = null;

    /** @return array<string, ProviderDefinition> keyed by provider, in the product's order */
    public static function all(): array
    {
        return self::$definitions ??= self::build();
    }

    /** @return list<string> */
    public static function keys(): array
    {
        return array_keys(self::all());
    }

    public static function has(string $provider): bool
    {
        return isset(self::all()[AdPlatforms::canonical($provider)]);
    }

    /** @throws InvalidArgumentException when the key names no provider this product integrates with */
    public static function get(string $provider): ProviderDefinition
    {
        $key = AdPlatforms::canonical($provider);

        return self::all()[$key] ?? throw new InvalidArgumentException("Unknown integration provider '{$provider}'.");
    }

    /** @return list<ProviderDefinition> */
    public static function ofKind(ProviderKind $kind): array
    {
        return array_values(array_filter(self::all(), static fn (ProviderDefinition $d) => $d->kind === $kind));
    }

    /**
     * INTEG-CAPABILITY-CONTRACT-001 — every provider that declares capabilities, sandbox included.
     *
     * The sandbox is declared but stays out of `all()`: it is not a provider this product integrates
     * with, and `all()` is what the setup screens, the hub and the configuration service list.
     *
     * @return array<string, ProviderDefinition>
     */
    public static function declared(): array
    {
        return self::all() + [self::SANDBOX => self::sandbox()];
    }

    /** The declaration behind a key, or null when nothing declares it. Never a guess. */
    public static function declaration(string $provider): ?ProviderDefinition
    {
        return self::declared()[AdPlatforms::canonical($provider)] ?? null;
    }

    /** STORE-REFUNDS-001 — false for a platform whose connector reads no refund figure: its silence is «unknown», never zero. */
    public static function reportsRefunds(string $provider): bool
    {
        return ! in_array($provider, ['salla', 'zid'], true);
    }

    /**
     * Whether this provider declares this capability. A key nothing declares does not.
     *
     * This asks what is declared. `AdvertisingConnectorRegistry` additionally knows whether an adapter
     * is present in this build, which is the difference for the sandbox in production.
     */
    public static function supports(string $provider, ProviderCapability $capability): bool
    {
        return self::declaration($provider)?->supports($capability) ?? false;
    }

    /**
     * Add a provider that is not one of the entries below — how the gate-5 test adapter arrives.
     *
     * A provider this product ships is an entry in `build()`. Refusing an existing key is what keeps a
     * registration from quietly replacing a real provider's declaration.
     *
     * @throws InvalidArgumentException when the key is already declared
     */
    public static function register(ProviderDefinition $definition): void
    {
        if (isset(self::declared()[$definition->key])) {
            throw new InvalidArgumentException("Provider '{$definition->key}' is already declared.");
        }

        self::$definitions = self::all() + [$definition->key => $definition];
    }

    /** Test seams: definitions are memoised because they are pure, so a test that alters config resets them. */
    public static function flush(): void
    {
        self::$definitions = null;
    }

    /** @return array<string, ProviderDefinition> */
    private static function build(): array
    {
        $definitions = [
            self::snapchat(),
            self::tiktok(),
            self::meta(),
            self::google(),
            self::x(),
            self::linkedin(),
            self::openAiAds(),
            self::salla(),
            self::zid(),
            self::ga4(),
            ...SocialProviders::all(),
        ];

        $keyed = [];

        foreach ($definitions as $definition) {
            $keyed[$definition->key] = $definition;
        }

        return $keyed;
    }

    private static function snapchat(): ProviderDefinition
    {
        return new ProviderDefinition(
            key: 'snapchat',
            kind: ProviderKind::Advertising,
            label: 'Snapchat Marketing API',
            labelAr: 'واجهة سناب شات الإعلانية',
            fields: [
                ProviderField::plain('client_id', 'Client ID', 'معرّف التطبيق',
                    'Business Manager → Business Details → OAuth Apps',
                    'مدير الأعمال ← تفاصيل النشاط ← تطبيقات OAuth'),
                ProviderField::secret('client_secret', 'Client Secret', 'السر السرّي للتطبيق',
                    'Shown once when the OAuth app is created; it cannot be read again',
                    'يُعرض مرة واحدة عند إنشاء التطبيق ولا يمكن قراءته لاحقًا'),
            ],
            scopes: ['snapchat-marketing-api'],
            usesPkce: false,
            supportsRefresh: true,
            // 3600 seconds, read from the current authentication documentation rather than from
            // memory — the previous «around 30 minutes» was half the real figure, and an operator
            // plans refresh windows, alerting and support answers around it (SNAP-TOKEN-001).
            tokenNote: 'Access tokens expire after 3600 seconds (60 minutes) and are renewed with the refresh token.',
            tokenNoteAr: 'ينتهي رمز الوصول بعد 3600 ثانية (60 دقيقة) ويُجدَّد تلقائيًا عبر رمز التجديد.',
            webhooks: WebhookSupport::PollingOnly,
            webhookSignatureHeader: null,
            prerequisites: [
                'A Snapchat Business Manager organisation that owns the ad accounts.',
                'An OAuth app created under that organisation, with the redirect URI below registered on it exactly.',
                'The member who authorises must already have access to the ad accounts — OAuth grants our app their access, never more.',
                'Nothing about a customer belongs here. Their organisation and ad accounts are discovered from their own token after they connect.',
            ],
            prerequisitesAr: [
                'مؤسسة في مدير أعمال سناب شات تملك الحسابات الإعلانية.',
                'تطبيق OAuth مُنشأ داخل هذه المؤسسة، مع تسجيل رابط العودة أدناه عليه حرفيًا.',
                'العضو الذي يمنح الموافقة يجب أن يملك صلاحية على الحسابات الإعلانية مسبقًا — الموافقة تمنحنا صلاحيته فقط ولا تزيد عليها.',
                'لا تُدخل هنا أي بيانات تخص عميلًا. تُكتشف مؤسسته وحساباته الإعلانية من رمزه هو بعد أن يربط حسابه.',
            ],
            docsUrl: 'https://developers.snap.com/api/marketing-api/Ads-API/introduction',
            rateLimitNote: 'Throttled with HTTP 429 and a Retry-After header; the shared retry policy honours it.',
            paginationNote: 'Cursor pagination through `paging.next_link`. Organisations and their ad accounts '
                .'come from `GET /me/organizations?with_ad_accounts=true`, scoped to the authorising member.',
            capabilities: new ProviderCapabilities(
                resourceType: ResourceType::AdAccount,
                accountType: 'ad_account',
                tokenExpiry: true,
                parentLevel: ['key' => 'organization', 'label' => 'Organization', 'labelAr' => 'المؤسسة'],
                parentStep: true,
                entityGrains: true,
                creativeInsights: true,
                periodReach: true,
            ),
            // Snapchat publishes no change-notification webhook for the objects we read, and this
            // install holds no keys to discover one behind a partner programme. The 30-minute poll is
            // the honest answer; an endpoint we would refuse every call to is worse than none.
        );
    }

    private static function tiktok(): ProviderDefinition
    {
        return new ProviderDefinition(
            key: 'tiktok',
            kind: ProviderKind::Advertising,
            label: 'TikTok Marketing API',
            labelAr: 'واجهة تيك توك الإعلانية',
            fields: [
                ProviderField::plain('client_id', 'App ID', 'معرّف التطبيق (App ID)',
                    'TikTok for Business → Developers → your app. TikTok calls this the App ID, not a client id',
                    'تيك توك للأعمال ← المطورون ← تطبيقك. تيك توك تسميه App ID وليس client id'),
                ProviderField::secret('client_secret', 'App Secret', 'سر التطبيق (App Secret)',
                    'Same app page, shown as Secret',
                    'الصفحة نفسها، ويظهر باسم Secret'),
            ],
            // TikTok assigns scopes to the app at creation; they are not sent on the authorise URL.
            scopes: [],
            usesPkce: false,
            supportsRefresh: false,
            tokenNote: 'The business access token does not expire and has no refresh grant. It stops working '
                .'only when the advertiser revokes it, which is a re-authorisation, not a refresh.',
            tokenNoteAr: 'رمز الوصول للأعمال لا تنتهي صلاحيته ولا يوجد له منح تجديد. يتوقف فقط عند إلغاء المعلن للتفويض، '
                .'وهذا يتطلب إعادة ربط لا تجديدًا.',
            webhooks: WebhookSupport::PollingOnly,
            webhookSignatureHeader: null,
            prerequisites: [
                'A TikTok for Business developer account and an app created in the Marketing API portal.',
                'The app reviewed and approved for the permissions it asks for — scopes are attached to the app, not to the authorise URL.',
                'The redirect URI below registered on the app exactly.',
            ],
            prerequisitesAr: [
                'حساب مطوّر في تيك توك للأعمال وتطبيق مُنشأ في بوابة Marketing API.',
                'مراجعة التطبيق واعتماده للصلاحيات المطلوبة — الصلاحيات ترتبط بالتطبيق نفسه لا برابط الموافقة.',
                'تسجيل رابط العودة أدناه على التطبيق حرفيًا.',
            ],
            docsUrl: 'https://business-api.tiktok.com/portal/docs',
            rateLimitNote: 'Per-app QPS limits. A 200 response carrying a non-zero `code` is a REFUSAL, '
                .'not a success — the adapter reads the body, never the status alone.',
            paginationNote: 'Page-number pagination: `page` / `page_size`, with `page_info.total_page`.',
            capabilities: new ProviderCapabilities(
                resourceType: ResourceType::AdAccount,
                accountType: 'ad_account',
                creativeInsights: true,
                periodReach: true,
            ),
        );
    }

    private static function meta(): ProviderDefinition
    {
        return new ProviderDefinition(
            key: 'meta',
            kind: ProviderKind::Advertising,
            label: 'Meta Marketing API',
            labelAr: 'واجهة ميتا الإعلانية',
            fields: [
                ProviderField::plain('client_id', 'App ID', 'معرّف التطبيق (App ID)',
                    'developers.facebook.com → your app → Settings → Basic',
                    'developers.facebook.com ← تطبيقك ← الإعدادات ← أساسي'),
                ProviderField::secret('client_secret', 'App Secret', 'سر التطبيق (App Secret)',
                    'Same page, revealed once after re-entering your password',
                    'الصفحة نفسها، ويُكشف بعد إعادة إدخال كلمة المرور'),
                // META-CANDIDATE-001 — optional. Present, the dialog is built from this Facebook Login
                // for Business configuration instead of a `scope` list; absent, nothing changes.
                ProviderField::plain('config_id', 'Configuration ID (Facebook Login for Business)', 'معرّف الإعداد (Facebook Login for Business)',
                    'developers.facebook.com → your app → Facebook Login for Business → Configurations',
                    'developers.facebook.com ← تطبيقك ← Facebook Login for Business ← Configurations', required: false),
                ProviderField::secret('webhook_verify_token', 'Webhook verify token', 'رمز التحقق للـ Webhook',
                    'A value you choose. Meta echoes it back on the one-time GET that activates the subscription',
                    'قيمة تختارها أنت. تعيدها ميتا في طلب GET لمرة واحدة يُفعّل الاشتراك', required: false),
                ProviderField::secret('webhook_secret', 'Webhook app secret', 'سر توقيع الـ Webhook',
                    'Meta signs each delivery with the APP SECRET as `X-Hub-Signature-256`. '
                        .'Leave empty to sign-verify with the app secret above',
                    'توقّع ميتا كل إشعار بسر التطبيق في ترويسة X-Hub-Signature-256. اتركه فارغًا لاستخدام سر التطبيق أعلاه',
                    required: false),
            ],
            scopes: ['ads_read', 'ads_management', 'business_management'],
            usesPkce: false,
            supportsRefresh: false,
            tokenNote: 'Meta issues no refresh token. A short-lived token is EXCHANGED for a long-lived one '
                .'(`grant_type=fb_exchange_token`) against the same endpoint; treating that as a failed '
                .'refresh would mark every healthy connection broken.',
            tokenNoteAr: 'ميتا لا تصدر رمز تجديد. يُستبدل الرمز قصير العمر برمز طويل العمر عبر '
                .'`grant_type=fb_exchange_token` على المسار نفسه؛ واعتبار ذلك فشلًا في التجديد يجعل كل ربط سليم يظهر معطلًا.',
            webhooks: WebhookSupport::Supported,
            webhookSignatureHeader: 'X-Hub-Signature-256',
            prerequisites: [
                'A Meta app of type Business, added to the Business Manager that owns the ad accounts.',
                'Advanced Access for `ads_read` (and `ads_management` if campaigns are to be changed) — granted through App Review, not by ticking a box.',
                'Business Verification completed on that Business Manager.',
                'The redirect URI below added to Valid OAuth Redirect URIs.',
            ],
            prerequisitesAr: [
                'تطبيق ميتا من نوع Business، مُضاف إلى مدير الأعمال الذي يملك الحسابات الإعلانية.',
                'صلاحية Advanced Access للنطاق `ads_read` (و`ads_management` عند الحاجة لتعديل الحملات) — تُمنح عبر مراجعة التطبيق لا بتفعيل خيار.',
                'إكمال التحقق من النشاط التجاري (Business Verification) على مدير الأعمال.',
                'إضافة رابط العودة أدناه ضمن Valid OAuth Redirect URIs.',
            ],
            docsUrl: 'https://developers.facebook.com/docs/marketing-apis',
            rateLimitNote: 'Usage is reported in the `X-Business-Use-Case-Usage` header. The adapter does not read '
                .'that header yet: it relies on the shared retry policy when Meta refuses a call.',
            paginationNote: 'Cursor pagination through `paging.cursors.after`.',
            capabilities: new ProviderCapabilities(
                resourceType: ResourceType::AdAccount,
                accountType: 'ad_account',
                tokenExpiry: true,
                tokenExchange: true,
                // Recorded on the account row (META-BUSINESS-ACCOUNTS-001); the wizard has no step for it.
                parentLevel: ['key' => 'business', 'label' => 'Business Manager', 'labelAr' => 'مدير الأعمال'],
                entityGrains: true,
                creativeInsights: true,
                periodReach: true,
                webhookVerification: WebhookVerification::HmacSha256,
            ),
        );
    }

    private static function google(): ProviderDefinition
    {
        return new ProviderDefinition(
            key: 'google',
            kind: ProviderKind::Advertising,
            label: 'Google Ads API',
            labelAr: 'واجهة جوجل أدز',
            fields: [
                ProviderField::plain('client_id', 'OAuth client ID', 'معرّف عميل OAuth',
                    'Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client IDs (type: Web application)',
                    'وحدة تحكم جوجل كلاود ← واجهات البرمجة والخدمات ← بيانات الاعتماد ← معرّفات OAuth 2.0 (النوع: تطبيق ويب)'),
                ProviderField::secret('client_secret', 'OAuth client secret', 'سر عميل OAuth',
                    'Same credential entry',
                    'المدخل نفسه في بيانات الاعتماد'),
                /*
                 * GADS-TOKEN-SUNSET-001 — OPTIONAL since Google sunset developer tokens on 2026-09-09.
                 *
                 * The access levels that used to belong to an approved token were transferred to the
                 * Google Cloud projects that had been calling with it, and production access now follows
                 * the Cloud project that owns the OAuth client. A new project applies for Explorer or
                 * Basic from its own Google Ads API page.
                 *
                 * It was REQUIRED here, and the copy tied its approval to a path of its own while
                 * claiming no call succeeds without it. Both halves are now false, and the second was
                 * the harmful one: it sent an operator after a credential that gates nothing while the
                 * real gate — which Cloud project owns the OAuth client — went unmentioned.
                 *
                 * Kept rather than deleted, and still sent: Google describes the token as ignored, not
                 * rejected, and an install that already holds one needs somewhere to put it. Removing a
                 * harmless header on the strength of a sunset note would be guesswork in the other
                 * direction.
                 */
                ProviderField::secret('developer_token', 'Developer token', 'رمز المطوّر',
                    'Optional since 9 Sep 2026, when Google sunset developer tokens. Production access now '
                        .'follows the Google Cloud project that owns the OAuth client — apply for Explorer or '
                        .'Basic from that project\'s Google Ads API page. An existing token is still accepted',
                    'اختياري منذ 9 سبتمبر 2026، حين أوقفت جوجل رموز المطوّر. صلاحية الوصول للإنتاج تتبع الآن مشروع Google Cloud '
                        .'المالك لعميل OAuth — اطلب Explorer أو Basic من صفحة Google Ads API لذلك المشروع. والرمز القائم ما زال مقبولًا',
                    required: false),
                /*
                 * GADS-MCC-001 — there was a fourth field here: «معرّف الحساب المدير»
                 * (`login_customer_id`). It is gone, because it was never ours to hold.
                 *
                 * Google documents `login-customer-id` as the manager account through which the caller
                 * reaches THAT client account, so it belongs to each customer's own hierarchy. It is
                 * now discovered from `customer_client` and carried per account.
                 *
                 * Removing the field matters as much as removing the header. A field on this form is
                 * an instruction: leaving it after the value stopped being used would invite an
                 * operator to paste one customer's manager id into a platform-wide setting and believe
                 * they had configured something for everybody.
                 */
            ],
            scopes: ['https://www.googleapis.com/auth/adwords', 'openid', 'email'],
            usesPkce: false,
            supportsRefresh: true,
            tokenNote: 'A refresh token is issued only when the authorise URL asks for `access_type=offline` '
                .'AND `prompt=consent`, and only on the FIRST consent. Google then omits the refresh token '
                .'from every subsequent refresh response, so the stored one must be kept.',
            tokenNoteAr: 'لا يُصدر رمز التجديد إلا عندما يطلب رابط الموافقة `access_type=offline` و`prompt=consent` معًا، '
                .'وفي أول موافقة فقط. ثم تُغفل جوجل رمز التجديد في كل استجابة تجديد لاحقة، لذا يجب الاحتفاظ بالمخزَّن.',
            webhooks: WebhookSupport::PollingOnly,
            webhookSignatureHeader: null,
            prerequisites: [
                'A Google Cloud project with the Google Ads API enabled and the OAuth consent screen published.',
                'The OAuth client\'s Google Cloud project granted Explorer, Basic or Standard access — Test access reaches test accounts only.',
                'The redirect URI below added to the OAuth client\'s Authorised redirect URIs.',
            ],
            prerequisitesAr: [
                'مشروع في جوجل كلاود مع تفعيل Google Ads API ونشر شاشة موافقة OAuth.',
                'منح مشروع Google Cloud المالك لعميل OAuth مستوى Explorer أو Basic أو Standard — مستوى Test يصل لحسابات الاختبار فقط.',
                'إضافة رابط العودة أدناه ضمن روابط العودة المصرّح بها لعميل OAuth.',
            ],
            docsUrl: 'https://developers.google.com/google-ads/api/docs/start',
            rateLimitNote: 'Operations are capped per Google Cloud project access level; exhaustion arrives as '
                .'`RESOURCE_EXHAUSTED` rather than an HTTP 429.',
            paginationNote: '`nextPageToken` on search / searchStream.',
            capabilities: new ProviderCapabilities(
                resourceType: ResourceType::AdAccount,
                accountType: 'ad_account',
                tokenExpiry: true,
                parentLevel: ['key' => 'manager', 'label' => 'Manager account', 'labelAr' => 'الحساب المدير'],
                parentStep: true,
                entityGrains: true,
                periodReach: true,
            ),
        );
    }

    /**
     * GA4-INTEGRATION-001 — Google Analytics 4, a MEASUREMENT source rather than an ad platform.
     *
     * It reports what happened on the client's own site. It buys nothing, holds no ad account, has
     * no business manager and no campaign hierarchy of its own, and its revenue is measured under a
     * different attribution model from any advertising platform's. `ProviderKind::Measurement` is
     * what keeps it out of «which platforms are connected», out of the advertising registry, and —
     * the one that actually costs money if it is got wrong — out of any blended return.
     *
     * The self-service path is OAuth with the read-only Analytics scope. A service account is a
     * legitimate enterprise arrangement and is deliberately NOT the customer journey: it would ask
     * every customer to paste a key file and share it with an email address, which is not a SaaS
     * connection flow.
     */
    private static function ga4(): ProviderDefinition
    {
        return new ProviderDefinition(
            key: 'ga4',
            kind: ProviderKind::Measurement,
            label: 'Google Analytics',
            labelAr: 'جوجل أناليتكس',
            fields: [
                ProviderField::plain('client_id', 'OAuth client ID', 'معرّف عميل OAuth',
                    'Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client IDs (type: Web application)',
                    'وحدة تحكم جوجل كلاود ← واجهات البرمجة والخدمات ← بيانات الاعتماد ← معرّفات OAuth 2.0 (النوع: تطبيق ويب)'),
                ProviderField::secret('client_secret', 'OAuth client secret', 'سر عميل OAuth',
                    'Same credential entry',
                    'المدخل نفسه في بيانات الاعتماد'),
            ],
            /*
             * Read-only, and only this one. GA4 offers `analytics.edit` and `analytics.manage.users`;
             * neither is needed to READ a property, and asking for them would put a consent screen in
             * front of a customer that claims this product can change their Analytics configuration.
             */
            scopes: ['https://www.googleapis.com/auth/analytics.readonly'],
            usesPkce: false,
            supportsRefresh: true,
            tokenNote: 'A refresh token is issued only when the authorise URL asks for `access_type=offline` '
                .'AND `prompt=consent`, and only on the FIRST consent — the same rule as Google Ads. Google '
                .'omits it from every subsequent refresh response, so the stored one must be kept.',
            tokenNoteAr: 'لا يُصدر رمز التجديد إلا عندما يطلب رابط الموافقة `access_type=offline` و`prompt=consent` معًا، '
                .'وفي أول موافقة فقط — القاعدة نفسها في جوجل أدز. وتُغفله جوجل في كل استجابة تجديد لاحقة، لذا يجب الاحتفاظ بالمخزَّن.',
            webhooks: WebhookSupport::PollingOnly,
            webhookSignatureHeader: null,
            prerequisites: [
                'A Google Cloud project with the Google Analytics Admin API and the Google Analytics Data API both enabled.',
                'The OAuth consent screen published, requesting only the read-only Analytics scope.',
                'The redirect URI below added to the OAuth client\'s Authorised redirect URIs.',
                'Each customer authorises their own Google account — this product never holds their Analytics credentials.',
            ],
            prerequisitesAr: [
                'مشروع في جوجل كلاود مع تفعيل Google Analytics Admin API وGoogle Analytics Data API معًا.',
                'نشر شاشة موافقة OAuth بطلب نطاق القراءة فقط.',
                'إضافة رابط العودة أدناه ضمن روابط العودة المصرّح بها لعميل OAuth.',
                'كل عميل يصرّح بحسابه في جوجل — هذا المنتج لا يحتفظ ببيانات دخوله إلى أناليتكس.',
            ],
            docsUrl: 'https://developers.google.com/analytics/devguides/reporting/data/v1',
            rateLimitNote: 'The Data API meters per property per day and per hour in TOKENS, not requests — a '
                .'wide report costs more than a narrow one, and exhaustion arrives as `RESOURCE_EXHAUSTED`.',
            paginationNote: '`limit` and `offset` on runReport; `pageToken` on the Admin API listings.',
            capabilities: new ProviderCapabilities(
                resourceType: ResourceType::Property,
                accountType: 'ga4_property',
                tokenExpiry: true,
                // The Analytics account above a property. Recorded on the row; there is no wizard step.
                parentLevel: ['key' => 'account', 'label' => 'Analytics account', 'labelAr' => 'حساب أناليتكس'],
            ),
        );
    }

    private static function x(): ProviderDefinition
    {
        return new ProviderDefinition(
            key: 'x',
            kind: ProviderKind::Advertising,
            label: 'X Ads API',
            labelAr: 'واجهة إكس الإعلانية',
            fields: [
                ProviderField::plain('client_id', 'API Key (consumer key)', 'مفتاح الواجهة (Consumer Key)',
                    'X developer console → your app → Keys and tokens → API Key',
                    'منصة مطوّري إكس ← تطبيقك ← المفاتيح والرموز ← API Key'),
                ProviderField::secret('client_secret', 'API Key Secret (consumer secret)', 'سر مفتاح الواجهة (Consumer Secret)',
                    'Same page, shown once at creation',
                    'الصفحة نفسها، ويُعرض مرة واحدة عند الإنشاء'),
            ],
            scopes: [],
            // OAUTH1-X-001 — the Ads API is OAuth 1.0a: no PKCE, no refresh token (access tokens do not expire).
            usesPkce: false,
            supportsRefresh: false,
            tokenNote: 'The Ads API uses OAuth 1.0a (HMAC-SHA1), not OAuth 2.0: the connection runs the three-legged '
                .'flow (request token, authorise, access token) and every call is signed with the API secret and the '
                .'user\'s token secret. Tokens do not expire, so there is nothing to refresh; revoking the app in X ends the connection.',
            tokenNoteAr: 'تستخدم واجهة إكس الإعلانية OAuth 1.0a (HMAC-SHA1) لا OAuth 2.0: يمرّ الربط بالمسار ثلاثي الأطراف '
                .'(رمز الطلب ثم الموافقة ثم رمز الوصول) وكل استدعاء يُوقَّع بسر الواجهة وسر رمز المستخدم. الرموز لا تنتهي فلا تجديد، وإلغاء التطبيق في إكس ينهي الربط.',
            webhooks: WebhookSupport::PollingOnly,
            webhookSignatureHeader: null,
            prerequisites: [
                'An X developer account with Ads API access approved — a separate application from the standard developer account.',
                'A developer app with Ads API access approved (submit the Ads API Access Form for that app), and the callback URI below registered as one of its callback URLs.',
                'The authorising user must hold access to the ads account in X Ads Manager.',
            ],
            prerequisitesAr: [
                'حساب مطوّر في إكس مع اعتماد الوصول إلى Ads API — وهو طلب منفصل عن حساب المطوّر العادي.',
                'تطبيق مطوّر معتمد له وصول Ads API (يُقدَّم نموذج طلب الوصول لذلك التطبيق) مع تسجيل رابط العودة أدناه ضمن روابط العودة للتطبيق.',
                'المستخدم الذي يمنح الموافقة يجب أن يملك صلاحية على الحساب الإعلاني في مدير إعلانات إكس.',
            ],
            docsUrl: 'https://developer.x.com/en/docs/x-ads-api',
            rateLimitNote: 'Fixed windows (commonly 15 minutes) per endpoint; a 429 carries the reset time.',
            paginationNote: 'Cursor pagination through `next_cursor`.',
            capabilities: new ProviderCapabilities(
                resourceType: ResourceType::AdAccount,
                accountType: 'ad_account',
                // X-LINKEDIN-CONTENT-001 — stats per promoted tweet, summed per tweet (the creative).
                creativeInsights: true,
            ),
        );
    }

    private static function linkedin(): ProviderDefinition
    {
        return new ProviderDefinition(
            key: 'linkedin',
            kind: ProviderKind::Advertising,
            label: 'LinkedIn Marketing API',
            labelAr: 'واجهة لينكدإن الإعلانية',
            fields: [
                ProviderField::plain('client_id', 'Client ID', 'معرّف العميل',
                    'LinkedIn developer app → Auth tab',
                    'تطبيق مطوّري لينكدإن ← تبويب Auth'),
                ProviderField::secret('client_secret', 'Client Secret', 'سر العميل',
                    'Same tab',
                    'التبويب نفسه'),
                ProviderField::plain('version', 'API version', 'إصدار الواجهة',
                    'A supported month in YYYYMM form, sent as the `LinkedIn-Version` header. '
                        .'An unpinned call is rejected outright',
                    'شهر مدعوم بصيغة YYYYMM يُرسل في ترويسة `LinkedIn-Version`. الاستدعاء بلا إصدار مُثبّت يُرفض مباشرة'),
            ],
            /*
             * LINKEDIN-SCOPES-001 — the consent grants ONLY what this list asks for, whatever the app has approved.
             * `r_organization_social` reads a sponsored post's words and media (Posts API); `rw_ads` its image/video
             * file (Images / Videos API). Without them every sponsored post came back «ACCESS_DENIED» (Production,
             * 2026-11-13). This is the one LinkedIn list — `config/ad_platforms.php` carries none.
             */
            scopes: ['r_ads', 'r_ads_reporting', 'r_organization_social', 'rw_ads'],
            usesPkce: false,
            supportsRefresh: true,
            tokenNote: 'Refresh tokens are available only to apps approved for them; otherwise the access '
                .'token simply expires (around 60 days) and the advertiser must authorise again.',
            tokenNoteAr: 'رموز التجديد متاحة فقط للتطبيقات المعتمدة لها؛ وإلا تنتهي صلاحية رمز الوصول (نحو 60 يومًا) '
                .'ويجب على المعلن منح الموافقة من جديد.',
            webhooks: WebhookSupport::PollingOnly,
            webhookSignatureHeader: null,
            prerequisites: [
                'A LinkedIn developer app linked to the Company Page that owns the ad accounts.',
                'Advertising API access approved through the Marketing Developer Platform — the default app has none.',
                'The redirect URL below added under Authorized redirect URLs.',
            ],
            prerequisitesAr: [
                'تطبيق مطوّر في لينكدإن مرتبط بصفحة الشركة التي تملك الحسابات الإعلانية.',
                'اعتماد الوصول إلى Advertising API عبر Marketing Developer Platform — التطبيق الافتراضي لا يملكه.',
                'إضافة رابط العودة أدناه ضمن Authorized redirect URLs.',
            ],
            docsUrl: 'https://learn.microsoft.com/en-us/linkedin/marketing/',
            rateLimitNote: 'Daily application and member throttles, refused with HTTP 429.',
            paginationNote: '`start` / `count` on classic endpoints; `pageToken` on the newer ones.',
            capabilities: new ProviderCapabilities(
                resourceType: ResourceType::AdAccount,
                accountType: 'ad_account',
                tokenExpiry: true,
                // X-LINKEDIN-CONTENT-001 — adAnalytics `pivot=CREATIVE`, same r_ads_reporting grant.
                creativeInsights: true,
                periodReach: true,
            ),
        );
    }

    /**
     * ChatGPT Ads — the OpenAI Advertiser API, and the first provider here that is not OAuth.
     *
     * ## What the API actually is
     *
     * One base URL, `https://api.ads.openai.com/v1`, and a bearer key the advertiser creates in
     * their own console. The key is scoped to ONE ad account, which removes two things every other
     * provider in this catalogue has: there is no consent screen to send a browser to, and there is
     * no account-picker to populate afterwards — the key names the account by existing.
     *
     * `GET /v1/ad_account` is therefore both the validation and the discovery: it answers with the
     * account the key belongs to, or it refuses the key.
     *
     * ## What is deliberately absent
     *
     * No scopes, no PKCE, no refresh, no webhook, and no parent level. OpenAI publishes no Business
     * Centre, Business Portfolio or Manager Account for advertising, so `ProviderHierarchy` does not
     * list one and the wizard will not draw an organisation step. Inventing one would be exactly the
     * «step populated with something derived to fill the box» that class exists to refuse.
     */
    private static function openAiAds(): ProviderDefinition
    {
        return new ProviderDefinition(
            key: 'openai_ads',
            kind: ProviderKind::Advertising,
            label: 'OpenAI Advertiser API',
            labelAr: 'واجهة OpenAI الإعلانية',
            /*
             * Nothing for the PLATFORM OPERATOR to configure, and that is not an omission.
             *
             * Every other provider here has an app we register once: a client id and secret that
             * identify CampaignsHub to the platform, shared by every tenant, with each customer's
             * own access arriving afterwards through consent. OpenAI publishes no such app for
             * advertising. The only credential is the advertiser's own bearer key, and it belongs to
             * ONE ad account.
             *
             * A field here would be a platform-wide store for a per-tenant secret. An operator who
             * filled it would hand every tenant on the install the same key — which is to say one
             * customer's ad account, reported inside every other customer's workspace. The
             * ACCOUNT-SCOPE-ISOLATION-001 guards defend the queries, and none of them can defend a
             * credential that was shared on purpose at the top.
             *
             * So the key is asked for where it is used: at connect, by the tenant, stored against
             * their connection. `isConfigured()` is therefore true for this provider with nothing
             * entered — honest, because there is no install-level credential to be missing.
             */
            fields: [],
            scopes: [],
            usesPkce: false,
            supportsRefresh: false,
            tokenNote: 'A bearer key, created by the advertiser and scoped to a single ad account. It does '
                .'not expire on a schedule and is replaced by rotating it in the OpenAI console and '
                .'reconnecting here.',
            tokenNoteAr: 'مفتاح Bearer ينشئه المعلن ويرتبط بحساب إعلاني واحد. لا تنتهي صلاحيته بجدول زمني، '
                .'ويُستبدل بتدويره في لوحة OpenAI ثم إعادة الربط هنا.',
            webhooks: WebhookSupport::PollingOnly,
            webhookSignatureHeader: null,
            prerequisites: [
                'An OpenAI Ads account with advertiser access — availability is still limited by account and market.',
                'An Ads API key created for that account. Each key is scoped to one ad account.',
            ],
            prerequisitesAr: [
                'حساب إعلانات OpenAI بصلاحية معلن — الإتاحة ما تزال محدودة بحسب الحساب والسوق.',
                'مفتاح واجهة إعلانات صادر لذلك الحساب. كل مفتاح مرتبط بحساب إعلاني واحد.',
            ],
            docsUrl: 'https://platform.openai.com/docs/ads',
            rateLimitNote: 'Per-key throttles, refused with HTTP 429 and a `retry-after` header.',
            paginationNote: 'Cursor pagination: `after` with the previous page\'s last id, and `has_more`.',
            capabilities: new ProviderCapabilities(
                resourceType: ResourceType::AdAccount,
                accountType: 'ad_account',
                entityGrains: true,
            ),
            auth: ProviderAuth::ApiKey,
        );
    }

    private static function salla(): ProviderDefinition
    {
        return new ProviderDefinition(
            key: 'salla',
            kind: ProviderKind::Commerce,
            label: 'Salla',
            labelAr: 'سلة',
            fields: [
                ProviderField::plain('client_id', 'Client ID', 'معرّف العميل',
                    'Salla Partners → your app → OAuth keys',
                    'شركاء سلة ← تطبيقك ← مفاتيح OAuth'),
                ProviderField::secret('client_secret', 'Client Secret', 'سر العميل',
                    'Same page',
                    'الصفحة نفسها'),
                ProviderField::secret('webhook_secret', 'Webhook secret', 'سر الـ Webhook',
                    'Salla Partners → your app → Webhooks. Every delivery is signed with it',
                    'شركاء سلة ← تطبيقك ← Webhooks. كل إشعار يُوقَّع بهذا السر', required: false),
            ],
            scopes: ['offline_access'],
            usesPkce: false,
            supportsRefresh: true,
            tokenNote: 'The app must be created in OAuth 2.0 mode, not Easy Mode: Easy Mode issues a token '
                .'per store with no authorisation round trip, which cannot express "this merchant '
                .'authorised this workspace".',
            tokenNoteAr: 'يجب إنشاء التطبيق بنمط OAuth 2.0 لا بالنمط السهل (Easy Mode): النمط السهل يصدر رمزًا لكل متجر '
                .'دون رحلة موافقة، وهو ما لا يمكنه التعبير عن «هذا التاجر فوّض مساحة العمل هذه».',
            webhooks: WebhookSupport::Supported,
            webhookSignatureHeader: 'x-salla-signature',
            prerequisites: [
                'A Salla Partners account and an app created in OAuth 2.0 mode.',
                'The app\'s scopes selected to cover orders, products, customers and abandoned carts — a scope not asked for at install cannot be added later without re-authorisation.',
                'The redirect URI below registered on the app, and the webhook URL below subscribed to the events the funnel needs.',
            ],
            prerequisitesAr: [
                'حساب في شركاء سلة وتطبيق مُنشأ بنمط OAuth 2.0.',
                'اختيار صلاحيات التطبيق لتغطية الطلبات والمنتجات والعملاء والسلات المتروكة — الصلاحية غير المطلوبة عند التثبيت لا تُضاف لاحقًا إلا بإعادة تفويض.',
                'تسجيل رابط العودة أدناه على التطبيق، والاشتراك برابط الـ Webhook أدناه للأحداث التي يحتاجها الفانل.',
            ],
            docsUrl: 'https://docs.salla.dev/',
            rateLimitNote: 'Per-app throttling refused with HTTP 429.',
            paginationNote: '`pagination.currentPage` / `pagination.totalPages`.',
            capabilities: new ProviderCapabilities(
                resourceType: ResourceType::Store,
                accountType: 'store',
                tokenExpiry: true,
                abandonedCarts: true,
                webhookVerification: WebhookVerification::HmacSha256,
            ),
        );
    }

    private static function zid(): ProviderDefinition
    {
        return new ProviderDefinition(
            key: 'zid',
            kind: ProviderKind::Commerce,
            label: 'Zid',
            labelAr: 'زد',
            fields: [
                ProviderField::plain('client_id', 'Client ID', 'معرّف العميل',
                    'Zid partners dashboard → your app',
                    'لوحة شركاء زد ← تطبيقك'),
                ProviderField::secret('client_secret', 'Client Secret', 'سر العميل',
                    'Same page',
                    'الصفحة نفسها'),
                /*
                 * ZID-WEBHOOK-001 — a «Webhook secret … used to sign event deliveries» stood here,
                 * and Zid signs nothing. It sends `Authorization: Basic base64(username:password)`,
                 * using the pair given when the webhook subscription is created. Asking for a signing
                 * secret Zid never issues invites an operator to invent one and believe they have
                 * secured the endpoint.
                 */
                ProviderField::plain('webhook_username', 'Webhook username', 'اسم مستخدم الـ Webhook',
                    'The username given when the webhook subscription was created; Zid sends it back as HTTP Basic authentication on every delivery',
                    'اسم المستخدم المُعطى عند إنشاء اشتراك الـ Webhook؛ ترسله زد في كل حدث ضمن مصادقة Basic', required: false),
                ProviderField::secret('webhook_password', 'Webhook password', 'كلمة مرور الـ Webhook',
                    'The matching password. Zid publishes no signature scheme — this pair is the only way it identifies itself',
                    'كلمة المرور المقابلة. لا تنشر زد أي آلية توقيع؛ هذا الزوج هو الطريقة الوحيدة التي تُعرّف بها نفسها', required: false),
            ],
            scopes: [],
            usesPkce: false,
            supportsRefresh: true,
            tokenNote: 'Zid returns TWO values from the token exchange: an `access_token` for the '
                .'`Authorization: Bearer` header AND an `authorization` manager token for the '
                .'`X-Manager-Token` header. A call carrying only the first is refused, so both are stored.',
            tokenNoteAr: 'تُعيد زد قيمتين من تبادل الرمز: `access_token` لترويسة `Authorization: Bearer` '
                .'ورمز مدير `authorization` لترويسة `X-Manager-Token`. الاستدعاء بالأولى وحدها يُرفض، لذا تُخزَّن القيمتان.',
            webhooks: WebhookSupport::RequiresConfirmation,
            // Zid identifies itself with HTTP Basic, not a signature (ZID-WEBHOOK-001).
            webhookSignatureHeader: 'Authorization',
            prerequisites: [
                'A Zid partners account and an app with the redirect URI below registered.',
                'The app approved for the order, product, customer and abandoned-cart scopes it reads.',
                'The webhook subscription created against the URL below WITH a username and password — Zid sends those back as HTTP Basic authentication, and publishes no signature scheme. Deliveries are refused until the same pair is entered above.',
            ],
            prerequisitesAr: [
                'حساب في شركاء زد وتطبيق مسجَّل عليه رابط العودة أدناه.',
                'اعتماد التطبيق للصلاحيات التي يقرأها: الطلبات والمنتجات والعملاء والسلات المتروكة.',
                'إنشاء اشتراك الـ Webhook على الرابط أدناه مع اسم مستخدم وكلمة مرور — تعيدهما زد في كل حدث ضمن مصادقة Basic، ولا تنشر أي آلية توقيع. تُرفض الأحداث حتى يُدخل الزوج نفسه أعلاه.',
            ],
            docsUrl: 'https://docs.zid.sa/',
            rateLimitNote: 'Per-app throttling refused with HTTP 429.',
            paginationNote: 'Page-number pagination with a total count.',
            capabilities: new ProviderCapabilities(
                resourceType: ResourceType::Store,
                accountType: 'store',
                tokenExpiry: true,
                // ZID-ABANDONED-CARTS-001 — `v1/managers/store/abandoned-carts`.
                abandonedCarts: true,
                webhookVerification: WebhookVerification::HttpBasic,
            ),
        );
    }

    /**
     * The local fake. Nothing to configure, no token, no throttling, and no discovery: it answers
     * `listAdAccounts()` with a labelled fixture, but `AccountDiscovery` has never read it and its rows
     * are not in the shape that path stores — `EstablishSandboxConnection` writes its account rows itself.
     */
    private static function sandbox(): ProviderDefinition
    {
        return new ProviderDefinition(
            key: self::SANDBOX,
            kind: ProviderKind::Advertising,
            label: 'Sandbox (fake provider)',
            labelAr: 'بيئة تجريبية',
            fields: [],
            scopes: [],
            usesPkce: false,
            supportsRefresh: false,
            tokenNote: 'No token. The sandbox never calls out.',
            tokenNoteAr: 'لا يوجد رمز. البيئة التجريبية لا تتصل بأي جهة.',
            webhooks: WebhookSupport::PollingOnly,
            webhookSignatureHeader: null,
            prerequisites: [],
            prerequisitesAr: [],
            docsUrl: '',
            rateLimitNote: 'Not applicable.',
            paginationNote: 'Not applicable.',
            capabilities: new ProviderCapabilities(
                resourceType: ResourceType::AdAccount,
                accountType: 'ad_account',
                discovery: false,
                rateLimit: null,
            ),
        );
    }
}
