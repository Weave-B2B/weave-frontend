import { useRef, useState, type CSSProperties } from 'react'
import { Check, ChevronRight, Copy, ExternalLink, Sparkles } from 'lucide-react'
import type { OrchestrationQuestionDto, OrchestrationView } from '../api/workflow'
import type { BaselineDetail } from '../../documents/api/documents'
import type { ResolvedContractEvidence } from './contractEvidence'
import { DynamicExecutionSteps } from './DynamicExecutionSteps'
import { isActiveTone } from './orchestrationSteps'
import { useResizableWidth } from './useResizableWidth'
import { useStickToBottom } from './useStickToBottom'
import { BotLine, useSidebarChat, WorkspaceSidebarChatComposer, WorkspaceSidebarChatMessages } from './WorkspaceSidebarChat'
import type { ExecutionStepItem } from './orchestrationTypes'
import { WorkspaceQuestionCard, QuestionAnswerHistory } from './WorkspaceQuestionCard'

export interface WorkspaceImpactSidebarProps {
  projectId: string
  requestId: string
  crNumber: string
  baseline: BaselineDetail | null
  onOpenEvidenceOverlay: (ev: ResolvedContractEvidence) => void
  view: OrchestrationView | null
  runnerBusy: boolean
  steps: ExecutionStepItem[]
  openOrchQuestions: OrchestrationQuestionDto[]
  displayQuestions: Array<{ id: string; text: string }>
  canAnalyze: boolean
  canApprove: boolean
  reviewSubmitting: boolean
  /** 담당자 판단 누락 등으로 최종 승인을 막는 이유. 없으면 null */
  approvalBlockedReason: string | null
  onAnswerQuestion?: (questionId: string, answer: string, disposition: 'provided' | 'unknown') => Promise<void>
  onSubmitFinalReview: (decision: 'approve' | 'hold' | 'reject') => void
  onOpenOrchestration: () => void
  onOpenChat: () => void
}

export function WorkspaceImpactSidebar({
  projectId,
  requestId,
  crNumber,
  baseline,
  onOpenEvidenceOverlay,
  view,
  runnerBusy,
  steps,
  openOrchQuestions,
  displayQuestions,
  canAnalyze,
  canApprove,
  reviewSubmitting,
  approvalBlockedReason,
  onAnswerQuestion,
  onSubmitFinalReview,
  onOpenOrchestration,
  onOpenChat,
}: WorkspaceImpactSidebarProps) {
  const chat = useSidebarChat(projectId, requestId)
  // 분석 진행 중(실행 중이거나 진행·지연 중인 단계가 있음)에는 대화 입력을 막는다
  const analyzing = runnerBusy || steps.some((s) => isActiveTone(s.tone))
  // 항목(단계·질문·초안·대화)이 쌓이면 사이드바를 맨 아래로 따라 내린다. 질문을 보내면 위치와 상관없이 내려간다
  const asideRef = useRef<HTMLElement | null>(null)
  useStickToBottom(asideRef, chat.sending)
  const { width, handleProps } = useResizableWidth(asideRef)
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

        {/* 실행 단계: 작업 상세 화면과 같은 목록 (스크롤은 사이드바 전체) */}
        <section className="wv-aitask-ws__right-block wv-aitask-ws__right-steps">
          <BotLine>
            고객의 요청 사항을 읽어보고 있어요.{' '}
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
          <DynamicExecutionSteps steps={steps} headerTitle="실행 단계" hideHeader />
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
          </section>
        )}

        {/* 생성된 문서 초안 요약 (존재할 때만 열람 제공) */}
        {Object.entries(view?.documents ?? {}).some(([, d]) => Boolean(d.body?.trim())) && (
          <section className="wv-aitask-ws__right-block">
            <BotLine>고객에게 보낼 안내·합의 초안을 준비했어요. 아직 합의 전 제안이니 확인 후 사용해 주세요.</BotLine>
            <div className="wv-aitask-ws__doc-drafts">
              {Object.entries(view?.documents ?? {})
                .filter(([, doc]) => Boolean(doc.body?.trim()))
                .map(([kind, doc]) => (
                  <details key={kind} className="wv-aitask-ws__doc-detail">
                    <summary>
                      <ChevronRight size={14} className="wv-aitask-ws__doc-chevron" aria-hidden="true" />
                      <span>
                        {doc.subject ||
                          (kind === 'agreement' ? '변경 합의서 초안' : kind === 'scope_reply' ? '범위 확인 회신 초안' : '고객 안내 초안')}
                      </span>
                      <CopyIconButton text={doc.body ?? ''} />
                    </summary>
                    <pre>{doc.body}</pre>
                  </details>
                ))}
            </div>
          </section>
        )}

        {/* 최종 검토 버튼: 담당자 최종 검토 대기일 때만 (상태 문구는 실행 단계 마지막 줄과 겹쳐 두지 않는다) */}
        {view?.status === 'waiting_final_review' && (
          <section className="wv-aitask-ws__right-block is-last">
            {approvalBlockedReason && (
              <p className="wv-aitask-ws__approval-blocked" role="status">
                {approvalBlockedReason}
              </p>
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
        <WorkspaceSidebarChatMessages chat={chat} crNumber={crNumber} baseline={baseline} locked={analyzing} onOpenEvidenceOverlay={onOpenEvidenceOverlay} />
        <WorkspaceSidebarChatComposer chat={chat} locked={analyzing} />
      </aside>
    </>
  )
}

/** 초안 본문 복사 아이콘 버튼 — 토글(summary) 안에 있어 누를 때 펼침/접힘은 막는다 */
function CopyIconButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="wv-aitask__icon-btn is-small wv-aitask-ws__doc-copy"
      aria-label={copied ? '복사됨' : '본문 복사'}
      title={copied ? '복사됨' : '본문 복사'}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1500)
        })
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
    </button>
  )
}
