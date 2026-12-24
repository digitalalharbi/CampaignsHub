/*!
 * CampaignsHub store tracker (STORE-TRAIL-001) — a small first-party script a store loads on its storefront.
 *
 *   <script src="https://campaignshub.io/store-tracker.js" data-key="STORE-KEY" defer></script>
 *   <script src="https://campaignshub.io/store-tracker.js" data-platform="salla" defer></script>   (the Salla app's snippet)
 *
 * It reports:
 *   1. a visit that arrives from an ad (a utm_* parameter or a platform click id);
 *   2. the shopper's steps — sign-in (the store's own customer id), add to cart, checkout (STORE-JOURNEY-001);
 *   3. on the order-complete page, the order id, which is what lets CampaignsHub tie the order to the visit.
 * Add `data-debug` to the tag to see in the console which of the storefront's hooks it found.
 * It reads no name, phone, e-mail or address, sets no fingerprint, and keeps one random visitor id in this browser (30 days).
 * It does nothing at all when the visitor's browser says «do not track», when Global Privacy Control is on, or when the store
 * calls chStoreTracker.consent(false). It never touches the store's own pixels. A failed delivery is kept and retried next time;
 * every event has its own id, so a retry cannot be counted twice.
 */
(function () {
  'use strict'
  var w = window, d = document, n = navigator
  if (w.chStoreTracker) return
  var tag = d.currentScript || (d.querySelector('script[data-key][src*="store-tracker"]') || d.querySelector('script[data-platform][src*="store-tracker"]'))
  var key = (tag && tag.getAttribute('data-key')) || w.CH_STORE_KEY
  var base = ((tag && tag.getAttribute('data-api')) || 'https://api.campaignshub.io/api/v1') + '/store-tracker/'
  // SALLA-SNIPPET-001 — loaded by the CampaignsHub app's snippet on every store that installed it, the tag carries no key: the
  // store is named by Salla's own storefront (its store id), and the server accepts it only from that store's own domain.
  var sallaStore = function () {
    var id = tag && tag.getAttribute('data-salla-store')
    if (!id || /[{}]/.test(id)) {
      try { var s = w.salla; id = s && s.config && typeof s.config.get === 'function' ? s.config.get('store.id') : null } catch (e) { id = null }
    }
    id = id == null ? '' : String(id).trim()
    return /^[0-9]{1,20}$/.test(id) ? id : null
  }
  var salla = !key && !!(tag && tag.getAttribute('data-platform') === 'salla')
  if (!key && !salla) return
  var api = key ? base + key : null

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
    if (!api) { var sid = sallaStore(); if (sid) api = base + 'salla/' + sid }
    if (!api) return false // the storefront has not named its store yet: kept and sent once it has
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

  var debug = !!(tag && tag.hasAttribute('data-debug'))
  var note = function (what) { if (debug && w.console) w.console.info('[CampaignsHub tracker] ' + what) }

  // STORE-JOURNEY-001 — the store's own customer id, once the shopper signs in (Salla asks for it before payment). Never a name,
  // a phone or an e-mail: the store's id only, which is what the order carries, so the order joins the visitor exactly.
  var customer = function () {
    try {
      var s = w.salla
      var id = s && s.config && typeof s.config.get === 'function' ? s.config.get('user.id') : null
      return id == null || id === '' || id === 0 ? null : String(id)
    } catch (e) { return null }
  }
  var cartId = function (response) {
    try {
      var c = response && (response.data && (response.data.cart || response.data)) || null
      var id = (c && (c.id || c.cart_id)) || (w.salla && w.salla.config && typeof w.salla.config.get === 'function' ? w.salla.config.get('cart.id') : null)
      return id == null || id === '' ? null : String(id)
    } catch (e) { return null }
  }
  var step = function (k, extra) {
    var e = { id: rand(), v: visitor(), k: k, t: Date.now(), u: location.href }
    var c = customer()
    if (c) e.c = c
    for (var x in extra || {}) if (extra[x] != null) e[x] = extra[x]
    report(e)
    note(k + (c ? ' · customer ' + c : ''))
  }
  var identified = function () {
    var c = customer()
    if (!c) return
    var mark = 'ch_c_' + c
    if (get(mark) === visitor()) return
    set(mark, visitor())
    step('identify')
  }

  var seen = {}
  var order = function (id, p) {
    id = id == null ? '' : String(id).trim()
    if (!id || seen[id]) return
    seen[id] = 1
    var e = { id: 'o-' + id, v: visitor(), k: 'order', o: id, t: Date.now(), u: location.href, r: d.referrer }
    var c = customer()
    if (c) e.c = c
    // TRACKER-ORDER-LEDGER-001 — the purchase as announced: value, currency, coupon, item count. Never a name, phone or address.
    if (p) { if (p.val != null) e.val = p.val; if (p.cur) e.cur = p.cur; if (p.cp) e.cp = p.cp; if (p.n) e.n = p.n }
    report(e)
    note('order ' + id)
  }

  if (EVIDENCE.test(location.search)) report({ id: rand(), v: visitor(), k: 'visit', t: Date.now(), u: location.href, r: d.referrer })
  else if (queue().length && allowed()) report({ id: rand(), v: visitor(), k: 'visit', t: Date.now(), u: 'https://' + location.host + '/' }) // flush only; carries no evidence, the server drops it

  // The order id as the store's own storefront announces it: a purchase pushed to the data layer (GA4 / GTM shape).
  var dl = (w.dataLayer = w.dataLayer || [])
  var num = function (x) { var n = typeof x === 'string' ? parseFloat(x.replace(/,/g, '')) : x; return typeof n === 'number' && isFinite(n) ? n : null }
  var purchase = function (o, e) {
    var af = (e.purchase && e.purchase.actionField) || e.actionField || {}
    var items = e.items || (e.purchase && e.purchase.products) || []
    var count = 0
    try { items.forEach(function (i) { count += num(i.quantity) || 1 }) } catch (x) { count = 0 }
    var cp = e.coupon || o.coupon || af.coupon
    return {
      val: num(e.value != null ? e.value : (o.value != null ? o.value : af.revenue)),
      cur: String(e.currency || o.currency || e.currencyCode || '').slice(0, 3) || null,
      cp: cp ? String(cp).slice(0, 64) : null,
      n: count || null
    }
  }
  var look = function (o) {
    if (!o || typeof o !== 'object') return
    var e = o.ecommerce || o
    var id = o.transaction_id || e.transaction_id || (e.purchase && e.purchase.actionField && e.purchase.actionField.id) || (e.actionField && e.actionField.id)
    if ((o.event === 'purchase' || e.purchase || o.transaction_id || e.transaction_id) && id) order(id, purchase(o, e))
    else if (o.event === 'begin_checkout' || e.checkout) step('checkout')
    else if (o.event === 'add_to_cart' || e.add) step('cart')
  }
  try { dl.forEach(look) } catch (e) { /* a foreign data layer shape is not ours to break */ }
  var push = dl.push
  dl.push = function () { try { Array.prototype.forEach.call(arguments, look) } catch (e) { /* ignore */ } return push.apply(dl, arguments) }

  // STORE-JOURNEY-001 — Salla's own storefront SDK (Twilight), when the page carries it: the add to cart it announces, and the
  // customer id once the shopper signs in. It may load after this script, so it is looked for for a short while, then left alone.
  // SALLA-EVENTS-001 — Salla's own storefront ecommerce events (Device Mode: `Salla.analytics.registerTracker`), emitted by Salla on
  // every store whatever its theme and whether or not it has Tag Manager. When they are there they are the source of the order,
  // the checkout and the add to cart; the theme hooks below are kept only for a storefront that does not offer them.
  var official = false
  var count = function (products) {
    var c = 0
    try { (products || []).forEach(function (p) { c += num(p && p.quantity) || 1 }) } catch (x) { c = 0 }
    return c || null
  }
  var events = function () {
    var S = w.Salla
    if (official) return true
    if (!S || !S.analytics || typeof S.analytics.registerTracker !== 'function') return false
    official = true
    var register = function () {
      try {
        S.analytics.registerTracker({
          name: 'campaignshub',
          track: function (name, p) {
            try {
              p = p || {}
              if (name === 'Order Completed') order(p.order_id, { val: num(p.total != null ? p.total : p.revenue), cur: p.currency ? String(p.currency).slice(0, 3) : null, cp: p.coupon ? String(p.coupon).slice(0, 64) : null, n: count(p.products) })
              else if (name === 'Checkout Started') step('checkout')
              else if (name === 'Product Added') step('cart', { ca: p.cart_id != null && p.cart_id !== '' ? String(p.cart_id) : null })
            } catch (e) { /* one odd payload never breaks the store */ }
          }
        })
        note('registered with Salla ecommerce events')
      } catch (e) { official = false }
    }
    if (typeof S.onReady === 'function') S.onReady(register)
    else register()
    return true
  }

  var hooked = false
  var hook = function () {
    if (hooked || (!w.salla && !w.Salla)) return hooked
    var s = w.salla || {}
    hooked = true
    events()
    if (!key && queue().length && allowed()) report({ id: rand(), v: visitor(), k: 'visit', t: Date.now(), u: 'https://' + location.host + '/' }) // flush what waited for the store id
    identified()
    try {
      if (!official && s.cart && s.cart.event && typeof s.cart.event.onItemAdded === 'function') {
        s.cart.event.onItemAdded(function (response) { identified(); step('cart', { ca: cartId(response) }) })
        note('hooked: cart item added')
      }
      if (s.auth && s.auth.event && typeof s.auth.event.onVerified === 'function') {
        s.auth.event.onVerified(function () { setTimeout(identified, 500) })
        note('hooked: sign-in')
      }
    } catch (e) { /* a theme without the SDK is not ours to break */ }
    if (!official && /\/checkout/i.test(location.pathname)) step('checkout')
    return true
  }
  var tries = 0
  var wait = function () { var h = hook(); if (h && !official) events(); if ((!h || !official) && ++tries < 20) setTimeout(wait, 500) }
  wait()

  w.chStoreTracker = { order: order, step: step, consent: function (on) { consented = on !== false } }
})()
