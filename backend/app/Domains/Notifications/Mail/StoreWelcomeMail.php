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
 * (the marketplace's own sign-in, so the person who installed is the person who is signed in). It has its own
 * view (`mail.store-welcome`) inside the shared layout and changes none of the existing mail classes or templates.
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
            'actionUrl' => $this->activateUrl,
            'actionLabel' => $words['action'],
            'validity' => $words['validity'],
            'benefits' => $this->benefits(),
            'stepsTitle' => $words['steps_title'],
            'steps' => $this->steps(),
            'noteTitle' => $words['note_title'],
            'note' => $words['note'],
            'notYou' => $words['not_you'],
        ];

        $body['t'] = $shell['t'] + ($ar
            ? [
                'or_paste' => 'إذا لم يعمل الزر، انسخ هذا الرابط إلى المتصفح:',
                'not_you_title' => 'إذا لم تثبّت التطبيق',
            ]
            : [
                'or_paste' => 'If the button does not work, copy this link into your browser:',
                'not_you_title' => 'If you did not install the app',
            ]);

        return new Content(view: 'mail.layout', with: $body + [
            'slot' => view('mail.store-welcome', $body)->render(),
        ]);
    }

    /** @return list<array{head: string, text: string}> */
    private function benefits(): array
    {
        return $this->lang === 'ar' ? [
            ['head' => 'طلباتك تصلك تلقائيًا', 'text' => 'كل طلب يدخل متجرك في سلة يظهر هنا بمبلغه وحالته دون أن ترفع ملفًا.'],
            ['head' => 'تعرف أي إعلان جاب كل طلب', 'text' => 'نربط مبيعات متجرك بالحملة والإعلان على سناب شات وتيك توك وميتا وجوجل وX ولينكدإن وإعلانات ChatGPT.'],
            ['head' => 'عائد حقيقي على كل ريال', 'text' => 'نقارن ما صرفته بمبيعات متجرك الفعلية، لا بما تدّعيه كل منصة لنفسها.'],
            ['head' => 'تقارير جاهزة للمشاركة', 'text' => 'رابط تقرير واحد تشاركه مع فريقك أو عميلك، يتحدث بنفسه.'],
        ] : [
            ['head' => 'Orders arrive on their own', 'text' => 'Every order your Salla store receives appears here with its amount and status, no file to upload.'],
            ['head' => 'See which ad brought each order', 'text' => 'Store sales tied to the campaign and ad on Snapchat, TikTok, Meta, Google, X, LinkedIn and ChatGPT Ads.'],
            ['head' => 'A real return on every riyal', 'text' => 'We compare what you spent with your actual store sales, not with what each platform claims for itself.'],
            ['head' => 'Reports ready to share', 'text' => 'One report link for your team or your client, always up to date.'],
        ];
    }

    /** @return list<string> */
    private function steps(): array
    {
        return $this->lang === 'ar' ? [
            '١. يُنشأ حسابك ومشروع باسم متجرك.',
            '٢. تبدأ أول مزامنة لطلباتك فورًا.',
            '٣. تربط حساباتك الإعلانية متى شئت، وهذه الخطوة اختيارية.',
        ] : [
            '1. Your account and a project named for your store are created.',
            '2. The first sync of your orders starts at once.',
            '3. You connect your ad accounts whenever you like; this step is optional.',
        ];
    }

    /** @return array<string,string> */
    private function words(): array
    {
        $name = $this->storeName !== '' ? $this->storeName : ($this->lang === 'ar' ? 'متجرك' : 'Your store');

        return $this->lang === 'ar' ? [
            'subject' => 'أهلًا بك في كامبينز هب — فعّل حسابك',
            'title' => 'أهلًا بك في كامبينز هب',
            'intro' => "تم ربط {$name} بكامبينز هب. بقيت خطوة واحدة: فعّل حسابك لترى طلبات متجرك وأداء إعلاناتك في مكان واحد.",
            'action' => 'تفعيل الحساب',
            'validity' => 'الرابط صالح 7 أيام ويعمل مرة واحدة.',
            'steps_title' => 'ماذا يحدث بعد الضغط',
            'note_title' => 'للعرض والتحليل فقط',
            'note' => 'يقرأ كامبينز هب بيانات متجرك لعرضها وتحليلها. لا يعدّل منتجاتك ولا طلباتك، ولا ينشئ حملات أو يغيّر شيئًا في حساباتك الإعلانية.',
            'not_you' => 'إذا لم تثبّت التطبيق، تجاهل هذه الرسالة؛ لن يُفعَّل أي حساب بدون الضغط على الزر.',
        ] : [
            'subject' => 'Welcome to CampaignsHub — activate your account',
            'title' => 'Welcome to CampaignsHub',
            'intro' => "{$name} is now connected to CampaignsHub. One step left: activate your account to see your store's orders and your ad performance in one place.",
            'action' => 'Activate account',
            'validity' => 'The link is valid for 7 days and works once.',
            'steps_title' => 'What happens after you press it',
            'note_title' => 'Display and analytics only',
            'note' => 'CampaignsHub reads your store data to show and analyse it. It does not change your products or orders, and it does not create campaigns or change anything in your ad accounts.',
            'not_you' => 'If you did not install the app, ignore this message; no account is activated without pressing the button.',
        ];
    }
}
