import type { ReactElement, ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { fireEvent, render } from '@testing-library/react'
import { useAuth } from '@/stores/auth'
import { useUi, type Locale } from '@/stores/ui'
import type { AuthUser } from '@/lib/api/types'

/** A signed-in user carrying exactly the given permissions (no platform-admin bypass). */
export function signInWith(permissions: string[]): void {
  const user: AuthUser = {
    id: 'u1',
    name: 'Tester',
    email: 't@test.dev',
    tenant_id: 'tenant-1',
    is_platform_admin: false,
    permissions,
    created_at: null,
  }
  useAuth.getState().setUser(user)
}

export function signOut(): void {
  useAuth.getState().setUser(null)
}

/** Render a component inside a fresh QueryClient + MemoryRouter. */
export function renderWithProviders(
  ui: ReactElement,
  { route = '/', locale = 'en', path }: { route?: string; locale?: Locale; path?: string } = {},
): ReturnType<typeof render> {
  // Deterministic language for assertions (app default is 'ar').
  useUi.setState({ locale })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[route]}>
          {/* When `path` is given, mount under a matching route so useParams() resolves. */}
          {path ? <Routes><Route path={path} element={children} /></Routes> : children}
        </MemoryRouter>
      </QueryClientProvider>
    )
  }
  return render(ui, { wrapper: Wrapper })
}

/**
 * Press a choice of the shared `Select` / `PillSelect` (NO-SELECT-SHARED-001): a chip group is pressed in place, a pill opens
 * its panel first. Replaces the `fireEvent.change` / `selectOptions` a native select needed.
 */
export function chooseOption(control: HTMLElement, value: string): void {
  const inGroup = control.querySelector<HTMLElement>(`:scope > [data-value="${CSS.escape(value)}"], [role="radio"][data-value="${CSS.escape(value)}"]`)
  if (inGroup) { fireEvent.click(inGroup); return }
  if (control.getAttribute('aria-expanded') !== 'true') fireEvent.click(control)
  const option = document.querySelector<HTMLElement>(`[role="option"][data-value="${CSS.escape(value)}"]`)
  if (!option) throw new Error(`No choice "${value}" offered by this control`)
  fireEvent.click(option)
}

/** The choices a pill offers, opened if needed (the panel closes on the next pick). */
export function offeredOptions(control: HTMLElement): string[] {
  if (control.getAttribute('role') === 'radiogroup') return [...control.querySelectorAll<HTMLElement>('[role="radio"]')].map((o) => o.dataset.value ?? '')
  if (control.getAttribute('aria-expanded') !== 'true') fireEvent.click(control)
  return [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((o) => o.dataset.value ?? '')
}
