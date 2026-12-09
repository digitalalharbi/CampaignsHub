<?php

declare(strict_types=1);

namespace App\Domains\Reports\Support;

use App\Domains\Reports\Models\Report;
use App\Support\PeriodLabel;
use Illuminate\Support\Str;

/**
 * REPORT-TITLE-METADATA-001 — one name for a report, wherever it is written down.
 *
 * ## What a client actually receives
 *
 * `report.pdf`. Every time, from every project, for every period. A client who keeps four of them
 * has four files called `report.pdf` in one folder, and the only way to tell them apart is to open
 * each one. The same document arrives by email under a subject that does not say which report it is,
 * and sits in a browser tab titled with the product's name.
 *
 * The naming model is the one the requirement asks for — `نوع التقرير — العميل/المشروع — الفترة` —
 * and it is built ONCE here so the file, the subject and the title cannot drift into three different
 * answers about the same document.
 *
 * ## Why the filename is transliterated and the title is not
 *
 * A `Content-Disposition` filename crosses more broken software than any other string this product
 * emits: a client's mail server, their browser, their operating system, and whatever they forward it
 * with. Arabic survives most of that and not all of it, and the failure is silent — the file arrives
 * as `______.pdf` or refuses to save at all. So the FILE gets a conservative ASCII name and the
 * TITLE, which nothing has to encode, keeps the client's own language.
 */
final class ReportIdentity
{
    /**
     * The document's name, in the reader's language.
     *
     * `نوع التقرير — العميل/المشروع — الفترة`, with any part that is not known simply absent rather
     * than filled with a placeholder: «تقرير — — أغسطس» tells a reader that something is broken.
     */
    /**
     * REPORT-TITLE-EXACT-001 — the title is the one the Owner entered, and nothing else.
     *
     * It used to be «<name> — كامبينز هب» (REPORT BRANDING), and the card prefixed the client's
     * name, and the file took a generated kind-and-period. Four visible titles for one report, none
     * of which the Owner typed. Report setup is the single source of truth: this is exactly the
     * entered name, in the tab, the PDF's own title, the pasted-link card and the file. The product's
     * name is carried by the card's footer and the page chrome, not appended to the title.
     * Only a report with NO name falls back to a neutral label, because a blank tab is worse.
     * The SPA mirrors this in `reportPageTitle()`, held to it by `ReportPageTitleParityTest`.
     */
    public static function pageTitle(Report $report): string
    {
        $name = trim((string) ($report->name ?? ''));

        if ($name !== '') {
            return $name;
        }

        return $report->reportLocale() === 'en' ? 'Performance report' : 'تقرير الأداء';
    }

    /** The product's name in a language — `brand.name_ar` for Arabic, `brand.name` otherwise. */
    public static function productName(string $locale): string
    {
        return (string) ($locale === 'ar' ? config('brand.name_ar', 'كامبينز هب') : config('brand.name', 'CampaignsHub'));
    }

    public static function title(Report $report, string $locale = 'ar'): string
    {
        $name = trim((string) ($report->name ?? ''));

        return $name !== '' ? $name : ($locale === 'en' ? 'Performance report' : 'تقرير الأداء');
    }

    /*
     * There was a `documentTitle()` here, and deleting it is the point.
     *
     * It appended « · CampaignsHub» to the title — the Latin name, whatever language the rest of the
     * string was in — and it had exactly one caller in the world: its own unit test. The browser tab
     * for a report is set by the SPA: the client's shared report names itself «report · client», and
     * every authenticated section titles itself from the rail. A third answer computed on the server
     * and rendered by nobody can only drift, and this one already had — the owner's rule is that once
     * the locale is known the visible title follows it, and this named the product in Latin on an
     * Arabic document.
     *
     * The rest of this class stays because every one of its answers is USED: `title()` by the subject
     * and the filename, `subject()` by `ScheduledReportDispatcher`, `filename()` by
     * `ReportDownloadController` — and each of those is now asserted where it lands rather than only
     * where it is computed.
     */

    /**
     * The email subject.
     *
     * Identical to the title rather than a second phrasing: a subject line and the document it
     * carries disagreeing is how a client ends up asking which of the two is the real report.
     */
    public static function subject(Report $report, string $locale = 'ar'): string
    {
        return self::title($report, $locale);
    }

    /**
     * The file a client keeps, with its extension.
     *
     * ASCII, lower case, hyphenated. Built from the ENGLISH title, because `Str::slug` strips
     * non-ASCII entirely — slugging «تقرير تفصيلي — آساس الثبات» produces an empty string, and a
     * file called `.pdf` is one the operating system hides. The English kind always contributes
     * text, so the name can never come out empty however the report is configured, and the id is
     * appended so two reports of one kind over one period are still two different files.
     */
    public static function filename(Report $report, string $format): string
    {
        // The entered title, ASCII-folded where it can be. An Arabic-only title has no ASCII slug,
        // so the file says `report` and the id keeps it unique — never an empty `.pdf`.
        $slug = Str::slug(trim((string) ($report->name ?? ''))) ?: 'report';
        $short = substr((string) $report->getKey(), 0, 8);

        return Str::limit($slug, 70, '').'-'.$short.'.'.strtolower($format);
    }

    /**
     * EXPORT-FILE-NAME-001 for reports — Owner 2026-12-09: a report's file is read like a budget statement's, «اسم التقرير - الفترة»
     * («تقرير ديسمبر - 1 ديسمبر - 31 ديسمبر 2026.xlsx»), not a slug and an id. Letters of any language, digits, spaces and `. _ -`
     * only (a character the desktop app would rewrite is dropped, not kept), the period written by `PeriodLabel` and nothing else.
     *
     * The ASCII `filename()` above stays as the header's fallback for clients that cannot read the UTF-8 name, and it is still what
     * keeps two reports of one title apart on a disk; this is only the name the person sees.
     */
    public static function downloadName(Report $report, string $format): string
    {
        $locale = $report->reportLocale();
        $name = self::fileSafe(self::title($report, $locale));
        $from = $report->period_start?->toDateString();
        $to = $report->period_end?->toDateString();
        $period = $from !== null && $to !== null ? self::fileSafe(PeriodLabel::range($from, $to, $locale)) : '';
        $base = $period === '' ? $name : $name.' - '.$period;

        return mb_substr($base, 0, 120).'.'.strtolower($format);
    }

    /** The `Content-Disposition` for a report file: the readable name for browsers, the ASCII one for everything else. */
    public static function disposition(Report $report, string $format): string
    {
        return 'attachment; filename="'.self::filename($report, $format).'"; filename*=UTF-8\'\''.rawurlencode(self::downloadName($report, $format));
    }

    /** Letters of any language, digits, spaces, `.`, `_` and `-`; the en dash of a period range becomes a hyphen. */
    private static function fileSafe(string $text): string
    {
        $text = str_replace(['–', '—'], '-', $text);
        $text = (string) preg_replace('/[^\p{L}\p{N} ._-]+/u', ' ', $text);

        return trim((string) preg_replace('/\s+/u', ' ', $text), ' .-');
    }
}
