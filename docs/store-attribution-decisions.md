# Store order attribution — decisions (STORE-TRAIL-001, 2026-12-20)

1. **Additive.** One new table (`store_touches`); no existing column, report, email, route or figure changes. The trail is computed at
   read time from the order row plus the touches, so a re-sync that rewrites an order's UTM columns can never erase the script's evidence.
2. **The order row speaks first.** The script fills only fields the order left empty. A click id from one platform on the order and
   another platform's in the visit makes the order `contested`: given to neither, counted once.
3. **Exact matching only.** A campaign, ad group or ad is matched by the platform's id or the same name inside the campaign. A fuzzy
   match would put one ad's revenue on another's.
4. **Tiers.** `confirmed` = platform, campaign and ad all matched; `partial` = platform known; `contested`; `unknown` («غير معروف»).
   Never guessed, never called «direct».
5. **Window and model.** The visitor's last visit that carried ad evidence in the 30 days before the order, not after it. Each order goes
   to one source, so nothing is counted twice. First-click or linear models are a later, project-level setting.
6. **The difference from a platform's claim** is split into reasons taken in this order and each capped at what is left of the gap:
   measured (overlap, cancelled or refunded orders), estimated (orders with no trace, by the platform's share), then `unexplained`,
   which is named and never spread over the other reasons.
7. **Privacy.** No fingerprinting in this version. A random visitor id for 30 days, the allow-listed UTM and click-id fields, the landing
   path (no query string), the referring host. No order reference and no customer field reaches a report.
8. **One component.** `StoreTrailBoard` is drawn by the analytics store tab and by the live and saved reports through the same
   `store_trail` part; a report operator can switch it off (default off, like the other store parts) and hiding revenue nulls every amount.
