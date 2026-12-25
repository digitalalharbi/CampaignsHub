<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Mail;

use App\Domains\Notifications\Mail\Concerns\OffersUnsubscribe;
use App\Domains\Notifications\Support\MailDesign;
use App\Domains\Notifications\Support\MailShell;
use App\Domains\Notifications\Support\MailSubject;
use App\Support\ApprovedNotes;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * REPORT-MAIL-SUMMARY-001 — Owner 2026-12-25 08:02: «ارسال بالبريد … القالب وفق العادة كملخصات لكن يكون الفرق وفق الهدف وفق الفترة
 * المناسبة … نقر لفتح تقرير رابط … ليس بالضرورة يكون عضو بالنظام».
 *
 * A report sent by email reads like the project summaries the Owner already receives: the same tiles, the same block per objective with
 * its platforms and funnel, the same content cards and the same notes — drawn by the approved digest partials, unchanged. What differs
 * is the report's own: its title, its period, its objective, and one button that opens the report's link, which is the creative view
 * a client keeps. There is no route back into the product in it (no budget, no decisions, no connections), because the reader may
 * be someone outside the workspace who has no account and is not meant to have one.
 *
 * `$lang`, not `$locale`: `Mailable` already declares a non-readonly `$locale`.
 */
final class ReportSummaryMail extends Mailable
{
    use OffersUnsubscribe, Queueable, SerializesModels;

    /**
     * @param  array<string, mixed>  $model  `OperationalDigestModel::project()` for the report's project, period and objective, in its outside-reader form
     */
    public function __construct(
        public readonly array $model,
        public readonly string $reportTitle,
        public readonly string $periodLabel,
        public readonly ?string $reportUrl,
        public readonly string $lang = 'ar',
        public readonly string $recipientName = '',
        /** A reader outside the workspace: the standalone shell, no preferences link back into the product. */
        public readonly bool $external = true,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: MailSubject::of($this->reportTitle, $this->lang === 'ar'));
    }

    public function content(): Content
    {
        $ar = $this->lang === 'ar';
        $m = $this->model;
        $lead = $m['kpis'][0] ?? null;
        $preheader = trim(implode(' · ', array_filter([
            $this->periodLabel,
            is_array($lead) && ! ($lead['missing'] ?? false) ? trim(($lead['label'] ?? '').' '.($lead['value'] ?? '').' '.($lead['change'] ?? '')) : '',
        ])));
        $t = $this->copy($ar);
        $shell = MailShell::build(lang: $this->lang, subject: $this->envelope()->subject, preheader: $preheader, preferences: ! $this->external, footerNote: $t['unit_note']);
        $shell['t'] = array_merge($shell['t'], $t);

        return new Content(view: 'mail.layout', with: $shell + [
            'unsubscribeUrl' => $this->unsubscribeUrl,
            'standalone' => $this->external,
            'slot' => view('mail.report-summary', [
                'm' => $m,
                'title' => $this->reportTitle,
                'periodLabel' => $this->periodLabel,
                'url' => $this->reportUrl,
                'greeting' => $ar ? ($this->recipientName !== '' ? "مرحبًا، {$this->recipientName}" : 'مرحبًا') : ($this->recipientName !== '' ? "Hello, {$this->recipientName}" : 'Hello'),
                'dir' => $ar ? 'rtl' : 'ltr',
                'startSide' => $ar ? 'right' : 'left',
                'endSide' => $ar ? 'left' : 'right',
                'font' => MailDesign::font($ar),
                't' => $t,
            ])->render(),
        ]);
    }

    /** @return array<string, string> */
    private function copy(bool $ar): array
    {
        return $ar ? [
            'kind_note' => 'مقارنة بالفترة السابقة بنفس الطول',
            'open_report' => 'افتح التقرير',
            'no_platforms' => 'لا توجد منصات بأرقام في هذه الفترة.',
            'why' => 'وصلتك لأن فريق الحساب أرسل لك هذا التقرير.',
            'unit_note' => ApprovedNotes::moneyUnit('ar'),
        ] : [
            'kind_note' => 'Compared with the previous period of the same length',
            'open_report' => 'Open the report',
            'no_platforms' => 'No platform sent figures for this period.',
            'why' => 'Sent because the account team sent you this report.',
            'unit_note' => ApprovedNotes::moneyUnit('en'),
        ];
    }
}
