/* 회신 메일 초안 (05-F12, 실서비스). AI가 만든 회신 초안을 고쳐 Gmail 임시보관함에 저장하거나 복사한다. 여기서는 보내지 않는다.
 * 기존 회신 메일 화면과 같은 API·규칙을 쓴다. 발송·발송 이력은 기존 화면에 남긴다 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { CircleAlert, Copy, Info, X } from 'lucide-react'
import {
  classifyGmailActionError, createChangeRequestGmailDraft, getChangeRequestQuotationAttachment, getMailConnection,
  type MailConnection, type QuotationAttachmentView,
} from '../settings/api/mail'
import type { OrchestrationView, RequestDetailDto } from '../ai-workspace/api/workflow'
import { evaluateGmailAuthState, extractEmailAddress, pickReplyDraft, validateReplyForm, type ReplyFormErrors } from '../ai-workspace/reply-mail/replyMailModel'

/** 받는 사람: 메일 자동 수집 요청의 발신자를 먼저, 없으면 주소가 있는 첫 원문 */
export const replyRecipient = (sources: RequestDetailDto['sources']) => {
  const auto = sources.find((s) => (s.channel || '').toUpperCase() === 'GMAIL_AUTO' && extractEmailAddress(s.requester))
  return extractEmailAddress((auto ?? sources.find((s) => extractEmailAddress(s.requester)))?.requester)
}

export function ReplyDraft({ projectId, requestId, crNumber, request, view, onClose }: {
  projectId: string; requestId: string; crNumber: string; request: RequestDetailDto; view: OrchestrationView | null; onClose: () => void
}) {
  const initial = useMemo(() => pickReplyDraft(view?.documents, null, request.aiTitle || request.title), [view?.documents, request.aiTitle, request.title])
  const [kind, setKind] = useState(initial.selectedKind)
  const [values, setValues] = useState({ to: replyRecipient(request.sources), subject: initial.subject, body: initial.body })
  const [errors, setErrors] = useState<ReplyFormErrors>({})
  const [connection, setConnection] = useState<MailConnection | null | undefined>(undefined)
  const [attachment, setAttachment] = useState<QuotationAttachmentView | null>(null)
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    getMailConnection(controller.signal).then(setConnection, () => { if (!controller.signal.aborted) setConnection(null) })
    getChangeRequestQuotationAttachment(projectId, requestId, controller.signal).then(setAttachment, () => undefined)
    return () => controller.abort()
  }, [projectId, requestId])
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !saving) onClose() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.() }
  }, [onClose, saving])

  const auth = evaluateGmailAuthState(connection)
  const unapproved = !!attachment?.required && (!attachment.quotation || !!attachment.blockedReason)
  const set = (key: keyof typeof values) => (e: { target: { value: string } }) => { setValues((v) => ({ ...v, [key]: e.target.value })); setStatus(null) }
  const pick = (next: string) => {
    const picked = pickReplyDraft(view?.documents, next, request.aiTitle || request.title)
    setKind(picked.selectedKind); setValues((v) => ({ ...v, subject: picked.subject, body: picked.body })); setStatus(null)
  }
  const valid = () => { const next = validateReplyForm(values); setErrors(next); return Object.keys(next).length === 0 }
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${values.subject}\n\n${values.body}`); setStatus({ tone: 'ok', text: '제목과 본문을 복사했어요.' }) }
    catch { setStatus({ tone: 'error', text: '복사하지 못했어요. 본문을 직접 선택해 복사해 주세요.' }) }
  }
  const save = async () => {
    if (!auth.ready || !valid()) return
    setSaving(true); setStatus(null)
    try {
      await createChangeRequestGmailDraft(projectId, requestId, { to: values.to.trim(), subject: values.subject.trim(), body: values.body, quotation: unapproved ? undefined : attachment?.quotation ?? undefined })
      setStatus({ tone: 'ok', text: `Gmail 임시보관함에 저장했어요 (${auth.emailAddress}). 보내기는 Gmail에서 직접 해요.` })
    } catch (e) {
      const info = classifyGmailActionError(e)
      setStatus({ tone: 'error', text: info.uncertain ? `${info.message} 저장됐는지 Gmail 임시보관함을 먼저 확인해 주세요.` : info.message })
      if (info.needsAuth) getMailConnection().then(setConnection, () => undefined)
    } finally { setSaving(false) }
  }

  return <div className="ut-overlay lra-drawer-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose() }}>
    <div ref={panel} className="lra-drawer" role="dialog" aria-modal="true" aria-label="회신 메일 초안" tabIndex={-1}>
      <header>
        <div><h2>회신 메일 초안</h2><p>{crNumber} · 초안만 저장해요 · 보내기는 메일 앱에서 직접 해요</p></div>
        <button type="button" className="ut-icon-button" aria-label="닫기" disabled={saving} onClick={onClose}><X size={20} strokeWidth={1.5} /></button>
      </header>
      <div className="lra-drawer-body">
        {initial.availableDrafts.length > 1 && <label className="ute-field"><span>초안 종류</span>
          <select value={kind ?? ''} disabled={saving} onChange={(e) => pick(e.target.value)}>{initial.availableDrafts.map((d) => <option key={d.kind} value={d.kind}>{d.label}</option>)}</select></label>}
        {!initial.hasAiDraft && <p className="lra-note">AI 회신 초안이 아직 없어요. 분석이 끝나면 초안이 채워지고, 지금은 직접 쓸 수 있어요.</p>}
        <label className="ute-field"><span>받는 사람</span><input value={values.to} disabled={saving} placeholder="name@example.com" aria-invalid={errors.to ? true : undefined} onChange={set('to')} />
          <small>{errors.to || '원문 메일의 보낸 사람이에요.'}</small></label>
        <label className="ute-field"><span>제목</span><input value={values.subject} disabled={saving} aria-invalid={errors.subject ? true : undefined} onChange={set('subject')} />{errors.subject && <small>{errors.subject}</small>}</label>
        <label className="ute-field"><span>본문</span><textarea rows={8} value={values.body} disabled={saving} aria-invalid={errors.body ? true : undefined} onChange={set('body')} />{errors.body && <small>{errors.body}</small>}</label>
        <div className="lra-notice" role="note"><Info size={20} strokeWidth={1.5} aria-hidden />
          <div><strong>여기서는 메일을 보내지 않아요</strong><p>초안을 저장하거나 복사해서 쓰는 메일 앱에서 보내요. 보낸 기록은 남지 않아요.</p></div></div>
        {unapproved && <div className="lra-notice warning" role="note"><CircleAlert size={20} strokeWidth={1.5} aria-hidden />
          <div><strong>내부 승인 전 견적이에요</strong><p>견적서 PDF 없이 본문만 저장돼요. 승인 전에는 Gmail에서 보내지 마세요.</p></div></div>}
        {connection !== undefined && !auth.ready && <div className="lra-notice warning" role="status"><CircleAlert size={20} strokeWidth={1.5} aria-hidden />
          <div><strong>Gmail 임시보관함에 저장하려면 연결이 필요해요</strong><p>{auth.message} 복사는 지금도 할 수 있어요.</p></div>
          <button type="button" className="ut-button secondary sm" onClick={() => { window.location.hash = '/settings-integration' }}>메일 연동 설정 (기존 화면)</button></div>}
        {status && <p className={status.tone === 'ok' ? 'lra-note' : 'lra-error'} role={status.tone === 'ok' ? 'status' : 'alert'}>{status.tone === 'error' && <CircleAlert size={16} strokeWidth={1.5} aria-hidden />}{status.text}</p>}
        <button type="button" className="lra-link" onClick={() => { window.location.hash = `/reply-mail?project=${encodeURIComponent(projectId)}&request=${encodeURIComponent(requestId)}` }}>견적 첨부 확인·발송·발송 이력은 기존 회신 메일 화면에서 열기</button>
      </div>
      <footer>
        <button type="button" className="ut-button secondary" disabled={saving} onClick={() => void copy()}><Copy size={16} strokeWidth={1.5} aria-hidden />복사</button>
        <button type="button" className="ut-button primary" disabled={saving || !auth.ready} aria-busy={saving} title={!auth.ready && connection !== undefined ? auth.message : undefined} onClick={() => void save()}>{saving ? '저장 중' : '초안 저장'}</button>
      </footer>
    </div>
  </div>
}
