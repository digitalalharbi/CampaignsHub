import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { useAuth } from '@/stores/auth'
import { ExternalToolsPage } from './ExternalToolsPage'
import * as api from './api'
import * as dialogs from '@/stores/dialogs'

const SERVER = { id: 's1', name: 'Sheets', url: 'https://tools.example.com/mcp', token: '••••abcd', error: null, checked_at: null, tools: [{ name: 'read_rows', description: 'Read rows', read_only: true }] }

describe('external tools (MCP-CLIENT-001)', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shows what a connected tool offers, and connects a new one', async () => {
    useAuth.setState({ hasPermission: () => true })
    vi.spyOn(api, 'listServers').mockResolvedValue([SERVER])
    const connect = vi.spyOn(api, 'connectServer').mockResolvedValue(SERVER)
    renderWithProviders(<ExternalToolsPage />)

    fireEvent.click(await screen.findByRole('button', { name: /Capabilities/ }))
    expect(screen.getByText('read_rows')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Tool name'), { target: { value: ' Drive ' } })
    fireEvent.change(screen.getByLabelText('Tool address'), { target: { value: 'https://d.example.com/mcp' } })
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(connect.mock.calls[0]?.[0]).toEqual({ name: 'Drive', url: 'https://d.example.com/mcp', token: undefined }))
  })

  it('offers no change to someone who may only view, and says why a tool is not answering', async () => {
    useAuth.setState({ hasPermission: (key: string) => key === 'integrations.view' })
    vi.spyOn(api, 'listServers').mockResolvedValue([{ ...SERVER, error: 'unauthorized' }])
    renderWithProviders(<ExternalToolsPage />)

    expect(await screen.findByText('The key was refused')).toBeTruthy()
    expect(screen.queryByTestId('external-tool-form')).toBeNull()
    expect(screen.queryByRole('button', { name: /Refresh|Remove/ })).toBeNull()
  })

  it('offers to run only an allowed read-only tool, and sends nothing until confirmed', async () => {
    useAuth.setState({ hasPermission: () => true })
    vi.spyOn(api, 'listServers').mockResolvedValue([{ ...SERVER, allowed: ['read_rows'], runnable_host: true, tools: [
      { name: 'read_rows', description: '', read_only: true, arguments: ['sheet'] },
      { name: 'write_rows', description: '', read_only: false },
    ] }])
    const run = vi.spyOn(api, 'runTool').mockResolvedValue({ text: '3 rows', failed: false })
    const ask = vi.spyOn(dialogs, 'confirmDialog').mockResolvedValue(false)
    renderWithProviders(<ExternalToolsPage />)

    fireEvent.click(await screen.findByRole('button', { name: /Capabilities/ }))
    expect(screen.getByText('Changes — not available')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /Run/ })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /Run/ }))
    fireEvent.change(screen.getByLabelText('sheet'), { target: { value: 'May' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(ask).toHaveBeenCalled())
    expect(run).not.toHaveBeenCalled()

    ask.mockResolvedValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('3 rows')).toBeTruthy()
    expect(run.mock.calls[0]?.[0]).toEqual({ id: 's1', tool: 'read_rows', arguments: { sheet: 'May' } })
  })
})
