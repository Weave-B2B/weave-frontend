import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, errorMessage } from '../../shared/api/client'
import { createProposalGmailDraft } from './api/estimateAgreement'
import { getMailAuthorizeUrl, getMailConnection, mailAuthorizeTarget, type MailConnection } from '../settings/api/mail'

export function ProposalGmailDraftPanel({ proposalId, contentHash, approvalId, version, title, blocked, emailDraft, onOpenReplyMail }: {
  proposalId?: string; contentHash?: string; approvalId?: string; version?: number; title: string; blocked: boolean
  emailDraft?: { subject?: string | null; body?: string | null } | null
  /** 고객 회신 메일 화면(검토 및 발송)으로 이동 */
  onOpenReplyMail?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [connection, setConnection] = useState<MailConnection | null | undefined>(undefined)
  const [to, setTo] = useState(''), [subject, setSubject] = useState(`${title} 견적서 전달`)
  const [body, setBody] = useState('')
  const subjectEdited = useRef(false), bodyEdited = useRef(false)
  useEffect(() => {
    if (!subjectEdited.current) setSubject(emailDraft?.subject?.trim() || `${title} 견적서 전달`)
    if (!bodyEdited.current) setBody(emailDraft?.body || '')
  }, [emailDraft?.subject, emailDraft?.body, title])
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [uncertain, setUncertain] = useState(false), [draftId, setDraftId] = useState('')
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    getMailConnection(controller.signal).then(setConnection).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)) })
    return () => controller.abort()
  }, [open])
  const authorize = async () => {
    setError(''); setBusy(true)
    try {
      const result = await getMailAuthorizeUrl()
      window.location.assign(mailAuthorizeTarget(result.authorizeUrl))
    } catch (e) { setError(errorMessage(e)); setBusy(false) }
  }
  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!proposalId || !contentHash || !approvalId || blocked || !connection?.canCompose) return
    setBusy(true); setError(''); setUncertain(false)
    try { setDraftId((await createProposalGmailDraft(proposalId, { expectedContentHash: contentHash, approvalId, to, subject, body })).draftId) }
    catch (e) { setError(errorMessage(e)); setUncertain(!(e instanceof ApiError) || e.status === 0 || e.status >= 500) }
    finally { setBusy(false) }
  }
  return <section className="wv-final-impact__panel wv-gmail-draft"><h2>Gmail 메일 임시저장</h2>
    <div className="wv-gmail-draft__actions">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? '접기' : '메일 내용 확인'}</button>
      {onOpenReplyMail && <button type="button" className="is-primary" disabled={busy || blocked} onClick={onOpenReplyMail}>전송하기</button>}
    </div>
    {open && <>
      <p>변경 검토 내용과 협의 사항을 포함한 변경견적서 v{version ?? '—'} PDF 1개를 첨부합니다. Gmail에 임시저장하며 고객에게 발송하지 않습니다.</p>
      <p>{emailDraft?.body?.trim() ? '현재 산정과 일치하는 AI 협의 안내 문안을 불러왔습니다. 내용을 확인하고 수정할 수 있습니다.' : '현재 산정과 일치하는 AI 메일 문안을 찾지 못했습니다. 내용을 직접 입력해 주세요.'}</p>
      {blocked || !approvalId ? <p>최신 산정과 수신자·유효기간을 확인하고 내부 확인을 완료한 뒤 메일을 임시저장할 수 있습니다.</p> : null}
      {connection === null || (connection && !connection.canCompose) ? <><p>Gmail 연결 및 메일 임시저장 권한이 필요합니다. 동의 후 이 화면으로 돌아와 주세요.</p><button type="button" disabled={busy} onClick={() => void authorize()}>Gmail 권한 연결</button></> : null}
      {connection?.canCompose && <p>연결 계정: {connection.emailAddress}</p>}
      <form onSubmit={save}>
        <label>받는 사람 이메일<input type="email" required maxLength={320} value={to} onChange={e => setTo(e.target.value)} /></label>
        <label>제목<input required maxLength={300} value={subject} onChange={e => { subjectEdited.current = true; setSubject(e.target.value) }} /></label>
        <label>본문<textarea required maxLength={20000} rows={12} value={body} onChange={e => { bodyEdited.current = true; setBody(e.target.value) }} /></label>
        <button disabled={busy || blocked || !approvalId || !connection?.canCompose || !!draftId}>Gmail에 임시저장</button>
      </form>
      {error && <p role="alert">{error}{uncertain && ' · 저장 여부가 불확실하면 Gmail의 임시보관함을 먼저 확인해 주세요.'}</p>}
      {draftId && <p role="status">Gmail에 임시저장했습니다. Gmail의 임시보관함에서 확인해 주세요. <a href="https://mail.google.com/" target="_blank" rel="noreferrer">Gmail 열기</a></p>}
    </>}
  </section>
}
