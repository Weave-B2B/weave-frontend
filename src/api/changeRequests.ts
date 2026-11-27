/* 변경 요청 (B파트) — 설계 앱(DesignApp) 프로젝트 상세 "요청 목록" 탭용.
 * 요청 항목 분해·범위 분석은 AI(Agent1·3) 단계에서 연결한다. AI 분석 화면(Live*)은 api/workflow.ts를 따로 쓴다. */
import { api, jsonBody } from './client'

export type ChangeRequestListItem = {
  changeRequestId: string; projectId: string; crNumber: string; title: string; priority: string; progressStatus: string
  /** Agent1이 만든 목록용 제목 (공백 포함 20자). 분석 전이면 null, 목록 응답에만 있다 */
  aiTitle?: string | null
  needsReanalysis: boolean | null; createdAt: string; reviewVersionId: string | null
  scopeSummary: { totalItems: number; pm: { unclear: number; unjudged: number } | null; analysisStatus: string | null } | null
  /** 첫 원문 출처·요약과 출처 최대 3건 (#124 백엔드부터, 목록 응답에만 있다) */
  requester?: string | null; channel?: string | null; receivedAt?: string | null; summary?: string | null
  sources?: { channel: string; receivedAt: string }[]
}
export type ChangeRequestSource = { requestSourceId: string; originalText: string; requester: string | null; channel: string; receivedAt: string }
export type ChangeRequestDetail = Omit<ChangeRequestListItem, 'scopeSummary' | 'sources'> & { sources: ChangeRequestSource[] }

const base = (projectId: string) => `/api/v1/projects/${encodeURIComponent(projectId)}/change-requests`

/** 목록 응답은 페이지 형식이 다르다 (items·hasNext) */
export async function listChangeRequests(projectId: string) {
  const values: ChangeRequestListItem[] = []
  for (let page = 0; ; page++) {
    const response = await api<{ items: ChangeRequestListItem[]; hasNext: boolean }>(`${base(projectId)}?page=${page}&size=100`)
    values.push(...response.items)
    if (!response.hasNext) return values
  }
}

export const getChangeRequest = (projectId: string, changeRequestId: string) =>
  api<ChangeRequestDetail>(`${base(projectId)}/${encodeURIComponent(changeRequestId)}`)

export type ChannelCode = 'EMAIL' | 'MEETING' | 'PHONE' | 'MESSENGER' | 'OTHER'
export const createChangeRequest = (projectId: string, values: {
  title: string; originalText: string; channel: ChannelCode; requester: string | null; receivedAt: string; fileObjectIds: string[]
}) => api<{ changeRequestId: string; crNumber: string; progressStatus: string }>(base(projectId), jsonBody({ ...values, priority: 'NORMAL', recipient: null, assigneeMemberId: null }))
