import { deleteData, getData, postData, putData } from '@/lib/api/client'

/** SOCIAL-ACCOUNTS-001 — a project's social and creator profiles. A count the platform did not give is null, never 0. */
export interface SocialPlatform {
  key: string
  label: string
  label_ar: string
  /** False until the operator has entered the platform's app keys. */
  available: boolean
  linked: number
  needs_reconnect: boolean
  connections: Array<{ id: string; status: string; last_error: string | null }>
}

export interface SocialProfile {
  id: string
  provider: string
  handle: string | null
  name: string | null
  avatar_url: string | null
  url: string | null
  followers: number | null
  /** Over the readings of the last 30 days; null with fewer than two. */
  followers_change: number | null
  posts_count: number | null
  influencer_id: string | null
  connected: boolean
  last_synced_at: string | null
  last_error: string | null
}

export interface SocialPost {
  id: string
  kind: string | null
  caption: string | null
  url: string | null
  thumbnail_url: string | null
  published_at: string | null
  views: number | null
  reach: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  saves: number | null
}

const base = (projectId: string) => `/projects/${projectId}/social`

export const fetchSocial = (projectId: string) =>
  getData<{ platforms: SocialPlatform[]; profiles: SocialProfile[] }>(base(projectId))

export const fetchSocialPosts = (projectId: string, profileId: string) =>
  getData<SocialPost[]>(`${base(projectId)}/profiles/${profileId}/posts`)

export const startSocialLink = (projectId: string, provider: string, portal: 'app' | 'agency') =>
  postData<{ authorization_url: string }>(`${base(projectId)}/${provider}/oauth/start`, { return_portal: portal })

export const creatorLink = (projectId: string, provider: string, influencerId: string) =>
  postData<{ url: string; expires_at: string }>(`${base(projectId)}/${provider}/creator-link`, { influencer_id: influencerId })

export const syncSocial = (projectId: string, connectionId: string) =>
  postData(`${base(projectId)}/connections/${connectionId}/sync`, {})

export const disconnectSocial = (projectId: string, connectionId: string) =>
  deleteData(`${base(projectId)}/connections/${connectionId}`)

export const assignCreator = (projectId: string, profileId: string, influencerId: string | null) =>
  putData(`${base(projectId)}/profiles/${profileId}/creator`, { influencer_id: influencerId })
