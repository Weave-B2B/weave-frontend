import type { ChangeRequestListItem } from '../requests/api/changeRequests'
import { isOpenRequest } from '../requests/statusLabel'

// 요청 수와 요청 항목 수를 섞어 집계하지 않는다.
const isOpenItem = (item: ChangeRequestListItem) => isOpenRequest(item.progressStatus)
export const requestReviewCount = (item: ChangeRequestListItem): number | null => {
  const pm = item.scopeSummary?.pm
  return pm ? pm.unjudged + pm.unclear : null
}
export type AttentionKind = 'reanalysis' | 'review' | 'ai' | 'evidence' | 'questions'
export type OverviewAiState = { evidenceCount: number | null; questionCount: number | null; failed: boolean }
export function attentionKinds(item: ChangeRequestListItem, state?: OverviewAiState): AttentionKind[] {
  if (!isOpenItem(item)) return []
  const kinds: AttentionKind[] = []
  if (item.needsReanalysis) kinds.push('reanalysis')
  if ((requestReviewCount(item) ?? 0) > 0 || ['RECEIVED', 'IN_REVIEW', 'REVIEWING'].includes(item.progressStatus.toUpperCase()) || item.analysisRunStatus === 'WAITING_PM_REVIEW' || item.analysisRunStatus === 'HELD') kinds.push('review')
  if ((requestReviewCount(item) ?? 0) > 0 && item.scopeSummary?.analysisStatus === 'COMPLETED') kinds.push('ai')
  if ((state?.evidenceCount ?? 0) > 0) kinds.push('evidence')
  if ((state?.questionCount ?? 0) > 0 || (state?.questionCount == null && item.analysisRunStatus === 'WAITING_INPUT')) kinds.push('questions')
  return kinds
}
export function overviewModel(requests: ChangeRequestListItem[], states: Record<string, OverviewAiState> = {}) {
  const open = requests.filter(isOpenItem)
  return {
    open,
    attention: open.filter(item => attentionKinds(item, states[item.changeRequestId]).length > 0),
    aiRuns: requests.filter(item => item.analysisRunStatus != null),
    // 생성일은 최근 갱신일이 아니므로 '최근 접수'로만 사용한다.
    latestReceivedAt: requests.map(item => item.receivedAt || item.createdAt).filter(Boolean).sort().pop() ?? null,
    reanalysisCount: open.filter(item => item.needsReanalysis === true).length,
  }
}
