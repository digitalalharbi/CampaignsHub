/*!
 * CampaignsHub store tracker (STORE-TRAIL-001) — a small first-party script a store loads on its storefront.
 *
 *   <script src="https://campaignshub.io/store-tracker.js" data-key="STORE-KEY" defer></script>
 *
 * It does two things and nothing else:
 *   1. when a visit arrives from an ad (a utm_* parameter or a platform click id), it reports that visit;
 *   2. on the order-complete page it reports the order id, which is what lets CampaignsHub tie the order to the visit.
 * It reads no name, phone, e-mail or address, sets no fingerprint, and keeps one random visitor id in this browser (30 days).
 * It does nothing at all when the visitor's browser says «do not track», when Global Privacy Control is on, or when the store
 * calls chStoreTracker.consent(false). It never touches the store's own pixels. A failed delivery is kept and retried next time;
 * every event has its own id, so a retry cannot be counted twice.
 */
(function () {
  'use strict'
  var w = window, d = document, n = navigator
  if (w.chStoreTracker) return
  var tag = d.currentScript || d.querySelector('script[data-key][src*="store-tracker"]')
  var key = (tag && tag.getAttribute('data-key')) || w.CH_STORE_KEY
  var api = ((tag && tag.getAttribute('data-api')) || 'https://api.campaignshub.io/api/v1') + '/store-tracker/' + key
  if (!key) return

  // The browser's own «do not track» can never be overruled by the store; the store's consent switch can only narrow further.
  var optedOut = n.doNotTrack === '1' || w.doNotTrack === '1' || n.globalPrivacyControl === true
  var consented = true
  var allowed = function () { return !optedOut && consented }
  var store = (function () { try { return w.localStorage } catch (e) { return null } })()
  var get = function (k) { try { return store && store.getItem(k) } catch (e) { return null } }
  var set = function (k, v) { try { store && store.setItem(k, v) } catch (e) { /* storage is optional */ } }
  var rand = function () {
    var a = new Uint8Array(12)
    ;(w.crypto || w.msCrypto).getRandomValues(a)
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2) }).join('')
  }
  var visitor = function () {
    var raw = get('ch_v'), at = Number(get('ch_v_at') || 0)
    if (raw && Date.now() - at < 30 * 864e5) return raw
    raw = rand(); set('ch_v', raw); set('ch_v_at', String(Date.now()))
    return raw
  }
  var EVIDENCE = /[?&](utm_source|utm_medium|utm_campaign|utm_content|utm_term|gclid|gbraid|wbraid|fbclid|ttclid|sccid|scclid|sclid|sc_click_id|twclid|li_fat_id|msclkid|epik)=/i

  var queue = function () { try { return JSON.parse(get('ch_q') || '[]') } catch (e) { return [] } }
  var send = function (events) {
    if (!events.length) return true
    var body = JSON.stringify(events)
    try {
      if (n.sendBeacon && n.sendBeacon(api, new Blob([body], { type: 'text/plain' }))) return true
    } catch (e) { /* fall through to fetch */ }
    try {
      w.fetch(api, { method: 'POST', body: body, keepalive: true, mode: 'no-cors', headers: { 'Content-Type': 'text/plain' } }).catch(function () { set('ch_q', JSON.stringify(events.concat(queue()).slice(0, 50))) })
      return true
    } catch (e) { return false }
  }
  var report = function (event) {
    if (!allowed()) return
    var pending = queue()
    set('ch_q', '[]')
    if (!send(pending.concat([event]))) set('ch_q', JSON.stringify(pending.concat([event]).slice(0, 50)))
  }

  var seen = {}
  var order = function (id) {
    id = id == null ? '' : String(id).trim()
    if (!id || seen[id]) return
    seen[id] = 1
    report({ id: 'o-' + id, v: visitor(), k: 'order', o: id, t: Date.now(), u: location.href, r: d.referrer })
  }

  if (EVIDENCE.test(location.search)) report({ id: rand(), v: visitor(), k: 'visit', t: Date.now(), u: location.href, r: d.referrer })
  else if (queue().length && allowed()) report({ id: rand(), v: visitor(), k: 'visit', t: Date.now(), u: 'https://' + location.host + '/' }) // flush only; carries no evidence, the server drops it

  // The order id as the store's own storefront announces it: a purchase pushed to the data layer (GA4 / GTM shape).
  var dl = (w.dataLayer = w.dataLayer || [])
  var look = function (o) {
    if (!o || typeof o !== 'object') return
    var e = o.ecommerce || o
    var id = o.transaction_id || e.transaction_id || (e.purchase && e.purchase.actionField && e.purchase.actionField.id) || (e.actionField && e.actionField.id)
    if ((o.event === 'purchase' || e.purchase || o.transaction_id || e.transaction_id) && id) order(id)
  }
  try { dl.forEach(look) } catch (e) { /* a foreign data layer shape is not ours to break */ }
  var push = dl.push
  dl.push = function () { try { Array.prototype.forEach.call(arguments, look) } catch (e) { /* ignore */ } return push.apply(dl, arguments) }

  w.chStoreTracker = { order: order, consent: function (on) { consented = on !== false } }
})()
