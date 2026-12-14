import { api, jsonBody } from '../../../shared/api/client'

const root = '/api/v1/integrations/jira'

export type JiraConnection = {
  connectionId: string
  provider: string
  connectionStatus: 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'ERROR'
  externalAccountId: string | null
  accountLabel: string | null
  scopes: string | null
  createdAt: string
  updatedAt: string
}

export type JiraSite = {
  cloudId: string
  name: string
  url: string
}

export type JiraProjectOption = {
  projectId: string
  projectKey: string
  name: string
}

export type JiraMapping = {
  mappingId: string
  projectId: string
  cloudId: string
  siteUrl: string
  siteName: string | null
  jiraProjectId: string
  jiraProjectKey: string
  jiraProjectName: string | null
  enabled: boolean
  sharedWithProject?: boolean
  lastTestedAt: string | null
  updatedAt: string
}

export type JiraTestResult = {
  ok: boolean
  message: string
  testedAt: string
}

export const getJiraConnection = (signal?: AbortSignal) =>
  api<JiraConnection | null>(`${root}/connection`, { signal })

export const getJiraAuthorizeUrl = () =>
  api<{ authorizeUrl: string }>(`${root}/authorize-url`)

export const disconnectJira = () =>
  api<void>(`${root}/connection`, { method: 'DELETE' })

export const listJiraSites = (signal?: AbortSignal) =>
  api<JiraSite[]>(`${root}/sites`, { signal })

export const listJiraSiteProjects = (cloudId: string, signal?: AbortSignal) =>
  api<JiraProjectOption[]>(`${root}/sites/${encodeURIComponent(cloudId)}/projects`, { signal })

export const listJiraMappings = (signal?: AbortSignal) =>
  api<JiraMapping[]>(`${root}/mappings`, { signal })

export const saveJiraMapping = (projectId: string, cloudId: string, jiraProjectKey: string) =>
  api<JiraMapping>(`${root}/mappings/${encodeURIComponent(projectId)}`, {
    ...jsonBody({ cloudId, jiraProjectKey }),
    method: 'PUT',
  })

export const getSharedJiraMapping = (projectId: string, signal?: AbortSignal) =>
  api<JiraMapping | null>(`${root}/mappings/${encodeURIComponent(projectId)}/shared`, { signal })

export const setJiraMappingShared = (projectId: string, shared: boolean) =>
  api<JiraMapping>(`${root}/mappings/${encodeURIComponent(projectId)}/shared`, {
    ...jsonBody({ shared }),
    method: 'PUT',
  })

export const deleteJiraMapping = (projectId: string) =>
  api<void>(`${root}/mappings/${encodeURIComponent(projectId)}`, { method: 'DELETE' })

export const testJiraMapping = (projectId: string) =>
  api<JiraTestResult>(`${root}/mappings/${encodeURIComponent(projectId)}/test`, { method: 'POST' })

export function jiraAuthorizeTarget(authorizeUrl: string) {
  const url = new URL(authorizeUrl)
  if (url.protocol !== 'https:' || url.hostname !== 'auth.atlassian.com' || url.username || url.password || url.port) {
    throw new Error('올바르지 않은 Atlassian 인증 주소입니다.')
  }
  return url.href
}

export function jiraCallback(search: string, hash: string) {
  const query = new URLSearchParams(search)
  const hashQuery = new URLSearchParams(hash.split('?')[1] || '')
  const status = query.get('jira') || hashQuery.get('jira')
  if (status !== 'connected' && status !== 'error') return null
  return { status, reason: query.get('reason') || hashQuery.get('reason') || '' }
}
