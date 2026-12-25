<?php

declare(strict_types=1);

/*
 * The API envelope, in Arabic (I18N-001).
 *
 * Every JSON error in the application passes through the renderer in `bootstrap/app.php`, so these
 * seven strings are what a customer reads whenever anything at all goes wrong — a stale tab, an
 * expired session, a rate limit, a page they cannot reach. They were English in an Arabic product,
 * which is exactly the moment a person is least able to shrug it off.
 */

return [
    'ok' => 'تمت العملية.',
    'failed' => 'تعذّر تنفيذ الطلب.',

    'validation' => 'البيانات المُدخلة غير صحيحة.',
    'unauthenticated' => 'انتهت جلستك. سجّل دخولك من جديد.',
    'unauthorized' => 'ليس لديك صلاحية لتنفيذ هذا الإجراء.',
    // 419: the CSRF token is stale, which almost always means the tab was left open. Said as the
    // thing the person can act on rather than as the token that expired.
    'csrf' => 'انتهت صلاحية الصفحة. حدّثها وحاول مرة ثانية.',
    'not_found' => 'العنصر المطلوب غير موجود.',
    // بوابة موجودة لكنها غير معروضة في هذا الإصدار (INFL-OFF-001). تُقال كخدمة غير متاحة حاليًا، لا
    // كنقص صلاحية ولا كصفحة غير موجودة — فالفرق بين الثلاثة هو ما يعرف به العميل ما عليه فعله.
    'workspace_changed' => 'تغيّرت مساحة العمل من تبويب آخر، ولم يُنفَّذ شيء هنا. اختر مساحة العمل التي تريد المتابعة فيها.',
    'schedule_duplicate' => 'هذا التقرير مجدول من قبل بنفس الإعدادات. عدّل الجدولة الموجودة بدل إنشاء نسخة ثانية.',
    'portal_unavailable' => 'هذه الخدمة غير متاحة حاليًا. سنعلن عن إتاحتها لاحقًا.',
    // REPORT-SEND-HONEST-001: لا يوجد مسار بريد لهذا الإجراء، فلا يُقال إن التقرير أُرسل.
    'report_send_unavailable' => 'لم يُرسل التقرير: الإرسال بالبريد غير متاح حاليًا، ولم يصل شيء إلى أي مستلم. استخدم رابطًا آمنًا أو صدّر الملف بدلًا من ذلك.',
    'report_mail_link_unavailable' => 'لم يُرسل التقرير: الرابط المختار موقوف أو لا يمكن قراءة عنوانه. اختر رابطًا فعّالًا أو أنشئ رابطًا جديدًا.',
    'report_mail_schedule_needs_live' => 'لا يمكن جدولة الإرسال إلا برابط حي: الرسالة تصل كل فترة، فلازم زرها يفتح رابطًا يتحدث معها.',
    'report_mail_schedule_limit' => 'لا يمكن إضافة جدولة جديدة: وصلت المساحة إلى حد الجدولات النشطة. أوقف جدولة لا تحتاجها ثم أعد المحاولة.',
    'report_is_draft' => 'هذا التقرير مسودة لم تُنشر بعد. انشره من محرر التقرير أولًا.',
    'report_not_a_draft' => 'هذا التقرير منشور وليس مسودة؛ عدّله من إجراءات التقرير نفسه.',
    'report_regenerate_needs_confirmation' => 'سيحل هذا محل النسخة المحفوظة من التقرير. أكّد لحفظ النسخة الحالية في سجل التقرير وبناء نسخة جديدة.',
    'report_restore_needs_confirmation' => 'سيعيد هذا النسخة الأقدم مكان الحالية. أكّد لحفظ النسخة الحالية في سجل التقرير.',
    'report_is_rebuilding' => 'هذا التقرير قيد إعادة الإنشاء الآن. انتظر اكتمالها ثم استعد النسخة.',
    'too_many_requests' => 'طلبات كثيرة. حاول بعد قليل.',
    'server_error' => 'حدث خطأ غير متوقع. حاول مرة ثانية.',

    // Password reset, answered identically for a known and an unknown address so the endpoint does
    // not become a way to discover who has an account.
    'password_reset_sent' => 'إذا كان هناك حساب مرتبط بهذا البريد، فسيصلك رابط إعادة التعيين.',
    'password_reset_done' => 'تم تحديث كلمة المرور. يمكنك تسجيل الدخول الآن.',

    'contact_received' => 'شكرًا لك — وصلتنا رسالتك وسنرد عبر البريد الإلكتروني.',
    'support_ticket_created' => 'أُنشئت تذكرتك. احتفظ بالرقم المرجعي لمتابعتها.',
    'data_request_received' => 'سُجّل طلبك وسيُراجَع.',
    'data_request_verification_failed' => 'تعذّر التحقق من الرمز. تأكد من الرقم المرجعي والبريد والرمز، أو اطلب رمزًا جديدًا.',
    'data_request_verified' => 'تم التحقق من طلبك وأصبح قيد المراجعة.',
    'data_request_not_found' => 'لا يوجد طلب بهذا الرقم المرجعي والبريد.',
    'data_deletion_callback_unconfigured' => 'لم تُضبط بيانات اعتماد هذه المنصة بعد، فلا يمكن التحقق من التوقيع.',
    'policies_not_accepted' => 'يجب الموافقة على: :documents',
];
