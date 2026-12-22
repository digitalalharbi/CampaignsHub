<?php

declare(strict_types=1);

namespace App\Domains\Agents\Support;

use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Automation\Models\AutomationRule;
use App\Domains\Automation\Support\RuleCatalog;
use App\Domains\Automation\Support\RuleReadings;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Funding\Support\FundingMoney;
use App\Domains\Integrations\Models\ExternalAccount;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;

/**
 * PROPOSAL-MAIL-DETAIL-001 — Owner 2026-12-22 10:29: «اقتراح في NASEL بانتظار موافقتك» said nothing — not what waits, on
 * what, or why — «والا من الأساس ليش الإشعار». A request waiting for a person is described here once, in both languages,
 * so the mail, the bell and the push all say the same thing: the decision asked («إيقاف الإعلان»), the object by its name
 * and the platform, what the rule saw (its own figures, in its own words), where it sits (campaign, group, account) and
 * until when the request stands.
 *
 * Read-only: it names things and changes nothing. A name it cannot find is left out, never invented.
 */
final class ProposalBrief
{
    private const PLATFORMS = [
        'snapchat' => ['سناب شات', 'Snapchat'], 'meta' => ['ميتا', 'Meta'], 'tiktok' => ['تيك توك', 'TikTok'],
        'google' => ['جوجل', 'Google'], 'google_ads' => ['جوجل', 'Google'], 'x' => ['إكس', 'X'], 'twitter' => ['إكس', 'X'],
        'linkedin' => ['لينكدإن', 'LinkedIn'], 'openai_ads' => ['إعلانات ChatGPT', 'ChatGPT Ads'],
    ];

    private const LEVELS = [
        'campaign' => ['الحملة', 'campaign'], 'ad_set' => ['المجموعة', 'ad set'], 'ad' => ['الإعلان', 'ad'],
    ];

    /** @return array{ar: array<string, mixed>, en: array<string, mixed>} */
    public static function of(ActionProposal $p): array
    {
        $names = self::names($p);
        $rule = self::rule($p);

        return ['ar' => self::words($p, $names, $rule, true), 'en' => self::words($p, $names, $rule, false)];
    }

    /**
     * @param  array{name: ?string, campaign: ?string, ad_set: ?string, daily_budget: ?float, account: ?string}  $n
     * @param  array{name: string, currency: ?string}|null  $rule
     * @return array<string, mixed>
     */
    private static function words(ActionProposal $p, array $n, ?array $rule, bool $ar): array
    {
        $i = $ar ? 0 : 1;
        $level = self::LEVELS[$p->target_type][$i] ?? (string) $p->target_type;
        $platform = self::PLATFORMS[strtolower((string) $p->provider)][$i] ?? (string) $p->provider;
        $decision = self::decision($p, $level, $n['daily_budget'], $ar);
        $target = $n['name'] ?? null;

        $headline = $target === null
            ? ($ar ? "{$decision} على {$platform}" : ucfirst($decision)." on {$platform}")
            : ($ar ? "{$decision} «{$target}» على {$platform}" : ucfirst($decision)." «{$target}» on {$platform}");

        $facts = [];
        $facts[] = ['label' => $ar ? 'المنصة' : 'Platform', 'value' => $platform];
        if ($n['campaign'] !== null) {
            $facts[] = ['label' => $ar ? 'الحملة' : 'Campaign', 'value' => $n['campaign']];
        }
        if ($n['ad_set'] !== null) {
            $facts[] = ['label' => $ar ? 'المجموعة' : 'Ad set', 'value' => $n['ad_set']];
        }
        if ($n['account'] !== null) {
            $facts[] = ['label' => $ar ? 'الحساب الإعلاني' : 'Ad account', 'value' => $n['account']];
        }
        $facts[] = ['label' => $ar ? 'مصدر الطلب' : 'Asked by', 'value' => self::source($p, $rule, $ar)];

        return [
            'decision' => $decision,
            'headline' => $headline,
            'happened' => $rule !== null
                ? ($ar ? "رصدت القاعدة «{$rule['name']}»" : "The rule «{$rule['name']}» saw")
                : ($ar ? 'السبب' : 'Why'),
            'why' => $rule === null ? self::plainReason((string) $p->reason) : '',
            'figures' => self::figures($p, $rule, $ar),
            'facts' => $facts,
            'expires' => $p->expires_at === null ? '' : self::when($p->expires_at, $ar),
        ];
    }

    /** «إيقاف الإعلان», «رفع الميزانية اليومية من 100.00 $ إلى 120.00 $» — the decision the reader is asked to take. */
    private static function decision(ActionProposal $p, string $level, ?float $before, bool $ar): string
    {
        $payload = (array) ($p->payload ?? []);
        $currency = is_string($p->currency) && $p->currency !== '' ? $p->currency : null;
        $money = static fn (mixed $v): string => is_numeric($v) ? FundingMoney::withMark(number_format((float) $v, 2), $currency) : '—';

        return match ((string) $p->action) {
            'pause' => $ar ? "إيقاف {$level}" : "pause the {$level}",
            'resume' => $ar ? "تشغيل {$level}" : "resume the {$level}",
            'set_daily_budget' => self::budgetMove($before, $payload['daily_budget'] ?? null, $money, $ar),
            'set_lifetime_budget' => $ar ? 'تعديل حد الإنفاق الكلي إلى '.$money($payload['lifetime_budget'] ?? null) : 'set the lifetime budget to '.$money($payload['lifetime_budget'] ?? null),
            'set_spend_limit' => $ar ? 'تعديل حد إنفاق الحملة إلى '.$money($payload['spend_limit'] ?? null) : 'set the campaign spend limit to '.$money($payload['spend_limit'] ?? null),
            'rename' => $ar ? "تغيير اسم {$level}" : "rename the {$level}",
            'set_bid_strategy' => $ar ? 'تغيير استراتيجية المزايدة' : 'change the bid strategy',
            'set_schedule' => $ar ? "تعديل جدولة {$level}" : "change the {$level} schedule",
            'set_targeting' => $ar ? 'تعديل الاستهداف' : 'change the targeting',
            'set_placements' => $ar ? 'تعديل المواضع' : 'change the placements',
            'set_creative' => $ar ? 'تبديل محتوى الإعلان' : 'swap the ad creative',
            'create_ad_set' => $ar ? 'إنشاء مجموعة جديدة (تُنشأ متوقفة)' : 'create an ad set (created paused)',
            'create_ad' => $ar ? 'إنشاء إعلان جديد (يُنشأ متوقفًا)' : 'create an ad (created paused)',
            default => (string) $p->action,
        };
    }

    private static function budgetMove(?float $before, mixed $after, callable $money, bool $ar): string
    {
        if (! is_numeric($after)) {
            return $ar ? 'تعديل الميزانية اليومية' : 'change the daily budget';
        }
        if ($before === null || $before <= 0.0) {
            return $ar ? 'تعديل الميزانية اليومية إلى '.$money($after) : 'set the daily budget to '.$money($after);
        }
        $pct = (int) round(((float) $after - $before) / $before * 100);
        $verb = (float) $after >= $before ? ($ar ? 'رفع' : 'raise') : ($ar ? 'خفض' : 'cut');
        $abs = abs($pct);

        return $ar
            ? "{$verb} الميزانية اليومية {$abs}%: من {$money($before)} إلى {$money($after)}"
            : "{$verb} the daily budget {$abs}%: from {$money($before)} to {$money($after)}";
    }

    /** @param  array{name: string, currency: ?string}|null  $rule */
    private static function source(ActionProposal $p, ?array $rule, bool $ar): string
    {
        if ($rule !== null) {
            return ($ar ? 'قاعدة أتمتة: ' : 'Automation rule: ').$rule['name'];
        }
        $by = $p->requested_by === null ? null : DB::table('users')->where('id', $p->requested_by)->value('name');

        return match (true) {
            is_string($by) && $by !== '' => $by,
            $p->agent_key === 'person' => $ar ? 'عضو في الفريق' : 'A team member',
            default => $ar ? 'المساعد' : 'The assistant',
        };
    }

    /**
     * The rule's own readings, named the way the rules page names them: «الإنفاق (آخر 7 أيام حتى أمس)» · «412.50 $».
     *
     * @param  array{name: string, currency: ?string}|null  $rule
     * @return list<array{label: string, value: string}>
     */
    private static function figures(ActionProposal $p, ?array $rule, bool $ar): array
    {
        $read = (array) (((array) ($p->evidence ?? []))['figures'] ?? []);
        $out = [];
        foreach ($read as $key => $value) {
            if (! is_string($key) || ! preg_match('/^([a-z_]+)@(\d+)d$/', $key, $m) || count($out) >= 4) {
                continue;
            }
            $def = RuleCatalog::METRICS[$m[1]] ?? null;
            if ($def === null) {
                continue;
            }
            $days = (int) $m[2];
            $window = $ar ? RuleReadings::window($days) : ($days === 1 ? 'yesterday' : "last {$days} days to yesterday");
            $label = ($ar ? $def[0] : $def[1]).(in_array($m[1], ['age_days', 'delivery_status', 'budget_utilization'], true) ? '' : " ({$window})");
            $currency = $def[2] === 'money' ? ($rule['currency'] ?? $p->currency) : null;
            $text = RuleReadings::valueText(is_numeric($value) ? (float) $value : (is_string($value) ? $value : null), (string) $def[2], is_string($currency) ? $currency : null, null);
            $out[] = ['label' => $label, 'value' => $ar ? $text : ($value === null ? 'not reported' : $text)];
        }

        return $out;
    }

    /** A person's or the assistant's own reason, clipped; a rule's English trail is never shown — its figures are. */
    private static function plainReason(string $reason): string
    {
        $reason = trim($reason);

        return $reason === '' || str_starts_with($reason, 'Rule «') ? '' : mb_substr($reason, 0, 240);
    }

    private static function when(CarbonInterface $at, bool $ar): string
    {
        $local = $at->copy()->setTimezone('Asia/Riyadh');
        if (! $ar) {
            return $local->format('j M, H:i');
        }
        $months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

        return $local->format('j').' '.$months[(int) $local->format('n') - 1].'، '.$local->format('H:i');
    }

    /** @return array{name: string, currency: ?string}|null */
    private static function rule(ActionProposal $p): ?array
    {
        $id = ((array) ($p->evidence ?? []))['rule_id'] ?? null;
        if (! is_string($id) || $id === '') {
            return null;
        }
        $rule = AutomationRule::withoutGlobalScopes()->where('tenant_id', $p->tenant_id)->whereKey($id)->first(['id', 'name', 'currency']);

        return $rule === null ? null : ['name' => (string) $rule->name, 'currency' => is_string($rule->currency) && $rule->currency !== '' ? $rule->currency : null];
    }

    /** @return array{name: ?string, campaign: ?string, ad_set: ?string, daily_budget: ?float, account: ?string} */
    private static function names(ActionProposal $p): array
    {
        $out = ['name' => null, 'campaign' => null, 'ad_set' => null, 'daily_budget' => null, 'account' => null];
        $scope = static fn ($q) => $q->where('project_id', $p->project_id)->where('provider', $p->provider)->where('external_id', $p->target_external_id);

        if ($p->target_type === 'campaign') {
            $c = $scope(ExternalCampaign::withoutGlobalScopes())->first(['name', 'daily_budget']);
            $out['name'] = $c?->name !== null ? (string) $c->name : null;
            $out['daily_budget'] = is_numeric($c?->daily_budget) ? (float) $c->daily_budget : null;
        } elseif ($p->target_type === 'ad_set') {
            $s = $scope(ExternalAdSet::withoutGlobalScopes())->first(['name', 'daily_budget', 'external_campaign_id']);
            $out['name'] = $s?->name !== null ? (string) $s->name : null;
            $out['daily_budget'] = is_numeric($s?->daily_budget) ? (float) $s->daily_budget : null;
            $out['campaign'] = $s === null ? null : self::nameOf(ExternalCampaign::class, $s->external_campaign_id);
        } elseif ($p->target_type === 'ad') {
            $a = $scope(ExternalAd::withoutGlobalScopes())->first(['name', 'external_ad_set_id', 'external_campaign_id']);
            $out['name'] = $a?->name !== null ? (string) $a->name : null;
            $out['campaign'] = $a === null ? null : self::nameOf(ExternalCampaign::class, $a->external_campaign_id);
            $out['ad_set'] = $a === null ? null : self::nameOf(ExternalAdSet::class, $a->external_ad_set_id);
        }
        $before = ((array) ($p->evidence ?? []))['current_daily_budget'] ?? null;
        if (is_numeric($before)) {
            $out['daily_budget'] = (float) $before;
        }
        if ($p->external_account_id !== null) {
            $name = ExternalAccount::withoutGlobalScopes()->whereKey($p->external_account_id)->value('name');
            $out['account'] = is_string($name) && $name !== '' ? $name : null;
        }

        return $out;
    }

    /** @param  class-string<ExternalCampaign|ExternalAdSet>  $model */
    private static function nameOf(string $model, mixed $id): ?string
    {
        if ($id === null || $id === '') {
            return null;
        }
        $name = $model::withoutGlobalScopes()->whereKey($id)->value('name');

        return is_string($name) && $name !== '' ? $name : null;
    }
}
