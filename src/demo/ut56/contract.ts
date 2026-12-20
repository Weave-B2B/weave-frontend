/* UT(56) 화면 공통 계약 — 업무 현황(home)·프로젝트(projects)·요청 분석(requests) 화면이 같은 props와 같은 데이터 원본을 쓴다.
 * 데이터는 가상의 UT 예시이며 세션(sessionStorage) 안에서만 바뀐다. 실제 API를 부르지 않는다. */

/** UT 가상 기준 시각. 오늘·어제·기한 표시는 이 값으로 계산한다 */
export const UT_NOW = '2026-12-21T11:05:00+09:00'
export const UT_PROJECT_ID = 'P-01'
export const UT_REQUEST_ID = 'CR-042'
export const UT_ME = '김하늘'

export type UtScreen = 'home' | 'projects' | 'requests' | 'opportunities' | 'billing' | 'agreements'
/** 프로젝트 상세 탭 (#/ut/projects?projectId=…&tab=…) */
export type UtProjectTab = 'overview' | 'requests' | 'opportunities' | 'proposal' | 'budget' | 'docs' | 'work'
export const UT_PROJECT_TABS: { id: UtProjectTab; label: string }[] = [
  { id: 'overview', label: '개요' }, { id: 'requests', label: '요청' }, { id: 'opportunities', label: '기회' }, { id: 'proposal', label: '제안·합의' },
  { id: 'budget', label: '예산·정산' }, { id: 'docs', label: '문서·기준선' }, { id: 'work', label: '작업·일정' },
]
/** 어느 화면에서 들어왔는지. 주소에는 이 키만 쓴다 (돌아갈 곳을 고르는 데 쓴다) */
export type UtFrom = 'home' | 'projects' | 'project-overview' | 'project-requests' | 'project-work' | 'requests' | 'opportunities' | 'agreements' | 'billing'
export const UT_FROM_KEYS: UtFrom[] = ['home', 'projects', 'project-overview', 'project-requests', 'project-work', 'requests', 'opportunities', 'billing']

/** 주소 한 곳. 해시는 #/ut/<screen>?projectId=&requestId=&itemId=&opportunityId=&tab=&from= */
export type UtRoute = { screen: UtScreen; projectId?: string; requestId?: string; itemId?: string; opportunityId?: string; tab?: string; from?: UtFrom }

export type UtItemStatus = 'needs-judgment' | 'reviewed' | 'decided' | 'held'
/** 담당자 판단. response는 요청 분석 화면이 정한 대응 키, label은 목록·이력에 그대로 보일 문구 */
export type UtJudgment = { response: string; label: string; note?: string }
export type UtRequestItem = {
  id: string
  title: string
  status: UtItemStatus
  /** 고객 원문 중 이 항목에 해당하는 부분 */
  quote?: string
  judgment?: UtJudgment
  holdReason?: string
}

export type UtRequestStatus = 'analyzing' | 'needs-me' | 'waiting' | 'done'
export const UT_REQUEST_STATUS_LABEL: Record<UtRequestStatus, string> = { analyzing: '분석 중', 'needs-me': '내 확인 필요', waiting: '응답 대기', done: '처리 완료' }
export type UtRequest = {
  id: string
  projectId: string
  title: string
  customer: string
  requester: string
  channel: 'mail' | 'slack' | 'manual'
  /** 수신 시각 (ISO, KST) */
  receivedAt: string
  unread: boolean
  body: string
  /** 항목 집계: counting=집계 중, none=미집계(항목 없음) */
  itemsState: 'ready' | 'counting' | 'none'
  items: UtRequestItem[]
  /** 항목이 없는 요청(집계 중·미집계)의 상태. 항목이 있으면 항목 상태에서 계산한다 */
  baseStatus: UtRequestStatus
}

export type UtProject = {
  id: string
  name: string
  customer: string
  pm: string
  mine: boolean
  status: '진행 중' | '준비 중' | '완료'
  favorite: boolean
  start: string
  end: string
  baseline: string
  /** 기준 범위 실제 투입·계획 공수(h). 확인하지 못한 값은 null (0으로 쓰지 않는다) */
  actualHours: number | null
  plannedHours: number | null
}

export type UtHistoryEntry = {
  id: string
  /** 기록 시각 (ISO). UT 기준 시각에서 순서대로 늘어난다 */
  at: string
  actor: string
  requestId: string
  itemIds: string[]
  kind: 'judge' | 'hold' | 'cancel-hold'
  label: string
  note?: string
}

/** 화면별 복귀 상태(탭·필터·쪽·스크롤·포커스 등). 값의 모양은 저장한 화면이 정한다 */
export type UtReturnState = Record<string, unknown>

/** 합의 결과 기록 (견적 화면이 쓰고 프로젝트·업무 현황이 읽는다). 같은 문서의 새 기록은 앞에 쌓인다 */
export type UtAgreementResult = '합의' | '보류' | '거절'
export type UtAgreementRecord = { docId: string; projectId: string; result: UtAgreementResult; evidence: string; note?: string; at: string }

export type UtSnapshot = {
  projects: UtProject[]
  requests: UtRequest[]
  history: UtHistoryEntry[]
  returnState: Record<string, UtReturnState>
  /** 합의 결과 기록. 최신이 앞 */
  agreements: UtAgreementRecord[]
  /** 화면 전용 임시 값(입력 초안·AI 대화·필터 등). 초기화하면 함께 지워진다 */
  local: Record<string, unknown>
  /** 이미 반영한 판단 이벤트 ID (같은 저장이 두 번 반영되지 않게 한다) */
  appliedEvents: string[]
}

export type UtAction =
  /** eventId가 같으면 한 번만 반영한다. itemIds에 없는 항목은 바꾸지 않는다 */
  | { type: 'judgeItems'; eventId: string; requestId: string; itemIds: string[]; judgment: UtJudgment }
  | { type: 'holdItems'; eventId: string; requestId: string; itemIds: string[]; reason: string }
  | { type: 'cancelHold'; eventId: string; requestId: string; itemIds: string[] }
  /** 기회를 고객 요청으로 연결한다. 같은 ID의 요청이 이미 있으면 바꾸지 않는다 */
  /** 합의 결과를 기록한다. eventId가 같으면 한 번만 반영한다 */
  | { type: 'recordAgreement'; eventId: string; record: UtAgreementRecord }
  | { type: 'linkOpportunity'; eventId: string; opportunityId: string; request: UtRequest }
  | { type: 'markRead'; requestId: string }
  | { type: 'setFavorite'; projectId: string; favorite: boolean }
  | { type: 'saveReturn'; key: string; state: UtReturnState }
  | { type: 'clearReturn'; key: string }
  | { type: 'setLocal'; key: string; value: unknown }
  | { type: 'reset' }

/** 진행자가 켜는 시험 상황. 값은 snapshot.local[key] === true 로 읽고, 초기화하면 모두 꺼진다 */
export const UT_FACILITATOR_FLAGS = [
  { key: 'facilitator.homeMetricsFail', label: '업무 현황 · 사업 상태 조회 실패 (다시 불러올 때)' },
  { key: 'facilitator.workLogFail', label: '프로젝트 · 투입 기록 조회 실패' },
  { key: 'facilitator.judgeSaveFail', label: '요청 분석 · 판단 저장 실패' },
  { key: 'facilitator.reanalyzeFail', label: '요청 분석 · AI 재분석 실패' },
  { key: 'facilitator.quoteApprover', label: '견적 · 승인 권한자(박도윤 팀장)로 보기' },
] as const
export type UtFacilitatorFlag = (typeof UT_FACILITATOR_FLAGS)[number]['key']
export const utFlag = (snapshot: UtSnapshot, key: UtFacilitatorFlag) => snapshot.local[key] === true

/** 요청 분석이 AI 패널을 여는 동안 true로 두면 사이드바가 레일(64)로 접힌다 */
export const UT_SHELL_RAIL_KEY = 'shell.forceRail'

export type UtScreenProps = {
  route: UtRoute
  snapshot: UtSnapshot
  /** replace: 뒤로 가기 기록을 늘리지 않고 주소만 바꾼다 (탭·필터 반영 등) */
  navigate: (next: UtRoute, options?: { replace?: boolean }) => void
  dispatch: (action: UtAction) => void
  /** 브라우저 뒤로 가기. 돌아갈 기록이 없으면 route.from에 해당하는 화면으로 간다 */
  back: () => void
}

/** 요청 상태. 판단이 남은 항목이 하나라도 있으면 요청은 끝나지 않는다 */
export const utRequestStatus = (request: UtRequest): UtRequestStatus => {
  if (request.itemsState !== 'ready' || !request.items.length) return request.baseStatus
  if (request.items.some((item) => item.status === 'needs-judgment')) return 'needs-me'
  if (request.items.some((item) => item.status === 'held')) return 'waiting'
  return 'done'
}
export const utPendingItems = (request: UtRequest) => request.items.filter((item) => item.status === 'needs-judgment')
/** 목록의 항목 수 표기: 3개 · 집계 중 · 미집계 */
export const utItemCountLabel = (request: UtRequest) => request.itemsState === 'counting' ? '집계 중' : request.itemsState === 'none' ? '미집계' : `${request.items.length}개`

const dayKey = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString().slice(0, 10)
const pad = (value: number) => String(value).padStart(2, '0')
/** 받은 때 표기: 오늘이면 시각(10:05), 어제면 '어제', 그 밖은 '11. 16.' */
export const utReceivedLabel = (iso: string) => {
  const kst = new Date(new Date(iso).getTime() + 9 * 3600_000)
  const diff = Math.round((Date.parse(dayKey(UT_NOW)) - Date.parse(dayKey(iso))) / 86_400_000)
  if (diff === 0) return `${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}`
  if (diff === 1) return '어제'
  return `${kst.getUTCMonth() + 1}. ${kst.getUTCDate()}.`
}
/** 12월 21일 10:05 형태 */
export const utDateTimeLabel = (iso: string) => {
  const kst = new Date(new Date(iso).getTime() + 9 * 3600_000)
  return `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일 ${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}`
}
