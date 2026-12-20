# Store order attribution — what was verified, and what was not (STORE-TRAIL-001, 2026-12-20)

Verified from each platform's own documentation (read 2026-12-20, no store was touched):

| Fact | Salla | Zid |
|---|---|---|
| A script can be injected into the storefront | App Snippet (a hosted script) | App Scripts / custom snippets from the Partner Dashboard (the «extra addons» scope and Zid's approval) |
| Storefront events exist | `Product Added`, `Cart Updated`, `Checkout Started`, `Payment Info Entered`, `Order Completed` | `Purchase` with `order`, `transaction_id`, `value`, `currency`, `items` |
| Order webhook | `order.created` | `order.create`, `order.status.update` |
| UTM, referrer or landing page in the order payload | Not documented. `source_details` was added to the order and its webhooks, its fields are not documented in what was read; `cart_reference_id` exists on the order | Not documented |

**Not verified (these need a real storefront, and are the first thing to check after install):**

- the exact field names inside Salla's `source_details`, and the payload of its `Order Completed`;
- whether the order-complete event fires for bank transfer, cash on delivery and redirect gateways;
- whether the id a storefront announces is the store's order number or its internal id (the join tries both, exactly).

**What the script does:** `public/store-tracker.js` reports a visit that carries ad evidence (a `utm_*` or a platform click id) and, on the
thank-you page, the order id as the storefront announces it through the data layer (`purchase`, `transaction_id`), or through
`chStoreTracker.order(id)` when a store calls it. It reads no name, phone, e-mail or address, sets no fingerprint, and does nothing when
the browser says do-not-track or Global Privacy Control is on.

**Install (per store):** the store's key is `StoreTrackerKey::for($store->id)`; add
`<script src="https://campaignshub.io/store-tracker.js" data-key="KEY" defer></script>` through the platform's snippet or script
mechanism. The Salla app is under review and Zid script approval is its own step: both are the Owner's, and neither is done here.

**Reading the result:** coverage is the share of orders the script tied to an earlier visit; it is a measure, never a promise of 100%
(Safari's tracking prevention, consent and ad blockers all cut it). An order the script did not see keeps what its own row held.
There is no retroactive attribution for orders placed before the script ran.
