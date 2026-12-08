import { api } from '../../../shared/api/client'

/** 작업 일정 달력에 PM이 직접 등록하는 일정 (조회: 프로젝트 멤버, 등록·수정·삭제: 프로젝트 PM) */
export type ScheduleItem = { scheduleItemId: string; name: string; startDate: string; endDate: string }
export type ScheduleItemInput = { name: string; startDate: string; endDate: string }

const base = (projectId: string) => `/api/v1/projects/${encodeURIComponent(projectId)}/schedule-items`
export const listScheduleItems = (projectId: string, signal?: AbortSignal) => api<ScheduleItem[]>(base(projectId), { signal })
export const createScheduleItem = (projectId: string, input: ScheduleItemInput) =>
  api<ScheduleItem>(base(projectId), { method: 'POST', body: JSON.stringify(input) })
export const updateScheduleItem = (projectId: string, id: string, input: ScheduleItemInput) =>
  api<ScheduleItem>(`${base(projectId)}/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(input) })
export const deleteScheduleItem = (projectId: string, id: string) =>
  api<void>(`${base(projectId)}/${encodeURIComponent(id)}`, { method: 'DELETE' })

/** 입력 확인. 문제가 없으면 빈 문자열 */
export function scheduleInputError(input: ScheduleItemInput) {
  if (!input.name.trim()) return '일정명을 입력해 주세요.'
  if (input.name.trim().length > 100) return '일정명은 100자까지 입력할 수 있습니다.'
  if (!input.startDate || !input.endDate) return '시작일과 종료일을 입력해 주세요.'
  if (input.endDate < input.startDate) return '종료일은 시작일과 같거나 뒤여야 합니다.'
  return ''
}

export const SCHEDULE_VISIBLE_LANES = 3
export type ScheduleSegment = { item: ScheduleItem; lane: number; isStart: boolean; isEnd: boolean; showLabel: boolean }
export type ScheduleDay = { segments: ScheduleSegment[]; lanes: number; hidden: number }

/**
 * 달력 칸(calendarDays 결과, 빈 칸은 null)마다 그릴 기간 막대 조각.
 * 같은 일정은 달 안에서 같은 줄(lane)에 놓아 칸이 바뀌어도 막대가 이어져 보이게 한다.
 * 보이는 줄은 SCHEDULE_VISIBLE_LANES개까지, 나머지는 칸마다 hidden 개수로 센다.
 */
export function scheduleCalendar(items: ScheduleItem[], days: (string | null)[]): ScheduleDay[] {
  const inMonth = days.filter((d): d is string => !!d)
  const first = inMonth[0], last = inMonth[inMonth.length - 1]
  const visible = first && last ? items.filter(item => item.startDate <= last && item.endDate >= first) : []
  const sorted = [...visible].sort((a, b) => a.startDate.localeCompare(b.startDate) || b.endDate.localeCompare(a.endDate) || a.name.localeCompare(b.name))
  const laneEnds: string[] = [], laneOf = new Map<string, number>()
  for (const item of sorted) {
    let lane = laneEnds.findIndex(end => end < item.startDate)
    if (lane < 0) { lane = laneEnds.length; laneEnds.push(item.endDate) } else laneEnds[lane] = item.endDate
    laneOf.set(item.scheduleItemId, lane)
  }
  const lanes = Math.min(laneEnds.length, SCHEDULE_VISIBLE_LANES)
  return days.map((day, index) => {
    if (!day) return {segments: [], lanes, hidden: 0}
    const active = sorted.filter(item => item.startDate <= day && item.endDate >= day)
    const segments = active.filter(item => laneOf.get(item.scheduleItemId)! < lanes).map(item => ({
      item, lane: laneOf.get(item.scheduleItemId)!,
      isStart: item.startDate === day, isEnd: item.endDate === day,
      // 시작일, 달의 첫날, 주의 첫 칸(일요일)에는 이름을 다시 보여 준다
      showLabel: item.startDate === day || day === first || index % 7 === 0,
    }))
    return {segments, lanes, hidden: active.length - segments.length}
  })
}
