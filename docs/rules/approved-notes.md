# Approved notes — permanent wording (Owner, 2026-12-01)

**Binding.** These are the Owner's permanent sentences. They are written once, in the places named here, and every surface
reads them from there. Changing a word needs the Owner. `ApprovedNotesTest` fails the build if the text drifts.

## 1. Under every figure that carries money (mails, notices, summaries, exports)

ملاحظات
— الأرقام من بيانات المنصات الإعلانية وقت إعداد هذه الرسالة، للمتابعة التشغيلية فقط (المصادر: سناب شات، ميتا، تيك توك).
— فواتير المنصات الرسمية هي المرجع النهائي للتدقيق المالي.
— قد تظهر فروقات بسيطة بسبب أسعار الصرف.

- The sources are **the platforms the message, file or report actually carries**, never a fixed list.
- «هذه الرسالة» becomes «هذا الملف» in an export.
- Source: `backend/config/disclaimers.php` → `sections.figures_notes`, read by `App\Support\ApprovedNotes::figures()`.
  Used by `resources/views/mail/digest/_notes.blade.php` and `FundingExport::notes()`.

## 2. Operational messages (digests and alerts footer)

مؤشرات استرشادية وغير مرجعية، تُستخدم لإدارة العمليات التشغيلية اليومية للقياس والتحسين.

المبالغ بعملة العرض الموحدة؛ الرقم اللي ما وصل ما يظهر في الرسالة، وما يُحسب صفرًا.

- Source: `config/disclaimers.php` → `sections.operational` and `sections.money_unit` (`ApprovedNotes::operational()`, `ApprovedNotes::moneyUnit()`).

## 3. Budgets and financial records (budgets page, statement, PDF, exports, budget mails)

الأرقام هنا مأخوذة من المنصات الإعلانية للمتابعة التشغيلية فقط، وليست مستندًا محاسبيًا. المرجع النهائي فواتير المنصات والمحاسبة المالية.

- Source: `lang/ar/funding.php` → `disclaimer` (`FundingDisclaimer::text()`, `ApprovedNotes::notAccounting()`).

## 4. Under every report (page, live link, PDF, deck)

Short (dashboards, analytics, live links, every report footer):

ملاحظة: تُدار الحملات وفق منهجية قائمة على الأداء، وقد تختلف النتائج بحسب الفترة والمنصة ومصدر البيانات ونموذج الإسناد ومرحلة تعلّم الحملة.

Full (behind «معرفة المزيد» on reports, and on client-shared reports and PDFs):

ملاحظة: تُدار الحملات وفق منهجية قائمة على الأداء، ولكل قناة تسويقية آلية قياس ونموذج إسناد وفترة احتساب وتحديث خاصة بها. وقد يتفاعل العميل مع عدة قنوات قبل اتخاذ قرار الشراء، لذلك قد يُنسب الطلب لأكثر من قناة تسويقية، دون أن يعني ذلك أن أيًا منها هو المصدر الوحيد للبيع. وتُعد بيانات المتجر الإلكتروني والسجلات المحاسبية المرجع للإيرادات الفعلية، بينما تُستخدم بيانات المنصات الإعلانية لقياس الأداء وفهم مساهمة القنوات في رحلة العميل. كما تتأثر النتائج بطبيعة المنتج والتسعير والعروض والخصومات وجودة المحتوى وسلوك العملاء والمنافسة وتكاليف الإعلان ومرحلة تعلّم الحملات، وقد تتغير الأرقام بعد اكتمال معالجة البيانات. لذلك لا تُعد أرقام الأداء ضمانًا لتحقيق نتائج أو عوائد مستقبلية.

- Source: `config/disclaimers.php` → `sections.short` / `sections.full`; frontend `features/reports/reportFooter.tsx` → `REPORT_NOTE` / `REPORT_NOTE_MORE` (held equal by the test).

## Visibility — Owner 2026-12-19 (permanent)

Every note above is drawn as readable secondary text where it applies, on analytics, the dashboards, live and saved reports and print — never behind an icon or a tooltip, never truncated, and never switchable from a report setting or template. The short report note's stored `enabled.short` flag is ignored. Guards: `disclaimerGuard.test.ts`, `ReportDisclaimerNotHideableTest`.

## Never

- No heading or sentence that says «إخلاء مسؤولية» or any legal liability wording.
- No other product name is mentioned.
- A note is never retyped in a surface: it is read from the source above.
