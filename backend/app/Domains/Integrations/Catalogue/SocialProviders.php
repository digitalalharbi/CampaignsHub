<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Catalogue;

/** SOCIAL-ACCOUNTS-001 — the seven social and creator platforms, declared in the one catalogue's own shape. */
final class SocialProviders
{
    /** Read-only scopes, from each platform's own documentation; `config/social_platforms.php` reads them from here. */
    public const SCOPES = [
        'snapchat_profile' => ['snapchat-profile-api'],
        'instagram_profile' => ['instagram_basic', 'instagram_manage_insights', 'pages_show_list', 'pages_read_engagement'],
        'facebook_page' => ['pages_show_list', 'pages_read_engagement', 'read_insights'],
        // The agency's own sign-in for creator search; a creator is never asked for these.
        'instagram_marketplace' => ['instagram_creator_marketplace_discovery', 'instagram_basic', 'pages_manage_metadata', 'pages_show_list', 'business_management'],
        'tiktok_account' => ['user.info.basic', 'user.info.profile', 'user.info.stats', 'video.list'],
        'youtube' => ['https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly'],
        'x_profile' => ['tweet.read', 'users.read', 'offline.access'],
        'linkedin_page' => ['r_organization_social', 'rw_organization_admin'],
    ];

    /** @return list<ProviderDefinition> */
    public static function all(): array
    {
        return [
            self::definition(
                key: 'snapchat_profile', label: 'Snapchat Public Profile', labelAr: 'سناب شات — الملف العام', idLabel: 'Client ID',
                usesPkce: false, supportsRefresh: true,
                tokenNote: 'Access tokens last 60 minutes and are renewed with the refresh token.',
                tokenNoteAr: 'ينتهي رمز الوصول بعد 60 دقيقة ويُجدَّد تلقائيًا.',
                docsUrl: 'https://developers.snap.com/api/marketing-api/Public-Profile-API/GetStarted',
                prerequisite: 'Snap must allowlist the OAuth client ID for the Public Profile API before anyone can use it.',
                prerequisiteAr: 'يجب أن تضيف سناب معرّف العميل إلى قائمة المسموح لهم بواجهة الملف العام قبل استخدامها.',
            ),
            self::definition(
                key: 'instagram_profile', label: 'Instagram', labelAr: 'إنستغرام', idLabel: 'App ID',
                usesPkce: false, supportsRefresh: false,
                tokenNote: 'A long-lived user token lasts about 60 days.',
                tokenNoteAr: 'رمز المستخدم طويل الأمد يستمر قرابة 60 يومًا.',
                docsUrl: 'https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/get-started',
                prerequisite: 'Meta App Review (Advanced Access) and Business Verification; only professional accounts linked to a Facebook Page are readable.',
                prerequisiteAr: 'مراجعة تطبيق ميتا (وصول متقدم) وتوثيق النشاط؛ تُقرأ الحسابات الاحترافية المرتبطة بصفحة فيسبوك فقط.',
            ),
            self::definition(
                key: 'instagram_marketplace', label: 'Instagram Creator Marketplace', labelAr: 'سوق مبدعي إنستغرام', idLabel: 'App ID',
                usesPkce: false, supportsRefresh: false,
                tokenNote: 'A long-lived user token lasts about 60 days.',
                tokenNoteAr: 'رمز المستخدم طويل الأمد يستمر قرابة 60 يومًا.',
                docsUrl: 'https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/creator-marketplace',
                prerequisite: 'The agency’s account is onboarded to Instagram’s creator marketplace as a brand; real creators need Advanced Access from Meta App Review.',
                prerequisiteAr: 'حساب الوكالة مسجّل في سوق مبدعي إنستغرام كعلامة، وبيانات المبدعين الحقيقية تحتاج وصولًا متقدمًا بمراجعة ميتا.',
            ),
            self::definition(
                key: 'facebook_page', label: 'Facebook Pages', labelAr: 'صفحات فيسبوك', idLabel: 'App ID',
                usesPkce: false, supportsRefresh: false,
                tokenNote: 'A long-lived user token lasts about 60 days; the Page tokens it issues carry no set expiry.',
                tokenNoteAr: 'رمز المستخدم طويل الأمد قرابة 60 يومًا، ورموز الصفحات الصادرة منه بلا تاريخ انتهاء محدد.',
                docsUrl: 'https://developers.facebook.com/docs/pages-api/overview/',
                prerequisite: 'Meta App Review (Advanced Access) and Business Verification.',
                prerequisiteAr: 'مراجعة تطبيق ميتا (وصول متقدم) وتوثيق النشاط.',
            ),
            self::definition(
                key: 'tiktok_account', label: 'TikTok Accounts', labelAr: 'حسابات تيك توك', idLabel: 'Client key',
                usesPkce: false, supportsRefresh: true,
                tokenNote: 'Access tokens last 2 hours; refresh tokens last 180 days and rotate.',
                tokenNoteAr: 'رمز الوصول ساعتان، ورمز التجديد 180 يومًا ويتغير مع كل تجديد.',
                docsUrl: 'https://developers.tiktok.com/doc/login-kit-web/',
                prerequisite: 'A TikTok for Developers app (not the Marketing API app) approved in app review.',
                prerequisiteAr: 'تطبيق في TikTok for Developers (غير تطبيق Marketing API) معتمد بمراجعة التطبيق.',
            ),
            self::definition(
                key: 'youtube', label: 'YouTube', labelAr: 'يوتيوب', idLabel: 'OAuth client ID',
                usesPkce: false, supportsRefresh: true,
                tokenNote: 'Access tokens last about an hour; the refresh token is kept.',
                tokenNoteAr: 'رمز الوصول ساعة تقريبًا، ويُحتفظ برمز التجديد.',
                docsUrl: 'https://developers.google.com/youtube/v3/docs/channels/list',
                prerequisite: 'YouTube Data API v3 and YouTube Analytics API enabled, and Google’s verification of the two read scopes.',
                prerequisiteAr: 'تفعيل YouTube Data API v3 وYouTube Analytics API، وتحقق جوجل من صلاحيتي القراءة.',
            ),
            self::definition(
                key: 'x_profile', label: 'X Profiles', labelAr: 'حسابات إكس', idLabel: 'OAuth 2.0 Client ID',
                usesPkce: true, supportsRefresh: true,
                tokenNote: 'Access tokens last 2 hours and are renewed with the refresh token.',
                tokenNoteAr: 'رمز الوصول ساعتان ويُجدَّد تلقائيًا.',
                docsUrl: 'https://docs.x.com/x-api/users/get-my-user',
                prerequisite: 'The X API is paid per use: every read is billed to the app’s credits.',
                prerequisiteAr: 'واجهة إكس مدفوعة حسب الاستخدام: كل قراءة تُخصم من رصيد التطبيق.',
            ),
            self::definition(
                key: 'linkedin_page', label: 'LinkedIn Pages', labelAr: 'صفحات لينكدإن', idLabel: 'Client ID',
                usesPkce: false, supportsRefresh: true,
                tokenNote: 'Access tokens last 60 days; a refresh token is used where LinkedIn issues one, otherwise the page is connected again.',
                tokenNoteAr: 'رمز الوصول 60 يومًا؛ يُجدَّد إذا أصدرت لينكدإن رمز تجديد، وإلا يُعاد الربط.',
                docsUrl: 'https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access',
                prerequisite: 'LinkedIn Community Management API approval for a registered organisation.',
                prerequisiteAr: 'موافقة لينكدإن على Community Management API لمنشأة مسجلة.',
            ),
        ];
    }

    private static function definition(
        string $key,
        string $label,
        string $labelAr,
        string $idLabel,
        bool $usesPkce,
        bool $supportsRefresh,
        string $tokenNote,
        string $tokenNoteAr,
        string $docsUrl,
        string $prerequisite,
        string $prerequisiteAr,
    ): ProviderDefinition {
        return new ProviderDefinition(
            key: $key,
            kind: ProviderKind::Social,
            label: $label,
            labelAr: $labelAr,
            fields: [
                ProviderField::plain('client_id', $idLabel, 'معرّف التطبيق', 'The app’s page in the platform’s developer console', 'صفحة التطبيق في بوابة مطوري المنصة'),
                ProviderField::secret('client_secret', 'Client secret', 'سر التطبيق', 'Same page', 'الصفحة نفسها'),
            ],
            scopes: self::SCOPES[$key],
            usesPkce: $usesPkce,
            supportsRefresh: $supportsRefresh,
            tokenNote: $tokenNote,
            tokenNoteAr: $tokenNoteAr,
            webhooks: WebhookSupport::PollingOnly,
            webhookSignatureHeader: null,
            prerequisites: [$prerequisite, 'The redirect URI below registered on the app exactly.'],
            prerequisitesAr: [$prerequisiteAr, 'تسجيل رابط العودة أدناه على التطبيق حرفيًا.'],
            docsUrl: $docsUrl,
            rateLimitNote: 'Read on a schedule; a refusal is recorded on the profile and retried at the next sweep.',
            paginationNote: 'The most recent posts are read on each sweep; older ones stay as last read.',
            capabilities: new ProviderCapabilities(resourceType: ResourceType::SocialProfile, accountType: 'social_profile', discovery: false, tokenExpiry: true,
                // Meta renews a long-lived token by exchanging it; the others, by their refresh token.
                tokenExchange: in_array($key, ['instagram_profile', 'instagram_marketplace', 'facebook_page'], true), rateLimit: null),
        );
    }
}
