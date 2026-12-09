import { useContext, useMemo, useRef } from 'react'
import type { ChangeRequestListItem } from '../../requests/api/changeRequests'
import type { BaselineDetail, DocumentSummary } from '../../documents/api/documents'
import type { EstimateSummaryResponse } from '../../agreements/api/estimateAgreement'
import type {
  JudgmentHistoryDto,
  RequestDetailDto,
  ReviewDto,
  ScopeAnalysisDto,
} from '../api/workflow'
import type { AiTaskSubview } from './aiTaskStatus'
import { AiTaskLnbContext } from './AiTaskSharedShell'
import type { PmScopeChoice } from './AiTaskOverlays'
import type { ResolvedContractEvidence } from './contractEvidence'
import type { OrchestrationRunnerSnapshot } from './orchestrationTypes'
import { isSyntheticRunView } from './syntheticView'
import type { MergedWorkspaceItem } from './workspaceItem'
import {
  buildDisplayQuestions,
  buildImpactDisplaySummary,
  buildMergedWorkspaceItems,
  deriveOverallScopeStatus,
} from './workspaceViewModel'
import { WorkspaceQueueSidebar } from './WorkspaceQueueSidebar'
import { WorkspaceAnalysisBanner } from './WorkspaceAnalysisBanner'
import { WorkspaceSourceCard } from './WorkspaceSourceCard'
import { WorkspaceItemsEvidenceSplit } from './WorkspaceItemsEvidenceSplit'
import { WorkspaceJudgmentSection } from './WorkspaceJudgmentSection'
import { WorkspaceImpactSidebar } from './WorkspaceImpactSidebar'

export interface AiWorkspaceViewProps {
  projectId: string
  projectName: string
  customerName: string
  requests: ChangeRequestListItem[]
  selectedRequestId: string
  requestDetail: RequestDetailDto | null
  reviewDetail: ReviewDto | null
  scopeAnalysis: ScopeAnalysisDto | null
  estimateSummary: EstimateSummaryResponse | null
  baseline: BaselineDetail | null
  documents: DocumentSummary[]
  judgmentsByItem: Record<string, JudgmentHistoryDto['judgments']>
  runnerSnapshot: OrchestrationRunnerSnapshot
  canAnalyze: boolean
  canApprove: boolean
  companyRole: string
  projectRole: string | null
  expandOriginalSignal: number
  openHistorySignal: number
  onSelectRequest: (requestId: string) => void
  onStartOrOpenOrchestration: (autoStart: boolean) => void
  onNavigateSubview: (subview: AiTaskSubview, options?: { selectErrorLog?: boolean }) => void
  onOpenImpactEstimate?: () => void
  onOpenEvidenceOverlay: (evidence: ResolvedContractEvidence) => void
  onOpenItemJudgmentOverlay: (item: MergedWorkspaceItem, currentDraft: PmScopeChoice | null) => void
  onOpenStrategyOverlay: () => void
  draftChoices: Record<string, PmScopeChoice>
  savingItemId: string | null
  onConfirmItemJudgment: (item: MergedWorkspaceItem, choice: PmScopeChoice) => void
  onSubmitFinalReview: (decision: 'approve' | 'hold' | 'reject') => void
  reviewSubmitting: boolean
  onAnswerQuestion?: (questionId: string, answer: string, disposition: 'provided' | 'unknown') => Promise<void>
}

export function AiWorkspaceView({
  projectId,
  projectName,
  customerName,
  requests,
  selectedRequestId,
  requestDetail,
  reviewDetail,
  scopeAnalysis,
  estimateSummary,
  baseline,
  documents,
  judgmentsByItem,
  runnerSnapshot,
  canAnalyze,
  canApprove,
  companyRole,
  projectRole,
  expandOriginalSignal,
  openHistorySignal,
  onSelectRequest,
  onStartOrOpenOrchestration,
  onNavigateSubview,
  onOpenImpactEstimate,
  onOpenEvidenceOverlay,
  onOpenItemJudgmentOverlay,
  onOpenStrategyOverlay,
  draftChoices,
  savingItemId,
  onSubmitFinalReview,
  reviewSubmitting,
  onAnswerQuestion,
}: AiWorkspaceViewProps) {
  const lnb = useContext(AiTaskLnbContext)
  const judgmentSectionRef = useRef<HTMLElement>(null)
  const view = runnerSnapshot.view

  const mergedItems = useMemo(
    () => buildMergedWorkspaceItems({ view, reviewDetail, scopeAnalysis, baseline, documents }),
    [view, reviewDetail, scopeAnalysis, baseline, documents],
  )

  const impact = useMemo(
    () => buildImpactDisplaySummary({ view, estimateSummary, canApprove, companyRole, projectRole }),
    [view, estimateSummary, canApprove, companyRole, projectRole],
  )

  const { openOrchQuestions, displayQuestions } = useMemo(
    () => buildDisplayQuestions({ view, reviewDetail }),
    [view, reviewDetail],
  )

  const overallScopeStatus = useMemo(() => deriveOverallScopeStatus(mergedItems), [mergedItems])

  const activeCrItem = requests.find((r) => r.changeRequestId === selectedRequestId)
  const crNumber = requestDetail?.crNumber || activeCrItem?.crNumber || 'CR'
  const crTitle = activeCrItem?.aiTitle || requestDetail?.aiTitle || requestDetail?.title || activeCrItem?.title || '변경 요청'
  const primarySource = requestDetail?.sources?.[0]
  // 가독성: 문장 끝(. ! ? 뒤 공백)마다 줄바꿈. 저장된 요약은 그대로 둔다
  const sourceSummary = (primarySource?.summary || activeCrItem?.summary || '').replace(/([.!?])[ \t]+/g, '$1\n').trim()
  // 첫 원문만 본문으로 쓰고, 이후 원문(메일 회신 등)은 원문 카드에서 따로 보여 준다
  const fullOriginalText = primarySource?.originalText || ''

  const isAnalysisActive =
    runnerSnapshot.busy || ['accepted', 'running', 'delayed', 'retrying'].includes(runnerSnapshot.variant)

  return (
    <div className="wv-aitask-ws">
      {/* Col 2: 좌측 요청 대기열 사이드바 (320px) */}
      <WorkspaceQueueSidebar
        projectId={projectId}
        requests={requests}
        selectedRequestId={selectedRequestId}
        onSelectRequest={onSelectRequest}
      />

      {/* Col 3: 중앙 메인 검토 영역 */}
      <div className="wv-aitask-ws__center-col">
        {lnb}
        <main className="wv-aitask-ws__center">
          {!canAnalyze && (
            <div className="wv-aitask-ws__readonly-bar" role="status">
              <strong>읽기 전용 안내</strong> · 요청 원문·근거·AI 결과·판단 이력은 열람할 수 있습니다. 분석 실행·판단 저장·확정은 프로젝트 PM 또는 워크스페이스 관리자 권한 확인 후 사용할 수 있습니다.
            </div>
          )}

          <div className="wv-aitask-ws__title-row">
            <div>
              <h1 className="wv-aitask__section-title">요청 원문</h1>
              <p className="wv-aitask__muted-caption">
                {crNumber} · {crTitle}
              </p>
            </div>
            <button
              type="button"
              className="wv-aitask__btn is-primary"
              disabled={!canAnalyze || isAnalysisActive}
              title={
                !canAnalyze
                  ? '쓰기 권한 필요 (PM 또는 관리자)'
                  : isAnalysisActive
                    ? 'AI 분석이 진행 중입니다. 끝난 뒤 다시 누르면 그 사이 바꾼 판단·답변이 반영됩니다'
                    : 'Supervisor 단계별 AI 분석을 실행합니다'
              }
              onClick={() => onStartOrOpenOrchestration(true)}
            >
              {!canAnalyze
                ? '쓰기 권한 필요'
                : isAnalysisActive
                  ? '분석 진행 중…'
                  : view && !isSyntheticRunView(view)
                    ? 'AI 재분석 시작'
                    : 'AI 분석 시작'}
            </button>
          </div>

          <WorkspaceAnalysisBanner
            runnerSnapshot={runnerSnapshot}
            mergedItemCount={mergedItems.length}
            openOrchQuestionCount={openOrchQuestions.length}
            onNavigateSubview={onNavigateSubview}
          />

          <WorkspaceSourceCard
            projectId={projectId}
            customerName={customerName}
            crTitle={crTitle}
            requestDetail={requestDetail}
            sourceSummary={sourceSummary}
            fullOriginalText={fullOriginalText}
            expandOriginalSignal={expandOriginalSignal}
          />

          <WorkspaceItemsEvidenceSplit
            mergedItems={mergedItems}
            baseline={baseline}
            onOpenEvidenceOverlay={onOpenEvidenceOverlay}
          />

          <WorkspaceJudgmentSection
            judgmentSectionRef={judgmentSectionRef}
            mergedItems={mergedItems}
            judgmentsByItem={judgmentsByItem}
            draftChoices={draftChoices}
            canAnalyze={canAnalyze}
            savingItemId={savingItemId}
            openHistorySignal={openHistorySignal}
            onOpenEvidenceOverlay={onOpenEvidenceOverlay}
            onOpenItemJudgmentOverlay={onOpenItemJudgmentOverlay}
            onOpenStrategyOverlay={onOpenStrategyOverlay}
          />

          {/* 요청 단위 판단·전략 비교 진입 카드 (2184:22332) */}
          <section className="wv-aitask__card wv-aitask-ws__req-judgment-bar" aria-label="요청 단위 판단 및 전략 비교">
            <div>
              <h2 className="wv-aitask-ws__strategy-title">
                {crNumber} · 대응 전략 비교
                <span className="wv-aitask-ws__preview-tag">준비 중</span>
              </h2>
              <p className="wv-aitask__muted-caption">참고용 시안이며 영향 산정에는 아직 반영되지 않습니다.</p>
            </div>
            <button type="button" className="wv-aitask__btn is-secondary" onClick={onOpenStrategyOverlay}>
              전략 비교 열기
            </button>
          </section>
        </main>
      </div>

      {/* Col 4: 우측 영향·공수·일정 요약 및 확정 사이드바 (360px) */}
      <WorkspaceImpactSidebar
        crNumber={crNumber}
        customerName={customerName}
        projectName={projectName}
        view={view}
        runnerBusy={runnerSnapshot.busy}
        overallScopeStatus={overallScopeStatus}
        impact={impact}
        openOrchQuestions={openOrchQuestions}
        displayQuestions={displayQuestions}
        canAnalyze={canAnalyze}
        canApprove={canApprove}
        reviewSubmitting={reviewSubmitting}
        onOpenImpactEstimate={onOpenImpactEstimate}
        onAnswerQuestion={onAnswerQuestion}
        onSubmitFinalReview={onSubmitFinalReview}
        onScrollToJudgment={() => judgmentSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
        onOpenOrchestration={() => onStartOrOpenOrchestration(false)}
      />
    </div>
  )
}
