import type { ReactElement, ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { fireEvent, render, waitFor } from '@testing-library/react'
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

/** Every choice currently drawn by a chip group, and — opening each closed pill — by every pill. */
function allChoices(): HTMLElement[] {
  document.querySelectorAll<HTMLElement>('button[aria-haspopup="listbox"][aria-expanded="false"]').forEach((b) => fireEvent.click(b))
  return [...document.querySelectorAll<HTMLElement>('[role="option"], [role="radio"]')]
}
const sameName = (el: HTMLElement, name: string | RegExp) => {
  const text = (el.textContent ?? '').trim()
  return typeof name === 'string' ? text === name : name.test(text)
}
/** A choice by its visible name, wherever it is offered (chip or pill panel). */
export function queryChoice(name: string | RegExp): HTMLElement | null {
  return allChoices().find((el) => sameName(el, name)) ?? null
}
export function getChoice(name: string | RegExp): HTMLElement {
  const el = queryChoice(name)
  if (!el) throw new Error(`No choice named ${String(name)} is offered`)
  return el
}
export const findChoice = (name: string | RegExp) => waitFor(() => getChoice(name))
export function getChoices(name: string | RegExp): HTMLElement[] {
  return allChoices().filter((el) => sameName(el, name))
}
/** The values a given control offers, in order. */
export function choiceValues(control: HTMLElement): string[] {
  if (control.getAttribute('role') !== 'radiogroup' && control.getAttribute('aria-expanded') !== 'true') fireEvent.click(control)
  const panelId = control.getAttribute('aria-controls')
  const scope = control.getAttribute('role') === 'radiogroup' ? control : (panelId ? document.getElementById(panelId) : null) ?? document
  return [...scope.querySelectorAll<HTMLElement>('[role="option"], [role="radio"]')].map((o) => o.dataset.value ?? '')
}
export function choiceLabels(control: HTMLElement): string[] {
  if (control.getAttribute('role') !== 'radiogroup' && control.getAttribute('aria-expanded') !== 'true') fireEvent.click(control)
  const panelId = control.getAttribute('aria-controls')
  const scope = control.getAttribute('role') === 'radiogroup' ? control : (panelId ? document.getElementById(panelId) : null) ?? document
  return [...scope.querySelectorAll<HTMLElement>('[role="option"], [role="radio"]')].map((o) => o.textContent ?? '')
}

/**
 * NO-TEXT (2026-12-19) — a card's explanation is its info icon, not a printed line: its words are the icon's accessible name. A test that
 * asserts what a card SAYS reads the card's text and its icons' names together.
 */
export function textWithTips(el: HTMLElement): string {
  return [el.textContent ?? '', ...[...el.querySelectorAll('button[aria-label]')].map((b) => b.getAttribute('aria-label') ?? '')].join(' ')
}
