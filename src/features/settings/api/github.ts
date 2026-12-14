import { api, jsonBody } from '../../../shared/api/client'

const root = '/api/v1/integrations/github'

export type GithubInstallation = {
  installationId: number
  accountLogin: string
  accountType: string
  targetType: string
  htmlUrl: string
}

export type GithubConnection = {
  connectionId: string
  connectionStatus: 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'ERROR'
  externalAccountId: string | null
  accountLogin: string | null
  accountLabel: string | null
  avatarUrl: string | null
  appSlug: string | null
  installUrl: string | null
  appInstalled: boolean
  installations: GithubInstallation[]
  connectedAt: string
  updatedAt: string
}

export type GithubRepositoryOption = {
  githubRepoId: number
  owner: string
  repoName: string
  fullName: string
  repoUrl: string
  defaultBranch: string | null
  isPrivate: boolean
  description: string | null
  updatedAt: string | null
}

export type GithubRepositorySelection = {
  githubRepoId: number
  owner: string
  repoName: string
  fullName?: string
  repoUrl?: string
  defaultBranch?: string | null
  isPrivate: boolean
}

export type GithubRepositoryMapping = {
  repoMappingId: string
  projectId: string
  githubRepoId: number
  owner: string
  repoName: string
  fullName: string
  repoUrl: string
  defaultBranch: string | null
  isPrivate: boolean
  enabled: boolean
  lastVerifiedAt: string | null
  updatedAt: string
}

export type GithubTestResult = {
  ok: boolean
  message: string
  totalCount: number
  accessibleCount: number
  results: Array<{
    githubRepoId: number
    fullName: string
    ok: boolean
    message: string
  }>
}

export const getGithubConnection = (signal?: AbortSignal) =>
  api<GithubConnection | null>(`${root}/connection`, { signal })

export const getGithubAuthorizeUrl = () =>
  api<{ authorizeUrl: string; installUrl: string | null }>(`${root}/authorize-url`)

export const disconnectGithub = () =>
  api<void>(`${root}/connection`, { method: 'DELETE' })

export const listGithubRepositories = (signal?: AbortSignal) =>
  api<GithubRepositoryOption[]>(`${root}/repositories`, { signal })

export const listGithubMappings = (projectId?: string, signal?: AbortSignal) =>
  api<GithubRepositoryMapping[]>(
    projectId ? `${root}/mappings?projectId=${encodeURIComponent(projectId)}` : `${root}/mappings`,
    { signal },
  )

export const saveGithubMappings = (projectId: string, repositories: GithubRepositorySelection[]) =>
  api<GithubRepositoryMapping[]>(`${root}/mappings/${encodeURIComponent(projectId)}`, {
    ...jsonBody({ repositories }),
    method: 'PUT',
  })

export const deleteGithubMappings = (projectId: string) =>
  api<void>(`${root}/mappings/${encodeURIComponent(projectId)}`, { method: 'DELETE' })

export const testGithubMappings = (projectId: string) =>
  api<GithubTestResult>(`${root}/mappings/${encodeURIComponent(projectId)}/test`, { method: 'POST' })

export function githubAuthorizeTarget(authorizeUrl: string) {
  const url = new URL(authorizeUrl)
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.username || url.password || url.port) {
    throw new Error('올바르지 않은 GitHub 인증 주소입니다.')
  }
  return url.href
}

export function githubCallback(search: string, hash: string) {
  const query = new URLSearchParams(search)
  const hashQuery = new URLSearchParams(hash.split('?')[1] || '')
  const status = query.get('github') || hashQuery.get('github')
  if (status !== 'connected' && status !== 'error') return null
  return { status, reason: query.get('reason') || hashQuery.get('reason') || '' }
}
