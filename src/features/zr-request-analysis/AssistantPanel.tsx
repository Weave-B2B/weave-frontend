/* AI 어시스턴트 (Figma 05-R6·05-AI6·05-AI7, 실서비스). 오른쪽 패널에서 AI 대화와 AI가 담당자에게 묻는 확인 질문을 함께 다룬다.
 * 대화 탭: 확인 질문(답변·선택지·직접 입력·모름·보완) → 요청별 AI 대화. 실행 기록 탭: AI 분석 단계.
 * 확인 질문 답변 저장은 분석에 반영되는 내부 답이고, 고객에게 묻는 내용은 본문의 고객 확인 질문 초안·회신 초안에서 다룬다 (보내지 않는다).
 * AI 대화는 서버가 요청 단위로만 받는다. 고른 항목은 질문 연결과 표시에만 쓴다 */
import { useCallback, useState } from 'react'
import { CircleAlert, CornerDownLeft, Mic, Paperclip, X } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import type { MergedWorkspaceItem } from '../ai-workspace/ai-task/workspaceItem'
import { useRequestChat } from '../ai-workspace/ai-task/useRequestChat'
import type { ExecutionStepItem } from '../ai-workspace/ai-task/orchestrationTypes'
import { UtModal } from '../../demo/ut56/ui'
import { canOpenDocument, openDocument } from './openDocument'
import { patchLiveUi, useLiveUi } from './liveUi'
import { itemName } from './nextStep'
import { groupQuestions, isFinalOnly, isReplyQuestion, isSupplement, questionHeading, questionItems, questionKind, questionStops, type Question } from './questionModel'

type Answer = (id: string, text: string, disposition: 'provided' | 'unknown') => Promise<void>
const STEP_BADGE: Record<ExecutionStepItem['badgeVariant'], string> = { success: 'success', info: 'brand', warning: 'warning', error: 'danger', neutral: 'neutral' }
export const questionOpenKey = (requestId: string, questionId: string) => `${requestId}/q:${questionId}`

export function AssistantPanel({ projectId, requestId, crNumber, items, selected, questions, onAnswer, onShowItem, steps, stepText, runBadge, holdReason, onOpenWorkspace, onAskCustomer, onClose }: {
  projectId: string; requestId: string; crNumber: string
  items: MergedWorkspaceItem[]
  /** 본문에서 고른 요청 항목. 질문을 이 항목 기준으로 먼저 보인다 */
  selected: MergedWorkspaceItem | null
  questions: Question[]; onAnswer: Answer
  /** 질문의 대상 항목을 본문에서 연다 */
  onShowItem: (key: string) => void
  steps: ExecutionStepItem[]; stepText: (step: ExecutionStepItem) => string
  runBadge: { label: string; tone: string }; holdReason: string | null
  onOpenWorkspace?: () => void; onClose: () => void
  /** 고객 확인 질문을 고객에게 묻는 회신 메일 초안으로 연다 (보내기는 메일 창에서 담당자가 확인) */
  onAskCustomer?: (question: Question) => void
}) {
  const ui = useLiveUi()
  const chat = useRequestChat(projectId, requestId)
  const [docError, setDocError] = useState('')
  const draft = ui.chatDraft[requestId] || ''
  const setDraft = (value: string) => patchLiveUi((u) => ({ chatDraft: { ...u.chatDraft, [requestId]: value } }))
  const send = () => {
    if (!draft.trim() || chat.sending) return
    void chat.send(draft.trim())
    setDraft('')
  }
  const { mine, general, others } = groupQuestions(questions, items, selected?.key ?? null)
  const ordered = [...mine, ...general, ...others]
  const card = (q: Question) => <QuestionCard key={q.question_id} question={q} items={items} index={ordered.indexOf(q) + 1} total={ordered.length} requestId={requestId} onAnswer={onAnswer} onShowItem={onShowItem} onAskCustomer={onAskCustomer} />
  const tab = ui.aiTab === 'runs' ? 'runs' : 'chat'
  return <aside className="ut-workspace lra-chat" aria-label="AI 어시스턴트">
    <header>
      <div className="lra-chat-title"><h2>AI 어시스턴트</h2><button type="button" className="ut-icon-button" aria-label="AI 어시스턴트 닫기" onClick={onClose}><X size={20} strokeWidth={1.5} /></button></div>
      <p className="lra-chat-context">{selected ? `${selected.displayNo} · ${itemName(selected.text)}` : `${crNumber} · 요청 전체`}</p>
      <div className="lra-chat-tabs" role="tablist" aria-label="AI 어시스턴트 보기">
        <button type="button" role="tab" id="lra-ai-tab-chat" aria-selected={tab === 'chat'} aria-controls="lra-ai-panel" onClick={() => patchLiveUi(() => ({ aiTab: 'chat' }))}>대화{ordered.length > 0 && <span className="utr-count" aria-label={`확인 질문 ${ordered.length}건`}>{ordered.length}</span>}</button>
        <button type="button" role="tab" id="lra-ai-tab-runs" aria-selected={tab === 'runs'} aria-controls="lra-ai-panel" onClick={() => patchLiveUi(() => ({ aiTab: 'runs' }))}>실행 기록</button>
      </div>
    </header>
    {tab === 'chat' ? <>
      <div className="lra-chat-scroll" id="lra-ai-panel" role="tabpanel" aria-labelledby="lra-ai-tab-chat">
        {ordered.length > 0 && <div className="lra-chat-msg is-ai"><span className="lra-chat-from">AI 어시스턴트</span>
          <p>분석하면서 확인하지 못한 내용이 {ordered.length}가지 있어요. 알고 계신 내용을 알려 주세요.</p></div>}
        {selected && ordered.length > 0 && !mine.length && <p className="lra-note">{itemName(selected.text)}에 연결된 확인 질문은 없어요.</p>}
        {mine.length > 0 && <ul className="lra-aq-list" aria-label={selected ? `${itemName(selected.text)} 확인 질문` : '확인 질문'}>{mine.map(card)}</ul>}
        {general.length > 0 && <><p className="lra-aq-group">요청 전체 질문 {general.length}건</p><ul className="lra-aq-list" aria-label="요청 전체 확인 질문">{general.map(card)}</ul></>}
        {others.length > 0 && <><p className="lra-aq-group">다른 항목의 질문 {others.length}건</p><ul className="lra-aq-list" aria-label="다른 항목의 확인 질문">{others.map(card)}</ul></>}
        <ol className="lra-chat-log" aria-live="polite" aria-label="AI 대화">
          {chat.loading && <li className="lra-note">대화를 불러오는 중이에요.</li>}
          {chat.messages.map((m) => <li key={m.messageId} className={`lra-chat-msg ${m.role === 'USER' ? 'is-user' : 'is-ai'}`}>
            <span className="lra-chat-from">{m.role === 'USER' ? '나' : 'AI 어시스턴트'}</span>
            <p>{m.content}</p>
            {m.citations.length > 0 && <><span className="lra-chat-cite-head">인용 위치 {m.citations.length}</span><ul className="lra-cites">{m.citations.map((c, i) => <li key={`${m.messageId}-${i}`} className="ut-badge">
              {canOpenDocument(c) ? <button type="button" title="원본 열기" onClick={() => void openDocument(projectId, c).then((message) => setDocError(message || ''))}>{c.documentTitle || c.sourceType}{c.pageNumber ? ` ${c.pageNumber}쪽` : ''}</button>
                : <>{c.documentTitle || c.sourceType}{c.pageNumber ? ` ${c.pageNumber}쪽` : ''}</>}</li>)}</ul></>}
          </li>)}
          {chat.sending && <li className="lra-chat-msg is-ai lra-note">답을 만들고 있어요.</li>}
        </ol>
        {!ordered.length && !chat.loading && !chat.messages.length && <p className="lra-note">확인 질문이 없어요. 이 요청의 분석 결과와 계약 문서에 대해 물어볼 수 있어요.</p>}
        <p className="lra-note">AI가 정리한 내용이에요. 범위 판단과 업무 확정은 담당자가 해요. 답변 저장은 분석에만 반영되고, 이 대화는 고객에게 보내지 않아요. 고객에게 물을 내용은 본문의 고객 확인 질문 초안에 남겨요.</p>
      </div>
      {docError && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{docError}</p>}
      {chat.error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{chat.error}{chat.canRetry && <button type="button" className="lra-link" onClick={chat.retry}>다시 보내기</button>}</p>}
      <div className="lra-composer">
        <textarea rows={2} value={draft} placeholder="이 요청에 대해 물어보세요" aria-label="AI에게 질문"
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
        <div className="lra-composer-tools">
          <button type="button" className="ut-icon-button" aria-label="파일 첨부" aria-disabled title="파일 첨부는 아직 지원하지 않아요."><Paperclip size={20} strokeWidth={1.5} /></button>
          <button type="button" className="ut-icon-button" aria-label="음성 입력" aria-disabled title="음성 입력은 아직 지원하지 않아요."><Mic size={20} strokeWidth={1.5} /></button>
          <button type="button" className="ut-icon-button lra-composer-send" aria-label="보내기" disabled={!draft.trim() || chat.sending} onClick={send}><CornerDownLeft size={20} strokeWidth={1.5} /></button>
        </div>
      </div>
    </> : <div className="lra-chat-scroll" id="lra-ai-panel" role="tabpanel" aria-labelledby="lra-ai-tab-runs">
      <p className="lra-runs-state"><span className={`ut-badge ${runBadge.tone}`}>{runBadge.label}</span>{holdReason && <span>{holdReason}</span>}</p>
      {steps.length ? <ol className="lra-progress">{steps.map((step, i) => <li key={step.key}>
        <div><strong>{i + 1}. {step.title}</strong><span className={`ut-badge ${STEP_BADGE[step.badgeVariant]}`}>{step.badgeLabel}</span>{step.updatedAt && <time>{step.updatedAt}</time>}</div>
        <p>{stepText(step)}</p>
      </li>)}</ol> : <p className="lra-note">아직 기록된 단계가 없어요. AI 분석을 시작하면 단계가 여기에 쌓여요.</p>}
      <p className="lra-note">호출 기록과 오류 원문은 기존 AI 작업 화면에서 볼 수 있어요. {onOpenWorkspace && <button type="button" className="lra-link" onClick={onOpenWorkspace}>기존 AI 작업 화면 열기</button>}</p>
    </div>}
  </aside>
}

/** 확인 질문 하나. 접힌 상태는 제목과 [답변하기], 펼치면 이유·선택지·직접 입력·저장. 입력 중인 답은 패널을 닫아도 남는다 */
function QuestionCard({ question, items, index, total, requestId, onAnswer, onShowItem, onAskCustomer }: {
  question: Question; items: MergedWorkspaceItem[]; index: number; total: number; requestId: string; onAnswer: Answer; onShowItem: (key: string) => void
  onAskCustomer?: (question: Question) => void
}) {
  const ui = useLiveUi()
  const id = question.question_id
  const open = !!ui.expanded[questionOpenKey(requestId, id)]
  const setOpen = (value: boolean) => patchLiveUi((u) => ({ expanded: { ...u.expanded, [questionOpenKey(requestId, id)]: value } }))
  const saved = ui.answers[id] || { choice: '', text: '' }
  const setSaved = (next: { choice: string; text: string } | null) => patchLiveUi((u) => {
    const answers = { ...u.answers }
    if (next && (next.choice || next.text)) answers[id] = next; else delete answers[id]
    return { answers }
  })
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState<{ message: string; value: string; disposition: 'provided' | 'unknown' } | null>(null)
  const [pending, setPending] = useState<{ value: string; disposition: 'provided' | 'unknown' } | null>(null)
  const closePending = useCallback(() => setPending(null), [])
  const linked = questionItems(question, items)
  const title = questionHeading(question, linked.length === 1 ? itemName(linked[0].text) : null)
  const kind = questionKind(question)
  const supplement = isSupplement(question)
  const stops = questionStops(question)
  const assumed = question.policy?.assumption_allowed || (!question.policy && question.blocking === false)
  const choices = question.choices ?? []
  const allowText = question.allow_other !== false || !choices.length
  const value = saved.choice || saved.text.trim()
  const submit = (v: string, disposition: 'provided' | 'unknown') => { if (!saving && v.trim()) setPending({ value: v, disposition }) }
  const save = async (v: string, disposition: 'provided' | 'unknown') => {
    setPending(null)
    setSaving(true); setFailed(null)
    try { await onAnswer(id, v, disposition); setSaved(null) }
    catch (e) { setFailed({ message: errorMessage(e), value: v, disposition }) }
    finally { setSaving(false) }
  }
  const formId = `lra-q-form-${id}`
  return <li id={`lra-q-${id}`} className={`lra-aq${kind.priority ? ' is-priority' : ''}${open ? ' open' : ''}`}>
    <p className="lra-aq-label">{question.target === 'client' ? '고객 확인 질문' : '담당자 확인 질문'} {index}/{total}<span className={`ut-badge ${kind.tone}`}>{kind.label}</span></p>
    <p className="lra-aq-title">{title}</p>
    <p className="lra-aq-items">{linked.length ? linked.map((item) => <button key={item.key} type="button" className="lra-q-item" title={`${item.displayNo} ${item.text} 항목 보기`} onClick={() => onShowItem(item.key)}>{item.displayNo} {itemName(item.text)}</button>)
      : <span className="lra-aq-scope">요청 전체</span>}</p>
    {!open ? <div className="lra-qactions"><button type="button" className="ut-button secondary sm" aria-expanded={false} aria-controls={formId} onClick={() => setOpen(true)}>{supplement ? '답변 보완하기' : value ? '답변 이어 쓰기' : '답변하기'}</button>
      {question.target === 'client' && onAskCustomer && <button type="button" className="ut-button ghost sm" onClick={() => onAskCustomer(question)}>고객 확인 메일 초안</button>}</div>
      : <div className="lra-aq-form" id={formId}>
        {question.reason && <p className="lra-q-why">{question.reason}</p>}
        {question.target === 'client' && <p className="lra-note">고객에게 받은 답을 적어요. 고객에게 자동으로 보내지 않아요.
          {onAskCustomer && <> <button type="button" className="lra-link" onClick={() => onAskCustomer(question)}>고객 확인 메일 초안 쓰기</button></>}</p>}
        {supplement && <p className="lra-q-answer"><span>미확인으로 저장</span>{question.answer || '모름'}</p>}
        {supplement && <p className="lra-note">{assumed ? '가정을 표시하고 분석을 계속했어요. 지금 보완하면 영향을 받는 분석만 다시 진행해요.' : '확인한 내용을 보완하면 이 질문에 필요한 분석을 이어가요.'}</p>}
        {choices.length > 0 && <div className="lra-qchoices" role="radiogroup" aria-label="답변 선택">{choices.map((c) => <label key={c} className={saved.choice === c ? 'on' : ''}>
          <input type="radio" name={`lra-q-${id}`} checked={saved.choice === c} disabled={saving} onChange={() => setSaved({ choice: c, text: '' })} />{c}</label>)}</div>}
        {allowText && <label className="lra-qtext">
          {choices.length > 0 && <span>선택지에 없으면 직접 입력</span>}
          <textarea rows={2} value={saved.text} disabled={saving} placeholder={choices.length ? '직접 입력' : '답을 적어 주세요'} aria-label={`${title} 답변`}
            onChange={(e) => setSaved({ choice: e.target.value ? '' : saved.choice, text: e.target.value })} />
        </label>}
        <div className="lra-qactions">
          <button type="button" className="ut-button primary sm" disabled={saving || !value} aria-busy={saving} onClick={() => submit(value, 'provided')}>{saving ? '저장 중' : supplement ? '보완 답변 저장' : '답변 저장'}</button>
          {!supplement && <button type="button" className="ut-button ghost sm" disabled={saving} title="미확인으로 저장돼요. 나중에 답을 보완할 수 있어요." onClick={() => submit('모름', 'unknown')}>모름으로 두기</button>}
          <button type="button" className="lra-link lra-aq-fold" aria-expanded aria-controls={formId} onClick={() => setOpen(false)}>접기</button>
        </div>
        {!value && !saving && <p className="lra-note">{choices.length ? '선택지를 고르거나 직접 입력하면 저장할 수 있어요.' : '답을 적으면 저장할 수 있어요.'}{supplement ? '' : ' 모르면 모름으로 두고 나중에 보완할 수 있어요.'}</p>}
        {!supplement && question.assumption_if_unknown && <p className="lra-note">{assumed ? '모름으로 두면 이렇게 가정하고 분석해요' : '참고 가정(필수 확인을 대신하지 않아요)'} · {question.assumption_if_unknown}</p>}
      </div>}
    {failed && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />답을 저장하지 못했어요. {failed.message} 입력한 답은 그대로 있어요.
      <button type="button" className="lra-link" disabled={saving} onClick={() => void save(failed.value, failed.disposition)}>다시 저장</button></p>}
    {pending && <UtModal title={stops ? '답을 저장하고 분석을 이어갈까요?' : '답을 저장할까요?'} width={480} onClose={closePending}
      footer={<>
        <button type="button" className="ut-button secondary" onClick={closePending}>취소</button>
        <button type="button" className="ut-button primary" onClick={() => void save(pending.value, pending.disposition)}>{stops ? '저장하고 이어서 분석' : '저장'}</button>
      </>}>
      <p className="lra-dialog-text">{pending.disposition === 'unknown' ? '미확인(모름)으로 저장해요.' : `“${pending.value}”로 저장해요.`} {stops ? '저장하면 멈춘 단계부터 분석이 이어져요.' : isFinalOnly(question) ? '분석은 계속되고, 최종 확정 전에 이 답을 확인해요.' : isReplyQuestion(question) ? '고객 회신 초안에 반영돼요. 고객에게 자동으로 보내지 않아요.' : '저장한 답은 다시 분석할 때 반영돼요.'}</p>
      <p className="lra-dialog-text">분석이 이어지면 실제 AI를 호출해 사용량이 들어요. 고객에게는 아무것도 보내지 않아요.</p>
    </UtModal>}
  </li>
}
