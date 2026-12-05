/**
 * PROVIDER-AUTOFILL-001 / SECRET-FIELD-AUTOFILL-001 — a field that holds a key or an address, never a sign-in.
 *
 * Chrome ignores `autoComplete="off"` on a password field: it saw a text field followed by a password field and filled
 * the saved admin sign-in into a model server's address and key (Production, /admin/settings/ai, 2026-12-05). A secret
 * asks for `new-password`, which the browser never fills with a saved password; neither field carries a login-like name;
 * and the common password managers are told to keep out. The provider and Meta candidate pages already did this by hand.
 */
const ignore = { 'data-lpignore': 'true', 'data-1p-ignore': 'true', 'data-bwignore': 'true', 'data-form-type': 'other' } as const

/** A key, a token or a secret: never filled from the browser's saved passwords. */
export const secretFieldProps = (name: string) => ({ name, autoComplete: 'new-password', ...ignore })

/** A plain value beside a secret (an address, an id, a model name): never taken for a username. */
export const plainFieldProps = (name: string) => ({ name, autoComplete: 'off', ...ignore })
