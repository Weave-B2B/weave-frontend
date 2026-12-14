import { useState, type ReactNode } from 'react'
import { Loader2, SendHorizontal, Sparkles } from 'lucide-react'
import type { BaselineDetail } from '../../documents/api/documents'
import type { ContextCitationSelection } from './ChatEvidenceCard'
import { CHAT_SUGGESTIONS, ChatMessageList } from './ChatMessageList'
import type { ResolvedContractEvidence } from './contractEvidence'
import { useRequestChat } from './useRequestChat'

/**
 * 작업 화면 사이드바 대화. AI 대화 화면과 같은 요청별 대화(서버 저장)를 쓰므로 양쪽에서 같은 대화가 보인다.
 * 대화 목록은 사이드바 맨 아래, 입력창은 사이드바 바닥에 고정한다(입력창은 사이드바의 직계 자식이어야 고정된다).
 */
export function useSidebarChat(projectId: string, requestId: string) {
  return useRequestChat(projectId, requestId)
}

export function WorkspaceSidebarChatMessages({
  chat,
  crNumber,
  baseline,
  locked = false,
  onOpenEvidenceOverlay,
  onInspectContextCitation,
}: {
  chat: ReturnType<typeof useRequestChat>
  crNumber: string
  baseline: BaselineDetail | null
  /** 분석 진행 중이면 추천 질문도 누를 수 없다 */
  locked?: boolean
  onOpenEvidenceOverlay: (ev: ResolvedContractEvidence) => void
  onInspectContextCitation?: (selection: ContextCitationSelection) => void
}) {
  const { messages, loading, sending, error, canRetry, send, retry } = chat
  // 대화가 없으면 AI 대화 화면과 같은 추천 질문을 보여 준다
  if (!messages.length && !sending && !error) {
    if (loading) return null
    return (
      <section className="wv-aitask-ws__right-block wv-aitask-ws__right-chat" aria-label="AI 대화">
        <BotLine>{crNumber}에 대해 궁금한 점이 있으면 편하게 물어보세요.</BotLine>
        <div className="wv-aitask-chat__suggestions">
          {CHAT_SUGGESTIONS.map((q) => (
            <button key={q} type="button" className="wv-aitask__chip" disabled={locked} onClick={() => void send(q)}>
              {q}
            </button>
          ))}
        </div>
      </section>
    )
  }

  return (
    <section className="wv-aitask-ws__right-block wv-aitask-ws__right-chat" aria-label="AI 대화">
      {(messages.length > 0 || sending) && (
        <div className="wv-aitask-chat__timeline" role="log" aria-live="polite">
          <ChatMessageList
            messages={messages}
            loading={loading}
            sending={sending}
            baseline={baseline}
            send={send}
            onOpenEvidenceOverlay={onOpenEvidenceOverlay}
            onInspectContextCitation={onInspectContextCitation}
          />
        </div>
      )}
      {error && (
        <div className="wv-aitask-chat__error" role="alert">
          <span>{error || '답변을 불러오는 중 문제가 생겼어요. 다시 시도해 주세요.'}</span>
          {canRetry && (
            <button type="button" className="wv-aitask__btn is-secondary" onClick={retry} disabled={sending}>
              다시 시도
            </button>
          )}
        </div>
      )}
    </section>
  )
}

export function WorkspaceSidebarChatComposer({
  chat,
  locked = false,
}: {
  chat: ReturnType<typeof useRequestChat>
  /** 분석 진행 중이면 입력·전송을 막는다 */
  locked?: boolean
}) {
  const { loading, sending, send } = chat
  const [draft, setDraft] = useState('')

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = draft.trim()
    if (!trimmed || loading || sending || locked) return
    setDraft('')
    void send(trimmed)
  }

  return (
    <footer className="wv-aitask-ws__right-composer">
      <form className="wv-aitask-chat__input-box" onSubmit={handleSubmit}>
        <input
          type="text"
          value={draft}
          disabled={loading || sending || locked}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={locked ? '분석이 끝나면 질문할 수 있어요' : 'Zipper AI에게 물어보세요.'}
          aria-label="AI 대화 질문 입력"
        />
        <button
          type="submit"
          className="wv-aitask__icon-btn is-small wv-aitask-ws__right-send"
          aria-label={sending ? '답변 확인 중' : '보내기'}
          title={sending ? '답변 확인 중' : '보내기'}
          disabled={loading || sending || locked || !draft.trim()}
        >
          {sending ? <Loader2 size={16} className="wv-aitask-ws__spin" /> : <SendHorizontal size={16} />}
        </button>
      </form>
    </footer>
  )
}

/** Zipper AI가 말하는 형태의 한 줄 안내 */
export function BotLine({ children }: { children: ReactNode }) {
  return (
    <p className="wv-aitask-ws__bot-line">
      <span className="wv-aitask-chat__avatar" aria-hidden="true">
        <Sparkles size={12} />
      </span>
      <span>{children}</span>
    </p>
  )
}
