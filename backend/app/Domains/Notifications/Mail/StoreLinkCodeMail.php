<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Mail;

use App\Domains\Notifications\Support\MailShell;
use App\Domains\Notifications\Support\MailSubject;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * SALLA-EASY-LINK-001 — the code that lets a workspace link a Salla store the app is installed on.
 *
 * Sent to the address Salla vouches for as the person who installed the app, when someone ELSE asks to link that store to
 * a project. It names who asked, from which workspace, for which project, so the store owner can tell a request they
 * expected from one they did not — and the code is the only thing that lets the request through.
 *
 * Its own view (`mail.store-link-code`) inside the shared layout; no existing mail class or template is changed. The code
 * is text in the body, never in the subject or a link, and set left-to-right so its digits never reorder.
 */
final class StoreLinkCodeMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly string $storeName,
        public readonly string $workspaceName,
        public readonly string $projectName,
        public readonly string $requesterName,
        public readonly string $code,
        public readonly int $expiresInMinutes = 15,
        public readonly string $lang = 'ar',
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: MailSubject::of($this->words()['subject'], $this->lang === 'ar'));
    }

    public function content(): Content
    {
        $ar = $this->lang === 'ar';
        $words = $this->words();

        $shell = MailShell::build(
            lang: $this->lang,
            subject: $words['subject'],
            preheader: $words['preheader'],
            preferences: false,
            footerNote: MailShell::accountFootnote($ar),
        );

        $body = $shell + [
            'title' => $words['title'],
            'intro' => $words['intro'],
            'code' => $this->code,
            'validity' => $words['validity'],
            'facts' => $this->facts(),
            'neverShare' => $words['never_share'],
            'notYouTitle' => $words['not_you_title'],
            'notYou' => $words['not_you'],
        ];

        return new Content(view: 'mail.layout', with: $body + [
            'slot' => view('mail.store-link-code', $body)->render(),
        ]);
    }

    /** @return list<array{label: string, value: string}> who asked, from where, for what — only what is known */
    private function facts(): array
    {
        $ar = $this->lang === 'ar';
        $rows = [
            [$ar ? 'المتجر' : 'Store', $this->storeName],
            [$ar ? 'مساحة العمل' : 'Workspace', $this->workspaceName],
            [$ar ? 'المشروع' : 'Project', $this->projectName],
            [$ar ? 'صاحب الطلب' : 'Requested by', $this->requesterName],
        ];

        return array_values(array_map(
            static fn (array $r): array => ['label' => $r[0], 'value' => $r[1]],
            array_filter($rows, static fn (array $r): bool => trim($r[1]) !== ''),
        ));
    }

    /** @return array<string,string> */
    private function words(): array
    {
        $store = $this->storeName !== '' ? $this->storeName : ($this->lang === 'ar' ? 'متجرك' : 'your store');
        $who = $this->workspaceName !== '' ? $this->workspaceName : ($this->lang === 'ar' ? 'مساحة عمل في كامبينز هب' : 'a CampaignsHub workspace');
        $minutes = $this->expiresInMinutes;

        return $this->lang === 'ar' ? [
            'subject' => 'رمز ربط متجرك بكامبينز هب',
            'preheader' => "طلب لربط {$store} بمشروع في كامبينز هب",
            'title' => 'رمز ربط المتجر',
            'intro' => "طلبت {$who} ربط {$store} بمشروع لديها في كامبينز هب، لعرض طلبات المتجر وأداء الإعلانات في مكان واحد. إذا كنت تعرف هذا الطلب، شارك الرمز مع صاحبه.",
            'validity' => "صالح {$minutes} دقيقة، ويعمل مرة واحدة.",
            'never_share' => 'الرمز يسمح بقراءة بيانات متجرك لعرضها وتحليلها. شاركه فقط مع من طلبه وتثق به، ولا يعدّل كامبينز هب منتجاتك ولا طلباتك.',
            'not_you_title' => 'إذا لم تتوقع هذا الطلب',
            'not_you' => 'تجاهل هذه الرسالة؛ لن يُربط متجرك بدون هذا الرمز، وينتهي تلقائيًا.',
        ] : [
            'subject' => 'Your code to link your store to CampaignsHub',
            'preheader' => "A request to link {$store} to a CampaignsHub project",
            'title' => 'Store link code',
            'intro' => "{$who} asked to link {$store} to one of its CampaignsHub projects, to show the store's orders and ad performance in one place. If you expected this, share the code with the person who asked.",
            'validity' => "Valid for {$minutes} minutes, and works once.",
            'never_share' => 'The code lets your store data be read to show and analyse it. Share it only with someone who asked and whom you trust. CampaignsHub never changes your products or orders.',
            'not_you_title' => 'If you did not expect this',
            'not_you' => 'Ignore this message. Your store is not linked without this code, and it expires on its own.',
        ];
    }
}
