/**
 * LOGIN-ACCOUNT-CHOOSER-001 — the address of the sign-in page in its switching mode (`?switch=1`): the live session is not ended
 * to get there, and the page that refused comes back once the other account is in.
 */
export function switchAccountPath(loginPath = '/login'): string {
  const here = `${window.location.pathname}${window.location.search}`
  const next = new URLSearchParams({ switch: '1' })
  if (here.startsWith('/') && !here.startsWith('/login') && !here.startsWith('/switch')) next.set('redirect', here)

  return `${loginPath}${loginPath.includes('?') ? '&' : '?'}${next.toString()}`
}

