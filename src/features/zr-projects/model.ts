import type { ProjectListItem, ProjectListSort, ProjectListTab, ProjectStatus } from '../projects/api/projects'

export const STATUS_LABEL: Record<ProjectStatus, string> = { PREPARING: '준비 중', IN_PROGRESS: '진행 중', COMPLETED: '완료', CANCELLED: '취소' }
export const TAB_OPTIONS: { id: ProjectListTab; label: string }[] = [
  { id: 'IN_PROGRESS', label: '진행·준비' }, { id: 'NEEDS_REVIEW', label: '확인 필요' }, { id: 'FAVORITES', label: '즐겨찾기' }, { id: 'COMPLETED', label: '완료' }, { id: 'ALL', label: '전체' },
]
export const SORT_OPTIONS: { id: ProjectListSort; label: string }[] = [{ id: 'RECENTLY_VIEWED', label: '최근 본 순' }, { id: 'DEADLINE_ASC', label: '마감 가까운 순' }]

const DAY = 86_400_000
const kstToday = (now: Date) => new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10)
/** 26. 7. 1. */
export const yearDate = (value: string) => { const [year, month, day] = value.slice(0, 10).split('-').map(Number); return `${String(year).slice(2)}. ${month}. ${day}.` }
export const periodLabel = (start: string | null, end: string | null) => start || end ? `${start ? yearDate(start) : '시작일 없음'} – ${end ? yearDate(end) : '종료일 없음'}` : '기간 없음'
export const deadlineLabel = (project: Pick<ProjectListItem, 'projectStatus' | 'endDate'>, now = new Date()) => {
  if (project.projectStatus === 'COMPLETED' || project.projectStatus === 'CANCELLED') return STATUS_LABEL[project.projectStatus]
  if (!project.endDate) return '종료일 없음'
  const left = Math.round((Date.parse(`${project.endDate.slice(0, 10)}T00:00:00Z`) - Date.parse(`${kstToday(now)}T00:00:00Z`)) / DAY)
  return left >= 0 ? `${left}일 남음` : `${-left}일 지남`
}
/** 서버가 집계하지 못한 값(null)은 0이 아니라 '확인 못 함'이다 */
export const countLabel = (value: number | null | undefined, unit = '건') => value === null || value === undefined ? null : `${value}${unit}`
export const money = (value: number | null, currency: string) => value === null ? null : `${value.toLocaleString('ko-KR')} ${currency === 'KRW' ? '원' : currency}`
export const needsAttention = (project: ProjectListItem) => (project.needsReviewCount ?? 0) > 0
