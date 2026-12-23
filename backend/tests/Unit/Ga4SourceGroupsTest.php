<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Integrations\Measurement\Ga4SourceGroups;
use App\Domains\Reports\Measurement\Ga4ReportSections;
use PHPUnit\Framework\TestCase;

/**
 * SITE-SOURCES-BOARD-001 — the website's orders in three groups that add up to the website's own orders, and the two report parts
 * that name platforms cut on the server when switched off.
 */
final class Ga4SourceGroupsTest extends TestCase
{
    /** @return list<array<string, mixed>> */
    private function units(): array
    {
        $u = static fn (string $source, string $medium, string $class, float $sessions, float $purchases, float $revenue, ?float $usd = 0.0): array => [
            'name' => 'campaign name never shown', 'source' => $source, 'medium' => $medium, 'class' => $class,
            'sessions' => $sessions, 'purchases' => $purchases, 'revenue' => $revenue, 'revenue_usd' => $usd ?? null,
        ];

        return [
            $u('snapchat', 'paid', 'snapchat', 1000, 20, 2000, 533.33),
            $u('snapchat', 'paid', 'snapchat', 500, 10, 1000, 266.67),
            $u('google', 'cpc', 'google', 800, 30, 3000, 800),
            $u('chatgpt', 'cpc', 'other_paid', 50, 1, 100, 26.67),
            $u('(direct)', '(none)', 'direct', 3000, 100, 9000, 2400),
            $u('(not set)', '(not set)', 'other', 40, 4, 400, 106.67),
            $u('snapchat', 'social', 'other', 900, 60, 6000, 1600),
            $u('snapchat.com', 'referral', 'referral', 200, 12, 1200, 320),
            $u('www.snapchat.com', 'referral', 'referral', 10, 1, 100, 26.67),
            $u('google', 'organic', 'organic', 300, 8, 800, 213.33),
            $u('الرمث', 'الرمث', 'other', 400, 9, 900, 240),
            $u('newsletter', 'email', 'other', 30, 2, 200, null),
        ];
    }

    /** @return array<string, array<string, mixed>> */
    private function byKey(array $sources): array
    {
        $out = [];
        foreach ($sources['groups'] as $g) {
            $out[$g['key']] = $g;
        }

        return $out;
    }

    public function test_the_three_groups_add_up_to_every_order_the_website_read(): void
    {
        $s = Ga4SourceGroups::build($this->units());
        $g = $this->byKey($s);

        $this->assertSame(257.0, $s['total']['purchases']);
        $this->assertSame(61.0, $g['ads']['purchases']);
        $this->assertSame(92.0, $g['others']['purchases']);
        $this->assertSame(104.0, $g['unknown']['purchases']);
        $this->assertSame($s['total']['purchases'], $g['ads']['purchases'] + $g['others']['purchases'] + $g['unknown']['purchases']);
    }

    public function test_the_ads_group_lists_each_platform_once_by_the_class_the_match_compares(): void
    {
        $ads = $this->byKey(Ga4SourceGroups::build($this->units()))['ads'];

        // Equal orders: the platform with more visits first.
        $this->assertSame(['snapchat', 'google', 'other_paid'], array_column($ads['rows'], 'key'));
        $this->assertSame([30.0, 30.0, 1.0], array_column($ads['rows'], 'purchases'));
        $this->assertSame('other_paid', $ads['rows'][2]['kind']);
    }

    public function test_one_source_under_several_spellings_is_one_row_named_by_the_spelling_that_sold_most(): void
    {
        $others = $this->byKey(Ga4SourceGroups::build($this->units()))['others'];
        $rows = [];
        foreach ($others['rows'] as $r) {
            $rows[$r['key']] = $r;
        }

        // «snapchat» social (60) and «snapchat.com» / «www.snapchat.com» referral (13) are one source, read as social.
        $this->assertSame(73.0, $rows['snapchat']['purchases']);
        $this->assertSame('social', $rows['snapchat']['kind']);
        $this->assertSame('snapchat', $rows['snapchat']['label']);
        $this->assertSame('search', $rows['google']['kind']);
        $this->assertSame('utm', $rows['الرمث']['kind']);
        $this->assertSame('email', $rows['newsletter']['kind']);
        // A row whose days lack a rate carries no dollar figure, never a partial one; and the group carries none either.
        $this->assertNull($rows['newsletter']['revenue_usd']);
        $this->assertNull($others['revenue_usd']);
        $this->assertStringNotContainsString('campaign name', json_encode($others, JSON_UNESCAPED_UNICODE));
    }

    public function test_no_source_is_direct_or_not_set(): void
    {
        $unknown = $this->byKey(Ga4SourceGroups::build($this->units()))['unknown'];

        $this->assertSame(['direct', 'not_set'], array_column($unknown['rows'], 'key'));
        $this->assertSame([100.0, 4.0], array_column($unknown['rows'], 'purchases'));
    }

    public function test_a_long_list_of_sources_ends_in_one_rest_row_and_still_adds_up(): void
    {
        $units = [];
        foreach (range(1, 10) as $i) {
            $units[] = ['name' => 'x', 'source' => "site{$i}.example", 'medium' => 'referral', 'class' => 'referral', 'sessions' => 10.0, 'purchases' => (float) $i, 'revenue' => 0.0, 'revenue_usd' => 0.0];
        }
        $others = $this->byKey(Ga4SourceGroups::build($units))['others'];

        $this->assertCount(Ga4SourceGroups::ROWS + 1, $others['rows']);
        $this->assertSame('rest', $others['rows'][Ga4SourceGroups::ROWS]['key']);
        $this->assertSame(1.0 + 2 + 3 + 4, $others['rows'][Ga4SourceGroups::ROWS]['purchases']);
        $this->assertSame(55.0, array_sum(array_column($others['rows'], 'purchases')));
    }

    public function test_listing_only_some_platforms_keeps_the_groups_totals(): void
    {
        $s = Ga4SourceGroups::keepAdRows(Ga4SourceGroups::build($this->units()), ['snapchat']);
        $ads = $this->byKey($s)['ads'];

        $this->assertSame(['snapchat'], array_column($ads['rows'], 'key'));
        $this->assertSame(61.0, $ads['purchases']);
        $this->assertSame(257.0, $s['total']['purchases']);
        $this->assertSame([], $this->byKey(Ga4SourceGroups::keepAdRows($s, null))['ads']['rows']);
    }

    /** @return array<string, mixed> */
    private function attribution(): array
    {
        return [
            'state' => 'ready',
            'platforms' => [
                ['platform' => 'snapchat', 'claimed' => ['conversions' => 90.0], 'ga4' => ['purchases' => 30.0], 'gap' => ['conversions' => 60.0], 'confidence' => 'utm', 'matched_campaigns' => 2, 'matched_share' => 0.5],
            ],
            'unmatched' => ['campaigns' => 1],
            'previous' => ['platforms' => [['platform' => 'snapchat', 'ga4' => ['purchases' => 20.0]]]],
            'evidence' => ['click_id_sessions' => [['family' => 'snapchat', 'sessions' => 100]]],
            'sources' => Ga4SourceGroups::build($this->units()),
        ];
    }

    public function test_both_parts_on_leave_the_reading_as_it_was(): void
    {
        $this->assertSame($this->attribution(), Ga4ReportSections::withoutPlatformParts($this->attribution(), platforms: true, versus: true));
    }

    public function test_the_versus_part_off_takes_each_platforms_own_count_out(): void
    {
        $a = Ga4ReportSections::withoutPlatformParts($this->attribution(), platforms: true, versus: false);

        $this->assertArrayNotHasKey('claimed', $a['platforms'][0]);
        $this->assertArrayNotHasKey('gap', $a['platforms'][0]);
        $this->assertArrayNotHasKey('confidence', $a['platforms'][0]);
        $this->assertArrayNotHasKey('unmatched', $a);
        $this->assertSame(30.0, $a['platforms'][0]['ga4']['purchases']);
        $this->assertNotSame([], $this->byKey($a['sources'])['ads']['rows']);
    }

    public function test_the_platforms_part_off_names_no_platform_in_the_groups(): void
    {
        $a = Ga4ReportSections::withoutPlatformParts($this->attribution(), platforms: false, versus: true);

        $this->assertSame([], $this->byKey($a['sources'])['ads']['rows']);
        $this->assertSame(61.0, $this->byKey($a['sources'])['ads']['purchases']);
        $this->assertArrayNotHasKey('previous', $a);
        // The versus part still reads each platform against the website.
        $this->assertSame(90.0, $a['platforms'][0]['claimed']['conversions']);
        $this->assertArrayHasKey('evidence', $a);
    }

    public function test_both_parts_off_leave_no_platform_row_and_no_evidence_counted_by_platform(): void
    {
        $a = Ga4ReportSections::withoutPlatformParts($this->attribution(), platforms: false, versus: false);

        $this->assertSame([], $a['platforms']);
        $this->assertArrayNotHasKey('evidence', $a);
        $this->assertArrayNotHasKey('unmatched', $a);
        $this->assertSame(257.0, $a['sources']['total']['purchases']);
    }
}
