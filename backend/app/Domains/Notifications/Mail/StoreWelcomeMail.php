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
 * SALLA-WELCOME-MAIL-001 — the message a merchant gets right after installing the app from a store marketplace.
 *
 * It names the store, says what the app gives the merchant, and carries one button that activates the account
 * (the marketplace's own sign-in, so the person who installed is the person who is signed in). It reuses the
 * account-message view and shell and changes none of the existing mail classes or templates.
 */
final class StoreWelcomeMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly string $storeName,
        public readonly string $activateUrl,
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
            preheader: $words['intro'],
            preferences: false,
            footerNote: MailShell::accountFootnote($ar),
        );

        $body = $shell + [
            'title' => $words['title'],
            'intro' => $words['intro'],
            'code' => null,
            'actionUrl' => $this->activateUrl,
            'actionLabel' => $words['action'],
            'validity' => $words['features'],
            'notYou' => $words['not_you'],
        ];

        $body['t'] = $shell['t'] + ($ar
            ? [
                'never_share' => '',
                'or_paste' => 'إذا لم يعمل الزر، انسخ هذا الرابط إلى المتصفح:',
                'not_you_title' => 'إذا لم تثبّت التطبيق',
            ]
            : [
                'never_share' => '',
                'or_paste' => 'If the button does not work, copy this link into your browser:',
                'not_you_title' => 'If you did not install the app',
            ]);

        return new Content(view: 'mail.layout', with: $body + [
            'slot' => view('mail.credential', $body)->render(),
        ]);
    }

    /** @return array<string,string> */
    private function words(): array
    {
        $name = $this->storeName !== '' ? $this->storeName : ($this->lang === 'ar' ? 'متجرك' : 'your store');

        return $this->lang === 'ar' ? [
            'subject' => 'أهلًا بك في كامبينز هب — فعّل حسابك',
            'title' => 'أهلًا بك في كامبينز هب',
            'intro' => "ثبّتّ التطبيق على متجر {$name}. فعّل حسابك بضغطة واحدة لتبدأ بقراءة طلبات متجرك وأداء إعلاناتك في مكان واحد.",
            'action' => 'تفعيل الحساب',
            'features' => 'يعرض لك كامبينز هب مبيعات متجرك وطلباته وعملاءه ومنتجاته، ويربطها بإنفاق حملاتك على المنصات الإعلانية لتعرف عائد كل ريال.',
            'not_you' => 'إذا لم تثبّت التطبيق، تجاهل هذه الرسالة؛ لن يُفعَّل أي حساب بدون الضغط على الزر.',
        ] : [
            'subject' => 'Welcome to CampaignsHub — activate your account',
            'title' => 'Welcome to CampaignsHub',
            'intro' => "You installed the app on {$name}. Activate your account in one click to see your store's orders and your ad performance in one place.",
            'action' => 'Activate account',
            'features' => 'CampaignsHub shows your store sales, orders, customers and products, and ties them to your ad spend so you can see the return on every riyal.',
            'not_you' => 'If you did not install the app, ignore this message; no account is activated without pressing the button.',
        ];
    }
}
