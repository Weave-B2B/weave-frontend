/* 고객 메일 (05-F12·F12x·F12s·F12h, 실서비스). 일반 회신과 견적서 전달을 나눠 쓴다. 기존 회신 메일 화면과 같은 API·서버 규칙을 쓴다.
 * - 일반 회신: 견적서 없이 작성·임시저장·보내기. 산정 결과가 있는 요청은 서버가 견적서 없는 발송을 받지 않으므로 그 사실과 다른 길을 알린다.
 * - 견적서 전달: 승인된 최신 견적서 PDF를 붙여 보낸다. 승인 전이면 보낼 수 없다.
 * 보내기는 담당자가 확인 창에서 눌러야만 한다. 작성 중인 내용은 창을 닫아도 요청별로 남는다 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { CircleAlert, Copy, FileText, Info, Send } from 'lucide-react'
import { Drawer } from './Drawer'
import { ApiError, errorMessage } from '../../shared/api/client'
import { UtModal } from '../../demo/ut56/ui'
import {
  classifyGmailActionError, createChangeRequestGmailDraft, getMailAuthorizeUrl, getMailComposeAuthorizeUrl, mailAuthorizeTarget, getChangeRequestQuotationAttachment, getMailConnection, listChangeRequestGmailReplies, sendChangeRequestGmailReply,
  type ChangeRequestGmailReplyItem, type MailConnection, type QuotationAttachmentView,
} from '../settings/api/mail'
import type { OrchestrationView, RequestDetailDto } from '../ai-workspace/api/workflow'
import { createIdempotencyKey, evaluateGmailAuthState, extractEmailAddress, pickReplyDraft, validateReplyForm, type ReplyFormErrors } from '../ai-workspace/reply-mail/replyMailModel'
import { remainingTodos, TODO_OWNER_LABELS, TODO_STATUS_LABELS } from '../ai-workspace/ai-task/runTodos'
import { getLiveUi, patchLiveUi, type LiveUi } from './liveUi'
import { attachmentState, mailRules, PURPOSE_LABEL, sendEffects, type MailPurpose } from './mailModel'
import { QuotePdfButtons } from './QuotePdf'

export { attachmentState } from './mailModel'

/** 받는 사람: 메일 자동 수집 요청의 발신자를 먼저, 없으면 주소가 있는 첫 원문 */
export const replyRecipient = (sources: RequestDetailDto['sources']) => {
  const auto = sources.find((s) => (s.channel || '').toUpperCase() === 'GMAIL_AUTO' && extractEmailAddress(s.requester))
  return extractEmailAddress((auto ?? sources.find((s) => extractEmailAddress(s.requester)))?.requester)
}

/** 받는 사람: '이름 <주소>'면 이름을 먼저 */
export const recipientLabel = (raw: string) => { const m = /^\s*"?([^"<]+?)"?\s*<([^>]+)>\s*$/.exec(raw); return m ? `${m[1]} (${m[2]})` : raw }
const sentAt = (iso?: string | null) => iso ? new Date(iso).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '보낸 시각 미확인'

const QUOTE_RULE_CODES = ['AGREEMENT_APPROVAL_REQUIRED', 'AGREEMENT_PROPOSAL_PDF_STALE', 'AGREEMENT_PROPOSAL_PDF_INCOMPLETE']

export type MailOpen = { purpose: MailPurpose; prefill?: string }

export function ReplyDraft({ projectId, requestId, crNumber, request, view, open, quoteVersionOf, onOpenQuote, onClose }: {
  projectId: string; requestId: string; crNumber: string; request: RequestDetailDto; view: OrchestrationView | null
  /** 연 목적과, 본문 끝에 덧붙일 내용(예: 고객 확인 질문) */
  open: MailOpen
  /** 견적 버전 ID → 버전 번호 (업무 화면과 같은 견적 버전을 가리키는지 보여 주려고) */
  quoteVersionOf: (proposalVersionId: string) => number | null
  /** 견적 화면 열기 (승인·버전 확인) */
  onOpenQuote?: () => void
  onClose: () => void
}) {
  const ai = useMemo(() => pickReplyDraft(view?.documents, null, request.aiTitle || request.title), [view?.documents, request.aiTitle, request.title])
  // 창을 열 때 남아 있던 작성 내용 (열 때 한 번만 읽는다)
  const [saved, setSaved] = useState<LiveUi['mailDraft'][string] | undefined>(() => getLiveUi().mailDraft[requestId])
  const [purpose, setPurpose] = useState<MailPurpose>(open.purpose)
  const [kind, setKind] = useState(ai.selectedKind)
  const [values, setValues] = useState(() => {
    const base = saved ?? { to: replyRecipient(request.sources), subject: ai.subject, body: ai.body }
    return { to: base.to, subject: base.subject, body: open.prefill && !base.body.includes(open.prefill) ? `${base.body.trimEnd()}${base.body.trim() ? '\n\n' : ''}${open.prefill}` : base.body }
  })
  const [errors, setErrors] = useState<ReplyFormErrors>({})
  const [connection, setConnection] = useState<MailConnection | null | undefined>(undefined)
  const [attachment, setAttachment] = useState<QuotationAttachmentView | null>(null)
  const [attachError, setAttachError] = useState(false)
  const [attachTick, setAttachTick] = useState(0)
  const [history, setHistory] = useState<ChangeRequestGmailReplyItem[] | null>(null)
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [sent, setSent] = useState<{ to: string; at: string; attach: string; again: boolean } | null>(null)
  const [busy, setBusy] = useState<'' | 'save' | 'send'>('')
  const [confirming, setConfirming] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const sendKey = useRef(createIdempotencyKey())
  const [authorizing, setAuthorizing] = useState(false)
  const [showOriginal, setShowOriginal] = useState(false)
  const openTodos = useMemo(() => remainingTodos(view?.todos), [view?.todos])

  useEffect(() => {
    const controller = new AbortController()
    getMailConnection(controller.signal).then(setConnection, () => { if (!controller.signal.aborted) setConnection(null) })
    listChangeRequestGmailReplies(projectId, requestId, controller.signal).then(setHistory, () => { if (!controller.signal.aborted) setHistory([]) })
    return () => controller.abort()
  }, [projectId, requestId])
  useEffect(() => {
    const controller = new AbortController()
    setAttachment(null); setAttachError(false)
    getChangeRequestQuotationAttachment(projectId, requestId, controller.signal).then(setAttachment, () => { if (!controller.signal.aborted) setAttachError(true) })
    return () => controller.abort()
  }, [projectId, requestId, attachTick])
  // 작성 중인 내용은 요청별로 남겨 둔다 (창을 닫거나 다른 화면에 다녀와도 그대로)
  useEffect(() => { if (!sent) patchLiveUi((u) => ({ mailDraft: { ...u.mailDraft, [requestId]: { purpose, ...values } } })) }, [requestId, purpose, values, sent])

  const auth = evaluateGmailAuthState(connection)
  const state = attachmentState(attachment, attachError)
  const authMessage = auth.ready ? '' : auth.message
  const rules = mailRules(purpose, state, attachment, auth.ready, authMessage)
  const quotation = rules.attach ? attachment?.quotation ?? undefined : undefined
  const version = attachment?.quotation ? quoteVersionOf(attachment.quotation.proposalId) : null
  const fileName = `${attachment?.fileName || '변경견적서 PDF'}${version ? ` · 견적 v${version}` : ''}`
  const edited = () => { setStatus(null); sendKey.current = createIdempotencyKey() }
  const set = (key: keyof typeof values) => (e: { target: { value: string } }) => { setValues((v) => ({ ...v, [key]: e.target.value })); edited() }
  const pick = (next: string) => {
    const picked = pickReplyDraft(view?.documents, next, request.aiTitle || request.title)
    setKind(picked.selectedKind); setValues((v) => ({ ...v, subject: picked.subject, body: picked.body })); edited()
  }
  const reset = () => {
    patchLiveUi((u) => { const mailDraft = { ...u.mailDraft }; delete mailDraft[requestId]; return { mailDraft } })
    setSaved(undefined); setValues({ to: replyRecipient(request.sources), subject: ai.subject, body: ai.body }); setErrors({}); edited()
  }
  const valid = () => { const next = validateReplyForm(values); setErrors(next); return Object.keys(next).length === 0 }
  const fail = (e: unknown, what: '저장' | '보내기') => {
    const info = classifyGmailActionError(e)
    // 서버가 견적서 첨부 조건으로 거절: 보내지 않았다는 것과 서버 규칙을 그대로 알린다 (우회하지 않는다)
    if (e instanceof ApiError && QUOTE_RULE_CODES.includes(e.code || '')) {
      setStatus({ tone: 'error', text: `${what === '보내기' ? '보내지 않았어요' : '저장하지 않았어요'}. 서버 규칙: ${errorMessage(e)} ${purpose === 'reply' ? '산정 결과가 있는 요청은 승인된 최신 견적서를 붙여야 보낼 수 있어요.' : '견적 화면에서 최신 버전의 승인 상태를 확인해 주세요.'}` })
      setAttachTick((n) => n + 1)
      return
    }
    setStatus({ tone: 'error', text: info.uncertain ? `${info.message} ${what === '저장' ? '저장됐는지 Gmail 임시보관함을' : '보내졌는지 회신 기록과 Gmail 보낸편지함을'} 먼저 확인해 주세요.` : info.message })
    if (info.needsAuth) getMailConnection().then(setConnection, () => undefined)
  }
  // 기존 회신 메일 화면과 같은 Gmail 권한 연결: 돌아오면 작성 중 내용은 요청별로 남아 있다
  const authorize = async () => {
    setAuthorizing(true); setStatus(null)
    try { window.location.assign(mailAuthorizeTarget((await (auth.status === 'needs_compose' ? getMailComposeAuthorizeUrl() : getMailAuthorizeUrl())).authorizeUrl)) }
    catch (e) { setStatus({ tone: 'error', text: errorMessage(e) }); setAuthorizing(false) }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${values.subject}\n\n${values.body}`); setStatus({ tone: 'ok', text: '제목과 본문을 복사했어요.' }) }
    catch { setStatus({ tone: 'error', text: '복사하지 못했어요. 본문을 직접 선택해 복사해 주세요.' }) }
  }
  const save = async () => {
    if (!auth.ready || !valid()) return
    setBusy('save'); setStatus(null)
    try {
      await createChangeRequestGmailDraft(projectId, requestId, { to: values.to.trim(), subject: values.subject.trim(), body: values.body, quotation })
      setStatus({ tone: 'ok', text: `Gmail 임시보관함에 저장했어요${auth.ready ? ` (${auth.emailAddress})` : ''}. 고객에게는 아직 보내지 않았어요.` })
    } catch (e) { fail(e, '저장') } finally { setBusy('') }
  }
  const openConfirm = () => { if (!rules.sendBlock && valid()) { setStatus(null); setConfirming(true) } }
  const send = async () => {
    if (busy) return
    setBusy('send'); setStatus(null)
    try {
      const result = await sendChangeRequestGmailReply(projectId, requestId, {
        to: values.to.trim(), subject: values.subject.trim(), body: values.body, quotation,
        // 서버는 끝나지 않은 AI 할 일이 남으면 답장을 막는다. 이번 답장에서 빼는 것으로만 알리고, 할 일 상태는 바꾸지 않는다
        idempotencyKey: sendKey.current, skippedTodoIds: openTodos.map((t) => t.todo_id),
      })
      sendKey.current = createIdempotencyKey()
      setConfirming(false)
      patchLiveUi((u) => { const mailDraft = { ...u.mailDraft }; delete mailDraft[requestId]; return { mailDraft } })
      setSent({ to: result.to, at: result.sentAt, attach: quotation ? fileName : '', again: result.alreadySent })
      listChangeRequestGmailReplies(projectId, requestId).then(setHistory, () => undefined)
    } catch (e) { setConfirming(false); fail(e, '보내기') } finally { setBusy('') }
  }

  if (showHistory) return <Drawer title="회신 기록" description={`${crNumber} · 보낸 메일 ${history?.length ?? 0}개`} onClose={() => setShowHistory(false)}
    footer={<button type="button" className="ut-button secondary" onClick={() => setShowHistory(false)}>메일로 돌아가기</button>}>
    {!history?.length ? <p className="lra-note">아직 보낸 회신 메일이 없어요.</p>
      : <ul className="lra-bin" aria-label="회신 기록">{history.map((h) => <li key={h.mailReplyId}><div>
        <strong>{h.subject || '(제목 없음)'}</strong>
        <span>{[recipientLabel(h.recipientEmail), sentAt(h.sentAt), h.fromEmail && `${h.fromEmail}에서 보냄`].filter(Boolean).join(' · ')}</span>
      </div></li>)}</ul>}
  </Drawer>

  if (sent) return <Drawer title={sent.again ? '이미 보낸 메일이에요' : '메일을 보냈어요'} description={`${crNumber} · ${PURPOSE_LABEL[purpose]}`} onClose={onClose}
    footer={<>
      <button type="button" className="ut-button secondary" onClick={() => setShowHistory(true)}>회신 기록 {history?.length ?? ''}</button>
      <button type="button" className="ut-button primary" onClick={onClose}>요청으로 돌아가기</button>
    </>}>
    <div className="lra-notice info" role="status"><Info size={20} strokeWidth={1.5} aria-hidden />
      <div><strong>{sent.again ? `${sentAt(sent.at)}에 이미 보냈어요. 다시 보내지 않았어요.` : `${recipientLabel(sent.to)}에게 보냈어요 · ${sentAt(sent.at)}`}</strong>
        <p>첨부: {sent.attach || '없음'} · 이 요청은 '처리 완료'로 바뀌었어요. 판단·AI 할 일·확인 질문은 그대로예요.</p></div></div>
    {purpose === 'quote' && <p className="lra-note">견적 화면에서 고객 전달 기록을 확인하고, 고객이 답하면 고객 응답을 기록해요.</p>}
  </Drawer>

  const working = !!busy
  const hint = rules.sendBlock && connection !== undefined && state !== 'loading' ? <><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{rules.sendBlock}</> : undefined
  return <>
    <Drawer title={purpose === 'quote' ? '견적서 메일 보내기' : '고객 회신 메일'} description={`${crNumber} · 보내기 전에 받는 사람과 첨부를 확인해요`} busy={working || confirming} onClose={onClose} hint={hint}
      footer={<>
        <button type="button" className="ut-button secondary" disabled={working} onClick={() => void copy()}><Copy size={16} strokeWidth={1.5} aria-hidden />복사</button>
        <button type="button" className="ut-button secondary" disabled={working || !auth.ready || state === 'loading'} aria-busy={busy === 'save'} title={!auth.ready && connection !== undefined ? authMessage : rules.draftNote || undefined} onClick={() => void save()}>{busy === 'save' ? '저장 중' : 'Gmail 임시저장'}</button>
        <button type="button" className="ut-button primary" disabled={working || !!rules.sendBlock} aria-busy={busy === 'send'} title={rules.sendBlock || undefined} onClick={openConfirm}><Send size={16} strokeWidth={1.5} aria-hidden />보내기</button>
      </>}>
      <fieldset className="lra-purpose" disabled={working}>
        <legend>보내는 목적</legend>
        {(['reply', 'quote'] as const).map((p) => <label key={p} className={purpose === p ? 'on' : ''}>
          <input type="radio" name="lra-mail-purpose" checked={purpose === p} onChange={() => { setPurpose(p); edited() }} />
          <span><strong>{PURPOSE_LABEL[p]}</strong><small>{p === 'reply' ? '문의 답변·진행 안내·일정 조율·자료 요청. 견적서 없이 보내요.' : '승인된 최신 견적서 PDF를 붙여 공식으로 보내요.'}</small></span>
        </label>)}
      </fieldset>
      <div className="lra-mail-original">
        <button type="button" className="lra-link" aria-expanded={showOriginal} onClick={() => setShowOriginal(!showOriginal)}>{showOriginal ? '고객 원문 접기' : `고객 원문 보기 · ${crNumber}`}</button>
        {showOriginal && <p>{request.sources.map((s) => s.mailMaskedBody || s.originalText).join('\n\n') || '원문이 없어요.'}</p>}
      </div>
      {ai.availableDrafts.length > 1 && <label className="ute-field"><span>AI 초안 불러오기</span>
        <select value={kind ?? ''} disabled={working} onChange={(e) => pick(e.target.value)}>{ai.availableDrafts.map((d) => <option key={d.kind} value={d.kind}>{d.label}</option>)}</select></label>}
      {!ai.hasAiDraft && <p className="lra-note">AI 회신 초안이 아직 없어요. 직접 쓸 수 있어요.</p>}
      {saved && <p className="lra-note">이전에 쓰던 내용을 불러왔어요. <button type="button" className="lra-link" disabled={working} onClick={reset}>작성 내용 지우기</button></p>}
      <label className="ute-field"><span>받는 사람</span><input value={values.to} disabled={working} placeholder="name@example.com" aria-invalid={errors.to ? true : undefined} onChange={set('to')} />
        <small>{errors.to || (replyRecipient(request.sources) ? '원문 메일의 보낸 사람이에요.' : '원문에 메일 주소가 없어요. 받는 사람 주소를 적어 주세요.')}</small></label>
      <label className="ute-field"><span>제목</span><input value={values.subject} disabled={working} aria-invalid={errors.subject ? true : undefined} onChange={set('subject')} />{errors.subject && <small>{errors.subject}</small>}</label>
      <label className="ute-field"><span>본문</span><textarea rows={8} value={values.body} disabled={working} aria-invalid={errors.body ? true : undefined} onChange={set('body')} />{errors.body && <small>{errors.body}</small>}</label>
      <div className="lra-attach-box" aria-label="첨부">
        <p className="lra-attach-head"><FileText size={16} strokeWidth={1.5} aria-hidden /><strong>첨부</strong>
          <span>{state === 'loading' ? '견적서 상태 확인 중' : rules.attach ? fileName : purpose === 'reply' ? '없음 · 일반 회신은 견적서를 붙이지 않아요' : '없음'}</span></p>
        {purpose === 'quote' && state === 'ready' && attachment?.quotation && <QuotePdfButtons quotation={attachment.quotation} />}
        {state === 'blocked' && <p className="lra-note">{attachment?.blockedReason || '견적서 내부 확인(승인) 전이에요.'}{onOpenQuote && <> <button type="button" className="lra-link" onClick={onOpenQuote}>견적 화면 열기</button></>}</p>}
        {state === 'error' && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />견적서 상태를 확인하지 못했어요.{purpose === 'reply' ? ' 일반 회신은 보낼 수 있어요.' : ''}
          <button type="button" className="lra-link" onClick={() => setAttachTick((n) => n + 1)}>다시 확인</button></p>}
        {rules.alternative === 'switch-quote' && <p className="lra-note"><button type="button" className="lra-link" onClick={() => { setPurpose('quote'); edited() }}>견적서 전달로 바꾸기</button></p>}
        {rules.draftNote && <p className="lra-note">Gmail 임시저장 · {rules.draftNote}</p>}
      </div>
      {connection !== undefined && !auth.ready && <div className="lra-notice warning" role="status"><CircleAlert size={20} strokeWidth={1.5} aria-hidden />
        <div><strong>Gmail 연결이 필요해요</strong><p>{authMessage} 복사는 지금도 할 수 있어요.</p></div>
        {auth.status !== 'checking' && <button type="button" className="ut-button primary sm" disabled={authorizing} aria-busy={authorizing} onClick={() => void authorize()}>{auth.status === 'needs_compose' ? '보내기 권한 연결' : auth.status === 'expired' ? 'Gmail 다시 연결' : 'Gmail 연결'}</button>}
        <button type="button" className="ut-button secondary sm" onClick={() => { window.location.hash = '/settings-integration' }}>메일 연동 설정</button></div>}
      {status && <p className={status.tone === 'ok' ? 'lra-note' : 'lra-error'} role={status.tone === 'ok' ? 'status' : 'alert'}>{status.tone === 'error' && <CircleAlert size={16} strokeWidth={1.5} aria-hidden />}{status.text}</p>}
      {openTodos.length > 0 && <details className="lra-mail-todos">
        <summary>이번 메일에서 제외되는 AI 할 일 {openTodos.length}건 · 상태는 바뀌지 않아요</summary>
        <ul>{openTodos.map((t) => <li key={t.todo_id}>{t.title} · {TODO_OWNER_LABELS[t.owner] || t.owner} · {TODO_STATUS_LABELS[t.status] || t.status}</li>)}</ul>
      </details>}
      <p className="lra-note">보내기는 담당자가 확인 창에서 직접 눌러야 해요. 임시저장은 Gmail 임시보관함에만 저장되고 고객에게 가지 않아요. 작성 중인 내용은 창을 닫아도 이 요청에 남아요.</p>
      <button type="button" className="lra-link" disabled={history === null} onClick={() => setShowHistory(true)}>회신 기록 {history?.length ?? ''}</button>
    </Drawer>
    {confirming && <SendConfirm to={values.to.trim()} subject={values.subject.trim()} purpose={purpose} attachment={quotation ? fileName : ''} effects={sendEffects(purpose, !!quotation, version)}
      busy={busy === 'send'} onCancel={() => setConfirming(false)} onSend={() => void send()} />}
  </>
}

function SendConfirm({ to, subject, purpose, attachment, effects, busy, onCancel, onSend }: {
  to: string; subject: string; purpose: MailPurpose; attachment: string; effects: string[]; busy: boolean; onCancel: () => void; onSend: () => void
}) {
  useEffect(() => { document.querySelector<HTMLButtonElement>('.lra-send-cancel')?.focus() }, [])
  return <UtModal title={`${to}에게 보낼까요?`} width={560} onClose={() => { if (!busy) onCancel() }}
    footer={<>
      <button type="button" className="ut-button secondary lra-send-cancel" disabled={busy} onClick={onCancel}>취소</button>
      <button type="button" className="ut-button primary" disabled={busy} aria-busy={busy} onClick={onSend}>{busy ? '보내는 중' : '고객에게 보내기'}</button>
    </>}>
    <dl className="ute-dl"><dt>목적</dt><dd>{PURPOSE_LABEL[purpose]}</dd><dt>제목</dt><dd>{subject}</dd><dt>첨부</dt><dd>{attachment || '없음'}</dd></dl>
    <div className="lra-notice info" role="note"><Info size={20} strokeWidth={1.5} aria-hidden />
      <div><strong>보내면 바뀌는 것</strong><ul className="lra-effects">{effects.map((e) => <li key={e}>{e}</li>)}</ul></div></div>
  </UtModal>
}
