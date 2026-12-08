import type { EstimateSummaryResponse } from '../../agreements/api/estimateAgreement'
import type { OrchestrationItemDto, OrchestrationView } from '../api/workflow'

/** 서버 실행이 없을 때 도메인 결과로 만든 임시 실행인지 (#108). 임시 실행은 진행 중이 아니며 재분석할 대상도 없다 */
export const SYNTHETIC_RUN_PREFIX = 'legacy-'
export const isSyntheticRunView = (view: Pick<OrchestrationView, 'runId'> | null | undefined) =>
  Boolean(view?.runId?.startsWith(SYNTHETIC_RUN_PREFIX))

export function buildSyntheticViewFromDomain(
  requestId: string,
  reviewDetail?: {
    reviewStatus?: string | null
    items?: {
      requestItemId: string
      itemType?: string | null
      content?: string | null
      changeKind?: string | null
    }[]
  } | null,
  scopeAnalysis?: {
    scopeAnalysisId?: string
    status?: string
    analyzedAt?: string
    items?: {
      requestItemId: string
      disposition?: string | null
      reason?: string | null
      evidences?: {
        itemEvidenceId: string
        quote?: string | null
      }[]
    }[]
  } | null,
  estimateSummary?: EstimateSummaryResponse | null,
): OrchestrationView | null {
  const hasScope = Boolean(scopeAnalysis && (scopeAnalysis.items?.length ?? 0) > 0)
  const hasEstimate = Boolean(estimateSummary && ((estimateSummary.lines?.length ?? 0) > 0 || estimateSummary.totalMd > 0))
  const hasItems = Boolean(reviewDetail && (reviewDetail.items?.length ?? 0) > 0)

  if (!hasScope && !hasEstimate && !hasItems) return null

  const items: OrchestrationItemDto[] = (reviewDetail?.items && reviewDetail.items.length > 0)
    ? reviewDetail.items.map((it, idx) => ({
        item_id: it.requestItemId,
        display_no: `R${idx + 1}`,
        item_type: it.itemType || 'CHANGE',
        change_kind: it.changeKind || null,
        text: it.content || '요청 항목',
      }))
    : (scopeAnalysis?.items ?? []).map((si, idx) => ({
        item_id: si.requestItemId,
        display_no: `R${idx + 1}`,
        item_type: 'CHANGE',
        change_kind: null,
        text: si.reason || `분석 항목 R${idx + 1}`,
      }))

  const isCompleted = reviewDetail?.reviewStatus === 'APPROVED' || hasScope || hasEstimate

  const estimateLines = (estimateSummary?.lines ?? []).map((line) => ({
    task: line.task || '영향 작업',
    role: line.jobRoleId || 'DEVELOPER',
    md: line.estimatedMd || 0,
    assumption: line.assumptions || '기본 산정',
    item_ids: line.itemIds || [],
  }))

  return {
    runId: `${SYNTHETIC_RUN_PREFIX}${requestId.slice(0, 8)}`,
    status: isCompleted ? 'waiting_final_review' : 'ready',
    action: null,
    reason: null,
    stateRevision: 1,
    items,
    latestScopeAnalysis: scopeAnalysis
      ? {
          status: scopeAnalysis.status || 'READY_FOR_REVIEW',
          assessments: (scopeAnalysis.items ?? []).map((si) => ({
            item_id: si.requestItemId,
            label: (si.disposition || 'in_scope').toLowerCase(),
            rationale: si.reason || '',
            evidence: (si.evidences ?? []).map((e) => ({
              doc_id: 'contract',
              doc_version: 'v1.0',
              section_id: e.itemEvidenceId,
              quote: e.quote || '',
              verified: true,
            })),
          })),
        }
      : undefined,
    estimateSummary: {
      estimates: estimateLines.length > 0
        ? [
            {
              item_ids: estimateLines.flatMap((l) => l.item_ids),
              status: 'COMPLETED',
              lines: estimateLines,
              totals: {
                md: estimateSummary?.totalMd || 0,
                cost: estimateSummary?.totalCost || 0,
                price: estimateSummary?.totalPrice || 0,
              },
            },
          ]
        : [],
      pricing: estimateSummary
        ? {
            total_md: String(estimateSummary.totalMd || 0),
            labor_price: estimateSummary.totalPrice || 0,
            currency: estimateSummary.currency || 'KRW',
            vat_included: false,
          }
        : undefined,
    },
    agentStates: {
      agent1: { status: 'COMPLETED', currentResultId: 'legacy-a1', resultRevision: 1, stale: false },
      agent2: { status: hasScope ? 'COMPLETED' : 'SKIPPED', currentResultId: hasScope ? 'legacy-a2' : null, resultRevision: 1, stale: false },
      agent3: { status: hasEstimate || hasScope ? 'COMPLETED' : 'SKIPPED', currentResultId: hasEstimate ? 'legacy-a3' : null, resultRevision: 1, stale: false },
    },
  }
}
