import { type ChangeRequest } from '../../shared/types/domain'
import { channelLabel, type ChangeRequestListItem, type ChangeRequestSource } from './api/changeRequests'
import { itemJudgmentLabel } from './projectRequests'

const monthDay = (value: string | null | undefined) => value ? value.slice(5, 10).replace('-', '.') : '-'
/* 변경 요청 매핑 — 화면 접수 채널 ↔ BE channel */
/** 목록 항목 → 화면 요청. sources: 상세 응답의 원문 출처(구 백엔드) — 없으면 목록의 출처 필드(#124)를 쓴다 */
export const toRequest = (item: ChangeRequestListItem, sources?: ChangeRequestSource[]): ChangeRequest => {
  const source = sources?.[0]
  const receivedAt = source?.receivedAt || item.receivedAt || null
  const list = sources ? sources.map((value) => ({ channel: value.channel, receivedAt: value.receivedAt })) : item.sources || []
  return {
    id: item.changeRequestId, number: item.crNumber, title: item.aiTitle || item.title, status: item.progressStatus,
    channel: channelLabel(source?.channel || item.channel || undefined), owner: source?.requester || item.requester || '미지정',
    createdAt: item.createdAt, originalText: source?.originalText, analysis: item.scopeSummary?.analysisStatus ?? null, runStatus: item.analysisRunStatus ?? null, favorite: item.favorite ?? false, isNew: item.isNew ?? false, needsReanalysis: item.needsReanalysis ?? null, summary: item.summary ?? null,
    sources: list.map((value) => ({ channel: channelLabel(value.channel), receivedAt: value.receivedAt })),
    date: monthDay(receivedAt || item.createdAt), items: [], itemCount: item.scopeSummary?.totalItems ?? 0,
    reviewCount: item.scopeSummary?.pm ? item.scopeSummary.pm.unclear + item.scopeSummary.pm.unjudged : 0,
    itemRows: item.items?.map((value) => ({ requestItemId: value.requestItemId, displayNo: value.displayNo ?? null, content: value.content, judgment: itemJudgmentLabel(value.pmStatus) })),
    reviewVersionId: item.reviewVersionId,
    intakeReview: item.intake?.reviewRequired ?? false, intakeClassified: !!item.intake, intakeReason: item.intake?.reason ?? null,
    intakeMaskingStatus: item.intake?.maskingStatus, intakeIntent: item.intake?.intent ?? null,
    estimate: item.estimate ?? null, requestKind: item.requestKind ?? null,
  }
}
