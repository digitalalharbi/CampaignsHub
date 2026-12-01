<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Audit\AuditLogger;
use App\Domains\Audit\Models\AuditLog;
use App\Domains\Notifications\Control\MailControls;
use App\Domains\Notifications\Control\MailGate;
use App\Domains\Notifications\Control\MailWithheld;
use App\Domains\Notifications\Engine\Sending\EngineMail;
use App\Domains\Notifications\Mail\AlertBundleMail;
use App\Domains\Notifications\Mail\CredentialMail;
use App\Domains\Notifications\Mail\DailyDigestMail;
use App\Domains\Notifications\Mail\InvitationMail;
use App\Domains\Notifications\Mail\OperationalDigestMail;
use App\Domains\Notifications\Mail\OperationalMail;
use App\Domains\Notifications\Mail\PlatformReplyMail;
use App\Domains\Notifications\Mail\ScheduledReportMail;
use App\Domains\Notifications\Mail\SecurityAlertMail;
use App\Domains\Notifications\Mail\SpendSummaryMail;
use App\Domains\Notifications\Support\MailFailure;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Mail\Mailable;
use Illuminate\Support\Facades\Mail;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\Finder\Finder;
use Symfony\Component\Mime\Email;
use Tests\TestCase;

/**
 * MAIL-CONTROL-001 — one switch per group of emails, read at the one door every message passes.
 */
final class MailControlsTest extends TestCase
{
    use RefreshDatabase;

    private const URL = '/api/v1/admin/mail-controls';

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->assertingAcrossTenants();
    }

    private function admin(): User
    {
        $user = User::where('email', 'owner@platform.test')->first()
            ?? User::create(['name' => 'Owner', 'email' => 'owner@platform.test', 'password' => 'secret1234']);
        $user->forceFill(['is_platform_admin' => true, 'email_verified_at' => now()])->save();

        return $user->refresh();
    }

    /** @param array<string, bool> $changes */
    private function set(array $changes): void
    {
        $service = app(MailControls::class);
        $service->update($changes, (int) $service->current()['version'], 'Test decision', $this->admin(), app(AuditLogger::class));
    }

    private function operational(string $kind): OperationalMail
    {
        return new OperationalMail(kind: $kind, severity: 'info', title: 'T', detail: 'D', context: 'C');
    }

    private function sentCount(): int
    {
        return count(Mail::mailer('array')->getSymfonyTransport()->messages());
    }

    public function test_with_no_decision_taken_every_group_is_on(): void
    {
        $switches = app(MailControls::class)->current();

        foreach (MailControls::GROUPS as $group) {
            $this->assertTrue($switches[$group], $group);
        }
        $this->assertSame(0, $switches['version']);
    }

    /** @return array<string, array{array<string, mixed>, string}> */
    public static function messages(): array
    {
        return [
            'password reset / codes' => [['__laravel_mailable' => CredentialMail::class], 'account'],
            'invitation' => [['__laravel_mailable' => InvitationMail::class], 'account'],
            'security warning' => [['__laravel_mailable' => SecurityAlertMail::class], 'account'],
            'platform reply' => [['__laravel_mailable' => PlatformReplyMail::class], 'account'],
            'welcome' => [['__laravel_mailable' => OperationalMail::class, 'kind' => 'member_welcome'], 'account'],
            'billing' => [['__laravel_mailable' => OperationalMail::class, 'kind' => 'billing'], 'billing'],
            'request' => [['__laravel_mailable' => OperationalMail::class, 'kind' => 'client_request'], 'work'],
            'delivery' => [['__laravel_mailable' => OperationalMail::class, 'kind' => 'delivery_due'], 'work'],
            'notification switch' => [['__laravel_mailable' => OperationalMail::class, 'kind' => 'budget_risk'], 'alerts'],
            'channel test' => [['__laravel_mailable' => OperationalMail::class, 'kind' => 'test_notification'], 'test'],
            'daily digest' => [['__laravel_mailable' => DailyDigestMail::class], 'digests'],
            'member digest' => [['__laravel_mailable' => OperationalDigestMail::class, 'external' => false], 'digests'],
            'client digest' => [['__laravel_mailable' => OperationalDigestMail::class, 'external' => true], 'client'],
            'member spend summary' => [['__laravel_mailable' => SpendSummaryMail::class, 'external' => false], 'digests'],
            'client spend summary' => [['__laravel_mailable' => SpendSummaryMail::class, 'external' => true], 'client'],
            'scheduled report' => [['__laravel_mailable' => ScheduledReportMail::class], 'client'],
            'alert bundle' => [['__laravel_mailable' => AlertBundleMail::class], 'alerts'],
            'engine' => [['__laravel_mailable' => EngineMail::class], 'alerts'],
            'named by its sender' => [['__laravel_mailable' => AlertBundleMail::class, 'mailCategory' => 'platform'], 'platform'],
            'admin test send' => [['__laravel_mailable' => SpendSummaryMail::class, 'testSendNotice' => []], 'test'],
            'unknown class fails open' => [['__laravel_mailable' => 'App\\Unknown'], 'account'],
        ];
    }

    /** @param array<string, mixed> $data */
    #[DataProvider('messages')]
    public function test_every_message_has_a_group(array $data, string $group): void
    {
        $this->assertSame($group, MailControls::classify($data));
    }

    public function test_every_mailable_in_the_codebase_is_classified_on_purpose(): void
    {
        $found = [];
        foreach ((new Finder)->files()->in(app_path())->name('*Mail.php') as $file) {
            $class = 'App\\'.str_replace(['/', '.php'], ['\\', ''], $file->getRelativePathname());
            if (class_exists($class) && is_subclass_of($class, Mailable::class)) {
                $found[] = $class;
            }
        }
        sort($found);
        $named = MailControls::MAILABLES;
        sort($named);

        $this->assertSame($named, $found, 'A new mailable needs a line in MailControls::classify() and MAILABLES.');
    }

    public function test_a_group_that_is_off_stops_its_message_before_the_transport(): void
    {
        $this->set(['billing' => false]);

        try {
            Mail::to('member@x.test')->send($this->operational('billing'));
            $this->fail('A billing email left while billing was off.');
        } catch (MailWithheld $e) {
            $this->assertSame('withheld', MailFailure::from($e)['code']);
            $this->assertTrue(MailFailure::isPermanent('withheld'));
        }
        $this->assertSame(0, $this->sentCount());
        $this->assertSame(1, app(MailControls::class)->withheldLastWeek()['billing']);

        // The rest still leaves.
        Mail::to('member@x.test')->send($this->operational('client_request'));
        $this->assertSame(1, $this->sentCount());
    }

    public function test_account_emails_and_tests_leave_with_every_group_off(): void
    {
        $this->set(array_fill_keys(MailControls::GROUPS, false));

        Mail::to('member@x.test')->send($this->operational('member_welcome'));
        Mail::to('member@x.test')->send($this->operational('test_notification'));

        $this->assertSame(2, $this->sentCount());
    }

    public function test_a_sender_can_move_its_message_into_the_platform_group(): void
    {
        $this->set(['platform' => false]);

        $this->expectException(MailWithheld::class);
        app(MailGate::class)->handle(new MessageSending(new Email, [
            '__laravel_mailable' => OperationalMail::class, 'kind' => 'client_request', 'mailCategory' => 'platform',
        ]));
    }

    public function test_only_a_platform_admin_reads_and_changes_the_switches(): void
    {
        $member = User::create(['name' => 'M', 'email' => 'm@x.test', 'password' => 'secret1234']);
        $this->actingAs($member, 'sanctum')->getJson(self::URL)->assertForbidden();
        $this->actingAs($member, 'sanctum')->putJson(self::URL, [])->assertForbidden();

        $body = array_fill_keys(MailControls::GROUPS, true) + ['digests' => false, 'reason' => 'Too many emails while testing', 'expected_version' => 0];
        $body['digests'] = false;

        $this->actingAs($this->admin(), 'sanctum')->getJson(self::URL)->assertOk()->assertJsonPath('data.switches.digests', true);
        $this->actingAs($this->admin(), 'sanctum')->putJson(self::URL, $body)->assertOk()
            ->assertJsonPath('data.switches.digests', false)
            ->assertJsonPath('data.switches.version', 1)
            ->assertJsonPath('data.changes.0.reason', 'Too many emails while testing');

        $this->assertSame(1, AuditLog::query()->where('action', MailControls::AUDIT_ACTION)->count());
        $this->assertFalse(app(MailControls::class)->allows('digests'));
        $this->assertTrue(app(MailControls::class)->allows('account'));

        // A stale version is refused, and so is a change without a reason.
        $this->actingAs($this->admin(), 'sanctum')->putJson(self::URL, $body)->assertStatus(409);
        $this->actingAs($this->admin(), 'sanctum')->putJson(self::URL, ['reason' => ''] + $body)->assertUnprocessable();
    }
}
