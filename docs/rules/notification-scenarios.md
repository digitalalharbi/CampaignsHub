# Notification scenarios — who hears what, and when (Owner, 2026-12-02)

**Binding with `OWNER_NOTIFICATIONS_RULES_2026-11-12.md` and `approved-notes.md`.** One line per message; each names its
recipients, its trigger and when it stops. Every mail is sent from `no-reply@campaignshub.io` and a member's mail answers to
the workspace administrator, never to info@ (MAIL-REPLY-WORKSPACE-001, `WorkspaceReplyTo`).

**Who is on a mail (MAIL-CC-PRIVATE-001, Owner 2026-12-02).** To: the one person whose task it is. Cc: the workspace manager
(its founding owner, the same address as the reply) — one address, never a list, never another manager, never another
workspace. The Cc is shown, not delivered: the manager receives his OWN copy of the same notice, and the employee's copy is
delivered to the employee alone (`EnvelopeMailer`). Every other manager (another owner, the head of projects) receives his own
copy naming nobody else. A Cc is shown only when the manager's own copy went out. Lines are never cut with «…»; the budget note
is always kept (MAIL-LINES-WHOLE-001).

**Recording a budget is not news to the one who records it (FIN-ADD-QUIET-001).** The amount just recorded opens a cycle; its
starting position never triggers «قرّبت تخلص», a percentage step or a reminder. Those speak when the spend moves the budget after
it was recorded: under the floor or a week of runway for a budget that opened above them; half of the amount gone for one that
opened under them; zero, or under one day of spend for one that opened with more.

## The two rules over everything

1. **Quiet for seven days = silent** (NOTIFY-STOPPED-001, QUIET-7D-BUDGET-001). A project that spent nothing in the last
   seven days (Riyadh) gets no budget notice, no alert and no daily or weekly summary. Only the monthly summaries (finance and
   performance) still cover it when it spent during that month, and a credit budget's «جاهز للفوترة».
2. **Order** (ORDER-DESC-001). Running above stopped; the most spent first; the most severe first.

## Scheduled summaries (defaults by role, `EnrolMemberNotifications::ROLE_DIGESTS`)

| Message | When | Administrator | Head of projects | Project manager | Finance |
|---|---|---|---|---|---|
| ملخص المشروع : أمس | every day 08:00 | ✓ | ✓ | his projects | — |
| ملخص المشاريع : أمس | every day 08:00 | ✓ | ✓ | his projects | spend summary |
| ملخص المشروع : الأسبوع الماضي | Sunday 08:00 | ✓ | ✓ | his projects | — |
| ملخص المشاريع : الأسبوع الماضي | Sunday 08:00 | ✓ | ✓ | his projects | spend summary |
| ملخص المشروع : الشهر الماضي | the 1st, 08:00 | ✓ | ✓ | his projects | — |
| ملخص المشاريع : الشهر الماضي | the 1st, 08:00 | ✓ | ✓ | his projects | spend summary |
| Operational alerts | as they happen | ✓ | ✓ | — | — |

Defaults apply to a new member. Existing members keep their saved choices until the role defaults are re-applied
(`notifications:enrol-members --role-defaults`, dry run first, then `--apply` with the Owner's approval).

## Budget notices (`FundingNotifier`, every `funding:refresh` at :20 and :50)

| Message | Trigger | To | Stops |
|---|---|---|---|
| أُضيفت ميزانية | an amount is recorded | project manager, project team | once |
| وصل الإنفاق 50/75/90% | a step reached, budget not used up | manager, PMs, administrator, finance | once per cycle |
| قرّبت تخلص | the spend took it under the floor or under 7 days at the pace (FIN-ADD-QUIET-001); not while the reminder speaks | same | once per cycle |
| انتهت الميزانية | used up, spend stopped | same | once per cycle |
| تجاوزت الميزانية — الحملات شغّالة | past the tolerance, spend yesterday or today | manager, PMs, administrator (finance hears the chase instead while it runs) | daily from 09:00 and on each step of growth, until a renewal or two quiet days |
| **مهم: أضف ميزانية للعميل …** (FINANCE-CHASE-001, FINANCE-CHASE-DAY-001) | **money went out today** and the recorded budget is used up, or its remaining no longer covers one day of spend (the larger of the 7-day and 3-day daily averages and today's spend), or there is none at all | **finance** (Cc shown: the workspace manager); each manager on his own copy; with no finance member, the managers | every 2 hours, 08:00–22:00 Riyadh, only when more went out since the last one; **at most 3 on the first day and 1 on the next day the spend goes on, then none** (NO-BUDGET-REMINDER-CAP-001); ends when an amount is recorded, the spend stops or the cap is reached; an amount recorded or a whole quiet week starts a new count |
| ~~صرف بدون ميزانية~~ | **retired 2026-12-04** (NO-BUDGET-REMINDER-CAP-001): it read the last 7 days, so a project stopped for days was still mailed, and it went out every hour; the reminder above is the one message about spend with no budget. The scan's «مشروع يصرف بلا ميزانية» opens its «set budget» task without a mail | — | — |
| جاهز للفوترة | a credit budget's month closed | finance | once per month |
| _(none)_ for a budget «على الأداء» | BUDGET-PERFORMANCE-OPEN-001: an open budget run on results, recorded with no amount; its spend is counted on the board and in the summaries | — | never: no reminder, step, «قرّبت تخلص» or «جاهز للفوترة» |

The chase is mandatory (`urgent`): no switch, rhythm, importance or quiet hour holds it. Its button opens the budget's «add»
step (`/budgets?project=…&add=1`; `/budgets?add=1` when there is no budget). Each reminder states the spend today so far, the
budget and its remaining, the reminder's number, how much more went out since the first one, that the campaigns were launched
on the project managers' email approval, and that recording the approved budget is finance's task and the only reference for
the remaining. Under it, the one budget note (`FundingDisclaimer`).

## Running or stopped (RUNNING-BEATS-BUDGET-001)

Money going out today or yesterday is **running**, whatever the recorded budget says. «انتهت الميزانية» is the reason only
for a unit that stopped spending. A running unit past its budget reads «خلصت الميزانية والصرف مستمر» beside «شغّالة».
