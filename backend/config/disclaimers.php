<?php

declare(strict_types=1);

/*
|--------------------------------------------------------------------------
| Performance notice / disclaimer & methodology — SYSTEM DEFAULTS
|--------------------------------------------------------------------------
| Approved bilingual copy for CampaignsHub. These are the immutable system
| defaults; organizations, clients and projects may override any section via
| the `disclaimers` table (priority: project → client → organization → system).
| Two levels of copy are provided (full / short) so surfaces never repeat the
| long text where a compact note belongs. See App\Domains\Disclaimers.
*/

return [
    'version' => 1,

    'locale_default' => 'ar',

    // Which sections are shown by default. Overrides may toggle these off per scope.
    'enabled' => [
        'full' => true,
        'short' => true,
        'freshness' => true,
        'methodology' => true,
        'objectives' => true,
        'operational' => true,
    ],

    'sections' => [
        // Full disclaimer — interactive reports, client-shared reports, PDF, final report preview.
        'full' => [
            'ar' => 'ملاحظة: تُدار الحملات وفق منهجية قائمة على الأداء، ولكل قناة تسويقية آلية قياس ونموذج إسناد وفترة احتساب وتحديث خاصة بها. وقد يتفاعل العميل مع عدة قنوات قبل اتخاذ قرار الشراء، لذلك قد يُنسب الطلب لأكثر من قناة تسويقية، دون أن يعني ذلك أن أيًا منها هو المصدر الوحيد للبيع. وتُعد بيانات المتجر الإلكتروني والسجلات المحاسبية المرجع للإيرادات الفعلية، بينما تُستخدم بيانات المنصات الإعلانية لقياس الأداء وفهم مساهمة القنوات في رحلة العميل. كما تتأثر النتائج بطبيعة المنتج والتسعير والعروض والخصومات وجودة المحتوى وسلوك العملاء والمنافسة وتكاليف الإعلان ومرحلة تعلّم الحملات، وقد تتغير الأرقام بعد اكتمال معالجة البيانات. لذلك لا تُعد أرقام الأداء ضمانًا لتحقيق نتائج أو عوائد مستقبلية.',
            'en' => 'Note: campaigns are managed with a performance-based methodology, and each marketing channel has its own measurement method, attribution model, counting window and update timing. A customer may interact with several channels before deciding to buy, so an order may be attributed to more than one marketing channel without any of them being the sole source of the sale. The online store\'s data and the accounting records are the reference for actual revenue, while advertising platform data is used to measure performance and understand each channel\'s contribution to the customer journey. Results are also affected by the nature of the product, pricing, offers and discounts, content quality, customer behaviour, competition, advertising costs and the campaigns\' learning phase, and figures may change once data processing completes. Performance indicators are therefore not a guarantee of future results or returns.',
        ],

        // Short disclaimer — dashboard, analytics, charts, live report links, platform pages.
        'short' => [
            'ar' => 'ملاحظة: تُدار الحملات وفق منهجية قائمة على الأداء، وقد تختلف النتائج بحسب الفترة والمنصة ومصدر البيانات ونموذج الإسناد ومرحلة تعلّم الحملة.',
            'en' => 'Note: Campaigns are managed using a performance-based approach. Results may vary by period, platform, data source, attribution model, and campaign learning phase.',
        ],

        // Freshness / attribution note — next to last-sync or inside a data-info tooltip.
        'freshness' => [
            'ar' => 'قد تتغير بعض النتائج بعد اكتمال معالجة المنصة للبيانات أو بسبب التحويلات المتأخرة واختلاف نوافذ الإسناد بين المنصات.',
            'en' => 'Some results may change after the platform finishes processing data, or due to late conversions and differing attribution windows across platforms.',
        ],

        // Performance-based methodology description.
        'methodology' => [
            'ar' => 'تعتمد إدارة الحملات على المتابعة المستمرة للبيانات، واختبار المحتوى والجمهور والمنصات، وتحسين توزيع الميزانية وفق مؤشرات الأداء وأهداف كل حملة. وقد تتغير قرارات التوسع أو التخفيض أو الإيقاف بحسب جودة البيانات ومرحلة التعلّم والنتائج الفعلية.',
            'en' => 'Campaign management relies on continuous data monitoring; testing content, audiences and platforms; and optimizing budget allocation according to performance indicators and each campaign\'s objectives. Decisions to scale, reduce or pause may change based on data quality, learning phase, and actual results.',
        ],

        // Operational note — the closing line of every operational email (digests and alerts); short on purpose, so it sits in the footer.
        'operational' => [
            'ar' => 'مؤشرات استرشادية وغير مرجعية، تُستخدم لإدارة العمليات التشغيلية اليومية للقياس والتحسين.',
            'en' => 'Indicative, non-reference indicators, used to run day-to-day operations for measurement and improvement.',
        ],

        /*
         * APPROVED-NOTES-001 — Owner 2026-12-01: the PERMANENT wording of the notes under every figure that carries money.
         * Verbatim; changed only by the Owner. `{sources}` is the platforms the message, file or report actually carries.
         * Read through App\Support\ApprovedNotes — never typed again anywhere else.
         */
        // The three lines that close every summary, mail, notice and export carrying money.
        'figures_notes' => [
            'ar' => [
                'الأرقام من بيانات المنصات الإعلانية وقت إعداد {what}، للمتابعة التشغيلية فقط{sources}.',
                'فواتير المنصات الرسمية هي المرجع النهائي للتدقيق المالي.',
                'قد تظهر فروقات بسيطة بسبب أسعار الصرف.',
            ],
            'en' => [
                'Figures are the ad platforms’ data at the time {what} was prepared, for operational follow-up only{sources}.',
                'The platforms’ official invoices are the final reference for financial audit.',
                'Small differences may appear because of exchange rates.',
            ],
        ],
        // The money unit of an operational message.
        'money_unit' => [
            'ar' => 'المبالغ بعملة العرض الموحدة؛ الرقم اللي ما وصل ما يظهر في الرسالة، وما يُحسب صفرًا.',
            'en' => 'Amounts are in the unified display currency; a figure that did not arrive is left out of this message and never counted as zero.',
        ],
        // The «not an accounting document» note of the budgets and their files is lang/{ar,en}/funding.php `disclaimer`
        // (FundingDisclaimer::text) — one text, kept there because the web app is served it from the same key.

        // Objective-specific addenda (shown on matching objective reports only).
        'objectives' => [
            'sales' => [
                'ar' => 'قد تختلف المبيعات والإيرادات بين المنصة والمتجر أو الموقع ومصدر التحويل، وكذلك بين ما تسجله المنصات وما يسجله المؤثرون وبقية القنوات، نتيجة اختلاف نوافذ الإسناد ومعالجة الطلبات والإلغاءات والاستردادات.',
                'en' => 'Sales and revenue may differ between the platform, the store or website and the conversion source, and also between what the platforms record and what influencers and the other channels record, due to differing attribution windows, order processing, cancellations and refunds.',
            ],
            'awareness' => [
                'ar' => 'أرقام الوصول تخص كل منصة على حدة، ولا يمثل مجموع الوصول بين المنصات وصولًا فريدًا للأفراد.',
                'en' => 'Reach figures are per platform; the sum of reach across platforms does not represent unique individuals.',
            ],
            'leads' => [
                'ar' => 'عدد العملاء المحتملين لا يعكس بالضرورة عدد العملاء المؤهلين أو المبيعات النهائية ما لم يتم ربط بيانات CRM والتحقق من الجودة.',
                'en' => 'The number of leads does not necessarily reflect qualified leads or final sales unless CRM data is connected and quality is verified.',
            ],
            'traffic' => [
                'ar' => 'النقرات لا تساوي بالضرورة جلسات الموقع، وقد تختلف البيانات نتيجة سرعة الصفحة وإعدادات القياس والموافقة على ملفات الارتباط.',
                'en' => 'Clicks do not necessarily equal website sessions, and data may differ due to page speed, measurement setup, and cookie consent.',
            ],
            'app_installs' => [
                'ar' => 'قد تختلف عمليات التثبيت والأحداث داخل التطبيق بحسب مزود القياس ونموذج الإسناد وسياسات الخصوصية الخاصة بأنظمة التشغيل.',
                'en' => 'Installs and in-app events may differ depending on the measurement provider, attribution model, and operating-system privacy policies.',
            ],
        ],
    ],
];
