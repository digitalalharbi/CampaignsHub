/** The one place the browser leaves for a platform's consent screen — and the one a test replaces. */
export function externalRedirect(url: string): void {
  window.location.assign(url)
}
