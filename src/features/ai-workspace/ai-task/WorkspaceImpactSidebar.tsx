import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { CheckCircle2, ChevronDown, ChevronUp, ExternalLink, Sparkles } from 'lucide-react'
import type { OrchestrationQuestionDto, OrchestrationView, ProgressEventDto } from '../api/workflow'
import type { BaselineDetail } from '../../documents/api/documents'
import type { ContextCitationSelection } from './ChatEvidenceCard'
import type { ResolvedContractEvidence } from './contractEvidence'
import { DynamicExecutionSteps } from './DynamicExecutionSteps'
import { stepsFromProgressEvents } from './progressDisplay'
import { isActiveTone } from './orchestrationSteps'
import { StageExecutionDetailView } from './StageExecutionDetailView'
import { useResizableWidth } from './useResizableWidth'
import { useStickToBottom } from './useStickToBottom'
import { BotLine, useSidebarChat, WorkspaceSidebarChatComposer, WorkspaceSidebarChatMessages } from './WorkspaceSidebarChat'
import type { ExecutionStepItem } from './orchestrationTypes'
import { WorkspaceQuestionCard, QuestionAnswerHistory, ClarificationAssumptions } from './WorkspaceQuestionCard'

export interface WorkspaceImpactSidebarProps {
  projectId: string
  requestId: string
  crNumber: string
  baseline: BaselineDetail | null
  onOpenEvidenceOverlay: (ev: ResolvedContractEvidence) => void
  onInspectContextCitation?: (selection: ContextCitationSelection) => void
  view: OrchestrationView | null
  runnerBusy: boolean
  steps: ExecutionStepItem[]
  progressEvents?: ProgressEventDto[]
  openOrchQuestions: OrchestrationQuestionDto[]
  displayQuestions: Array<{ id: string; text: string }>
  canAnalyze: boolean
  canApprove: boolean
  reviewSubmitting: boolean
  /** 담당자 판단 누락 등으로 최종 승인을 막는 이유. 없으면 null */
  approvalBlockedReason: string | null
  onFocusPendingJudgment?: () => void
  onAnswerQuestion?: (questionId: string, answer: string, disposition: 'provided' | 'unknown') => Promise<void>
  onSubmitFinalReview: (decision: 'approve' | 'hold' | 'reject') => void
  /** 문의·일정 요청은 견적 확정이 없어 판단 확정을 두지 않는다 (메일 발송으로 확인) */
  hideFinalReview?: boolean
  onOpenOrchestration: () => void
  onOpenChat: () => void
}

export function WorkspaceImpactSidebar({
  projectId,
  requestId,
  crNumber,
  baseline,
  onOpenEvidenceOverlay,
  onInspectContextCitation,
  view,
  runnerBusy,
  steps,
  progressEvents,
  openOrchQuestions,
  displayQuestions,
  canAnalyze,
  canApprove,
  reviewSubmitting,
  approvalBlockedReason,
  onFocusPendingJudgment,
  onAnswerQuestion,
  onSubmitFinalReview,
  hideFinalReview = false,
  onOpenOrchestration,
  onOpenChat,
}: WorkspaceImpactSidebarProps) {
  const chat = useSidebarChat(projectId, requestId)
  // 분석 진행 중(실행 중이거나 진행·지연 중인 단계가 있음)에는 대화 입력을 막는다
  const analyzing = runnerBusy || steps.some((s) => isActiveTone(s.tone))
  const allStepsDone =
    !analyzing &&
    steps.length > 0 &&
    (view?.status === 'completed' || view?.status === 'waiting_final_review') &&
    !steps.some((s) => s.tone === 'error' || s.tone === 'warning')
  const [stepsExpanded, setStepsExpanded] = useState(false)
  const [selectedStepKey, setSelectedStepKey] = useState<string | null>(null)
  const lastSelectedStepRef = useRef<ExecutionStepItem | null>(null)
  const savedScrollTopRef = useRef<number>(0)
  // 항목(단계·질문·초안·대화)이 쌓이면 사이드바를 맨 아래로 따라 내린다. 질문을 보내면 위치와 상관없이 내려간다
  const asideRef = useRef<HTMLElement | null>(null)
  useStickToBottom(asideRef, chat.sending)
  const { width, handleProps } = useResizableWidth(asideRef)

  useEffect(() => {
    setSelectedStepKey(null)
    lastSelectedStepRef.current = null
  }, [requestId])

  const selectedStep = selectedStepKey
    ? stepsFromProgressEvents(steps, progressEvents ?? [], view?.runId).find((s) => s.key === selectedStepKey) ?? lastSelectedStepRef.current
    : null
  if (selectedStep) {
    lastSelectedStepRef.current = selectedStep
  }
  const detailStep = selectedStep ?? lastSelectedStepRef.current
  const isDetailOpen = Boolean(selectedStepKey && detailStep)

  const handleSelectStep = (step: ExecutionStepItem) => {
    savedScrollTopRef.current = asideRef.current?.scrollTop ?? 0
    lastSelectedStepRef.current = step
    setSelectedStepKey(step.key)
    if (asideRef.current) asideRef.current.scrollTop = 0
  }

  const handleBackFromDetail = () => {
    setSelectedStepKey(null)
    const restoreTop = savedScrollTopRef.current
    requestAnimationFrame(() => {
      if (asideRef.current) asideRef.current.scrollTop = restoreTop
    })
  }
  const displaySteps = stepsFromProgressEvents(steps, progressEvents ?? [], view?.runId)
  const activeStep = displaySteps.find((s) => isActiveTone(s.tone))
  const botSummaryText = allStepsDone
    ? 'AI 분석이 완료되었어요.'
    : view?.status === 'waiting_input' || view?.status === 'waiting'
      ? '확인이 필요한 사항이 있어 분석을 잠시 멈췄어요.'
      : activeStep
        ? `${activeStep.title} 단계를 진행하고 있어요.`
        : '고객의 요청 사항을 읽어보고 있어요.'

  return (
    <>
      {/* 폭 조절 손잡이: 사이드바 왼쪽 경계 (넓은 화면에서만 보임) */}
      <div className="wv-aitask-ws__right-resizer" {...handleProps} />
      <aside
        ref={asideRef}
        className="wv-aitask-ws__right"
        aria-label="영향 요약 및 최종 확정"
        style={width != null ? ({ '--aitws-right-w': `${width}px` } as CSSProperties) : undefined}
      >
        <header className="wv-aitask-ws__right-head">
          <span className="wv-aitask-ws__right-brand">
            <Sparkles size={14} aria-hidden="true" />
            Zipper AI
          </span>
          <button
            type="button"
            className="wv-aitask__icon-btn is-small"
            aria-label="AI 대화 화면 열기"
            title="AI 대화"
            onClick={onOpenChat}
          >
            <ExternalLink size={15} />
          </button>
        </header>

        <div className="wv-aitask__slide-viewport">
          <div className={`wv-aitask__slide-track${isDetailOpen ? ' is-detail' : ''}`}>
            <div className={`wv-aitask__slide-pane${isDetailOpen ? ' is-inactive' : ''}`} aria-hidden={isDetailOpen}>
              {/* 실행 단계: 완료 시 기본 접힘, 진행 중·오류 시 자동 펼침 */}
              <section className="wv-aitask-ws__right-block wv-aitask-ws__right-steps">
                <BotLine>
                  {botSummaryText}{' '}
                  <button
                    type="button"
                    className="wv-aitask-ws__bot-link"
                    disabled={!canAnalyze}
                    title={canAnalyze ? undefined : '쓰기 권한 필요 (PM 또는 관리자)'}
                    onClick={onOpenOrchestration}
                  >
                    (상세보기)
                  </button>
                </BotLine>
                {allStepsDone && !stepsExpanded ? (
                  <button
                    type="button"
                    className="wv-aitask-ws__steps-collapse-btn"
                    aria-expanded={false}
                    onClick={() => setStepsExpanded(true)}
                  >
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>{displaySteps.length}단계 실행 완료 · 펼쳐보기</span>
                    <ChevronDown size={14} aria-hidden="true" />
                  </button>
                ) : (
                  <>
                    {allStepsDone && (
                      <button
                        type="button"
                        className="wv-aitask-ws__steps-collapse-btn is-open"
                        aria-expanded={true}
                        onClick={() => setStepsExpanded(false)}
                      >
                        <CheckCircle2 size={14} aria-hidden="true" />
                        <span>{displaySteps.length}단계 실행 완료 · 접기</span>
                        <ChevronUp size={14} aria-hidden="true" />
                      </button>
                    )}
                    <DynamicExecutionSteps
                      steps={displaySteps}
                      headerTitle="실행 단계"
                      hideHeader
                      onSelectStep={handleSelectStep}
                    />
                  </>
                )}
              </section>

              {/* 확인 질문: 답할 질문이 있을 때만 */}
              {(openOrchQuestions.length > 0 || displayQuestions.length > 0) && (
                <section className="wv-aitask-ws__right-block" aria-label="확인 질문 필요">
                  <BotLine>
                    확인이 필요한 질문이 {openOrchQuestions.length || displayQuestions.length}개 있어요. 답변해 주시면 분석을 이어갈게요.
                  </BotLine>
                  {openOrchQuestions.length > 0 && onAnswerQuestion ? (
                    <div className="wv-aitask-ws__question-cards" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      {openOrchQuestions.map((q) => (
                        <WorkspaceQuestionCard
                          key={q.question_id}
                          question={q}
                          canAnswer={canAnalyze && !runnerBusy && view?.status !== 'completed' && view?.status !== 'error'}
                          onAnswer={(answer, disposition) => onAnswerQuestion(q.question_id, answer, disposition)}
                        />
                      ))}
                    </div>
                  ) : (
                    <ul className="wv-aitask-ws__question-list">
                      {displayQuestions.map((q) => (
                        <li key={q.id}>
                          <input type="checkbox" disabled aria-label={q.text} />
                          <span>{q.text}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <QuestionAnswerHistory questions={view?.questions ?? []} />
                  <ClarificationAssumptions assumptions={view?.assumptions ?? []} />
                </section>
              )}

              {/* 최종 검토 버튼: 담당자 최종 검토 대기일 때만 (상태 문구는 실행 단계 마지막 줄과 겹쳐 두지 않는다) */}
              {view?.status === 'waiting_final_review' && !hideFinalReview && (
                <section className="wv-aitask-ws__right-block is-last">
                  {approvalBlockedReason && (
                    onFocusPendingJudgment ? (
                      <button
                        type="button"
                        className="wv-aitask-ws__approval-blocked is-clickable"
                        onClick={onFocusPendingJudgment}
                      >
                        {approvalBlockedReason}
                        <span className="wv-aitask-ws__approval-blocked-link">위치 보기</span>
                      </button>
                    ) : (
                      <p className="wv-aitask-ws__approval-blocked" role="status">
                        {approvalBlockedReason}
                      </p>
                    )
                  )}
                  <div className="wv-aitask-ws__right-btn-pair">
                    <button
                      type="button"
                      className="wv-aitask__btn is-secondary"
                      disabled={!canApprove || reviewSubmitting}
                      title={!canApprove ? '승인 권한이 있는 담당자만 결정할 수 있습니다' : '최종 검토를 보류합니다'}
                      onClick={() => onSubmitFinalReview('hold')}
                    >
                      검토 보류
                    </button>
                    <button
                      type="button"
                      className="wv-aitask__btn is-primary"
                      disabled={!canApprove || reviewSubmitting || !!approvalBlockedReason}
                      title={
                        !canApprove
                          ? '승인 권한이 있는 담당자만 확정할 수 있습니다'
                          : approvalBlockedReason || 'Supervisor 최종 검토를 승인 확정합니다'
                      }
                      onClick={() => onSubmitFinalReview('approve')}
                    >
                      {reviewSubmitting ? '처리 중…' : '판단 확정'}
                    </button>
                  </div>
                </section>
              )}

              {/* AI 대화: AI 대화 화면과 같은 대화. 목록은 맨 아래, 입력창은 사이드바 바닥에 고정 */}
              <WorkspaceSidebarChatMessages
                chat={chat}
                crNumber={crNumber}
                baseline={baseline}
                locked={analyzing}
                onOpenEvidenceOverlay={onOpenEvidenceOverlay}
                onInspectContextCitation={onInspectContextCitation}
              />
            </div>

            <div className={`wv-aitask__slide-pane${!isDetailOpen ? ' is-inactive' : ''}`} aria-hidden={!isDetailOpen}>
              {detailStep && (
                <StageExecutionDetailView
                  projectId={projectId}
                  requestId={requestId}
                  runId={view?.runId}
                  stateRevision={view?.stateRevision}
                  isRunActive={analyzing || view?.status === 'running' || view?.status === 'ready'}
                  step={detailStep}
                  initialEvents={progressEvents}
                  onBack={handleBackFromDetail}
                />
              )}
            </div>
          </div>
        </div>
        {/* 입력창은 사이드바 바닥에 고정 (대화 목록과 함께 스크롤되지 않는다) */}
        {!isDetailOpen && <WorkspaceSidebarChatComposer chat={chat} locked={analyzing} />}
      </aside>
    </>
  )
}
