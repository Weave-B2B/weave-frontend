/* 업무 현황의 가상 데이터 — 요청에서 나오는 할 일은 공통 원본(snapshot.requests)에서 계산하고, 그 밖의 할 일·지표만 여기에 둔다 */
import { utPendingItems, utRequestStatus, type UtHistoryEntry, type UtProjectTab, type UtRoute, type UtSnapshot } from '../contract'
import { executionState, executionTodo } from '../projects/execution'

export type HomeScope = 'mine' | 'all'
export type HomePeriod = 'month' | 'total'
export type HomeTaskType = '검토 결정' | '결과 확인' | '요청 판단' | '요청 재판단' | '제안 준비' | '응답 대기' | '담당 지정' | '연동 업무 연결'

export type HomeTask = {
  id: string
  type: HomeTaskType
  title: string
  target: string
  projectId: string
  owner: string
  /** 기한 (YYYY-MM-DD). 없으면 기한 없음 */
  due: string | null
  impact: string
  /** 최근 순 정렬 기준 */
  updatedAt: string
  open: UtRoute
}

/** 요청별 할 일 문구. 없는 요청은 기본 문구를 쓴다 */
const requestTaskMeta: Record<string, { type: HomeTaskType; title?: string; due: string | null; impact: string }> = {
  'CR-042': { type: '요청 판단', due: null, impact: '추가 합의 후보 · 금액은 원본' },
  'CR-040': { type: '요청 재판단', title: '요청 대응을 다시 판단해요 · 연결한 기회 OPP-05가 기각됐어요 (12. 18.)', due: null, impact: '없음' },
  'CR-039': { type: '요청 판단', due: null, impact: '미산정' },
  'CR-036': { type: '요청 판단', due: null, impact: '미산정' },
}

const projectTab = (projectId: string, tab: UtProjectTab, itemId?: string): UtRoute => ({ screen: 'projects', projectId, tab, itemId, from: 'home' })

type StatedTask = HomeTask & { state: 'todo' | 'doing' | 'waiting' }
const fixedTasks: StatedTask[] = [
  { id: 'T-OPP-10', state: 'todo', type: '검토 결정', title: '채택·보류·기각 중 하나를 골라요 · 같은 요청이 매월 반복돼요', target: 'OPP-10 · 정산 리포트 정기 발송 제안', projectId: 'P-01', owner: '김하늘',
    due: '2026-12-21', impact: '금액 미산정 · 근거 2건', updatedAt: '2026-12-21T09:00:00+09:00', open: projectTab('P-01', 'opportunities', 'OPP-10') },
  { id: 'T-OPP-21', state: 'todo', type: '결과 확인', title: '관찰한 결과를 골라 기록해요 · 확인 예정일이 이틀 남았어요', target: 'OPP-21 · 등급 혜택 안내 배너 개편 제안', projectId: 'P-03', owner: '박서연',
    due: '2026-12-23', impact: '효과 미확인 · 수치 없음', updatedAt: '2026-12-19T15:00:00+09:00', open: projectTab('P-03', 'opportunities', 'OPP-21') },
  { id: 'T-OPP-12', state: 'doing', type: '제안 준비', title: '제안 초안을 마무리해요 · 고객 요청 2건과 연결돼 있어요', target: 'OPP-12 · VIP 등급별 결제 안내 분리 제안', projectId: 'P-01', owner: '김하늘',
    due: '2026-12-24', impact: '금액 미산정 · 견적 v2 참조', updatedAt: '2026-12-18T14:00:00+09:00', open: projectTab('P-01', 'opportunities', 'OPP-12') },
]

const projectOf = (snapshot: UtSnapshot, projectId: string) => snapshot.projects.find((project) => project.id === projectId)
const inScope = (snapshot: UtSnapshot, projectId: string, scope: HomeScope, filterProjectId: string) => {
  const project = projectOf(snapshot, projectId)
  return !!project && (scope === 'all' || project.mine) && (!filterProjectId || project.id === filterProjectId)
}

export function buildHomeTasks(snapshot: UtSnapshot, scope: HomeScope, filterProjectId: string) {
  const fromRequests = snapshot.requests.flatMap((request): StatedTask[] => {
    const project = projectOf(snapshot, request.projectId)
    if (!project) return []
    const status = utRequestStatus(request)
    const pending = utPendingItems(request)
    const meta: (typeof requestTaskMeta)[string] = requestTaskMeta[request.id] || { type: '요청 판단', due: null, impact: '미산정' }
    // CR-042는 추가 발송 항목(R-3)이 남아 있으면 그 항목을 먼저 연다
    const itemId = pending.find((item) => request.id === 'CR-042' && item.id === 'R-3')?.id || pending[0]?.id
    const open: UtRoute = { screen: 'requests', projectId: request.projectId, requestId: request.id, itemId, from: 'home' }
    if (status === 'needs-me' && pending.length) return [{ state: 'todo', id: `T-${request.id}`, type: meta.type, projectId: request.projectId, owner: project.pm, due: meta.due, impact: meta.impact, updatedAt: request.receivedAt, open,
      title: meta.title || `요청 항목 ${pending.length}개의 대응을 판단해요`, target: `${request.id} ${pending.map((item) => item.id).join('·')} · ${request.title}` }]
    if (status === 'waiting') return [{ state: 'waiting', id: `T-${request.id}`, type: '응답 대기', projectId: request.projectId, owner: project.pm, due: null, impact: '없음', updatedAt: request.receivedAt, open,
      title: request.items.find((item) => item.status === 'held')?.holdReason || '고객 응답을 기다리고 있어요', target: `${request.id} · ${request.title}` }]
    return []
  })
  // 합의에서 온 실행 항목 (프로젝트 개요의 처리할 일과 같은 원본)
  const state = executionState(snapshot)
  const fromExecution = snapshot.projects.flatMap((project): StatedTask[] => {
    const todo = executionTodo(project.id, state)
    return todo ? [todo as StatedTask] : []
  })
  const all = [...fixedTasks, ...fromRequests, ...fromExecution].filter((task) => inScope(snapshot, task.projectId, scope, filterProjectId))
  return { todo: all.filter((task) => task.state === 'todo'), doing: all.filter((task) => task.state === 'doing'), waiting: all.filter((task) => task.state === 'waiting') }
}

export const buildHomeHistory = (snapshot: UtSnapshot, scope: HomeScope, filterProjectId: string): (UtHistoryEntry & { projectId: string; requestTitle: string })[] =>
  snapshot.history.flatMap((entry) => {
    const request = snapshot.requests.find((item) => item.id === entry.requestId)
    return request && inScope(snapshot, request.projectId, scope, filterProjectId) ? [{ ...entry, projectId: request.projectId, requestTitle: request.title }] : []
  })

/** 프로젝트별 사업 상태. null은 확인하지 못한 값이며 합계에서 빼고 따로 알린다 */
type Facts = { needsCheck: string | null; agreements: Record<HomePeriod, number | null>; freeHours: Record<HomePeriod, number | null>; freeCount: Record<HomePeriod, number | null>; unbilled: number | null; unpaid: number | null }
const facts: Record<string, Facts> = {
  'P-01': { needsCheck: '기준 범위의 투입 기록이 12. 3. 이후 갱신되지 않았어요', agreements: { month: 1, total: 1 }, freeHours: { month: 4, total: 4 }, freeCount: { month: 2, total: 2 }, unbilled: 1, unpaid: 0 },
  'P-02': { needsCheck: null, agreements: { month: 0, total: 1 }, freeHours: { month: 2.5, total: 2.5 }, freeCount: { month: 1, total: 1 }, unbilled: 0, unpaid: 0 },
  'P-03': { needsCheck: null, agreements: { month: 1, total: 2 }, freeHours: { month: 1.5, total: 6 }, freeCount: { month: 1, total: 4 }, unbilled: 1, unpaid: 1 },
  'P-04': { needsCheck: '투입 기록을 확인하지 못했어요', agreements: { month: 0, total: 0 }, freeHours: { month: null, total: null }, freeCount: { month: null, total: null }, unbilled: null, unpaid: null },
}

const sum = (values: (number | null)[]) => {
  const known = values.filter((value): value is number => value !== null)
  return { value: known.length ? known.reduce((total, value) => total + value, 0) : null, unknown: values.length - known.length }
}

export function buildHomeMetrics(snapshot: UtSnapshot, scope: HomeScope, filterProjectId: string, period: HomePeriod) {
  const projects = snapshot.projects.filter((project) => project.status === '진행 중' && inScope(snapshot, project.id, scope, filterProjectId) && facts[project.id])
  const rows = projects.map((project) => ({ project, fact: facts[project.id] }))
  const needsCheck = rows.filter((row) => row.fact.needsCheck)
  return {
    projectCount: projects.length,
    needsCheck: { count: needsCheck.length, reason: needsCheck.length === 1 ? needsCheck[0].fact.needsCheck! : needsCheck.length ? `${needsCheck.map((row) => row.project.name).join(', ')}` : '모든 프로젝트의 기록이 최신이에요', projectId: needsCheck.length === 1 ? needsCheck[0].project.id : '' },
    agreements: sum(rows.map((row) => row.fact.agreements[period])),
    freeHours: sum(rows.map((row) => row.fact.freeHours[period])),
    freeCount: sum(rows.map((row) => row.fact.freeCount[period])),
    unbilled: sum(rows.map((row) => row.fact.unbilled)),
    unpaid: sum(rows.map((row) => row.fact.unpaid)),
    /** 지표를 눌렀을 때 열 프로젝트: 고른 프로젝트가 없으면 대표 프로젝트 */
    focusProjectId: filterProjectId || (projects.some((project) => project.id === 'P-01') ? 'P-01' : projects[0]?.id || ''),
  }
}
