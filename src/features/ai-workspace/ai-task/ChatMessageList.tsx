import { Loader2, Sparkles } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { BaselineDetail } from '../../documents/api/documents'
import type { ChatMessageDto } from '../api/chat'
import { AiStatusBadge } from './aiTaskStatus'
import type { ResolvedContractEvidence } from './contractEvidence'
import { ChatCitationsSection, type ContextCitationSelection } from './ChatEvidenceCard'
import { ChatPresentationSection } from './ChatPresentationCards'
import { resolveParentUserMessage } from './useRequestChat'

/** AI 대화 추천 질문 — AI 대화 화면과 작업 화면 사이드바가 같이 쓴다 */
export const CHAT_SUGGESTIONS = [
  '이번 변경 요청의 핵심은 뭐야?',
  '왜 계약 범위 외로 판단했어?',
  '관련 계약서 조항을 쉽게 설명해 줘.',
  '이번 변경 요청과 관련된 Jira 작업이 있어?',
]

/** AI 대화 말풍선 목록 — AI 대화 화면과 작업 화면 사이드바가 같은 모양으로 쓴다 */
export function ChatMessageList({
  messages,
  loading,
  sending,
  baseline,
  send,
  onOpenEvidenceOverlay,
  onInspectContextCitation,
}: {
  messages: ChatMessageDto[]
  loading: boolean
  sending: boolean
  baseline: BaselineDetail | null
  send: (question: string, retryClientMessageId?: string) => Promise<void>
  onOpenEvidenceOverlay: (ev: ResolvedContractEvidence) => void
  onInspectContextCitation?: (selection: ContextCitationSelection) => void
}) {
  return (
    <>
      {messages.map((msg) => {
        const isUser = msg.role === 'USER'
        return (
          <article
            key={msg.messageId}
            className={`wv-aitask-chat__bubble ${isUser ? 'is-user' : 'is-assistant'}`}
          >
            <header className="wv-aitask-chat__bubble-meta">
              {isUser ? (
                <strong>나</strong>
              ) : (
                <span className="wv-aitask-chat__author">
                  <span className="wv-aitask-chat__avatar" aria-hidden="true">
                    <Sparkles size={12} />
                  </span>
                  <strong>Zipper AI</strong>
                </span>
              )}
              {!isUser && msg.status === 'FAILED' && (
                <AiStatusBadge label="응답 실패" variant="error" />
              )}
              {!isUser && msg.status !== 'FAILED' && msg.groundingStatus === 'INSUFFICIENT_EVIDENCE' && (
                <AiStatusBadge label="추가 확인 필요" variant="warning" />
              )}
              {!isUser && msg.status !== 'FAILED' && msg.groundingStatus === 'OUT_OF_SCOPE' && (
                <AiStatusBadge label="지원 범위 안내" variant="neutral" />
              )}
            </header>
            <div className="wv-aitask-chat__bubble-body">
              {isUser ? (
                <p>{msg.content}</p>
              ) : (
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
              )}
            </div>
            {!isUser && msg.presentation && msg.presentation.length > 0 && (
              <ChatPresentationSection presentation={msg.presentation} />
            )}
            {!isUser && msg.status === 'FAILED' && (() => {
              const parentUser = resolveParentUserMessage(messages, msg)
              if (!parentUser || !parentUser.clientMessageId) return null
              return (
                <div className="wv-aitask-chat__citations">
                  <button
                    type="button"
                    className="wv-aitask__btn is-secondary"
                    disabled={loading || sending}
                    onClick={() => void send(parentUser.content, parentUser.clientMessageId!)}
                  >
                    다시 시도
                  </button>
                </div>
              )
            })()}
            {!isUser && msg.citations && msg.citations.length > 0 && (
              <ChatCitationsSection
                messageId={msg.messageId}
                citations={msg.citations}
                baseline={baseline}
                messageBaselineId={msg.baselineId}
                onOpenEvidenceOverlay={onOpenEvidenceOverlay}
                onInspectContextCitation={onInspectContextCitation}
              />
            )}
          </article>
        )
      })}
      {sending && (
        <article className="wv-aitask-chat__bubble is-assistant is-loading" aria-busy="true">
          <header className="wv-aitask-chat__bubble-meta">
            <span className="wv-aitask-chat__author">
              <span className="wv-aitask-chat__avatar is-pulsing" aria-hidden="true">
                <Sparkles size={12} />
              </span>
              <strong>Zipper AI</strong>
            </span>
          </header>
          <div className="wv-aitask-chat__loading-row">
            <Loader2 size={15} className="wv-aitask-chat__loading-spinner" aria-hidden="true" />
            <span className="wv-aitask-chat__loading-text">답변에 필요한 정보를 확인하고 있어요</span>
            <span className="wv-aitask-chat__loading-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </div>
        </article>
      )}
    </>
  )
}
