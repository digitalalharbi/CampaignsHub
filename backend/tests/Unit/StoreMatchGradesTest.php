<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Commerce\Services\StoreMatchGrades as Grades;
use PHPUnit\Framework\TestCase;

/**
 * STORE-MATCH-GRADES-001 — one order's grade from the evidence its own row holds, and the summary of a window.
 */
final class StoreMatchGradesTest extends TestCase
{
    public function test_a_click_id_or_a_matched_campaign_is_confirmed_and_names_its_platform(): void
    {
        $click = Grades::grade('click_id_platform_only', 'meta', null, null, 'click_id', 100.0);
        $campaign = Grades::grade('utm_campaign_id', null, 'google', null, 'utm_campaign', 200.0);

        $this->assertSame(['confirmed', 'meta'], [$click['grade'], $click['platform']]);
        $this->assertSame(['confirmed', 'google'], [$campaign['grade'], $campaign['platform']]);
    }

    public function test_a_bare_utm_source_word_is_only_probable(): void
    {
        $g = Grades::grade('utm_source_platform_only', null, null, 'facebook', 'utm_source', 50.0);

        $this->assertSame(['probable', 'meta'], [$g['grade'], $g['platform']]);
    }

    public function test_orders_whose_evidence_names_two_platforms_are_contested_and_given_to_neither(): void
    {
        $g = Grades::grade('conflict', 'meta', null, null, 'conflict', 80.0);

        $this->assertSame('contested', $g['grade']);
        $this->assertNull($g['platform']);
    }

    public function test_evidence_of_a_source_that_is_not_an_ad_platform_is_other_and_no_evidence_is_unmatched(): void
    {
        $this->assertSame('other', Grades::grade('influencer_coupon', null, null, null, 'influencer_coupon', 40.0)['grade']);
        $this->assertSame('other', Grades::grade('none', null, null, 'newsletter', 'utm_source', 30.0)['grade']);
        $this->assertSame('other', Grades::grade('none', null, null, null, 'referral', 30.0)['grade']);
        $this->assertSame('unmatched', Grades::grade('none', null, null, null, 'unattributed', null)['grade'], 'nothing is guessed into a platform or called direct');
    }

    public function test_the_grades_of_a_window_add_up_to_its_orders_and_money_that_is_withheld_is_not_zero(): void
    {
        $rows = [
            Grades::grade('click_id_platform_only', 'meta', null, null, 'click_id', 100.0),
            Grades::grade('utm_campaign_id', null, 'google', null, 'utm_campaign', 200.0),
            Grades::grade('utm_source_platform_only', null, null, 'facebook', 'utm_source', 50.0),
            Grades::grade('conflict', 'meta', null, null, 'conflict', 80.0),
            Grades::grade('none', null, null, 'newsletter', 'utm_source', 30.0),
            Grades::grade('none', null, null, null, 'unattributed', null),
        ];
        $s = Grades::summarise($rows);

        $this->assertSame('ready', $s['state']);
        $this->assertSame(6, $s['orders']);
        $this->assertSame(6, array_sum(array_column($s['grades'], 'orders')));
        $this->assertEqualsWithDelta(0.5, $s['coverage'], 0.0001, 'three of six carry a platform');
        $this->assertEqualsWithDelta(0.3333, $s['confirmed_share'], 0.0001);
        $this->assertSame(300.0, (float) $s['grades']['confirmed']['revenue']);
        $this->assertNull($s['grades']['unmatched']['revenue'], 'an order without a stated amount adds nothing and is not read as zero');
        $this->assertSame(1, $s['grades']['unmatched']['orders_without_money']);
        $this->assertSame('meta', $s['platforms'][0]['platform']);
        $this->assertSame(1, $s['platforms'][0]['confirmed']);
        $this->assertSame(1, $s['platforms'][0]['probable']);
    }

    public function test_an_empty_window_is_an_empty_state_with_no_coverage(): void
    {
        $s = Grades::summarise([]);

        $this->assertSame('empty', $s['state']);
        $this->assertNull($s['coverage']);
    }
}
