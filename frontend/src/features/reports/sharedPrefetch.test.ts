import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchSharedReport, sharedBranding } from './api'

/** REPORT-LINK-PREFETCH-001 — a shared link's first answers are asked by `index.html` and taken once, for their own token. */
describe('shared link prefetch', () => {
  afterEach(() => {
    delete window.__chShared
    vi.unstubAllGlobals()
  })

  it('takes the answer index.html asked for once, then asks the server', async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ data: { from: 'server' } }), { status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    window.__chShared = { token: 'Abcdefghij12', meta: Promise.resolve({ status: 200, envelope: { data: { from: 'prefetch' } } }) }

    expect(await fetchSharedReport('Abcdefghij12')).toEqual({ status: 200, envelope: { data: { from: 'prefetch' } } })
    expect(fetchSpy).not.toHaveBeenCalled()

    expect(await fetchSharedReport('Abcdefghij12')).toEqual({ status: 200, envelope: { data: { from: 'server' } } })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('never hands one link the answer asked for another, and a password always asks again', async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ data: { from: 'server' } }), { status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    window.__chShared = { token: 'Abcdefghij12', meta: Promise.resolve({ status: 401, envelope: { message: 'password' } }) }

    expect((await fetchSharedReport('Otherlink999')).envelope).toEqual({ data: { from: 'server' } })
    expect((await fetchSharedReport('Abcdefghij12', 'secret')).envelope).toEqual({ data: { from: 'server' } })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    // The unlocked load asked the server with the password; the prefetched refusal is still there for a load without one.
    expect((await fetchSharedReport('Abcdefghij12')).status).toBe(401)
  })

  it('a prefetch that never answered is asked again', async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ data: { from: 'server' } }), { status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    window.__chShared = { token: 'Abcdefghij12', meta: Promise.resolve(null), branding: Promise.resolve({ client: { name: 'K' } }) }

    expect((await fetchSharedReport('Abcdefghij12')).envelope).toEqual({ data: { from: 'server' } })
    expect(await sharedBranding('Abcdefghij12')).toEqual({ client: { name: 'K' } })
  })

  it('index.html asks only on a shared link path, after the pre-paint script', () => {
    const html = readFileSync(join(__dirname, '..', '..', '..', 'index.html'), 'utf8')
    const head = html.slice(0, html.indexOf('</head>'))
    expect(head.indexOf("localStorage.getItem('campaign-hub-theme')")).toBeLessThan(head.indexOf('window.__chShared'))
    expect(head).toContain("/^\\/r\\/([A-Za-z0-9_-]{10,80})\\/?$/")
    expect(head).toContain("'/api/v1/reports/shared/' + encodeURIComponent(m[1])")
  })
})
