{{--
  MAIL-NOTES-001 — Owner 2026-11-21: every summary that carries money closes with the same short notes, and names its sources.
  APPROVED-NOTES-001 — the wording is the Owner's permanent text, read from config/disclaimers.php through ApprovedNotes.
  Needs $ar and $sources (platform display names that reported figures in the period; may be empty).
--}}
<div data-block="mail-notes" style="font-size:11px; color:#5b6b68; line-height:1.7; margin-top:12px; border-top:1px solid #e4e0d6; padding-top:8px;">
    <div style="font-weight:800; color:#3d4742;">{{ $ar ? 'ملاحظات' : 'Notes' }}</div>
    @foreach (\App\Support\ApprovedNotes::figures($ar ? 'ar' : 'en', $sources ?? []) as $line)
    <div>— {{ $line }}</div>
    @endforeach
</div>
