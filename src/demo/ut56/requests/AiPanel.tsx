import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { CornerDownLeft, Mic, Paperclip, X } from 'lucide-react'
import { utDateTimeLabel, type UtRequest, type UtRequestItem } from '../contract'
import { citationLabel, itemDetail, type CitationKind } from './detail'
import { DRAFT_PROMPT, askAi, isAsking, virtualNow } from './actions'
import { itemKey, patchLocal, useRequestsLocal } from './local'

const clock = (iso: string) => utDateTimeLabel(iso).split(' ').pop()

type Props = {
  request: UtRequest
  item: UtRequestItem
  composerRef: RefObject<HTMLTextAreaElement | null>
  onCite: (kind: CitationKind, trigger: HTMLElement) => void
  onMoveToAsk: (question: string) => void
  onClose: () => void
}

export function AiPanel({ request, item, composerRef, onCite, onMoveToAsk, onClose }: Props) {
  const local = useRequestsLocal()
  const key = itemKey(request.id, item.id)
  const detail = itemDetail(request, item)
  const messages = local.chats[key] || []
  const draft = local.drafts[key] || ''
  const asking = isAsking(key)
  const [tip, setTip] = useState<'attach' | 'mic' | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const composing = useRef(false)

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }) }, [messages.length, key, asking])
  useEffect(() => { if (!tip) return; const t = setTimeout(() => setTip(null), 2400); return () => clearTimeout(t) }, [tip])

  const setDraft = (text: string) => patchLocal((l) => ({ drafts: { ...l.drafts, [key]: text } }))
  const ask = (text: string, retry = false) => { if (!asking) void askAi(request, item, text, retry) }
  const send = () => {
    if (asking || !draft.trim()) return
    ask(draft)
    setDraft('')
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey) return
    // 한글 조합 중 Enter는 글자 확정이라 보내지 않는다
    if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    send()
  }
  const answer = (index: number) => {
    const prefix = `질문 ${index + 1} 답변: `
    if (!draft.startsWith(prefix)) setDraft(prefix)
    composerRef.current?.focus()
  }
  const runs = local.runs.filter((r) => r.requestId === request.id)

  return <aside className="utr-ai" aria-label="AI 어시스턴트">
    <div className="utr-ai-head">
      <div>
        <h2>AI 어시스턴트</h2>
        <p title={`${item.id} · ${item.title}`}>{item.id} · {item.title}</p>
      </div>
      <button type="button" className="ut-icon-button" aria-label="AI 어시스턴트 닫기" onClick={onClose}><X size={20} strokeWidth={1.5} /></button>
    </div>
    <div className="utr-ai-tabs" role="tablist" aria-label="AI 보기">
      <button type="button" role="tab" aria-selected={local.aiTab === 'chat'} onClick={() => patchLocal(() => ({ aiTab: 'chat' }))}>대화</button>
      <button type="button" role="tab" aria-selected={local.aiTab === 'runs'} onClick={() => patchLocal(() => ({ aiTab: 'runs' }))}>실행 기록</button>
    </div>
    {local.aiTab === 'chat' ? <>
      <div className="utr-ai-scroll" ref={listRef}>
        <div className="utr-msg ai">
          <p className="utr-who brand">AI 어시스턴트 · {clock(request.receivedAt)}</p>
          <p>{detail.questions.length
            ? `${item.id}를 분석하면서 확인하지 못한 내용이 ${['한', '두', '세'][detail.questions.length - 1] || detail.questions.length} 가지 있습니다. 알고 계신 내용이 있으면 알려 주세요.`
            : `${item.id}에 대해 궁금한 점을 물어보세요. 원문과 계약 근거를 함께 찾아 드릴게요.`}</p>
        </div>
        {detail.questions.map((q, i) => <div key={q} className="utr-card">
          <p className="utr-who">PM 확인 질문 {i + 1}/{detail.questions.length}</p>
          <p className="utr-strong">{q}</p>
          <button type="button" className="ut-button secondary sm" onClick={() => answer(i)}>답변하기</button>
        </div>)}
        <div aria-live="polite">
          {messages.map((m, index) => <div key={m.id} className={`utr-msg ${m.role}${m.failed ? ' failed' : ''}`}>
            <p className={`utr-who${m.role === 'ai' ? ' brand' : ''}`}>{m.role === 'ai' ? 'AI 어시스턴트' : '나'} · {clock(m.at)}</p>
            <p>{m.text}</p>
            {!!m.citations?.length && <div className="utr-cites">
              <p className="utr-who">인용 위치 {m.citations.length}</p>
              {m.citations.map((kind) => <button key={kind} type="button" className="ut-button secondary sm" onClick={(e) => onCite(kind, e.currentTarget)}>{citationLabel(kind, request, item, detail)}</button>)}
              <button type="button" className="ut-button secondary sm" disabled={asking} onClick={() => ask(DRAFT_PROMPT)}>이 근거로 고객 질문 초안 만들기</button>
              <p className="utr-note">AI가 정리한 내용이에요. 범위 판단과 업무 확정은 담당자가 해요.</p>
            </div>}
            {m.draft && <div className="utr-card">
              <p className="utr-who">질문 초안 · 고객에게 보내지 않았어요</p>
              <p className="utr-strong">{m.draft}</p>
              <button type="button" className="ut-button secondary sm" onClick={() => onMoveToAsk(m.draft!)}>고객에게 확인으로 옮기기</button>
              <p className="utr-note">옮기면 고객 질문 작성 창이 열려요. 저장해도 자동으로 보내지 않아요.</p>
            </div>}
            {m.failed && index === messages.length - 1 && !asking && <div className="utr-cites">
              <button type="button" className="ut-button secondary sm" onClick={() => ask(m.prompt || '', true)}>다시 시도</button>
              <p className="utr-note">다시 시도해도 이전 답변과 업무 상태는 바뀌지 않아요.</p>
            </div>}
          </div>)}
          {asking && <div className="utr-msg ai" role="status">
            <p className="utr-who brand">AI 어시스턴트 · {clock(virtualNow())}</p>
            <p className="utr-typing"><span className="ut-spinner" aria-hidden />근거를 찾고 있어요. 원문·계약·기준선을 함께 보고 있어요.</p>
          </div>}
        </div>
        <p className="utr-note">이 대화는 고객에게 보내지 않고 업무 상태를 바꾸지 않아요.</p>
      </div>
      <div className={`utr-composer${asking ? ' busy' : ''}`}>
        <textarea ref={composerRef} rows={2} value={draft} readOnly={asking} placeholder={asking ? '답변을 기다리는 중이에요' : `${item.id}에 대해 물어보세요`} aria-label={`${item.id}에 대해 물어보세요`}
          onChange={(e) => setDraft(e.target.value)} onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }} onKeyDown={onKeyDown} />
        <div className="utr-composer-row">
          <span className="utr-tip-anchor">
            <button type="button" className="ut-icon-button" aria-disabled="true" aria-label="파일 첨부 · 지원하지 않음" onClick={() => setTip('attach')}><Paperclip size={20} strokeWidth={1.5} /></button>
            <button type="button" className="ut-icon-button" aria-disabled="true" aria-label="음성 입력 · 지원하지 않음" onClick={() => setTip('mic')}><Mic size={20} strokeWidth={1.5} /></button>
            {tip && <span className="utr-tooltip" role="status">{tip === 'mic' ? '음성 입력은 아직 지원하지 않아요.' : '파일 첨부는 아직 지원하지 않아요. 원문 첨부는 요청 상세에서 볼 수 있어요.'}</span>}
          </span>
          <button type="button" className="utr-send" aria-label="보내기" disabled={asking || !draft.trim()} onClick={send}><CornerDownLeft size={20} strokeWidth={1.5} /></button>
        </div>
      </div>
    </> : <div className="utr-ai-scroll">
      <ul className="utr-runs">
        {runs.map((r) => <li key={r.id}>
          <span className={`ut-badge ${r.status === 'running' ? 'brand' : r.status === 'failed' ? 'danger' : 'success'}`}>{r.status === 'running' ? '분석 중' : r.status === 'failed' ? '실패' : '완료'}</span>
          <span><strong>{r.itemId ? `${r.itemId} 다시 분석` : '고객 원문 다시 분석'}</strong><small>{utDateTimeLabel(r.startedAt)}{r.note ? ` · ${r.note}` : ''}</small></span>
        </li>)}
        <li>
          <span className="ut-badge success">완료</span>
          <span><strong>최초 분석</strong><small>{utDateTimeLabel(request.receivedAt)} · 항목 {request.items.length}개로 나눔</small></span>
        </li>
      </ul>
      <p className="utr-note">실행 기록은 분석이 언제 돌았는지만 보여 줘요. 판단과 처리 결과는 요청의 판단 이력에 남아요.</p>
    </div>}
  </aside>
}
