import { deleteData, getData, postData } from '@/lib/api/client'
import type { CreatorAccount } from '@/features/influencers/api'

/** CREATOR-NETWORK-001 — a creator as the network draws them. A figure nobody gave is null, never 0. */
export interface CreatorCard {
  id: string
  name: string
  handle: string | null
  country: string | null
  categories: string[]
  avatar_url: string | null
  platforms: string[]
  partnership: { brand: string | null; others: number } | null
  followers: number | null
  views_28d: number | null
  returning_rate: number | null
  stills: string[]
  source: 'connected' | 'manual'
  updated_at: string | null
  email: string | null
  phone: string | null
}

export type Shares = Record<string, number>
export interface Audience { gender?: Shares; ages?: Shares; countries?: Shares; interests?: Shares; age_gender?: Record<string, Shares> }

/** A published piece of work with this creator; `figures` holds only what somebody measured. */
export interface CreatorAd {
  id: string
  title: string | null
  brand: string | null
  provider: string | null
  url: string | null
  embed: string | null
  published_at: string | null
  figures: Partial<Record<'impressions' | 'reach' | 'engagements' | 'clicks' | 'conversions', number>>
}
export interface Metrics { views_28d?: number; returning_rate?: number; story_views?: number; spotlight_views?: number; avg_view_time?: number; as_of?: string }

export interface Discover {
  total: number
  partnership: CreatorCard[]
  industries: Array<{ name: string; count?: number; creators: CreatorCard[] }>
  content: Array<{ id: string; thumbnail_url: string; views: number | null; url: string | null; creator_id: string; creator: string | null }>
  popular: CreatorCard[]
  can_manage: boolean
}

export interface CreatorDetail {
  creator: CreatorCard
  metrics: Metrics | null
  audience: Audience | null
  accounts: Array<Omit<CreatorAccount, 'posts'> & { posts: Array<CreatorAccount['posts'][number] & { embed?: string | null; ad?: boolean; reach?: number | null; saves?: number | null; avg_watch_ms?: number | null }> }>
  ads?: CreatorAd[]
  follower_change?: { percent: number; days: number } | null
  work: Array<{ id: string; title: string; brand: string | null; status: string }>
}

export interface Filters {
  q?: string
  platform?: string
  category?: string
  country?: string
  min_followers?: number
  min_views?: number
  partnership?: boolean
}

export interface CreatorListRow { id: string; name: string; count: number }

export interface ImportRow {
  name: string
  handle: string
  platform: string
  followers?: number
  views_28d?: number
  returning_rate?: number
  story_views?: number
  spotlight_views?: number
  avg_view_time?: number
  category?: string
  country?: string
  email?: string
}

const base = '/influencers/network'

export const query = (filters: Filters, page = 1): string =>
  new URLSearchParams(
    Object.entries({ ...filters, partnership: filters.partnership ? 1 : undefined, page })
      .filter(([, v]) => v !== undefined && v !== '' && v !== 0)
      .map(([k, v]) => [k, String(v)]),
  ).toString()

export const fetchDiscover = () => getData<Discover>(base)
export const fetchCreators = (filters: Filters, page: number) =>
  getData<{ creators: CreatorCard[]; total: number; next_page: number | null }>(`${base}/creators?${query(filters, page)}`)
export const fetchCreator = (id: string) => getData<CreatorDetail>(`${base}/creators/${id}`)
export const fetchLists = () => getData<CreatorListRow[]>(`${base}/lists`)
export const fetchList = (id: string) => getData<{ id: string; name: string; creators: CreatorCard[] }>(`${base}/lists/${id}`)
export const createList = (name: string) => postData<CreatorListRow>(`${base}/lists`, { name })
export const deleteList = (id: string) => deleteData(`${base}/lists/${id}`)
export const addToList = (list: string, influencerId: string) => postData(`${base}/lists/${list}/creators`, { influencer_id: influencerId })
export const removeFromList = (list: string, influencerId: string) => deleteData(`${base}/lists/${list}/creators/${influencerId}`)
export const fetchSearches = () => getData<Array<{ id: string; title: string; filters: Filters }>>(`${base}/searches`)
export const saveSearch = (title: string, filters: Filters) => postData(`${base}/searches`, { title, filters })
export const importCreators = (rows: ImportRow[]) => postData<{ created: number; updated: number }>(`${base}/import`, { rows })

/** CREATOR-DISCOVERY-API-001 — creators read straight from the platforms. A figure the platform did not give is null. */
export type LivePlatform = 'snapchat' | 'tiktok' | 'instagram' | 'youtube'
export interface LiveSource { platform: LivePlatform; state: 'needs_keys' | 'needs_connect' | 'ready' }
export interface LiveCreator {
  platform: LivePlatform
  handle: string | null
  name: string | null
  avatar_url: string | null
  url: string | null
  bio: string | null
  country: string | null
  followers: number | null
  posts_count: number | null
  likes: number | null
  median_views: number | null
  engagement_rate: number | null
}
export interface LivePost {
  id: string
  title: string | null
  url: string | null
  embed: string | null
  thumbnail_url: string | null
  published_at: string | null
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
}
export interface LiveProfile extends LiveCreator { audience?: Audience | []; posts: LivePost[] }
export interface LiveFilters { q?: string; country?: string; min_followers?: number; page?: string }

export const fetchLiveSources = () => getData<LiveSource[]>(`${base}/live`)
export const searchLive = (platform: LivePlatform, filters: LiveFilters) =>
  getData<{ creators: LiveCreator[]; next: string | null }>(`${base}/live/${platform}?${new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== undefined && v !== '' && v !== 0).map(([k, v]) => [k, String(v)])).toString()}`)
export const fetchLiveProfile = (platform: LivePlatform, handle: string) => getData<LiveProfile>(`${base}/live/${platform}/${encodeURIComponent(handle)}`)
export const keepLiveCreator = (platform: LivePlatform, handle: string) => postData<{ id: string }>(`${base}/live/${platform}/${encodeURIComponent(handle)}`, {})
