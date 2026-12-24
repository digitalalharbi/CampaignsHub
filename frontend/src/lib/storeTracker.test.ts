import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** STORE-TRAIL-001 — the script a store loads: what it reports, when it stays silent, and that a retry cannot count twice. */
const source = readFileSync(resolve(__dirname, '../../public/store-tracker.js'), 'utf8')
type W = Window & { chStoreTracker?: { order: (id: string) => void; consent: (on: boolean) => void }; dataLayer?: unknown[]; CH_STORE_KEY?: string }
const w = window as unknown as W

let sent: Array<Record<string, unknown>>
const load = (search = '') => {
  window.history.pushState({}, '', `/${search}`)
  delete w.chStoreTracker
  w.dataLayer = []
  w.CH_STORE_KEY = 'store-key'
  new Function(source).call(window)
}

beforeEach(() => {
  sent = []
  localStorage.clear()
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: undefined })
  Object.defineProperty(navigator, 'doNotTrack', { configurable: true, value: null })
  vi.stubGlobal('fetch', vi.fn((url: string, init: { body: string }) => { expect(url).toContain('/store-tracker/store-key'); sent.push(...JSON.parse(init.body)); return Promise.resolve(new Response(null)) }))
})

describe('the store tracker script', () => {
  it('reports a visit that arrives from an ad, with a random visitor id and no personal field', () => {
    load('?utm_source=meta&utm_campaign=Ramadan&fbclid=abc')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ k: 'visit' })
    expect(String(sent[0].u)).toContain('utm_campaign=Ramadan')
    expect(String(sent[0].v)).toMatch(/^[0-9a-f]{24}$/)
    expect(Object.keys(sent[0]).sort()).toEqual(['id', 'k', 'r', 't', 'u', 'v'])
  })

  it('reports a visit that carries only a Snapchat ScCid or a Pinterest epik (SALLA-ORDER-SOURCE-001)', () => {
    load('?ScCid=abc123')
    expect(sent).toHaveLength(1)
    localStorage.clear(); sent = []
    load('?epik=xyz')
    expect(sent).toHaveLength(1)
  })

  it('reports the sign-in with the store customer id, an add to cart from Salla, and the customer on the order (STORE-JOURNEY-001)', () => {
    let added: ((r: unknown) => void) | undefined
    ;(window as unknown as { salla?: unknown }).salla = {
      config: { get: (k: string) => (k === 'user.id' ? 4242 : null) },
      cart: { event: { onItemAdded: (cb: (r: unknown) => void) => { added = cb } } },
    }
    load('?utm_source=snapchat')
    expect(sent.map((e) => e.k)).toEqual(['visit', 'identify'])
    expect(sent[1].c).toBe('4242')
    added?.({ data: { cart: { id: 77 } } })
    expect(sent[2]).toMatchObject({ k: 'cart', c: '4242', ca: '77' })
    w.chStoreTracker?.order('9001')
    expect(sent[3]).toMatchObject({ k: 'order', o: '9001', c: '4242' })
    delete (window as unknown as { salla?: unknown }).salla
  })

  it('says nothing for a visit that carries no ad evidence', () => {
    load('?page=2')
    expect(sent).toHaveLength(0)
  })

  it('reports the order id the storefront announces once, whichever shape the data layer uses', () => {
    load()
    w.dataLayer!.push({ event: 'purchase', ecommerce: { transaction_id: 'A100', value: 10 } })
    w.dataLayer!.push({ event: 'purchase', ecommerce: { transaction_id: 'A100' } })
    w.dataLayer!.push({ ecommerce: { purchase: { actionField: { id: 'B200' } } } })
    expect(sent.filter((e) => e.k === 'order').map((e) => e.o)).toEqual(['A100', 'B200'])
    expect(sent[0].v).toBe(sent[1].v)
  })

  it('carries the purchase value, currency, coupon and item count, and nothing personal (TRACKER-ORDER-LEDGER-001)', () => {
    load()
    w.dataLayer!.push({ event: 'purchase', ecommerce: { transaction_id: 'C300', value: '1,250.50', currency: 'SAR', coupon: 'ABU10', items: [{ quantity: 2 }, { quantity: 1 }], email: 'x@y.z' } })
    w.dataLayer!.push({ ecommerce: { currencyCode: 'USD', purchase: { actionField: { id: 'D400', revenue: 99, coupon: 'Z' }, products: [{}] } } })
    const [a, b] = sent.filter((e) => e.k === 'order')
    expect(a).toMatchObject({ o: 'C300', val: 1250.5, cur: 'SAR', cp: 'ABU10', n: 3 })
    expect(b).toMatchObject({ o: 'D400', val: 99, cur: 'USD', cp: 'Z', n: 1 })
    expect(JSON.stringify(a)).not.toContain('x@y.z')
  })

  it('keeps one visitor id between pages', () => {
    load('?utm_source=meta')
    const first = sent[0].v
    load('?utm_source=google')
    expect(sent[1].v).toBe(first)
  })

  it('stays silent when the browser says do not track, and the store cannot override that', () => {
    Object.defineProperty(navigator, 'doNotTrack', { configurable: true, value: '1' })
    load('?utm_source=meta')
    w.chStoreTracker!.consent(true)
    w.chStoreTracker!.order('A1')
    expect(sent).toHaveLength(0)
  })

  it('stops when the store withdraws consent', () => {
    load()
    w.chStoreTracker!.consent(false)
    w.chStoreTracker!.order('A1')
    expect(sent).toHaveLength(0)
  })

  it('does nothing without a store key', () => {
    window.history.pushState({}, '', '/?utm_source=meta')
    delete w.chStoreTracker
    w.CH_STORE_KEY = ''
    new Function(source).call(window)
    expect(w.chStoreTracker).toBeUndefined()
    expect(sent).toHaveLength(0)
  })

  it('runs from the Salla app snippet with no key: waits for the store id, then sends to that store (SALLA-SNIPPET-001)', () => {
    vi.useFakeTimers()
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn((url: string, init: { body: string }) => { urls.push(url); sent.push(...JSON.parse(init.body)); return Promise.resolve(new Response(null)) }))
    const tag = document.createElement('script')
    tag.setAttribute('src', 'https://campaignshub.io/store-tracker.js')
    tag.setAttribute('data-platform', 'salla')
    document.head.appendChild(tag)
    window.history.pushState({}, '', '/?utm_source=snapchat&utm_campaign=123')
    delete w.chStoreTracker
    delete w.CH_STORE_KEY
    w.dataLayer = []
    new Function(source).call(window)
    expect(sent).toHaveLength(0)
    ;(window as unknown as { salla?: unknown }).salla = { config: { get: (k: string) => (k === 'store.id' ? 1351013681 : null) } }
    vi.advanceTimersByTime(600)
    expect(urls[0]).toBe('https://api.campaignshub.io/api/v1/store-tracker/salla/1351013681')
    expect(sent.some((e) => e.k === 'visit' && String(e.u).includes('utm_campaign=123'))).toBe(true)
    delete (window as unknown as { salla?: unknown }).salla
    tag.remove()
    vi.useRealTimers()
  })

  it('takes the order, checkout and add to cart from Salla\'s own ecommerce events (SALLA-EVENTS-001)', () => {
    let tracker: { track: (name: string, p: Record<string, unknown>) => void } | undefined
    ;(window as unknown as { Salla?: unknown }).Salla = {
      onReady: (cb: () => void) => cb(),
      analytics: { registerTracker: (t: typeof tracker) => { tracker = t } },
    }
    load()
    expect(tracker).toBeDefined()
    tracker!.track('Product Added', { cart_id: 55, product_id: '1' })
    tracker!.track('Checkout Started', {})
    tracker!.track('Order Completed', { order_id: 308199191, total: '199.00', currency: 'SAR', coupon: 'KARAM10', products: [{ quantity: 2 }, { quantity: 1 }], email: 'x@y.z' })
    tracker!.track('Order Completed', { order_id: 308199191, total: 199, currency: 'SAR' })
    expect(sent.map((e) => e.k)).toEqual(['cart', 'checkout', 'order'])
    expect(sent[0].ca).toBe('55')
    expect(sent[2]).toMatchObject({ o: '308199191', val: 199, cur: 'SAR', cp: 'KARAM10', n: 3 })
    expect(JSON.stringify(sent)).not.toContain('x@y.z')
    delete (window as unknown as { Salla?: unknown }).Salla
  })
})
