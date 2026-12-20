import { UT_NOW, UT_PROJECT_TABS, UT_REQUEST_STATUS_LABEL, utRequestStatus, type UtProject, type UtProjectTab, type UtRequest } from '../contract'
import type { ProjectExtra, WorkRecord, WorkScope } from './data'
import { projectSource } from './source'

const DAY = 86_400_000
const kstDay = (value: string) => new Date(new Date(value).getTime() + 9 * 3600_000).toISOString().slice(0, 10)

export const shortDate = (value: string) => {
  const [, month, day] = value.slice(0, 10).split('-').map(Number)
  return `${month}. ${day}.`
}
/** 26. 7. 1. 처럼 연도를 붙인 날짜 */
export const yearDate = (value: string) => { const [year, month, day] = value.slice(0, 10).split('-').map(Number); return `${String(year).slice(2)}. ${month}. ${day}.` }
export const periodLabel = (start: string, end: string) => `${yearDate(start)} – ${yearDate(end)}`
export const daysLeft = (end: string, now = UT_NOW) => Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${kstDay(now)}T00:00:00Z`)) / DAY)
export const hours = (value: number) => `${Number.isInteger(value) ? value : value.toFixed(1)}h`

export type ProjectView = UtProject & Omit<ProjectExtra, 'limited'> & { limited: boolean; displayStatus: string; ratio: number | null }
export const toProjectView = (project: UtProject): ProjectView => {
  const extra = projectSource.extra(project.id) || { lastActivity: `${project.start}T09:00:00+09:00` }
  const ratio = extra.noCompare || project.actualHours === null || !project.plannedHours ? null : Math.round((project.actualHours / project.plannedHours) * 100)
  return { ...project, ...extra, limited: extra.limited === true, displayStatus: extra.attention || project.status, ratio }
}

export type ListSort = 'name' | 'name-desc' | 'deadline' | 'activity'
export const LIST_SORTS: { id: ListSort; label: string }[] = [
  { id: 'name', label: '이름 가나다순' },
  { id: 'name-desc', label: '이름 역순' },
  { id: 'deadline', label: '종료일 가까운 순' },
  { id: 'activity', label: '최근 활동 순' },
]
export type ListFilter = { query: string; mine: boolean; statuses: string[]; clients: string[]; managers: string[] }
export const emptyFilter: ListFilter = { query: '', mine: false, statuses: [], clients: [], managers: [] }

export const filterProjects = (projects: ProjectView[], filter: ListFilter, sort: ListSort) => {
  const query = filter.query.trim().toLowerCase()
  const rows = projects.filter((project) =>
    (!query || `${project.name} ${project.customer}`.toLowerCase().includes(query))
    && (!filter.mine || project.mine)
    && (!filter.statuses.length || filter.statuses.includes(project.displayStatus))
    && (!filter.clients.length || filter.clients.includes(project.customer))
    && (!filter.managers.length || filter.managers.includes(project.pm)))
  const byName = (a: ProjectView, b: ProjectView) => a.name.localeCompare(b.name, 'ko')
  return [...rows].sort(sort === 'name' ? byName
    : sort === 'name-desc' ? (a, b) => byName(b, a)
    : sort === 'deadline' ? (a, b) => a.end.localeCompare(b.end) || byName(a, b)
      : (a, b) => b.lastActivity.localeCompare(a.lastActivity) || byName(a, b))
}
/** 업무 현황 '확인 필요 프로젝트'에서 열 때 적용하는 조건 */
export const homeFilter: ListFilter = { ...emptyFilter, mine: true, statuses: ['확인 필요'] }
export const activeFilterCount = (filter: ListFilter) => filter.statuses.length + filter.clients.length + filter.managers.length

export type WorkSort = 'latest' | 'oldest' | 'hours'
export const WORK_SORTS: { id: WorkSort; label: string }[] = [
  { id: 'latest', label: '작업일 최신 순' },
  { id: 'oldest', label: '작업일 오래된 순' },
  { id: 'hours', label: '투입 많은 순' },
]
export const WORK_PAGE_SIZE = 10

export const workRows = (records: WorkRecord[], scope: WorkScope, sort: WorkSort) => {
  const rows = records.filter((row) => row.scope === scope)
  return rows.sort(sort === 'latest' ? (a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key)
    : sort === 'oldest' ? (a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key)
      : (a, b) => b.hours - a.hours || b.date.localeCompare(a.date))
}
export const pageOf = <T,>(rows: T[], page: number, size = WORK_PAGE_SIZE) => {
  const pages = Math.max(1, Math.ceil(rows.length / size))
  const current = Math.min(Math.max(1, page), pages)
  return { pages, current, rows: rows.slice((current - 1) * size, current * size) }
}
const round = (value: number) => Math.round(value * 10) / 10
export const sumHours = (records: WorkRecord[], scope: WorkScope) => round(records.filter((row) => row.scope === scope).reduce((sum, row) => sum + row.hours, 0))
export const monthlyHours = (records: WorkRecord[], scope: WorkScope) => {
  const months = new Map<string, number>()
  for (const row of records) if (row.scope === scope) months.set(row.date.slice(0, 7), (months.get(row.date.slice(0, 7)) || 0) + row.hours)
  return [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, value]) => ({ month, hours: round(value) }))
}

export const REQUEST_FILTERS = ['all', 'needs-me', 'analyzing', 'waiting', 'done'] as const
export type RequestFilter = typeof REQUEST_FILTERS[number]
export const requestFilterLabel = (filter: RequestFilter) => filter === 'all' ? '전체' : UT_REQUEST_STATUS_LABEL[filter]
/** 받은 순(최신 먼저) */
export const projectRequests = (requests: UtRequest[], projectId: string) =>
  requests.filter((request) => request.projectId === projectId).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
export const filterRequests = (requests: UtRequest[], filter: RequestFilter, query: string) => {
  const text = query.trim().toLowerCase()
  return requests.filter((request) => (filter === 'all' || utRequestStatus(request) === filter)
    && (!text || `${request.id} ${request.title}`.toLowerCase().includes(text)))
}

export const PROJECT_TABS = UT_PROJECT_TABS
export const parseTab = (value?: string): UtProjectTab => UT_PROJECT_TABS.some((tab) => tab.id === value) ? value as UtProjectTab : 'overview'
