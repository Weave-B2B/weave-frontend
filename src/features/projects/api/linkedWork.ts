import { api } from '../../../shared/api/client'
import type { BadgeTone } from '../../../components/Badge'
export type WorkIssue = { key: string; title: string; issue_type: string | null; status: string; status_category: string; assignee: string | null; parent_key?: string | null; updated_at: string | null; url: string | null; description?: string | null; recent_comments?: string[]; remaining_estimate_hours?: number | null }
export type WorkItem = { issue: WorkIssue; dueDate: string | null; startDate?: string | null; assigneeAvatarUrl?: string | null }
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
/** 프로젝트 상태 배지와 같은 색: 완료 success · 진행 중 ai · 할 일 neutral. 마감이 지난 미완료 업무는 warn */
export function workTone(item: WorkItem, today: string): BadgeTone {
  if (item.issue.status_category === 'done') return 'success'
  if (workOverdue(item, today)) return 'warn'
  return item.issue.status_category === 'in_progress' ? 'ai' : 'neutral'
}
/** 완료 전 업무의 마감까지 남은 날(D-3·D-day). 완료했거나 마감일이 없거나 마감이 지났으면 null */
export function workDday(item: WorkItem, today: string) {
  if (!item.dueDate || item.issue.status_category === 'done') return null
  const days = Math.round((Date.parse(`${item.dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
  if (Number.isNaN(days) || days < 0) return null
  return days === 0 ? 'D-day' : `D-${days}`
}
export function calendarDays(month: string): (string | null)[] {
  const [year, m] = month.split('-').map(Number); if (!year || !m || m > 12) return []
  const first = new Date(Date.UTC(year,m-1,1)).getUTCDay(), count = new Date(Date.UTC(year,m,0)).getUTCDate()
  const days = [...Array(first).fill(null), ...Array.from({length:count}, (_,i) => `${month}-${String(i+1).padStart(2,'0')}`)]
  return [...days, ...Array((7-days.length%7)%7).fill(null)]
}
/** 담당자 사진은 https 주소만 쓴다 */
export function workAvatar(item: WorkItem) { const url = item.assigneeAvatarUrl; return url && /^https:\/\//.test(url) ? url : null }
