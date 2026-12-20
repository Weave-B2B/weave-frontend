/* 변경 요청 (B파트) — 설계 앱(App) 프로젝트 상세 "요청 목록" 탭용.
 * 요청 항목 분해·범위 분석은 AI(Agent1·3) 단계에서 연결한다. AI 분석 화면(Live*)은 api/workflow.ts를 따로 쓴다. */
import { api, jsonBody } from '../../../shared/api/client'

export type ChangeRequestListItem = {
  changeRequestId: string; projectId: string; crNumber: string; title: string; priority: string; progressStatus: string
  /** Agent1이 만든 목록용 제목 (공백 포함 20자). 분석 전이면 null, 목록 응답에만 있다 */
  aiTitle?: string | null
  /** 요청 종류 (#147): CHANGE 변경요청 · INQUIRY 문의·일정. 목록 응답에만 있고 구 서버면 없다 */
  requestKind?: 'CHANGE' | 'INQUIRY' | null
  needsReanalysis: boolean | null; createdAt: string; reviewVersionId: string | null
  scopeSummary: {
    totalItems: number; pm: { unclear: number; unjudged: number } | null; analysisStatus: string | null
    /** 항목별 최근 담당자 판단·AI 라벨 (검토 버전 항목 순서). 구 백엔드면 없다 */
    items?: { requestItemId: string; pmStatus: string | null; aiLabel: string | null }[]
  } | null
  /** 첫 원문 출처·요약과 출처 최대 3건 (#124 백엔드부터, 목록 응답에만 있다) */
  requester?: string | null; channel?: string | null; receivedAt?: string | null; summary?: string | null
  sources?: { channel: string; receivedAt: string }[]
  /** 현재 검토 버전의 요청 항목(항목 순서)과 최근 담당자 판단 (목록 응답에만 있다) */
  /** displayNo: AI 화면과 같은 항목 번호(R1~). AI 결과에 짝이 없으면 null */
  items?: { requestItemId: string; content: string; pmStatus: string | null; aiLabel: string | null; displayNo?: string | null }[]
  /** AI 분석 실행 상태 (QUEUED·RUNNING이면 진행 중). 실행이 없거나 구 백엔드면 null·없음 */
  analysisRunStatus?: string | null
  /** 로그인 사용자의 즐겨찾기 여부 */
  favorite?: boolean
  /** 로그인 사용자에게 신규 (아직 열지 않은 새 요청). 구 백엔드면 없다 */
  isNew?: boolean
  /** 수집 메일 의도 분류 결과 (#85). 분류하지 않은 요청(수동 등록 등)·구 백엔드면 null·없음 */
  intake?: ChangeRequestIntake | null
  /** 현재 검토 버전의 산정 요약. 산정 전이면 null. totalCost는 프로젝트 PM·회사 관리자에게만 온다 (그 외 null) */
  estimate?: EstimateBrief | null
}
export type EstimateBrief = { totalMd: number; totalHours: number; totalCost: number | null; currency: string | null; confirmed: boolean }
/** intent: CHANGE_REQUEST · INQUIRY · SCHEDULE · ACKNOWLEDGEMENT · OTHER (분류 실패면 null) */
export type MailMaskingStatus = 'MASKED' | 'CHECKED' | 'HELD' | 'OFF' | 'UNKNOWN'
export type ChangeRequestIntake = { intent: string | null; confidence: number | null; reason: string | null; reviewRequired: boolean; maskingStatus?: MailMaskingStatus | null }
export type ChangeRequestSource = { requestSourceId: string; originalText: string; requester: string | null; channel: string; receivedAt: string }
export type ChangeRequestDetail = Omit<ChangeRequestListItem, 'scopeSummary' | 'sources'> & { sources: ChangeRequestSource[] }

const base = (projectId: string) => `/api/v1/projects/${encodeURIComponent(projectId)}/change-requests`

/** 목록 응답은 페이지 형식이 다르다 (items·hasNext). 상태를 주지 않으면 변경요청이 아닌 메일(DISMISSED)은 빠진다 */
export async function listChangeRequests(projectId: string, signal?: AbortSignal, progressStatus?: string) {
  const values: ChangeRequestListItem[] = []
  const status = progressStatus ? `&progressStatus=${encodeURIComponent(progressStatus)}` : ''
  for (let page = 0; ; page++) {
    const response = await api<{ items: ChangeRequestListItem[]; hasNext: boolean }>(`${base(projectId)}?page=${page}&size=100${status}`, { signal })
    values.push(...response.items)
    if (!response.hasNext) return values
  }
}

export const getChangeRequest = (projectId: string, changeRequestId: string) =>
  api<ChangeRequestDetail>(`${base(projectId)}/${encodeURIComponent(changeRequestId)}`)

/** 즐겨찾기 추가·해제 (로그인 사용자 본인) */
export const setChangeRequestFavorite = (projectId: string, changeRequestId: string, favorite: boolean) =>
  api<void>(`${base(projectId)}/${encodeURIComponent(changeRequestId)}/favorite`, { method: favorite ? 'PUT' : 'DELETE' })

/** 변경 요청 삭제 — 휴지통으로 옮긴다 */
/** 요청을 열었다: 신규 알림에서 뺀다 */
export const markChangeRequestViewed = (projectId: string, changeRequestId: string) =>
  api<void>(`${base(projectId)}/${encodeURIComponent(changeRequestId)}/view`, { method: 'PUT' })
/** 사이드바 "변경 요청" 신규 수 (참여 중인 프로젝트 전체) */
export const getNewChangeRequestCount = (signal?: AbortSignal) => api<{ count: number }>('/api/v1/change-requests/new-count', { signal }).then((value) => value.count)
/** 전체 신규 수와 프로젝트별 신규 수 (신규 없는 프로젝트는 빠진다. 구 서버면 byProject가 비어 있다).
 * inquiryByProject: byProject 중 문의·일정 수 (#147, 구 서버면 비어 있다) */
export const getNewChangeRequestCounts = (signal?: AbortSignal) =>
  api<{ count: number; byProject?: Record<string, number>; inquiryByProject?: Record<string, number> }>('/api/v1/change-requests/new-count', { signal })
    .then((value) => ({ count: value.count, byProject: value.byProject ?? {}, inquiryByProject: value.inquiryByProject ?? {} }))

export const deleteChangeRequest = (projectId: string, changeRequestId: string) =>
  api<void>(`${base(projectId)}/${encodeURIComponent(changeRequestId)}`, { method: 'DELETE' })
/** 휴지통 요청. usedInProposal이면 제안·합의 기록 때문에 완전 삭제할 수 없다 */
export type ChangeRequestTrashItem = {
  changeRequestId: string; crNumber: string; title: string; aiTitle: string | null
  requester: string | null; channel: string | null; receivedAt: string | null; deletedAt: string; usedInProposal: boolean
}
export const listRequestTrash = (projectId: string) => api<ChangeRequestTrashItem[]>(`${base(projectId)}/trash`)
export const restoreChangeRequest = (projectId: string, changeRequestId: string) =>
  api<void>(`${base(projectId)}/${encodeURIComponent(changeRequestId)}/restore`, { method: 'POST' })
/** 완전 삭제 — 휴지통 요청만. 되돌릴 수 없다 */
export const purgeChangeRequest = (projectId: string, changeRequestId: string) =>
  api<void>(`${base(projectId)}/${encodeURIComponent(changeRequestId)}/permanent`, { method: 'DELETE' })

/** 수집 메일 분류 확인 (#85) — 제외된 메일 목록, 변경요청 아님으로 제외, 변경요청으로 확정 */
export const listDismissedRequests = (projectId: string) => listChangeRequests(projectId, undefined, 'DISMISSED')
const intakePath = (projectId: string, changeRequestId: string, action: 'dismiss' | 'accept') =>
  `${base(projectId)}/${encodeURIComponent(changeRequestId)}/intake/${action}`
export const dismissIntake = (projectId: string, changeRequestId: string) =>
  api<void>(intakePath(projectId, changeRequestId, 'dismiss'), { method: 'POST' })
/** 확정 후 항목이 없으면 Agent 1 분해를 요청한다 (분해 요청 실패는 확정을 되돌리지 않는다) */
export async function acceptIntake(projectId: string, request: { id: string; reviewVersionId?: string | null; itemCount?: number }) {
  await api<void>(intakePath(projectId, request.id, 'accept'), { method: 'POST' })
  if (!request.reviewVersionId || request.itemCount) return
  await api<unknown>(`${base(projectId)}/${encodeURIComponent(request.id)}/review-versions/${encodeURIComponent(request.reviewVersionId)}/decompositions`, jsonBody({}))
    .catch(() => undefined)
}

export type ChannelCode = 'EMAIL' | 'MEETING' | 'PHONE' | 'MESSENGER' | 'OTHER'
/** 직접 입력 선택지 [표시명, 코드] */
export const channels: [string, ChannelCode][] = [['이메일', 'EMAIL'], ['회의 메모', 'MEETING'], ['전화', 'PHONE'], ['메신저', 'MESSENGER'], ['기타', 'OTHER']]
/** 표시용. GMAIL_AUTO(Gmail 자동 수집)는 직접 입력 선택지에 없으므로 따로 둔다 */
export const channelLabel = (code: string | null | undefined) => code === 'GMAIL_AUTO' ? '이메일(자동)' : channels.find(([, value]) => value === code)?.[0] || code || '-'
export const createChangeRequest = (projectId: string, values: {
  title: string; originalText: string; channel: ChannelCode; requester: string | null; receivedAt: string; fileObjectIds: string[]
}) => api<{ changeRequestId: string; crNumber: string; progressStatus: string }>(base(projectId), jsonBody({ ...values, priority: 'NORMAL', recipient: null, assigneeMemberId: null }))

/** 워크스페이스 전체 변경 요청 (#124, 사이드바 "변경 요청" 통합 수신함). 참여 중인 프로젝트의 요청만 온다 */
export type WorkspaceRequestQuery = { projectIds?: string[]; keyword?: string; progressStatus?: string; sort?: 'NEWEST' | 'OLDEST' }
export type WorkspaceRequestItem = { request: ChangeRequestListItem; projectName: string | null; customerName: string | null }
export async function listWorkspaceRequests(query: WorkspaceRequestQuery, signal?: AbortSignal) {
  const values: WorkspaceRequestItem[] = []
  for (let page = 0; page < 10; page++) {
    const params = new URLSearchParams({ page: String(page), size: '100', sort: query.sort || 'NEWEST' })
    query.projectIds?.forEach((id) => params.append('projectIds', id))
    if (query.keyword?.trim()) params.set('keyword', query.keyword.trim())
    if (query.progressStatus) params.set('progressStatus', query.progressStatus)
    const response = await api<{ items: WorkspaceRequestItem[]; hasNext: boolean }>(`/api/v1/change-requests?${params}`, { signal })
    values.push(...response.items)
    if (!response.hasNext) break
  }
  return values
}
