import { AnalysisProtection } from '../../protection/Protection'
import { useEffect, useRef, useState } from 'react'
import { isPendingQuestion } from './questionAnswer'
import { RunDiagnosticsPanel } from './RunDiagnosticsPanel'
import { rateCardIssueText } from '../../billing/rateCardIssue'
import type { BaselineDetail } from '../../documents/api/documents'
import type { ProjectDetailData } from '../../projects/api/projects'
import { AiStatusBadge, type AiTaskSubview } from './aiTaskStatus'
import { DynamicExecutionSteps } from './DynamicExecutionSteps'
import { StageExecutionDetailView } from './StageExecutionDetailView'
import { stepsFromProgressEvents } from './progressDisplay'
import { WorkspaceQuestionCard, QuestionAnswerHistory, ClarificationAssumptions } from './WorkspaceQuestionCard'
import type { BadgeVariant, ExecutionStepItem, OrchestrationRunnerSnapshot, OrchestrationScreenVariant } from './orchestrationTypes'
import { formatSeoulTimestamp } from '../../../shared/lib/format'

export interface AiOrchestrationViewProps {
  crNumber: string
  crTitle: string
  projectName: string
  baseline: BaselineDetail | null
  projectDetail: ProjectDetailData | null
  snapshot: OrchestrationRunnerSnapshot
  canAnalyze: boolean
  diagnosticsTarget?: { projectId: string; requestId: string }
  canViewDiagnostics?: boolean
  onBack: () => void
  onOpenBaseline: () => void
  onOpenRateCardSettings: () => void
  onNavigateSubview: (subview: AiTaskSubview, options?: { selectErrorLog?: boolean; expandOriginal?: boolean }) => void
  onStartAnalysis: () => void
  onResumeAnalysis: () => void
  onRecalculateAnalysis: (preserveRateCard?: boolean) => void
  onDismissDelay: () => void
  onRequestCancelModal: () => void
  onAnswerQuestion?: (questionId: string, answer: string, disposition: 'provided' | 'unknown') => Promise<void>
}

interface StatusCardConfig {
  toneClass: 'is-neutral' | 'is-info' | 'is-warning' | 'is-error' | 'is-success'
  badgeLabel: string
  badgeVariant: BadgeVariant
  headline: string
  description: string
}

function requiresRateCard(snapshot: OrchestrationRunnerSnapshot): boolean {
  const error = snapshot.errorDetail
  return snapshot.variant === 'failed' && (
    error?.code === 'PROJECT_RATE_CARD_NOT_FOUND' ||
    (error?.code === 'GLOBAL_CONFLICT' &&
      (error.message.includes('프로젝트에 유효한 현재 단가표가 없습니다') ||
        error.message.includes('프로젝트에 속한 단가표를 찾을 수 없습니다')))
  )
}

function getStatusCardConfig(
  variant: OrchestrationScreenVariant,
  snapshot: OrchestrationRunnerSnapshot,
  baseline: BaselineDetail | null,
): StatusCardConfig {
  const view = snapshot.view
  if (variant === 'failed' && snapshot.errorDetail?.code === 'PROJECT_BASELINE_NOT_FOUND') {
    return {
      toneClass: 'is-warning',
      badgeLabel: '기준선 설정 필요',
      badgeVariant: 'warning',
      headline: 'AI 분석 준비가 필요해요',
      description: '아직 프로젝트에 활성화된 계약 기준선이 없어요. 정확한 요청 분석을 위해 계약 문서를 등록하고 기준선을 확정해 주세요!',
    }
  }
  if (requiresRateCard(snapshot)) {
    return {
      toneClass: 'is-warning',
      badgeLabel: '단가표 설정 필요',
      badgeVariant: 'warning',
      headline: 'AI 분석 준비가 필요해요',
      description: '현재 프로젝트에 적용할 수 있는 단가표가 없어요. 정확한 분석을 위해 설정의 단가·산정 메뉴에서 단가표를 등록해 주세요!',
    }
  }
  switch (variant) {
    case 'accepted':
      return {
        toneClass: 'is-neutral',
        badgeLabel: '접수됨',
        badgeVariant: 'neutral',
        headline: '작업을 접수했습니다',
        description:
          '실행을 준비하고 있습니다. 이 화면을 나가도 작업 상태는 GNB의 AI 작업에서 다시 확인할 수 있습니다.',
      }
    case 'running':
      return {
        toneClass: 'is-info',
        badgeLabel: '진행 중',
        badgeVariant: 'info',
        headline: 'AI 분석이 진행 중입니다',
        description:
          '실제 서버에서 시작·완료된 단계만 순서대로 표시합니다. 완료된 단계 결과는 그대로 유지됩니다.',
      }
    case 'delayed':
      return {
        toneClass: 'is-warning',
        badgeLabel: '처리 지연',
        badgeVariant: 'warning',
        headline: '예상보다 오래 걸리고 있습니다',
        description: `작업은 아직 실패하지 않았습니다 (${snapshot.elapsedSec}초 경과). 계속 기다리거나 다음 단계 진행 중단을 요청할 수 있습니다.`,
      }
    case 'retrying':
      return {
        toneClass: 'is-info',
        badgeLabel: `재시도 중 · ${snapshot.attemptCount}번째 시도`,
        badgeVariant: 'info',
        headline: '다시 시도하고 있습니다',
        description:
          '이전 시도의 실패 기록은 실행 기록에 남으며, 이미 완료된 단계 결과는 서버에서 재사용합니다.',
      }
    case 'partial_failure':
      return {
        toneClass: 'is-warning',
        badgeLabel: '일부 결과만 생성',
        badgeVariant: 'warning',
        headline: '일부 결과만 생성되었습니다',
        description:
          '일부 계약 근거 검증 또는 산정 조건에 확인이 필요합니다. 실패·보류 단계만 다시 시도하거나 현재 생성된 결과로 검토할 수 있습니다.',
      }
    case 'failed':
      return {
        toneClass: 'is-error',
        badgeLabel: '실행 실패',
        badgeVariant: 'error',
        headline: '실행 중 오류가 발생했습니다',
        description: `${snapshot.errorDetail?.stageTitle || '분석'} 단계에서 작업이 중단되었습니다. 입력한 요청과 이전 완료 단계 결과는 그대로 유지됩니다.`,
      }
    case 'needs_info': {
      const openQuestions = (view?.questions ?? []).filter(isPendingQuestion)
      const desc =
        openQuestions.length > 0
          ? `기술 오류가 아닙니다. 확인 필요 질문 ${openQuestions.length}건에 대한 담당자 확인 대기 상태입니다. AI Workspace에서 질문 목록과 원문을 확인할 수 있습니다.`
          : view?.reason ||
            (baseline
              ? '담당자 추가 확인이 필요하여 작업이 일시 보류되었습니다.'
              : '기술 오류가 아닙니다. 요청에 연결된 활성 계약 기준선이 없어 분석을 진행하지 못했습니다.')
      return {
        toneClass: 'is-warning',
        badgeLabel: '추가 정보 필요',
        badgeVariant: 'warning',
        headline: '담당자 확인이 필요합니다',
        description: desc,
      }
    }
    case 'cancelled':
      return {
        toneClass: 'is-neutral',
        badgeLabel: '취소됨',
        badgeVariant: 'neutral',
        headline: '작업이 취소되었습니다',
        description:
          '사용자 요청으로 다음 단계 자동 실행을 중단했습니다. 중단 전까지 서버에 커밋된 단계 결과는 보존되며, 다시 분석하거나 이어서 재개할 수 있습니다.',
      }
    case 'completed':
      return {
        toneClass: 'is-success',
        badgeLabel: view?.status === 'completed' ? '완료' : '완료 · 담당자 검토 대기',
        badgeVariant: 'success',
        headline: '분석이 완료되었습니다',
        description:
          'AI 분석 결과는 제안입니다. AI Workspace로 이동해 추출된 항목·계약 근거·공수 산정 결과를 검토하고 담당자 판단을 저장하세요.',
      }
    case 'idle':
    default:
      return {
        toneClass: 'is-neutral',
        badgeLabel: '실행 대기',
        badgeVariant: 'neutral',
        headline: 'AI 분석을 시작할 준비가 되었습니다',
        description:
          'Supervisor 오케스트레이션을 시작하면 요청 항목 추출, 계약 기준선 검토, 공수·금액 산정, 안내 초안 정리가 단계별로 진행됩니다.',
      }
  }
}

/**
 * AI 작업 / 오케스트레이션 / 9개 상태 화면 통합 컴포넌트
 * (접수·준비 중 22456 [오버레이 사본 아티팩트 제거], 진행 중 22615, 처리 지연 22774,
 *  일부 실패 22934, 실행 실패 23094 [+ 오류 상세 카드], 재시도 23270,
 *  추가 정보 필요 23429, 취소됨 23589, 완료 23748)
 */
export function AiOrchestrationView({
  crNumber,
  crTitle,
  projectName,
  baseline,
  projectDetail,
  snapshot,
  canAnalyze,
  diagnosticsTarget,
  canViewDiagnostics = false,
  onBack,
  onOpenBaseline,
  onOpenRateCardSettings,
  onNavigateSubview,
  onStartAnalysis,
  onResumeAnalysis,
  onRecalculateAnalysis,
  onDismissDelay,
  onRequestCancelModal,
  onAnswerQuestion,
}: AiOrchestrationViewProps) {
  const { variant, view, steps, errorDetail } = snapshot
  const baselineRequired = variant === 'failed' && errorDetail?.code === 'PROJECT_BASELINE_NOT_FOUND'
  const rateCardRequired = requiresRateCard(snapshot)
  const workbookChanged = variant === 'failed' &&
    (errorDetail?.code === 'IMPACT_WORKBOOK_CHANGED' || view?.failureCode === 'IMPACT_WORKBOOK_CHANGED')
  const setupRequired = baselineRequired || rateCardRequired
  const card = getStatusCardConfig(variant, snapshot, baseline)
  const progressSteps = stepsFromProgressEvents(steps, snapshot.progressEvents ?? [], view?.runId)
  const visibleSteps = setupRequired
    ? progressSteps.map((step) => step.tone === 'error' ? {
        ...step, tone: 'warning' as const, badgeLabel: '설정 필요', badgeVariant: 'warning' as const,
        summary: rateCardRequired ? '설정에서 유효한 단가표를 등록해 주세요.' : '활성 기준선을 먼저 확정해 주세요.',
      } : step)
    : progressSteps

  const runShortId = view ? view.runId.slice(0, 8) : '신규 작업'
  const runTypeLabel = snapshot.attemptCount > 1 ? `재분석 · ${snapshot.attemptCount}회차` : view ? '요청 분석' : '실행 전'
  const [selectedStepKey, setSelectedStepKey] = useState<string | null>(null)
  const lastSelectedStepRef = useRef<ExecutionStepItem | null>(null)
  useEffect(() => {
    setSelectedStepKey(null)
    lastSelectedStepRef.current = null
  }, [snapshot.requestId])
  const selectedStep = selectedStepKey
    ? visibleSteps.find((s) => s.key === selectedStepKey) ?? lastSelectedStepRef.current
    : null
  if (selectedStep) {
    lastSelectedStepRef.current = selectedStep
  }
  const detailStep = selectedStep ?? lastSelectedStepRef.current
  const isDetailOpen = Boolean(selectedStepKey && detailStep)
  const baselineText = baseline
    ? `기준선 v${baseline.baselineVersionNo}.0 · 문서 ${baseline.documents.length}건`
    : '활성 기준선 없음'
  const rateCardText = projectDetail?.rateCardIssue
    ? `단가표 적용 오류 · ${rateCardIssueText(projectDetail.rateCardIssue)}`
    : projectDetail?.currentRateCard
    ? `단가표 v${projectDetail.currentRateCard.rateCardVersionNo}`
    : '단가표 확인 필요'

  return (
    <div className="wv-aitask-orch">
      {/* 1. 상단 액션 바 */}
      <div className="wv-aitask-orch__topbar">
        <button type="button" className="wv-aitask__btn is-secondary" onClick={onBack}>
          이전 화면
        </button>
        <div className="wv-aitask-orch__topbar-right">
          <button
            type="button"
            className="wv-aitask__btn is-secondary"
            onClick={() => onNavigateSubview('logs', { selectErrorLog: variant === 'failed' })}
          >
            실행 기록
          </button>
          <button
            type="button"
            className="wv-aitask__btn is-secondary"
            onClick={() => onNavigateSubview('runs')}
          >
            실행 목록
          </button>
          <button
            type="button"
            className="wv-aitask__btn is-secondary"
            onClick={() => onNavigateSubview('workspace')}
          >
            AI Workspace로 이동
          </button>
        </div>
      </div>

      {/* 2. 타이틀 영역 */}
      <header className="wv-aitask-orch__header">
        <span className="wv-aitask-orch__sublabel">
          AI 작업 · 작업 {runShortId} · {runTypeLabel}
        </span>
        <div className="wv-aitask-orch__title-row">
          <h1>
            {crNumber} · {crTitle}
          </h1>
          <AiStatusBadge label={card.badgeLabel} variant={card.badgeVariant} />
        </div>
      </header>

      {/* 3. 작업 요약 5등분 메타 바 */}
      <section className="wv-aitask-orch__meta-bar" aria-label="작업 요약 정보">
        <div>
          <span>대상 요청</span>
          <strong>
            {crNumber} · {crTitle}
          </strong>
        </div>
        <div>
          <span>작업 유형</span>
          <strong>요청 분석 · {snapshot.attemptCount > 1 ? '재시도' : '통합 실행'}</strong>
        </div>
        <div>
          <span>참조 기준선</span>
          <strong>{baselineText}</strong>
        </div>
        <div>
          <span>시작 · 요청자</span>
          <strong>{formatSeoulTimestamp(snapshot.view?.runCreatedAt, true)} · {snapshot.view?.runRequesterName || '—'}</strong>
        </div>
        <div>
          <span>종료</span>
          <strong>{snapshot.endedAt || '—'}</strong>
        </div>
      </section>

      {/* 4. 하단 2단 본문 */}
      <div className="wv-aitask-orch__grid">
        <div className="wv-aitask-orch__main-col">
          <AnalysisProtection view={view} />
          <div className="wv-aitask__slide-viewport">
            <div className={`wv-aitask__slide-track${isDetailOpen ? ' is-detail' : ''}`}>
              <div className={`wv-aitask__slide-pane${isDetailOpen ? ' is-inactive' : ''}`} aria-hidden={isDetailOpen}>
                <DynamicExecutionSteps
                  steps={visibleSteps}
                  headerTitle="실행 단계"
                  headerNote={
                    view
                      ? `Supervisor 상태 리비전 #${view.stateRevision} · 확인된 실행 이벤트만 표시`
                      : 'AI 분석을 시작하면 진행 단계가 순서대로 추가됩니다'
                  }
                  onSelectStep={(step) => {
                    lastSelectedStepRef.current = step
                    setSelectedStepKey(step.key)
                  }}
                />
              </div>
              <div className={`wv-aitask__slide-pane${!isDetailOpen ? ' is-inactive' : ''}`} aria-hidden={!isDetailOpen}>
                {detailStep && (
                  <StageExecutionDetailView
                    projectId={diagnosticsTarget?.projectId ?? snapshot.projectId}
                    requestId={diagnosticsTarget?.requestId ?? snapshot.requestId}
                    runId={view?.runId}
                    stateRevision={view?.stateRevision}
                    isRunActive={snapshot.busy || view?.status === 'running' || view?.status === 'ready'}
                    step={detailStep}
                    initialEvents={snapshot.progressEvents}
                    className="is-card"
                    onBack={() => setSelectedStepKey(null)}
                  />
                )}
              </div>
            </div>
          </div>


          {/* 2184:23094 전용 좌측 하단 '오류 상세' 카드 */}
          {variant === 'failed' && (
            <section className="wv-aitask__card wv-aitask-orch__error-card" aria-label="오류 상세">
              <header className="wv-aitask__card-head">
                <h2 className="wv-aitask__card-title">{setupRequired ? '분석 준비 사항' : '오류 상세'}</h2>
                <AiStatusBadge label={setupRequired ? '선행 조건 미충족' : '기술 오류'} variant={setupRequired ? 'warning' : 'error'} />
              </header>
              <dl className="wv-aitask-orch__kv-list is-wide-label">
                <div>
                  <dt>발생 단계</dt>
                  <dd>{errorDetail?.stageTitle || 'AI 작업 실행 단계'}</dd>
                </div>
                <div>
                  <dt>사용자 안내</dt>
                  <dd>{baselineRequired ? '활성 계약 기준선이 없어 AI 분석을 시작하지 못했어요.' : rateCardRequired ? '현재 적용 가능한 단가표가 없어 AI 분석을 시작하지 못했어요.' : errorDetail?.message || view?.reason || '서버 요청 처리 중 오류가 발생했습니다.'}</dd>
                </div>
                <div>
                  <dt>다시 시도</dt>
                  <dd>
                    {baselineRequired
                      ? '계약 문서를 등록하고 기준선을 확정한 뒤 AI 분석을 다시 실행해 주세요.'
                      : rateCardRequired
                        ? '설정의 단가·산정 메뉴에서 유효한 단가표를 등록한 뒤 AI 분석을 다시 실행해 주세요.'
                      : workbookChanged
                        ? '현재 승인 자료로 재산정해 주세요. 기존 단가표와 완료된 이전 단계는 유지됩니다.'
                      : errorDetail?.retryable !== false
                        ? '가능 · 완료된 이전 단계 결과는 서버에서 유지됩니다'
                        : '설정·권한을 확인한 뒤 다시 시도해 주세요'}
                  </dd>
                </div>
                <div>
                  <dt>오류 코드</dt>
                  <dd>
                    {errorDetail?.code || 'RUN_FAILED'}
                    {errorDetail?.status ? ` (HTTP ${errorDetail.status})` : ''}
                  </dd>
                </div>
              </dl>
            </section>
          )}
          {diagnosticsTarget && view && <RunDiagnosticsPanel {...diagnosticsTarget}
            runId={view.runId} revision={view.stateRevision} allowed={canViewDiagnostics}
            view={view} variant={variant} errorDetail={errorDetail} elapsedSec={snapshot.elapsedSec}
            hasBaseline={Boolean(baseline && baseline.documents.length > 0)} />}
        </div>

        <aside className="wv-aitask-orch__side-col">
          {/* 우측 상단 현재 상태 강조 카드 */}
          <section className={`wv-aitask-orch__status-card ${card.toneClass}`} aria-label="현재 상태 안내">
            <div>
              <AiStatusBadge label={card.badgeLabel} variant={card.badgeVariant} />
            </div>
            <h2>{card.headline}</h2>
            <p>{card.description}</p>

            <div className="wv-aitask-orch__status-actions">
              {(variant === 'accepted' || variant === 'running' || variant === 'retrying') && (
                <button type="button" className="wv-aitask__btn is-secondary" onClick={onRequestCancelModal}>
                  취소 요청
                </button>
              )}

              {variant === 'delayed' && (
                <>
                  <button type="button" className="wv-aitask__btn is-secondary" onClick={onDismissDelay}>
                    계속 기다리기
                  </button>
                  <button type="button" className="wv-aitask__btn is-secondary" onClick={onRequestCancelModal}>
                    취소 요청
                  </button>
                </>
              )}

              {variant === 'partial_failure' && (
                <>
                  <button
                    type="button"
                    className="wv-aitask__btn is-secondary"
                    onClick={() => onNavigateSubview('workspace')}
                  >
                    일부 결과로 검토
                  </button>
                  <button
                    type="button"
                    className="wv-aitask__btn is-primary"
                    disabled={!canAnalyze || snapshot.busy}
                    onClick={onResumeAnalysis}
                  >
                    실패 단계 다시 시도
                  </button>
                </>
              )}

              {baselineRequired && (
                <button type="button" className="wv-aitask__btn is-primary" onClick={onOpenBaseline}>
                  기준선 설정하기
                </button>
              )}

              {rateCardRequired && (
                <button type="button" className="wv-aitask__btn is-primary" onClick={onOpenRateCardSettings}>
                  단가표 설정하기
                </button>
              )}

              {workbookChanged && (
                <button type="button" className="wv-aitask__btn is-primary"
                  disabled={!canAnalyze || snapshot.busy} onClick={() => onRecalculateAnalysis(true)}>
                  현재 승인 자료로 재산정
                </button>
              )}
              {variant === 'failed' && !setupRequired && !workbookChanged && (
                <button
                  type="button"
                  className="wv-aitask__btn is-primary"
                  disabled={!canAnalyze || snapshot.busy}
                  onClick={view ? onResumeAnalysis : onStartAnalysis}
                >
                  다시 시도
                </button>
              )}

              {variant === 'needs_info' && (
                <>
                  <button
                    type="button"
                    className="wv-aitask__btn is-secondary"
                    onClick={() => onNavigateSubview('workspace', { expandOriginal: true })}
                  >
                    요청 원문 보기
                  </button>
                  <button
                    type="button"
                    className="wv-aitask__btn is-primary"
                    disabled
                    title="문서·기준선 지정 화면(06 · 문서·기준선)은 본 화면 범위 외입니다. 프로젝트 상세의 문서 기준 탭을 이용해 주세요."
                  >
                    근거 문서 지정
                  </button>
                </>
              )}

              {variant === 'cancelled' && (
                <>
                  {view && (
                    <button
                      type="button"
                      className="wv-aitask__btn is-secondary"
                      disabled={!canAnalyze || snapshot.busy}
                      onClick={onResumeAnalysis}
                    >
                      이어서 진행
                    </button>
                  )}
                  <button
                    type="button"
                    className="wv-aitask__btn is-primary"
                    disabled={!canAnalyze || snapshot.busy}
                    onClick={onStartAnalysis}
                  >
                    다시 분석
                  </button>
                </>
              )}

              {variant === 'completed' && (
                <>
                  <button
                    type="button"
                    className="wv-aitask__btn is-primary"
                    onClick={() => onNavigateSubview('workspace')}
                  >
                    결과 검토하기
                  </button>
                  <button
                    type="button"
                    className="wv-aitask__btn is-secondary"
                    disabled={!canAnalyze || snapshot.busy}
                    onClick={() => onRecalculateAnalysis()}
                  >
                    산정 재계산
                  </button>
                </>
              )}

              {variant === 'idle' && (
                <button
                  type="button"
                  className="wv-aitask__btn is-primary"
                  disabled={!canAnalyze || snapshot.busy}
                  onClick={onStartAnalysis}
                >
                  {canAnalyze ? 'AI 분석 시작' : '쓰기 권한 필요'}
                </button>
              )}
            </div>
          </section>

          {/* 추가 정보 필요 노란색 박스 하단 확인 질문 카드 (사용자 요구사항: 2번 질문창을 3번째 사진의 추가 정보 필요 노란색 박스 하단에 표시) */}
          {view?.status !== 'completed' && (view?.questions ?? []).filter(isPendingQuestion).length > 0 && (
            <section
              className="wv-aitask__card"
              aria-label="확인 질문 필요"
              style={{ marginTop: 12 }}
            >
              <h3 className="wv-aitask__card-title" style={{ fontSize: '14px', marginBottom: 12 }}>
                확인 질문 필요 ({(view?.questions ?? []).filter(isPendingQuestion).length})
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {(view?.questions ?? [])
                  .filter(isPendingQuestion)
                  .map((q) => (
                    <WorkspaceQuestionCard
                      key={q.question_id}
                      question={q}
                      canAnswer={canAnalyze && !snapshot.busy && view?.status !== 'completed' && view?.status !== 'error'}
                      onAnswer={(ans, disp) =>
                        onAnswerQuestion?.(q.question_id, ans, disp) ?? Promise.resolve()
                      }
                    />
                  ))}
              </div>
            </section>
          )}

          <QuestionAnswerHistory questions={view?.questions ?? []} />
          <ClarificationAssumptions assumptions={view?.assumptions ?? []} />
          {/* 우측 공통 Card · 작업 대상 */}
          <section className="wv-aitask__card" aria-label="작업 대상">
            <h2 className="wv-aitask__card-title">작업 대상</h2>
            <dl className="wv-aitask-orch__kv-list">
              <div>
                <dt>요청</dt>
                <dd>
                  {crNumber} · {crTitle}
                </dd>
              </div>
              <div>
                <dt>프로젝트</dt>
                <dd>{projectName}</dd>
              </div>
              <div>
                <dt>근거 문서</dt>
                <dd>
                  {baseline && baseline.documents.length > 0
                    ? baseline.documents.map((d) => `${d.documentTitle}${d.documentVersionNo != null ? ` v${d.documentVersionNo}.0` : ''}`).join(', ')
                    : '연결된 기준선 문서 없음'}
                </dd>
              </div>
            </dl>
            <div className="wv-aitask-orch__card-foot">
              <button
                type="button"
                className="wv-aitask__btn is-secondary"
                onClick={() => onNavigateSubview('workspace', { expandOriginal: true })}
              >
                요청 원문 보기
              </button>
            </div>
          </section>

          {/* 우측 공통 Card · 연동 의존성 */}
          <section className="wv-aitask__card" aria-label="연동 의존성">
            <h2 className="wv-aitask__card-title">연동 의존성</h2>
            <dl className="wv-aitask-orch__kv-list">
              <div>
                <dt>참조 기준선</dt>
                <dd>{baselineText}</dd>
              </div>
              <div>
                <dt>단가 기준</dt>
                <dd>{rateCardText}</dd>
              </div>
              <div>
                <dt>에이전트</dt>
                <dd>
                  {view
                    ? `A1 ${view.agentStates?.agent1?.status ?? '—'} · A2 ${view.agentStates?.agent2?.status ?? '—'} · A3 ${view.agentStates?.agent3?.status ?? '—'}`
                    : '실행 전'}
                </dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  )
}
