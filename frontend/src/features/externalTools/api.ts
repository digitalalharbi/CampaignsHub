import { deleteData, ensureCsrfCookie, getData, postData, putData } from '@/lib/api/client'

/** MCP-CLIENT-001 — external MCP servers: connect, read what each offers, remove. Nothing here runs a tool. */
export interface ExternalTool { name: string; description: string; read_only: boolean; arguments?: string[] }
export interface ExternalServer {
  id: string
  name: string
  url: string
  token: string | null
  tools: ExternalTool[]
  /** MCP-CLIENT-002 — the tools allowed to be run, and whether this server may run any (ad and payment platforms may not). */
  allowed?: string[]
  runnable_host?: boolean
  error: string | null
  checked_at: string | null
}

export const listServers = () => getData<ExternalServer[]>('/external-tools')

export async function connectServer(body: { name: string; url: string; token?: string }) {
  await ensureCsrfCookie()
  return postData<ExternalServer>('/external-tools', body)
}

export async function checkServer(id: string) {
  await ensureCsrfCookie()
  return postData<ExternalServer>(`/external-tools/${id}/check`)
}

export async function removeServer(id: string) {
  await ensureCsrfCookie()
  return deleteData<null>(`/external-tools/${id}`)
}

export async function allowTool(body: { id: string; tool: string; allowed: boolean }) {
  await ensureCsrfCookie()
  return putData<ExternalServer>(`/external-tools/${body.id}/allow`, { tool: body.tool, allowed: body.allowed })
}

export async function runTool(body: { id: string; tool: string; arguments: Record<string, unknown> }) {
  await ensureCsrfCookie()
  return postData<{ text: string; failed: boolean }>(`/external-tools/${body.id}/run`, { tool: body.tool, arguments: body.arguments, confirm: true })
}
