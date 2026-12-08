import { api } from '../../../shared/api/client'
export type WorkIssue = { key: string; title: string; issue_type: string | null; status: string; status_category: string; assignee: string | null; updated_at: string | null; url: string | null; description?: string | null; recent_comments?: string[]; remaining_estimate_hours?: number | null }
export type WorkItem = { issue: WorkIssue; dueDate: string | null }
export type WorkPage = { scope: { connected: boolean; jira_projects: string[]; site_url: string | null; reason: string | null }; items: WorkItem[]; nextCursor: string | null; fetchedAt: string }
const base = (projectId: string) => `/api/v1/integrations/jira/projects/${encodeURIComponent(projectId)}/work`
export function getLinkedWork(projectId: string, query: string, cursor: string | null, signal?: AbortSignal) {
  const params = new URLSearchParams({ query }); if (cursor) params.set('cursor', cursor)
  return api<WorkPage>(`${base(projectId)}?${params}`, { signal })
}
export const getWorkDetail = (projectId: string, key: string, signal: AbortSignal) => api<WorkItem>(`${base(projectId)}/${encodeURIComponent(key)}`, { signal })
export function workLink(item: WorkItem, site: string | null): string | null {
  try { const url = new URL(item.issue.url || ''); const origin = new URL(site || ''); return url.protocol === 'https:' && url.origin === origin.origin && !url.username && !url.password && url.pathname === `/browse/${item.issue.key}` ? url.href : null } catch { return null }
}
export function filterWork(items: WorkItem[], status: string, assignee: string, type: string) {
  return items.filter(({ issue }) => (!status || issue.status === status) && (!assignee || (issue.assignee || '미지정') === assignee) && (!type || issue.issue_type === type))
}
export function workOverdue(item: WorkItem, today: string) { return !!item.dueDate && item.dueDate < today && item.issue.status_category !== 'done' }
export function calendarDays(month: string): (string | null)[] {
  const [year, m] = month.split('-').map(Number); if (!year || !m || m > 12) return []
  const first = new Date(Date.UTC(year,m-1,1)).getUTCDay(), count = new Date(Date.UTC(year,m,0)).getUTCDate()
  const days = [...Array(first).fill(null), ...Array.from({length:count}, (_,i) => `${month}-${String(i+1).padStart(2,'0')}`)]
  return [...days, ...Array((7-days.length%7)%7).fill(null)]
}
