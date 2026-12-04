<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Support;

/**
 * Notification type → the pre-approved WhatsApp template that carries it — NOTIFICATION-CHANNELS-001, WHATSAPP-AGENT-001.
 *
 * A business may START a WhatsApp conversation only with a template the platform has approved, so a
 * message here is never free text: it is a template NAME, and an ordered list of values for its
 * `{{1}}`, `{{2}}` … placeholders.
 *
 * - **Meta (WhatsApp Cloud API)** addresses a template by its name and language: `ch_<type>` in `ar` or `en`. The name is
 *   fixed here, so nothing is configured per template.
 * - **Twilio** addresses it by a Content SID (`HX…`) per template and language, which only the account that created it can
 *   know — so the SIDs are configuration (`services.twilio.whatsapp.content_sids`, a JSON map of `name.locale` → SID).
 *
 * A template with no reference is `template_missing`, never a free-text fallback.
 *
 * ## What was submitted for approval
 *
 * `body()` is the wording approved for each language, category Utility: what happened
 * to the reader's own account (the subject), the two values, and the page in their account that holds it. The wording
 * names the reader's account on purpose — Meta's review reclassifies a template that reads like a general announcement as
 * Marketing. It follows the vendor's rules for variables: framed by fixed text (a template may not start or end with a
 * variable), no line breaks inside a value, and short. Both values are the notification's own words — the title and the
 * detail — so the template says nothing about a figure that the product did not already say.
 *
 * The Arabic wording names the product «كامبينز هب» (BRAND-LANG-001). The Arabic templates submitted on 2026-12-04 named it
 * in Latin; Meta locks a template while it is in review, so each Arabic template is edited to this wording once Meta has
 * decided it. The English templates are as submitted.
 *
 * Only types the policy marks `whatsapp = planned` have one; `NotificationChannelPolicyTest` keeps the
 * two lists equal.
 */
final class WhatsAppTemplates
{
    /** Longest a single variable may be. Longer values are cut with an ellipsis, never split. */
    public const MAX_VALUE = 160;

    /** Meta's template names are this prefix and the notification type. */
    public const PREFIX = 'ch_';

    /**
     * type → [subject, next step] per language: «{subject} في CampaignsHub: {{1}}.» … «{next}».
     *
     * @var array<string, array{ar: array{0: string, 1: string}, en: array{0: string, 1: string}}>
     */
    private const COPY = [
        'budget_pace' => [
            'ar' => ['تنبيه ميزانية لمشروعك', 'يمكنك مراجعة الميزانية من صفحة الميزانيات في حسابك.'],
            'en' => ['Budget alert for your project', 'You can review the budget on the Budgets page in your account.'],
        ],
        'internal_spend_limit' => [
            'ar' => ['اقتراب من حد الإنفاق لحملتك', 'يمكنك مراجعة حد الإنفاق من صفحة الميزانيات في حسابك.'],
            'en' => ['Spend limit nearly reached for your campaign', 'You can review the spend limit on the Budgets page in your account.'],
        ],
        'budget_risk' => [
            'ar' => ['خطر على ميزانية مشروعك', 'يمكنك مراجعة وتيرة الصرف من صفحة الميزانيات في حسابك.'],
            'en' => ['Budget at risk for your project', 'You can review the spend pace on the Budgets page in your account.'],
        ],
        'stale_data' => [
            'ar' => ['تأخر تحديث بيانات حسابك', 'يمكنك متابعة حالة الربط من صفحة الربط في حسابك.'],
            'en' => ['Data update delayed for your account', 'You can check the connection status on the Integrations page in your account.'],
        ],
        'sync_failed' => [
            'ar' => ['تعذّر تحديث بيانات حسابك', 'يمكنك متابعة حالة الربط من صفحة الربط في حسابك.'],
            'en' => ['Data update failed for your account', 'You can check the connection status on the Integrations page in your account.'],
        ],
        'token_expiring' => [
            'ar' => ['ربط حسابك الإعلاني على وشك الانتهاء', 'يمكنك إعادة الربط من صفحة الربط في حسابك.'],
            'en' => ['Your ad account connection expires soon', 'You can reconnect on the Integrations page in your account.'],
        ],
        'report_ready' => [
            'ar' => ['تقريرك جاهز', 'يمكنك فتح التقرير من صفحة التقارير في حسابك.'],
            'en' => ['Your report is ready', 'You can open the report on the Reports page in your account.'],
        ],
        'report_failed' => [
            'ar' => ['تعذّر إنشاء تقريرك', 'يمكنك مراجعة التقرير من صفحة التقارير في حسابك.'],
            'en' => ['Your report could not be created', 'You can review the report on the Reports page in your account.'],
        ],
        'request' => [
            'ar' => ['تغيّرت حالة طلب الخدمة الخاص بك', 'يمكنك متابعة الطلب من صفحة الطلبات في حسابك.'],
            'en' => ['Status update for your service request', 'You can follow the request on the Requests page in your account.'],
        ],
        'client_needs_attention' => [
            'ar' => ['تنبيه متابعة لأحد مشاريع حسابك', 'يمكنك مراجعة المشروع من صفحة العملاء في حسابك.'],
            'en' => ['Follow-up notice for a project in your account', 'You can review the project on the Clients page in your account.'],
        ],
        'lead_sla' => [
            'ar' => ['عميل محتمل ينتظر ردك', 'يمكنك متابعة العميل المحتمل من صفحة العملاء المحتملين في حسابك.'],
            'en' => ['A lead is waiting for your reply', 'You can follow up the lead on the Leads page in your account.'],
        ],
        'delivery_reminder' => [
            'ar' => ['تذكير تسليم لمشروعك', 'يمكنك مراجعة التسليم من صفحة التسليم في حسابك.'],
            'en' => ['Delivery reminder for your project', 'You can review the delivery on the Delivery page in your account.'],
        ],
        'subscription' => [
            'ar' => ['تنبيه بخصوص اشتراكك', 'يمكنك مراجعة الاشتراك من صفحة الاشتراك في حسابك.'],
            'en' => ['A notice about your subscription', 'You can review your subscription on the Subscription page in your account.'],
        ],
        'security_alert' => [
            'ar' => ['تنبيه أمني لحسابك', 'إذا لم تكن أنت، غيّر كلمة المرور من إعدادات حسابك.'],
            'en' => ['Security alert for your account', "If this wasn't you, change your password in your account settings."],
        ],
        'role_changed' => [
            'ar' => ['تغيّرت صلاحيتك', 'يمكنك مراجعة صلاحياتك من إعدادات حسابك.'],
            'en' => ['Your role changed', 'You can review your access in your account settings.'],
        ],
        'automation_rule' => [
            'ar' => ['طابقت قاعدة أتمتة لحسابك', 'يمكنك مراجعة القاعدة من صفحة الأتمتة في حسابك.'],
            'en' => ['An automation rule matched for your account', 'You can review the rule on the Automation page in your account.'],
        ],
        'project_budget' => [
            'ar' => ['تحديث على ميزانية مشروعك', 'يمكنك مراجعة الميزانية من صفحة الميزانيات في حسابك.'],
            'en' => ['An update on your project budget', 'You can review the budget on the Budgets page in your account.'],
        ],
        'test_notification' => [
            'ar' => ['رسالة اختبار لحسابك', 'وصلت هذه الرسالة من إعدادات الإشعارات في حسابك.'],
            'en' => ['Test message for your account', 'This message was sent from the notification settings in your account.'],
        ],
    ];

    /** The parameter order every template uses. */
    public const PARAMS = ['title', 'detail'];

    /** @return list<string> */
    public static function types(): array
    {
        return array_keys(self::COPY);
    }

    /** @return array{name: string, params: list<string>}|null */
    public static function for(string $type): ?array
    {
        return isset(self::COPY[$type]) ? ['name' => self::PREFIX.$type, 'params' => self::PARAMS] : null;
    }

    /** The exact text submitted for approval, per language. */
    public static function body(string $type, string $locale): ?string
    {
        $copy = self::COPY[$type][$locale === 'en' ? 'en' : 'ar'] ?? null;

        if ($copy === null) {
            return null;
        }

        [$subject, $next] = $copy;

        return $locale === 'en'
            ? "{$subject} on CampaignsHub: {{1}}.\nDetails: {{2}}\n{$next}"
            : "{$subject} في كامبينز هب: {{1}}.\nتفاصيل التنبيه: {{2}}\n{$next}";
    }

    /** Twilio: the approved Content SID for a template in a language, or null when none is configured. */
    public static function contentSid(string $name, string $locale): ?string
    {
        /** @var array<string, string> $sids */
        $sids = (array) config('services.twilio.whatsapp.content_sids', []);
        $sid = $sids[$name.'.'.($locale === 'en' ? 'en' : 'ar')] ?? null;

        return is_string($sid) && preg_match('/^HX[0-9a-fA-F]{32}$/', $sid) === 1 ? $sid : null;
    }

    /**
     * The values in template order, numbered from 1 as both vendors expect. A value never carries a line break (the vendor
     * rejects one), is never empty (a dash stands in) and is cut to `MAX_VALUE`.
     *
     * @param  array<string, mixed>  $values
     * @return array<int, string> PHP turns the numeric string keys into ints; both vendors read them back as «1», «2»
     */
    public static function variables(array $values): array
    {
        $out = [];

        foreach (self::PARAMS as $i => $param) {
            $v = trim((string) preg_replace('/\s+/u', ' ', (string) ($values[$param] ?? '')));

            if (mb_strlen($v) > self::MAX_VALUE) {
                $v = rtrim(mb_substr($v, 0, self::MAX_VALUE - 1)).'…';
            }

            $out[(string) ($i + 1)] = $v === '' ? '-' : $v;
        }

        return $out;
    }
}
