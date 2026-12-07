import { AiStatusBadge, type AiTaskSubview } from './aiTaskStatus'
import type { OrchestrationRunnerSnapshot } from './orchestrationTypes'

export interface WorkspaceAnalysisBannerProps {
  runnerSnapshot: OrchestrationRunnerSnapshot
  mergedItemCount: number
  openOrchQuestionCount: number
  onNavigateSubview: (subview: AiTaskSubview, options?: { selectErrorLog?: boolean }) => void
}

export function WorkspaceAnalysisBanner({
  runnerSnapshot,
  mergedItemCount,
  openOrchQuestionCount,
  onNavigateSubview,
}: WorkspaceAnalysisBannerProps) {
  const v = runnerSnapshot.variant
  const view = runnerSnapshot.view
  const activeStep = runnerSnapshot.steps[runnerSnapshot.steps.length - 1]

  const renderStatusRow = () => {
    if (v === 'running' || v === 'accepted' || v === 'delayed' || v === 'retrying') {
      return (
        <div className="wv-aitask-ws__status-row">
          <AiStatusBadge
            label={v === 'delayed' ? '처리 지연' : v === 'retrying' ? '재시도 중' : '진행 중'}
            variant={v === 'delayed' ? 'warning' : 'info'}
          />
          <span className="wv-aitask-ws__status-label">현재 단계</span>
          <span className="wv-aitask-ws__status-desc">
            {activeStep ? `${activeStep.title} · ${activeStep.summary}` : 'Supervisor 분석이 진행 중입니다'}
          </span>
          <div className="wv-aitask-ws__status-actions">
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('orchestration')}>
              실행 상세
            </button>
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('logs')}>
              실행 기록
            </button>
          </div>
        </div>
      )
    }
    if (v === 'needs_info') {
      return (
        <div className="wv-aitask-ws__status-row">
          <AiStatusBadge label="추가 정보 필요" variant="warning" />
          <span className="wv-aitask-ws__status-label">사유</span>
          <span className="wv-aitask-ws__status-desc">
            {view?.reason ||
              (openOrchQuestionCount > 0
                ? `담당자 확인 질문 ${openOrchQuestionCount}건 대기 중`
                : '추가 계약 근거 또는 담당자 확인이 필요합니다')}
          </span>
          <div className="wv-aitask-ws__status-actions">
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('orchestration')}>
              작업 상세
            </button>
          </div>
        </div>
      )
    }
    if (v === 'failed') {
      return (
        <div className="wv-aitask-ws__status-row">
          <AiStatusBadge label="실행 실패" variant="error" />
          <span className="wv-aitask-ws__status-label">오류</span>
          <span className="wv-aitask-ws__status-desc">
            {runnerSnapshot.errorDetail?.message || view?.reason || 'AI 분석 중 오류가 발생했습니다. 원문은 계속 확인할 수 있습니다.'}
          </span>
          <div className="wv-aitask-ws__status-actions">
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('orchestration')}>
              작업 상세
            </button>
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('logs', { selectErrorLog: true })}>
              실행 기록
            </button>
          </div>
        </div>
      )
    }
    if (v === 'completed' || v === 'partial_failure') {
      const doneText =
        view?.status === 'completed'
          ? `항목 ${mergedItemCount}건 최종 검토 승인 완료`
          : `항목 ${mergedItemCount}건 분석 완료 · 담당자 검토 대기`
      return (
        <div className="wv-aitask-ws__status-row">
          <AiStatusBadge
            label={v === 'partial_failure' ? '일부 결과만 생성' : '분석 완료'}
            variant={v === 'partial_failure' ? 'warning' : 'success'}
          />
          <span className="wv-aitask-ws__status-label">결과</span>
          <span className="wv-aitask-ws__status-desc">{doneText}</span>
          <div className="wv-aitask-ws__status-actions">
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('orchestration')}>
              작업 상세
            </button>
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('logs')}>
              실행 기록
            </button>
          </div>
        </div>
      )
    }
    return (
      <div className="wv-aitask-ws__status-row">
        <AiStatusBadge label={mergedItemCount > 0 ? '검토 버전 조회됨' : '분석 전'} variant="neutral" />
        <span className="wv-aitask-ws__status-label">상태</span>
        <span className="wv-aitask-ws__status-desc">
          {mergedItemCount > 0
            ? `등록된 항목 ${mergedItemCount}건 · 상단 'AI 분석 시작'으로 통합 오케스트레이션을 실행할 수 있습니다`
            : '아직 실행된 Supervisor 분석 기록이 없습니다. AI 분석 시작으로 단계별 분석을 실행하세요.'}
        </span>
        <div className="wv-aitask-ws__status-actions">
          <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('orchestration')}>
            작업 상세
          </button>
        </div>
      </div>
    )
  }

  return (
    <section className="wv-aitask-ws__ai-banner" aria-label="AI 분석 상태">
      <div className="wv-aitask-ws__ai-banner-top">
        <strong>AI 분석</strong>
        <span>AI 결과는 제안이며, 담당자가 판단하기 전까지 확정되지 않습니다.</span>
      </div>
      {renderStatusRow()}
    </section>
  )
}
