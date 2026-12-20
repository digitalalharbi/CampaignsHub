# E-commerce intelligence and the store attribution center — order of 2026-12-19, item by item

Read from the code on `main` before this branch. «Built» means drawn in analytics from real payload fields; nothing here is LIVE_VERIFIED.

## 01 — Indicators
| Indicator | State |
|---|---|
| MER | already on the board (`merOf`); absent, never zero, without ad spend |
| ROAS | **built here** — platform-confirmed store revenue ÷ ad spend; absent without spend, without confirmed revenue, or when the answer's currency is not the board's |
| AOV | already on the board |
| CLV | already stated by the server (`customers.lifetime_value`, historical); shown with «historical, not predicted». **No predictive model is built** |
| CAC | already on the board as «new customer cost» (ad spend ÷ new customers of the period) |
| CLV / CAC | **built here**, only where both exist |
| Repeat purchase rate | **built here** from `customers.repeat_rate` |
| Orders per customer | **built here** (orders ÷ new + returning customers) |
| Cancellation rate | already on the board |
| Refund rate | **built here** from `averages.refund_rate` |
| Discount rate | **built here** (the server's share, else discounts ÷ sales before discounts) |
| Profitability, contribution margin, product cost | **not built** — the store payload carries no product cost; none is assumed |

## 02 / 03 — The attribution match center
**Built here** (`StoreAttributionCenter`, analytics store tab): the three sources (platforms, GA4 website, store) as cards, the two gaps against the store as signed shares (the owner's example 180 / 145 / 156 reads +15.4% and −7.1%), each platform's three bars with its gap, a key that names each colour and filters, an orders ⇄ revenue switch (revenue only in one stated currency, never converted by guess), and the share of the store's orders that carry evidence of a source. It replaces the platforms-against-store part it contained.
**Not built** (the payload does not carry it today, so no number is drawn for it): orders attributed by more than one platform, confirmed vs probable vs unmatchable match grades, attribution-window and attribution-model comparison, the customer journey across channels, organic / direct / paid split of store orders.

## 04 / 05 — Customer and product analytics
Existing and untouched: new vs returning, repeat rate, best sellers, categories, coupons, cities, payment and status mix, the week heat map, abandoned carts, the funnel.
**Not built:** cohort retention and its heat map, RFM, days between the first and second order, products bought together, per-channel CAC, historical-vs-predicted CLV trend.

## 07 — Reports
**Not built in this slice:** the center and the new strip exist in analytics only. A live link and a saved report draw the store tab from the report's store block, which carries no three-sources answer; carrying it there, with a per-component show/hide in the report settings applied on the server, is the next PR. Until then this order's reports clause is open.

## Update — the backend batch (second order of 2026-12-19)
**Built** (`StoreCustomerIntelligence`, `GET /projects/{id}/commerce/customers`, `StoreCustomerBoard` in the analytics store tab): historical CLV (average and median, never a forecast; `predictive` is always null), cohort retention by month of first order (a month that has not happened is absent, the last partial month is flagged), RFM segments scored from the shop's own distribution (champions, loyal, new, promising, at risk, hibernating, steady), days from the first order to the second. Read from the project's own order ledger through the bound-account visibility rule; cancelled orders are not purchases; an order whose money was withheld counts toward a customer's order count and not their value; below 20 customers a figure is stated as insufficient. Every money key carries «revenue» so `WithholdMoneyForMember` nulls it for a member who may not see money. No name, email or phone is selected.
**Still not built:** products bought together, CAC by channel, the order-level match engine (confirmed / probable / unmatchable grades and orders claimed by more than one platform), customer journey and attribution-model comparison, profitability (no product cost is stored anywhere — a cost source must exist first), and carrying all of this into live and saved reports with a settings switch applied on the server.

## Update — order-level match grades
**Built** (`StoreMatchGrades`, `GET /projects/{id}/commerce/match`, `StoreMatchGradesBoard`): every confirmed order of the window is placed in exactly one grade by the evidence its own row holds — confirmed (a platform-issued click id, or a UTM campaign matched to a discovered campaign), probable (a `utm_source` word that names a platform), contested (the click id and the campaign name different platforms: given to neither, counted once, shown), other source (a newsletter UTM, a coupon or a creator's code, a referring site), unmatchable (no evidence, never guessed or called «direct»). Coverage = confirmed + probable over all orders; per-platform proven vs named counts. Orders come through `ProjectOrders`, so a shop connected twice counts each sale once. The gap between a platform's claim and these grades is shown as a difference of method; only «contested» says two platforms' evidence meets on one order.
**Not built:** cross-platform claims that the platforms report but the store cannot see (needs the platforms' order-level data, which their APIs do not offer), probabilistic or fuzzy matching of orders to GA4 events, a customer journey across channels and an attribution-model comparison (first / last / linear) — the order row stores one click id and one UTM set, so there is no touch sequence to model, and none is invented.

## Update — the store parts in live and saved reports, each with its own switch
**Built** (`StoreIntelligenceSections`; three registry sections `store_attribution`, `store_customers`, `store_match`, view «store», OFF on a client report until an operator switches them on; the settings screen lists them by itself because it reads the registry): the attribution match center (the three-sources reading), the customers board and the order match grades, in the live link's store tab and as pages of the saved report's on-screen view. Hidden means absent: the server reads a part only when its section is allowed (report, then link), a link narrower than its project reads none (they describe the whole shop), a link hiding revenue gets every money figure as null, and no customer identity, order reference or UTM text can be in them (the services select none; tested). No existing link or saved report changes: the keys do not exist for a report that never switched them on.
**Not in this batch:** the printed deck and PDF (built apart from the on-screen report, under the print layout gate: no page for these parts is added without seeing it measured), report templates, drag reordering of sections, the live preview before saving, and one panel for spend/revenue/comparison visibility.

## Reading of the 1,009 against 25 gap — razzahavenu, 2026-12-01 → 2026-12-19 (read over MCP, nothing changed)
- Platforms claimed 1,012 conversions on 18,645 USD of spend (Snapchat 335, TikTok 430, Meta 64, Google 183, ChatGPT Ads 0); the website property measured 544 purchases (148,068 SAR); the connected store holds 25 orders — all dated 1 to 3 December, none after, none with any attribution evidence (no UTM, click id, campaign or coupon), two of them in EGP, with 540 unsold products carrying test names.
- That pattern is a store connection that is not this advertiser's live store (a partner demo store), not an attribution gap: the 25 is the store source, not the truth. The reconciliation therefore shows coverage 0 and a business ROAS of 0.05 on 871 USD — numbers that read as a verdict on the campaigns and are a verdict on the connection.
- Platform claims are not summed (no shared order key) and 'at least 987 duplicated' is a floor, never a count; a UTM or a click id on an order is evidence of a source, never proof that two platforms counted it twice.
- **Owner action:** bind this project to its real store (or detach the demo store). Until then the store tab should be read as «the connected store», not as the shop.
- ROAS follows the Owner's rule: a dash only when it cannot be computed (no platform compared, amounts withheld, or no spend); with spend and a measured zero attributed revenue it reads 0.00×.

