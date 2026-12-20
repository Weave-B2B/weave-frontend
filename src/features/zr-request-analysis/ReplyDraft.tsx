/* 회신 메일 (05-F12·F12x·F12s·F12h, 실서비스). AI 회신 초안을 고쳐 복사·Gmail 임시보관함 저장·보내기를 하고, 보낸 기록을 본다.
 * 기존 회신 메일 화면과 같은 API·규칙을 쓴다. 보내기는 담당자가 확인 창에서 눌러야만 한다 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { CircleAlert, Copy, Info, Send } from 'lucide-react'
import { Drawer } from './Drawer'
import { UtModal } from '../../demo/ut56/ui'
import {
  classifyGmailActionError, createChangeRequestGmailDraft, getChangeRequestQuotationAttachment, getMailConnection, listChangeRequestGmailReplies, sendChangeRequestGmailReply,
  type ChangeRequestGmailReplyItem, type MailConnection, type QuotationAttachmentView,
} from '../settings/api/mail'
import type { OrchestrationView, RequestDetailDto } from '../ai-workspace/api/workflow'
import { createIdempotencyKey, evaluateGmailAuthState, extractEmailAddress, pickReplyDraft, validateReplyForm, type ReplyFormErrors } from '../ai-workspace/reply-mail/replyMailModel'
import { remainingTodos } from '../ai-workspace/ai-task/runTodos'

/** 받는 사람: 메일 자동 수집 요청의 발신자를 먼저, 없으면 주소가 있는 첫 원문 */
export const replyRecipient = (sources: RequestDetailDto['sources']) => {
  const auto = sources.find((s) => (s.channel || '').toUpperCase() === 'GMAIL_AUTO' && extractEmailAddress(s.requester))
  return extractEmailAddress((auto ?? sources.find((s) => extractEmailAddress(s.requester)))?.requester)
}

/** 견적서 첨부 상태: 첨부할 견적 없음 · 승인된 견적 첨부 가능 · 승인 전이라 보낼 수 없음 (기존 회신 화면 규칙) */
export const attachmentState = (a: QuotationAttachmentView | null | undefined) =>
  !a ? 'loading' as const : a.required && (!a.quotation || a.blockedReason) ? 'blocked' as const : a.quotation ? 'ready' as const : 'none' as const

/** 받는 사람: '이름 <주소>'면 이름을 먼저 */
export const recipientLabel = (raw: string) => { const m = /^\s*"?([^"<]+?)"?\s*<([^>]+)>\s*$/.exec(raw); return m ? `${m[1]} (${m[2]})` : raw }
const sentAt = (iso?: string | null) => iso ? new Date(iso).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '보낸 시각 미확인'

export function ReplyDraft({ projectId, requestId, crNumber, request, view, onClose }: {
  projectId: string; requestId: string; crNumber: string; request: RequestDetailDto; view: OrchestrationView | null; onClose: () => void
}) {
  const initial = useMemo(() => pickReplyDraft(view?.documents, null, request.aiTitle || request.title), [view?.documents, request.aiTitle, request.title])
  const [kind, setKind] = useState(initial.selectedKind)
  const [values, setValues] = useState({ to: replyRecipient(request.sources), subject: initial.subject, body: initial.body })
  const [errors, setErrors] = useState<ReplyFormErrors>({})
  const [connection, setConnection] = useState<MailConnection | null | undefined>(undefined)
  const [attachment, setAttachment] = useState<QuotationAttachmentView | null>(null)
  const [attachError, setAttachError] = useState(false)
  const [attach, setAttach] = useState(true)
  const [history, setHistory] = useState<ChangeRequestGmailReplyItem[] | null>(null)
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState<'' | 'save' | 'send'>('')
  const [confirming, setConfirming] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const sendKey = useRef(createIdempotencyKey())

  useEffect(() => {
    const controller = new AbortController()
    getMailConnection(controller.signal).then(setConnection, () => { if (!controller.signal.aborted) setConnection(null) })
    getChangeRequestQuotationAttachment(projectId, requestId, controller.signal).then(setAttachment, () => { if (!controller.signal.aborted) setAttachError(true) })
    listChangeRequestGmailReplies(projectId, requestId, controller.signal).then(setHistory, () => { if (!controller.signal.aborted) setHistory([]) })
    return () => controller.abort()
  }, [projectId, requestId])

  const auth = evaluateGmailAuthState(connection)
  const state = attachError ? 'error' : attachmentState(attachment)
  const quotation = state === 'ready' && attach ? attachment?.quotation ?? undefined : undefined
  const fileName = attachment?.fileName || '변경견적서 PDF'
  const sendBlock = !auth.ready ? 'Gmail 연결 뒤 보낼 수 있어요.'
    : state === 'loading' ? '견적서 첨부 상태를 확인하고 있어요.'
    : state === 'error' ? '견적서 첨부 상태를 확인하지 못해 보낼 수 없어요. 다시 열어 주세요.'
    : state === 'blocked' ? '승인 전 견적은 고객에게 보낼 수 없어요. 내부 확인 승인 뒤 보낼 수 있어요.'
    : state === 'ready' && !attach && attachment?.required ? '이 요청은 견적서를 함께 보내야 해요.' : ''
  const edited = () => { setStatus(null); sendKey.current = createIdempotencyKey() }
  const set = (key: keyof typeof values) => (e: { target: { value: string } }) => { setValues((v) => ({ ...v, [key]: e.target.value })); edited() }
  const pick = (next: string) => {
    const picked = pickReplyDraft(view?.documents, next, request.aiTitle || request.title)
    setKind(picked.selectedKind); setValues((v) => ({ ...v, subject: picked.subject, body: picked.body })); edited()
  }
  const valid = () => { const next = validateReplyForm(values); setErrors(next); return Object.keys(next).length === 0 }
  const fail = (e: unknown, what: '저장' | '보내기') => {
    const info = classifyGmailActionError(e)
    setStatus({ tone: 'error', text: info.uncertain ? `${info.message} ${what === '저장' ? '저장됐는지 Gmail 임시보관함을' : '보내졌는지 회신 기록과 Gmail 보낸편지함을'} 먼저 확인해 주세요.` : info.message })
    if (info.needsAuth) getMailConnection().then(setConnection, () => undefined)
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
      setStatus({ tone: 'ok', text: `Gmail 임시보관함에 저장했어요 (${auth.emailAddress}).` })
    } catch (e) { fail(e, '저장') } finally { setBusy('') }
  }
  const openConfirm = () => { if (!sendBlock && valid()) { setStatus(null); setConfirming(true) } }
  const send = async () => {
    setBusy('send'); setStatus(null)
    try {
      const result = await sendChangeRequestGmailReply(projectId, requestId, {
        to: values.to.trim(), subject: values.subject.trim(), body: values.body, quotation,
        idempotencyKey: sendKey.current, skippedTodoIds: remainingTodos(view?.todos).map((t) => t.todo_id),
      })
      sendKey.current = createIdempotencyKey()
      setConfirming(false)
      setStatus({ tone: 'ok', text: result.alreadySent ? `이미 보낸 메일이에요 (${sentAt(result.sentAt)}). 다시 보내지 않았어요.` : `${result.to}에게 보냈어요 (${sentAt(result.sentAt)}).` })
      listChangeRequestGmailReplies(projectId, requestId).then(setHistory, () => undefined)
    } catch (e) { setConfirming(false); fail(e, '보내기') } finally { setBusy('') }
  }

  if (showHistory) return <Drawer title="회신 기록" description={`${crNumber} · 보낸 메일 ${history?.length ?? 0}개`} onClose={() => setShowHistory(false)}
    footer={<button type="button" className="ut-button secondary" onClick={() => setShowHistory(false)}>닫기</button>}>
    {!history?.length ? <p className="lra-note">아직 보낸 회신 메일이 없어요.</p>
      : <ul className="lra-bin" aria-label="회신 기록">{history.map((h) => <li key={h.mailReplyId}><div>
        <strong>{h.subject || '(제목 없음)'}</strong>
        <span>{[recipientLabel(h.recipientEmail), sentAt(h.sentAt), h.fromEmail && `${h.fromEmail}에서 보냄`].filter(Boolean).join(' · ')}</span>
      </div></li>)}</ul>}
  </Drawer>

  const working = !!busy
  return <>
    <Drawer title="회신 메일 초안" description={`${crNumber} · 보내기 전에 받는 사람과 첨부를 확인해요`} busy={working || confirming} onClose={onClose}
      hint={sendBlock && connection !== undefined && state !== 'loading' ? <><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{state === 'blocked' ? '승인된 견적서가 있어야 보낼 수 있어요.' : sendBlock}</> : undefined}
      footer={<>
        <button type="button" className="ut-button secondary" disabled={working} onClick={() => void copy()}><Copy size={16} strokeWidth={1.5} aria-hidden />복사</button>
        <button type="button" className="ut-button secondary" disabled={working || !auth.ready} aria-busy={busy === 'save'} title={!auth.ready && connection !== undefined ? auth.message : undefined} onClick={() => void save()}>{busy === 'save' ? '저장 중' : '초안 저장'}</button>
        <button type="button" className="ut-button primary" disabled={working || !!sendBlock} aria-busy={busy === 'send'} title={sendBlock || undefined} onClick={openConfirm}><Send size={16} strokeWidth={1.5} aria-hidden />보내기</button>
      </>}>
      {initial.availableDrafts.length > 1 && <label className="ute-field"><span>초안 종류</span>
        <select value={kind ?? ''} disabled={working} onChange={(e) => pick(e.target.value)}>{initial.availableDrafts.map((d) => <option key={d.kind} value={d.kind}>{d.label}</option>)}</select></label>}
      {!initial.hasAiDraft && <p className="lra-note">AI 회신 초안이 아직 없어요. 분석이 끝나면 초안이 채워지고, 지금은 직접 쓸 수 있어요.</p>}
      <label className="ute-field"><span>받는 사람</span><input value={values.to} disabled={working} placeholder="name@example.com" aria-invalid={errors.to ? true : undefined} onChange={set('to')} />
        <small>{errors.to || '원문 메일의 보낸 사람이에요.'}</small></label>
      <label className="ute-field"><span>제목</span><input value={values.subject} disabled={working} aria-invalid={errors.subject ? true : undefined} onChange={set('subject')} />{errors.subject && <small>{errors.subject}</small>}</label>
      <label className="ute-field"><span>본문</span><textarea rows={8} value={values.body} disabled={working} aria-invalid={errors.body ? true : undefined} onChange={set('body')} />{errors.body && <small>{errors.body}</small>}</label>
      {(state === 'ready' || state === 'blocked') && <label className="lra-attach">
        <input type="checkbox" checked={state === 'ready' && attach} disabled={working || state === 'blocked'} onChange={(e) => { setAttach(e.target.checked); edited() }} />
        <span><strong>견적서 PDF 첨부 · {fileName} ({state === 'ready' ? '내부 확인 승인됨' : '내부 확인 대기'})</strong>
          <small>{state === 'blocked' ? '내부 확인 승인 뒤 첨부할 수 있어요.' : attachment?.required && !attach ? '이 요청은 견적서를 함께 보내야 해요.' : '보낼 때와 초안 저장에 함께 붙어요.'}</small></span>
      </label>}
      {state === 'blocked' && <p className="lra-warn" role="note"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{attachment?.blockedReason || '승인 전 견적은 고객에게 보낼 수 없어요.'} 초안 저장은 본문만 돼요.</p>}
      {state === 'error' && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />견적서 첨부 상태를 확인하지 못했어요. 보내기 전에 다시 열어 주세요.</p>}
      <div className="lra-notice info" role="note"><Info size={20} strokeWidth={1.5} aria-hidden />
        <div><strong>보내기는 담당자가 직접 눌러야 해요</strong><p>자동으로 보내지 않아요. 보낸 메일은 회신 기록에 남아요.</p></div></div>
      {connection !== undefined && !auth.ready && <div className="lra-notice warning" role="status"><CircleAlert size={20} strokeWidth={1.5} aria-hidden />
        <div><strong>Gmail 연결이 필요해요</strong><p>{auth.message} 복사는 지금도 할 수 있어요.</p></div>
        <button type="button" className="ut-button secondary sm" onClick={() => { window.location.hash = '/settings-integration' }}>메일 연동 설정 (기존 화면)</button></div>}
      {status && <p className={status.tone === 'ok' ? 'lra-note' : 'lra-error'} role={status.tone === 'ok' ? 'status' : 'alert'}>{status.tone === 'error' && <CircleAlert size={16} strokeWidth={1.5} aria-hidden />}{status.text}</p>}
      <button type="button" className="lra-link" disabled={history === null} onClick={() => setShowHistory(true)}>회신 기록 {history?.length ?? ''}</button>
    </Drawer>
    {confirming && <SendConfirm to={values.to.trim()} subject={values.subject.trim()} attachment={quotation ? fileName : ''} busy={busy === 'send'} onCancel={() => setConfirming(false)} onSend={() => void send()} />}
  </>
}

function SendConfirm({ to, subject, attachment, busy, onCancel, onSend }: { to: string; subject: string; attachment: string; busy: boolean; onCancel: () => void; onSend: () => void }) {
  useEffect(() => { document.querySelector<HTMLButtonElement>('.lra-send-cancel')?.focus() }, [])
  return <UtModal title={`${to}에게 보낼까요?`} width={560} onClose={() => { if (!busy) onCancel() }}
    footer={<>
      <button type="button" className="ut-button secondary lra-send-cancel" disabled={busy} onClick={onCancel}>취소</button>
      <button type="button" className="ut-button primary" disabled={busy} aria-busy={busy} onClick={onSend}>{busy ? '보내는 중' : '보내기'}</button>
    </>}>
    <p className="lra-dialog-text">제목: {subject} · 첨부: {attachment ? `${attachment} 1개` : '없음'}</p>
    <div className="lra-notice info" role="note"><Info size={20} strokeWidth={1.5} aria-hidden />
      <div><strong>보낸 메일은 되돌릴 수 없어요</strong><p>고객 메일함에 바로 도착해요. 보낸 시각과 첨부는 회신 기록에 남아요.</p></div></div>
  </UtModal>
}
