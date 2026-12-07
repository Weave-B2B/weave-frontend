import { ExternalLink } from 'lucide-react'
import type { OrchestrationQuestionDto, OrchestrationView } from '../api/workflow'
import type { ImpactDisplaySummary } from './workspaceViewModel'
import { WorkspaceQuestionCard, QuestionAnswerHistory } from './WorkspaceQuestionCard'

export interface WorkspaceImpactSidebarProps {
  crNumber: string
  customerName: string
  projectName: string
  view: OrchestrationView | null
  runnerBusy: boolean
  overallScopeStatus: string
  impact: ImpactDisplaySummary
  openOrchQuestions: OrchestrationQuestionDto[]
  displayQuestions: Array<{ id: string; text: string }>
  canAnalyze: boolean
  canApprove: boolean
  reviewSubmitting: boolean
  onOpenImpactEstimate?: () => void
  onAnswerQuestion?: (questionId: string, answer: string, disposition: 'provided' | 'unknown') => Promise<void>
  onSubmitFinalReview: (decision: 'approve' | 'hold' | 'reject') => void
  onScrollToJudgment: () => void
  onOpenOrchestration: () => void
}

export function WorkspaceImpactSidebar({
  crNumber,
  customerName,
  projectName,
  view,
  runnerBusy,
  overallScopeStatus,
  impact,
  openOrchQuestions,
  displayQuestions,
  canAnalyze,
  canApprove,
  reviewSubmitting,
  onOpenImpactEstimate,
  onAnswerQuestion,
  onSubmitFinalReview,
  onScrollToJudgment,
  onOpenOrchestration,
}: WorkspaceImpactSidebarProps) {
  return (
    <aside className="wv-aitask-ws__right" aria-label="영향 요약 및 최종 확정">
      <header className="wv-aitask-ws__right-head">
        <span>
          {crNumber} · {customerName || projectName}
        </span>
        {onOpenImpactEstimate && (
          <button
            type="button"
            className="wv-aitask__icon-btn is-small"
            aria-label="영향·견적 상세 화면 열기"
            title="영향·견적 · 최종 디자인 화면으로 이동"
            onClick={onOpenImpactEstimate}
          >
            <ExternalLink size={15} />
          </button>
        )}
      </header>

      <section className="wv-aitask-ws__right-block">
        <dl className="wv-aitask-ws__impact-dl">
          <div>
            <dt>상태</dt>
            <dd>
              <strong>{overallScopeStatus}</strong>
              <small>{view?.reason || '원문 및 계약 근거 대조 기준'}</small>
            </dd>
          </div>
          <div>
            <dt>공수 계산</dt>
            <dd>
              <strong>{impact.totalHoursText}</strong>
              {impact.groupLinesSummary.length > 0 ? (
                <ul className="wv-aitask-ws__sublines">
                  {impact.groupLinesSummary.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              ) : (
                <small>서버 공식 단가·공수 산정 값</small>
              )}
            </dd>
          </div>
          <div>
            <dt>납기 영향</dt>
            <dd>
              <strong>{impact.scheduleText}</strong>
              <small>{impact.scheduleSubText}</small>
            </dd>
          </div>
          <div>
            <dt>원가 영향</dt>
            <dd>
              <strong>{impact.costText}</strong>
              <small>{impact.canViewCosts ? `제안 공급가액 ${impact.supplyText}` : 'PM·승인권자만 내부 원가 열람 가능'}</small>
            </dd>
          </div>
        </dl>
      </section>

      {/* 확인 질문 필요 블록 (고도화된 Clarifier 질문 인라인 답변 폼) */}
      <section className="wv-aitask-ws__right-block" aria-label="확인 질문 필요">
        <h3 className="wv-aitask-ws__right-subtitle">
          확인 질문 필요 {openOrchQuestions.length > 0 ? `(${openOrchQuestions.length})` : displayQuestions.length > 0 ? `(${displayQuestions.length})` : ''}
        </h3>
        {openOrchQuestions.length === 0 && displayQuestions.length === 0 ? (
          <p className="wv-aitask__muted-caption" role="status">
            {view?.status === 'waiting_input'
              ? '확인 대기 상태이지만 질문이 조회되지 않았습니다. 실행 상세에서 최신 상태와 보류 사유를 확인해 주세요.'
              : view?.status === 'waiting' && view.reason
                ? `표시할 질문이 없습니다. ${view.reason}`
                : '현재 미해결 확인 질문이 없습니다.'}
          </p>
        ) : openOrchQuestions.length > 0 && onAnswerQuestion ? (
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
      </section>

      {/* 생성된 문서 초안 요약 (존재할 때만 열람 제공) */}
      {Object.entries(view?.documents ?? {}).some(([, d]) => Boolean(d.body?.trim())) && (
        <section className="wv-aitask-ws__right-block">
          <h3 className="wv-aitask-ws__right-subtitle">AI 안내·합의 초안 (미합의 제안)</h3>
          <div className="wv-aitask-ws__doc-drafts">
            {Object.entries(view?.documents ?? {})
              .filter(([, doc]) => Boolean(doc.body?.trim()))
              .map(([kind, doc]) => (
                <details key={kind} className="wv-aitask-ws__doc-detail">
                  <summary>
                    {doc.subject ||
                      (kind === 'agreement' ? '변경 합의서 초안' : kind === 'scope_reply' ? '범위 확인 회신 초안' : '고객 안내 초안')}
                  </summary>
                  <pre>{doc.body}</pre>
                </details>
              ))}
          </div>
        </section>
      )}

      {/* 최종 담당자 판단 확정 블록 (Human confirmation) */}
      <section className="wv-aitask-ws__right-block is-last">
        <div className="wv-aitask-ws__confirm-copy">
          <strong>
            {view?.status === 'completed'
              ? 'Supervisor 최종 검토 승인 완료'
              : view?.status === 'waiting_final_review'
                ? 'AI 검토 완료 · 담당자 최종 검토 대기'
                : 'AI 검토 제안 · 최종 판단 전'}
          </strong>
          <p>원문과 계약 근거를 확인한 뒤 검토자가 판단을 확정합니다.</p>
        </div>

        {view?.status === 'waiting_final_review' ? (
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
              disabled={!canApprove || reviewSubmitting}
              title={!canApprove ? '승인 권한이 있는 담당자만 확정할 수 있습니다' : 'Supervisor 최종 검토를 승인 확정합니다'}
              onClick={() => onSubmitFinalReview('approve')}
            >
              {reviewSubmitting ? '처리 중…' : '판단 확정'}
            </button>
          </div>
        ) : (
          <div className="wv-aitask-ws__right-btn-pair">
            <button
              type="button"
              className="wv-aitask__btn is-secondary"
              onClick={onScrollToJudgment}
            >
              판단 수정
            </button>
            <button
              type="button"
              className="wv-aitask__btn is-primary"
              disabled={!canAnalyze}
              onClick={onOpenOrchestration}
            >
              작업 상세
            </button>
          </div>
        )}
      </section>
    </aside>
  )
}
