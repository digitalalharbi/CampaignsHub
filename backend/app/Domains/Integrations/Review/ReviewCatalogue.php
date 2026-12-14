<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Review;

/**
 * REVIEW-001 — what each platform actually demands before it will approve this application.
 *
 * ## Why there is no shared checklist
 *
 * Because the eight reviews are not variations of one another, and a generic list would be wrong in
 * both directions at once — omitting what a platform requires, and demanding what it does not.
 *
 *  - **Google** reviews the OAuth consent screen and grants Google Ads API access to the Google Cloud
 *    project that owns the OAuth client. Domain ownership must be verified in Search Console, and
 *    production accounts require Explorer, Basic or Standard project access rather than Test access.
 *  - **Meta** wants Business Verification of the legal entity before advanced permissions, and reviews
 *    each permission individually with a screencast of it in use.
 *  - **TikTok** approves the app itself, and the sandbox works with a whitelist of advertiser ids —
 *    so an app can look connected in testing and reach nothing in production.
 *  - **Snapchat** issues credentials through an Organisation, and an otherwise-valid token lists no
 *    ad accounts without the organisation id.
 *  - **LinkedIn** grants API products individually; Advertising API access is a separate application
 *    with its own review, and a company page is required to make it.
 *  - **X** gates everything behind a paid project tier, and the tier decides which endpoints exist.
 *  - **Salla** requires a partner account and an app in OAuth 2.0 mode — the Easy Mode alternative
 *    issues per-store tokens with no consent journey, which cannot express «this merchant authorised
 *    this workspace».
 *  - **Zid** requires a partner app and issues a separate manager token alongside the OAuth token;
 *    an exchange arriving without it opens no connection.
 *
 * ## `source` is the important column
 *
 * `derived` items the system can answer itself — the redirect URI it will actually send, whether a
 * secret is present, which scopes the connector requests. Those are shown as facts and cannot be
 * ticked by hand, because a checklist an operator can tick without doing anything is a checklist that
 * lies. `declared` items happen inside the provider's own console, where this application has no
 * visibility at all, so the operator records them — and the record says who and when.
 */
final class ReviewCatalogue
{
    /** A requirement is either something we can determine, or something the operator tells us. */
    public const SOURCE_DERIVED = 'derived';

    public const SOURCE_DECLARED = 'declared';

    /**
     * Requirements every provider shares, because every OAuth review asks for them.
     *
     * These are genuinely common — a reviewer at any of the eight opens the privacy policy URL and
     * checks it loads without a login. Anything beyond this list is per-provider.
     *
     * @return list<array<string,string>>
     */
    private static function universal(): array
    {
        return [
            [
                'key' => 'homepage_url', 'source' => self::SOURCE_DERIVED,
                'ar' => 'رابط الصفحة الرئيسية', 'en' => 'Homepage URL',
                'why_ar' => 'يفتحه المراجع للتأكد أن المنتج حقيقي ويشرح ما يفعله.',
                'why_en' => 'The reviewer opens it to confirm the product is real and explains itself.',
            ],
            [
                'key' => 'privacy_url', 'source' => self::SOURCE_DERIVED,
                'ar' => 'رابط سياسة الخصوصية', 'en' => 'Privacy policy URL',
                'why_ar' => 'يجب أن يفتح دون تسجيل دخول وعلى النطاق نفسه، ويذكر البيانات التي تصل إليها ولماذا.',
                'why_en' => 'Must open without a login, on the same domain, and state what data is accessed and why.',
            ],
            [
                'key' => 'terms_url', 'source' => self::SOURCE_DERIVED,
                'ar' => 'رابط الشروط والأحكام', 'en' => 'Terms of service URL',
                'why_ar' => 'تطلبه كل منصة، ويجب أن يكون عامًا ومطابقًا للنطاق.',
                'why_en' => 'Required by every platform, and must be public and on the same domain.',
            ],
            [
                'key' => 'data_deletion_url', 'source' => self::SOURCE_DERIVED,
                'ar' => 'رابط حذف البيانات', 'en' => 'Data deletion URL',
                'why_ar' => 'صفحة تشرح كيف يطلب المستخدم حذف بياناته، وتقبل الطلب فعليًا.',
                'why_en' => 'A page explaining how a user asks for deletion — and that actually accepts the request.',
            ],
            [
                'key' => 'redirect_uri', 'source' => self::SOURCE_DERIVED,
                'ar' => 'رابط العودة (HTTPS، مطابق حرفيًا)', 'en' => 'Redirect URI (HTTPS, character-exact)',
                'why_ar' => 'أي اختلاف في حرف أو شرطة مائلة يُنهي الرحلة برفض من المنصة نفسها.',
                'why_en' => 'A single character or trailing slash difference ends the flow with a refusal from the platform.',
            ],
            [
                'key' => 'app_identity', 'source' => self::SOURCE_DECLARED,
                'ar' => 'تطابق اسم التطبيق وشعاره ونطاقه', 'en' => 'App name, logo and domain consistency',
                'why_ar' => 'اسم أو نطاق مختلف عن المعلن على الصفحة سبب رفض شائع ويقرأ كانتحال.',
                'why_en' => 'A name or domain differing from the published site is a common rejection and reads as impersonation.',
            ],
            [
                'key' => 'least_privilege', 'source' => self::SOURCE_DERIVED,
                'ar' => 'أقل صلاحية ممكنة', 'en' => 'Least privilege',
                'why_ar' => 'طلب صلاحية كتابة لا يستخدمها المنتج سبب رفض، ومخاطرة بلا مقابل.',
                'why_en' => 'Requesting a write scope the product never uses is a rejection reason and a risk for nothing.',
            ],
        ];
    }

    /**
     * What each provider demands on top of the universal set.
     *
     * @return array<string, list<array<string,string>>>
     */
    private static function specific(): array
    {
        return [
            'google' => [
                self::item('domain_verification', 'declared', 'التحقق من ملكية النطاق في Search Console', 'Domain ownership verified in Search Console',
                    'جوجل ترفض شاشة الموافقة قبل إثبات ملكية النطاق المستخدم في الروابط.',
                    'Google will not approve the consent screen until the domain in the URLs is verified.'),
                self::item('oauth_consent_screen', 'declared', 'مراجعة شاشة موافقة OAuth', 'OAuth consent screen review',
                    'يجب نشر النطاقات المطلوبة ومبرراتها قبل إتاحة التطبيق للمستخدمين الخارجيين.',
                    'The requested scopes and their justification must be published before external users can consent.'),
                self::item('cloud_project_production_access', 'declared', 'وصول مشروع Google Cloud إلى حسابات الإنتاج', 'Google Cloud project production access',
                    'مستوى Test يصل إلى حسابات الاختبار فقط؛ يلزم Explorer أو Basic أو Standard للوصول إلى حسابات الإنتاج.',
                    'Test access reaches test accounts only; Explorer, Basic or Standard is required for production accounts.'),
                self::item('demo_reviewer_account', 'declared', 'حساب تجريبي للمراجع', 'Demo account for the reviewer',
                    'يطلب المراجع حسابًا يدخل به ليرى الصلاحيات مستخدمة فعلًا.',
                    'The reviewer asks for an account they can sign into and see the scopes in use.'),
            ],
            'meta' => [
                self::item('business_verification', 'declared', 'التحقق من نشاط الأعمال (Business Verification)', 'Business Verification of the legal entity',
                    'مطلوب قبل منح الصلاحيات المتقدمة، ويحتاج مستندات الكيان القانوني.',
                    'Required before advanced permissions, and needs the legal entity’s documents.'),
                self::item('app_review_permissions', 'declared', 'مراجعة كل صلاحية على حدة', 'Per-permission App Review',
                    'ميتا تراجع كل صلاحية منفردة مع تسجيل شاشة يظهر استخدامها داخل المنتج.',
                    'Meta reviews each permission individually with a screencast showing it used in the product.'),
                self::item('data_deletion_callback', 'declared', 'Data Deletion Callback مسجَّل', 'Data Deletion Callback registered',
                    'ميتا تطلب رابطًا يستقبل طلب الحذف برمجيًا، لا صفحة شرح فقط.',
                    'Meta requires an endpoint that receives deletion requests programmatically, not only a page.'),
                self::item('app_mode_live', 'declared', 'التطبيق في وضع Live لا Development', 'App switched to Live mode',
                    'في وضع التطوير لا يعمل إلا مع حسابات المطورين، فيبدو ناجحًا ولا يصل إلى عميل.',
                    'In development mode it works only for developer accounts — it looks fine and reaches no customer.'),
            ],
            'tiktok' => [
                self::item('app_review', 'declared', 'مراجعة تطبيق TikTok for Business', 'TikTok for Business app review',
                    'يُراجَع التطبيق نفسه قبل الخروج من وضع الاختبار.',
                    'The app itself is reviewed before it leaves sandbox.'),
                self::item('sandbox_whitelist', 'declared', 'قائمة المعلنين في وضع الاختبار', 'Sandbox advertiser whitelist',
                    'الاختبار يعمل على معرفات معلنين مدرجة فقط، فينجح داخليًا ويفشل مع أول عميل.',
                    'Sandbox works only for whitelisted advertiser ids — it passes internally and fails on the first customer.'),
                self::item('scope_justification', 'declared', 'تبرير كل نطاق مطلوب', 'Written justification for each scope',
                    'تيك توك تطلب سببًا مكتوبًا لكل نطاق، ونطاقًا غير مبرر يُرفض.',
                    'TikTok asks for a written reason per scope; an unjustified scope is refused.'),
            ],
            'snapchat' => [
                // The organisation-id item retired with the field itself (SNAP-ORG-001): a system
                // credential that could only ever name ONE customer's organisation. Organisations and
                // their ad accounts are discovered from each customer's own token after they connect,
                // so there is nothing here for an operator to prepare.
                self::item('app_submission', 'declared', 'تقديم التطبيق في Snap Business', 'App submitted in Snap Business',
                    'الوصول للإنتاج يمر بمراجعة منفصلة عن إنشاء التطبيق.',
                    'Production access goes through a review separate from creating the app.'),
                self::item('member_access', 'declared', 'صلاحية العضو على المؤسسة', 'Member access on the organisation',
                    'حساب المطوّر يجب أن يكون عضوًا في المؤسسة وإلا فلا يرى شيئًا.',
                    'The developer account must be a member of the organisation or it sees nothing.'),
            ],
            'linkedin' => [
                self::item('company_page', 'declared', 'صفحة شركة على LinkedIn', 'A LinkedIn company page',
                    'لا يمكن تقديم طلب منتج API دون صفحة شركة مرتبطة بالتطبيق.',
                    'An API product application cannot be made without a company page attached to the app.'),
                self::item('advertising_api_product', 'declared', 'طلب منتج Advertising API', 'Advertising API product request',
                    'الوصول الإعلاني منتج منفصل بمراجعة خاصة، ولا يأتي مع التطبيق الافتراضي.',
                    'Advertising access is a separate product with its own review; it does not come with the default app.'),
                self::item('api_version_header', 'derived', 'ترويسة إصدار API', 'API version header',
                    'لينكدإن ترفض الطلب بلا ترويسة إصدار صالحة.',
                    'LinkedIn refuses a request without a valid version header.'),
            ],
            'x' => [
                self::item('project_tier', 'declared', 'مستوى المشروع المدفوع', 'Paid project tier',
                    'المستوى يحدد أي نقاط نهاية موجودة أصلًا؛ المستوى المجاني لا يشمل واجهة الإعلانات.',
                    'The tier decides which endpoints exist at all; the free tier does not include the Ads API.'),
                self::item('ads_api_access', 'declared', 'الوصول إلى X Ads API', 'X Ads API access',
                    'وصول منفصل عن مفاتيح المشروع العادية ويحتاج موافقة.',
                    'Separate from ordinary project keys and requires approval.'),
                self::item('callback_allowlist', 'declared', 'إدراج رابط العودة في قائمة السماح', 'Callback URL allow-listed',
                    'X تطابق الرابط حرفيًا وترفض أي اختلاف.',
                    'X matches the URL exactly and refuses any difference.'),
            ],
            'salla' => [
                self::item('partner_account', 'declared', 'حساب في شركاء سلة', 'Salla Partners account',
                    'التطبيقات تُنشأ من بوابة الشركاء لا من لوحة المتجر.',
                    'Apps are created in the partners portal, not in a store dashboard.'),
                self::item('oauth_mode_not_easy', 'declared', 'نمط OAuth 2.0 لا النمط السهل', 'OAuth 2.0 mode, not Easy Mode',
                    'النمط السهل يصدر رمزًا لكل متجر بلا رحلة موافقة، ولا يمكنه التعبير عن «هذا التاجر فوّض هذه المساحة».',
                    'Easy Mode issues a per-store token with no consent journey and cannot express «this merchant authorised this workspace».'),
                self::item('webhook_subscription', 'declared', 'الاشتراك بأحداث Webhook', 'Webhook events subscribed',
                    'الفانل يحتاج أحداث الطلبات؛ بلا اشتراك تصل البيانات بالمزامنة الدورية فقط.',
                    'The funnel needs order events; without a subscription data arrives only on the periodic sweep.'),
                self::item('app_approval', 'declared', 'اعتماد التطبيق للنشر', 'App approved for release',
                    'التطبيق غير المعتمد يعمل لحساب المطوّر فقط.',
                    'An unapproved app works only for the developer’s own account.'),
            ],
            'zid' => [
                self::item('partner_account', 'declared', 'حساب في شركاء زد', 'Zid Partners account',
                    'التطبيق يُنشأ من بوابة الشركاء ويُراجَع قبل النشر.',
                    'The app is created in the partners portal and reviewed before release.'),
                self::item('manager_token', 'derived', 'رمز المدير (X-Manager-Token)', 'Manager token (X-Manager-Token)',
                    'زد تصدر رمزًا إضافيًا مع رمز OAuth؛ تبادل يصل بدونه لا يفتح أي ربط.',
                    'Zid issues an extra token alongside the OAuth one; an exchange arriving without it opens no connection.'),
                self::item('cart_endpoint_absent', 'derived', 'لا توجد نقطة سلات متروكة', 'No abandoned-cart endpoint',
                    'زد لا تنشر هذه النقطة، والموصّل يرفض بدل إعادة قائمة فارغة — تُقرأ الجولة partial.',
                    'Zid publishes no such endpoint; the connector refuses rather than returning an empty list, and the run reads partial.'),
                self::item('app_approval', 'declared', 'اعتماد التطبيق', 'App approved',
                    'قبل الاعتماد لا يعمل التطبيق إلا على متجر المطوّر.',
                    'Before approval the app works only against the developer’s own store.'),
            ],
            /*
             * GA4-INTEGRATION-001 — a measurement source's blockers are its own.
             *
             * Two APIs rather than one is the item operators actually miss: Admin discovers the
             * properties and Data reads them, they are enabled separately in Google Cloud, and a
             * project with only one of them connects and then finds nothing — or discovers
             * properties it cannot read.
             */
            'ga4' => [
                self::item('admin_api_enabled', 'declared', 'تفعيل Google Analytics Admin API', 'Google Analytics Admin API enabled',
                    'بدونها لا يمكن اكتشاف الحسابات والخصائص، ويضطر العميل لكتابة معرّف الخاصية يدويًا.',
                    'Without it no account or property can be discovered and the customer is reduced to typing a property id.'),
                self::item('data_api_enabled', 'declared', 'تفعيل Google Analytics Data API', 'Google Analytics Data API enabled',
                    'تُفعَّل منفصلة عن Admin API؛ مشروع يملك الأولى فقط يكتشف خصائص لا يستطيع قراءتها.',
                    'Enabled separately from the Admin API; a project holding only the first discovers properties it cannot read.'),
                self::item('readonly_scope_only', 'derived', 'نطاق القراءة فقط', 'Read-only scope only',
                    'الطلب يقتصر على analytics.readonly — طلب نطاق تحرير يضع أمام العميل شاشة موافقة تدّعي أن المنتج قد يغيّر إعداداته.',
                    'Only analytics.readonly is requested — asking for an edit scope puts a consent screen in front of the customer claiming this product may change their configuration.'),
                self::item('consent_screen_published', 'declared', 'نشر شاشة الموافقة', 'Consent screen published',
                    'شاشة في وضع الاختبار تقبل حسابات الاختبار المضافة يدويًا فقط.',
                    'A testing-mode screen accepts only the test accounts added to it by hand.'),
            ],
            // SOCIAL-ACCOUNTS-001
            'snapchat_profile' => [
                self::item('allowlisted', 'declared', 'قائمة المسموح لهم', 'Allowlisted by Snap',
                    'ترسل معرّف العميل لسناب ليُضاف إلى واجهة الملف العام.',
                    'Send Snap the client ID to be allowlisted for the Public Profile API.'),
            ],
            // SOCIAL-ACCOUNTS-001
            'instagram_profile' => [
                self::item('instagram_scopes_review', 'declared', 'مراجعة صلاحيات إنستغرام', 'Instagram permissions reviewed',
                    'تحتاج instagram_basic وinstagram_manage_insights وصولًا متقدمًا.',
                    'instagram_basic and instagram_manage_insights need Advanced Access.'),
            ],
            // CREATOR-DISCOVERY-API-001
            'instagram_marketplace' => [
                self::item('marketplace_advanced_access', 'declared', 'وصول متقدم لسوق المبدعين', 'Creator marketplace advanced access',
                    'بدونه تعيد ميتا بيانات تجريبية فقط.',
                    'Without it Meta returns test data only.'),
            ],
            // SOCIAL-ACCOUNTS-001
            'facebook_page' => [
                self::item('pages_scopes_review', 'declared', 'مراجعة صلاحيات الصفحات', 'Page permissions reviewed',
                    'تحتاج pages_read_engagement وread_insights وصولًا متقدمًا.',
                    'pages_read_engagement and read_insights need Advanced Access.'),
            ],
            // SOCIAL-ACCOUNTS-001
            'tiktok_account' => [
                self::item('display_api_review', 'declared', 'مراجعة تطبيق Display API', 'Display API app review',
                    'تطبيق غير معتمد يعمل مع حسابات الاختبار فقط.',
                    'An unapproved app works only with sandbox test accounts.'),
            ],
            // SOCIAL-ACCOUNTS-001
            'youtube' => [
                self::item('google_scope_verification', 'declared', 'تحقق جوجل من الصلاحيات', 'Google scope verification',
                    'في وضع الاختبار ينتهي رمز التجديد بعد 7 أيام.',
                    'In testing mode the refresh token expires after 7 days.'),
            ],
            // SOCIAL-ACCOUNTS-001
            'x_profile' => [
                self::item('paid_credits', 'declared', 'رصيد مدفوع في إكس', 'Paid X credits',
                    'كل قراءة تُخصم من رصيد التطبيق.',
                    'Every read is billed to the app’s credits.'),
            ],
            // SOCIAL-ACCOUNTS-001
            'linkedin_page' => [
                self::item('community_api_approval', 'declared', 'موافقة Community Management', 'Community Management approval',
                    'للمنشآت المسجلة فقط.',
                    'Registered organisations only.'),
            ],
        ];
    }

    /** @return array<string,string> */
    private static function item(string $key, string $source, string $ar, string $en, string $whyAr, string $whyEn): array
    {
        return ['key' => $key, 'source' => $source, 'ar' => $ar, 'en' => $en, 'why_ar' => $whyAr, 'why_en' => $whyEn];
    }

    /**
     * The full checklist for one provider: what everybody needs, then what this one needs.
     *
     * @return list<array<string,string>>
     */
    public static function for(string $provider): array
    {
        return [...self::universal(), ...(self::specific()[$provider] ?? [])];
    }

    public static function has(string $provider): bool
    {
        return array_key_exists($provider, self::specific());
    }
}
