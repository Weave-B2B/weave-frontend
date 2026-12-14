import { ApiError, api } from '../../shared/api/client'
import { getScopeAnalysis, getOrchestrationStatus, type ReviewDto } from '../ai-workspace/api/workflow'
import { isPendingQuestion } from '../ai-workspace/ai-task/questionAnswer'
import { type OverviewAiState } from './projectOverviewModel'
import { isOpenRequest } from '../requests/statusLabel'
import type { ChangeRequestListItem } from '../requests/api/changeRequests'

type OverviewReads = {
  scope: typeof getScopeAnalysis
  run: typeof getOrchestrationStatus
  review: (projectId: string, requestId: string, reviewId: string, signal: AbortSignal) => Promise<ReviewDto>
}
const reads: OverviewReads = {
  scope: getScopeAnalysis, run: getOrchestrationStatus,
  review: (projectId, requestId, reviewId, signal) => api<ReviewDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/change-requests/${encodeURIComponent(requestId)}/review-versions/${encodeURIComponent(reviewId)}`, { signal }),
}
// Read-only detail lookups, at most three requests being inspected concurrently.
export async function loadOverviewAiStates(projectId: string, requests: ChangeRequestListItem[], signal: AbortSignal, read: OverviewReads = reads): Promise<Record<string, OverviewAiState>> {
  const result: Record<string, OverviewAiState> = {}
  const queue = requests.filter(item => isOpenRequest(item.progressStatus) && item.reviewVersionId)
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
    while (!signal.aborted && cursor < queue.length) {
      const item = queue[cursor++]
      const [scope, review, run] = await Promise.allSettled([
        read.scope(projectId, item.changeRequestId, signal),
        read.review(projectId, item.changeRequestId, item.reviewVersionId!, signal),
        item.analysisRunStatus ? read.run(projectId, item.changeRequestId, signal) : Promise.resolve(null),
      ])
      if (signal.aborted) return
      const currentReview = review.status === 'fulfilled' && review.value.reviewVersionId === item.reviewVersionId ? review.value : null
      const currentIds = new Set(currentReview?.items.map(i => i.requestItemId))
      const currentScope = scope.status === 'fulfilled' && scope.value.reviewVersionId === item.reviewVersionId ? scope.value : null
      const noRun = run.status === 'rejected' && run.reason instanceof ApiError && run.reason.status === 404
      const runFailed = run.status === 'rejected' && !noRun
      const view = run.status === 'fulfilled' ? run.value : null
      const runQuestions = view && !view.runId.startsWith('legacy-')
        ? (view.status === 'completed' || view.status === 'error' ? 0 : (view.questions ?? []).filter(isPendingQuestion).length)
        : null
      result[item.changeRequestId] = {
        evidenceCount: currentScope && currentReview ? currentScope.items.filter(i => currentIds.has(i.requestItemId) && i.evidenceLevel === 'none' && !i.evidences.some(e => !e.excluded && e.locationVerified === true)).length : null,
        questionCount: runFailed ? null : runQuestions ?? (currentReview ? (currentReview.questions ?? []).filter(q => !q.retired && q.questionStatus === 'OPEN').length : null),
        failed: scope.status === 'rejected' || !currentReview || runFailed || (scope.status === 'fulfilled' && scope.value.reviewVersionId !== item.reviewVersionId),
      }
    }
  }))
  return result
}
