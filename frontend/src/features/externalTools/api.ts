import { deleteData, ensureCsrfCookie, getData, postData } from '@/lib/api/client'

/** MCP-CLIENT-001 — external MCP servers: connect, read what each offers, remove. Nothing here runs a tool. */
export interface ExternalTool { name: string; description: string; read_only: boolean }
export interface ExternalServer {
  id: string
  name: string
  url: string
  token: string | null
  tools: ExternalTool[]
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
