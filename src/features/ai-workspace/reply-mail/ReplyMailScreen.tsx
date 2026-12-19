import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, Copy, ExternalLink, FileText, Mail, RefreshCw, Send } from 'lucide-react'
import { ProposalPdfPanel } from '../../agreements/ProposalPdfPanel'
import { AppFrame } from '../../../layouts/AppLayout'
import { AppGnb } from '../../../layouts/ProjectLayout'
import { errorMessage } from '../../../shared/api/client'
import { getProjectDetail, type ProjectDetailData } from '../../projects/api/projects'
import {
  classifyGmailActionError,
  createChangeRequestGmailDraft,
  getChangeRequestQuotationAttachment,
  type QuotationAttachmentView,
  getMailAuthorizeUrl,
  getMailComposeAuthorizeUrl,
  getMailConnection,
  listChangeRequestGmailReplies,
  mailAuthorizeTarget,
  sendChangeRequestGmailReply,
  type ChangeRequestGmailReplyItem,
  type ChangeRequestGmailSendResponse,
  type MailConnection,
} from '../../settings/api/mail'
import { getOrchestrationStatus, getRequest, type OrchestrationView, type RequestDetailDto } from '../api/workflow'
import {
  createIdempotencyKey,
  draftKindLabel,
  evaluateGmailAuthState,
  extractEmailAddress,
  pickReplyDraft,
  validateReplyForm,
  type ReplyFormErrors,
} from './replyMailModel'
import { TODO_OWNER_LABELS, TODO_STATUS_LABELS, remainingTodos } from '../ai-task/runTodos'
import { senderName } from '../../requests/projectRequests'
import { channelLabel } from '../../requests/api/changeRequests'

export interface ReplyMailScreenProps {
  projectId: string
  requestId: string
  initialDraftKind?: string | null
  onBackToAnalysis: (projectId: string, requestId: string) => void
  onOpenProposal?: (projectId: string, requestId: string) => void
  onBackToProject: () => void
}

type DraftLoadState = 'loading' | 'analyzing' | 'failed' | 'empty' | 'ready'
type SendPhase = 'idle' | 'confirming' | 'sending' | 'sent' | 'error'

export function ReplyMailScreen({
  projectId,
  requestId,
  initialDraftKind,
  onBackToAnalysis,
  onOpenProposal,
  onBackToProject,
}: ReplyMailScreenProps) {
  const [project, setProject] = useState<ProjectDetailData | null>(null)
  const [requestDetail, setRequestDetail] = useState<RequestDetailDto | null>(null)
  const [orchestration, setOrchestration] = useState<OrchestrationView | null>(null)
  const [loadError, setLoadError] = useState('')
  const [attachment, setAttachment] = useState<QuotationAttachmentView | null>(null)
  const [attachmentError, setAttachmentError] = useState('')
  const [loadingContext, setLoadingContext] = useState(true)

  const [connection, setConnection] = useState<MailConnection | null | undefined>(undefined)
  const [connectionError, setConnectionError] = useState('')
  const [authorizing, setAuthorizing] = useState(false)

  const [selectedKind, setSelectedKind] = useState<string | null>(initialDraftKind ?? null)
  const [to, setTo] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [fieldErrors, setFieldErrors] = useState<ReplyFormErrors>({})

  const toEdited = useRef(false)
  const subjectEdited = useRef(false)
  const bodyEdited = useRef(false)
  const idempotencyKeyRef = useRef(createIdempotencyKey())

  const [copied, setCopied] = useState(false)
  const [draftSaving, setDraftSaving] = useState(false)
  const [draftResult, setDraftResult] = useState<{ draftId: string; threadId: string | null } | null>(null)
  const [draftError, setDraftError] = useState('')

  const [sendPhase, setSendPhase] = useState<SendPhase>('idle')
  const authBannerRef = useRef<HTMLDivElement | null>(null)
  const attachmentBoxRef = useRef<HTMLDivElement | null>(null)
  const [highlightTarget, setHighlightTarget] = useState<'auth' | 'attachment' | null>(null)

  const triggerBlockedHighlight = useCallback((kind: 'auth' | 'attachment') => {
    setHighlightTarget(kind)
    const target = kind === 'attachment' ? attachmentBoxRef.current : authBannerRef.current
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => {
      setHighlightTarget((prev) => (prev === kind ? null : prev))
    }, 2400)
  }, [])
  const [sendResult, setSendResult] = useState<ChangeRequestGmailSendResponse | null>(null)
  const [sendError, setSendError] = useState<{ message: string; needsAuth: boolean; authKind: 'connect' | 'compose' | 'reconnect' | null; uncertain: boolean } | null>(null)
  const [replyHistory, setReplyHistory] = useState<ChangeRequestGmailReplyItem[]>([])

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    setLoadingContext(true)
    setLoadError('')
    setConnectionError('')
    setAttachmentError('')
    setAttachment(null)

    const [projRes, reqRes, orchRes, connRes, historyRes, attachmentRes] = await Promise.allSettled([
      getProjectDetail(projectId, signal),
      getRequest(projectId, requestId, signal),
      getOrchestrationStatus(projectId, requestId, signal),
      getMailConnection(signal),
      listChangeRequestGmailReplies(projectId, requestId, signal),
      getChangeRequestQuotationAttachment(projectId, requestId, signal),
    ])

    if (signal?.aborted) return

    if (projRes.status === 'fulfilled') setProject(projRes.value)
    if (reqRes.status === 'fulfilled') {
      setRequestDetail(reqRes.value.value)
      // 메일 자동 수신(GMAIL_AUTO) 요청만 원문 발신자 주소로 받는 사람을 채운다 (사용자가 고친 값은 덮어쓰지 않는다)
      const autoSource = reqRes.value.value.sources?.find((source) => (source.channel || '').toUpperCase() === 'GMAIL_AUTO')
      const autoTo = extractEmailAddress(autoSource?.requester)
      if (autoTo && !toEdited.current) setTo((prev) => prev || autoTo)
      if (!toEdited.current) {
        const sources = reqRes.value.value.sources ?? []
        const gmailSource = sources.find((s) => (s.channel || '').toUpperCase() === 'GMAIL_AUTO' && extractEmailAddress(s.requester))
        const anySource = sources.find((s) => extractEmailAddress(s.requester))
        const detected = extractEmailAddress((gmailSource ?? anySource)?.requester)
        if (detected) setTo(detected)
      }
    } else {
      setLoadError(errorMessage(reqRes.reason))
    }

    if (orchRes.status === 'fulfilled') {
      setOrchestration(orchRes.value)
    } else {
      setOrchestration(null)
    }

    if (connRes.status === 'fulfilled') {
      setConnection(connRes.value)
    } else {
      setConnection(null)
      setConnectionError(errorMessage(connRes.reason))
    }

    if (historyRes.status === 'fulfilled') {
      setReplyHistory(historyRes.value)
      // 메일 자동 수신 요청은 원문 발신자 주소가 우선. 이력 주소는 그 외 채널에서만 채운다
      const isAutoMail = reqRes.status === 'fulfilled'
        && reqRes.value.value.sources?.some((source) => (source.channel || '').toUpperCase() === 'GMAIL_AUTO')
      if (!toEdited.current && !isAutoMail) {
        const historyTo = extractEmailAddress(historyRes.value.find((h) => h.recipientEmail)?.recipientEmail)
        if (historyTo) setTo((prev) => prev || historyTo)
      }
    }

    if (attachmentRes.status === 'fulfilled') setAttachment(attachmentRes.value)
    else setAttachmentError(errorMessage(attachmentRes.reason))
    setLoadingContext(false)
  }, [projectId, requestId])

  useEffect(() => {
    const controller = new AbortController()
    void loadAll(controller.signal)
    return () => controller.abort()
  }, [loadAll])

  const draftPick = useMemo(
    () => pickReplyDraft(orchestration?.documents, selectedKind, requestDetail?.aiTitle || requestDetail?.title),
    [orchestration?.documents, selectedKind, requestDetail?.aiTitle, requestDetail?.title],
  )

  useEffect(() => {
    if (!subjectEdited.current && draftPick.subject) {
      setSubject(draftPick.subject)
    }
    if (!bodyEdited.current && draftPick.hasAiDraft) {
      setBody(draftPick.body)
    }
    if (!selectedKind && draftPick.selectedKind) {
      setSelectedKind(draftPick.selectedKind)
    }
  }, [draftPick, selectedKind])

  const draftLoadState: DraftLoadState = useMemo(() => {
    if (loadingContext) return 'loading'
    if (draftPick.hasAiDraft) return 'ready'
    const status = orchestration?.status?.toLowerCase() || ''
    if (status === 'running' || status === 'queued' || status === 'pending') return 'analyzing'
    if (status === 'error' || status === 'failed') return 'failed'
    return 'empty'
  }, [loadingContext, draftPick.hasAiDraft, orchestration?.status])

  const authState = useMemo(() => evaluateGmailAuthState(connection), [connection])

  const attachmentBlocked = loadingContext || !attachment || !!attachment.blockedReason || (attachment.required && !attachment.quotation)
  const isUnapprovedDraft = Boolean(attachment?.required && (!attachment?.quotation || attachment?.blockedReason))
  const hasGmailThread = useMemo(
    () =>
      (requestDetail?.sources ?? []).some((s) => (s.channel || '').toUpperCase() === 'GMAIL_AUTO') ||
      replyHistory.some((h) => Boolean(h.gmailThreadId)),
    [requestDetail?.sources, replyHistory],
  )
  // 끝나지 않은 할 일은 이번 답장에서 모두 뺀다 (#208, 우측 하단 할 일 목록에서 확인). 서버는 빼지 않은 할 일이 있으면 발송을 막는다
  const openTodos = useMemo(() => remainingTodos(orchestration?.todos), [orchestration?.todos])
  const sendDisabledReason = !authState.ready
    ? 'Gmail 발송·임시저장 권한 연결 후 사용할 수 있습니다.'
    : loadingContext
      ? '요청과 첨부 상태를 확인하고 있습니다.'
      : attachmentError
        ? `첨부 확인 실패: ${attachmentError}`
        : attachment?.blockedReason || (attachment?.required && !attachment?.quotation ? '변경견적서 내부 확인(승인)을 완료해야 메일을 발송할 수 있습니다.' : '')

  useEffect(() => {
    idempotencyKeyRef.current = createIdempotencyKey()
    setDraftResult(null)
    setSendPhase('idle')
  }, [attachment?.quotation?.proposalId, attachment?.quotation?.contentHash, attachment?.quotation?.approvalId])

  const resetSendKeyOnEdit = () => {
    idempotencyKeyRef.current = createIdempotencyKey()
    if (sendPhase === 'sent' || sendPhase === 'error') {
      setSendPhase('idle')
      setSendError(null)
    }
    setDraftResult(null)
    setDraftError('')
  }

  const handleSelectDraftKind = (kind: string) => {
    const picked = pickReplyDraft(orchestration?.documents, kind, requestDetail?.aiTitle || requestDetail?.title)
    setSelectedKind(kind)
    subjectEdited.current = false
    bodyEdited.current = false
    setSubject(picked.subject)
    setBody(picked.body)
    setFieldErrors({})
    resetSendKeyOnEdit()
  }

  const handleAuthorize = async (kind: 'connect' | 'compose' | 'reconnect') => {
    setAuthorizing(true)
    setConnectionError('')
    try {
      const result = kind === 'compose'
        ? await getMailComposeAuthorizeUrl()
        : await getMailAuthorizeUrl()
      window.location.assign(mailAuthorizeTarget(result.authorizeUrl))
    } catch (e) {
      setConnectionError(errorMessage(e))
      setAuthorizing(false)
    }
  }

  const handleCopy = async () => {
    const text = [subject.trim() ? `제목: ${subject.trim()}` : '', body].filter(Boolean).join('\n\n')
    if (!text.trim()) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setDraftError('클립보드 복사에 실패했습니다. 본문을 직접 선택해 복사해 주세요.')
    }
  }

  const validateBeforeAction = (): boolean => {
    const errors = validateReplyForm({ to, subject, body })
    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  const handleSaveDraft = async () => {
    if (draftSaving || sendPhase === 'sending' || loadingContext) return
    if (!authState.ready) {
      triggerBlockedHighlight('auth')
      return
    }
    if (!validateBeforeAction()) return
    if (isUnapprovedDraft) {
      const confirmed = window.confirm(
        '아직 내부 승인이 완료되지 않은 견적입니다.\n\n' +
          '• 변경견적서 PDF는 첨부되지 않고 본문만 Gmail 임시보관함에 저장됩니다.\n' +
          '• 본문 상단에 [내부 승인 전 임시 초안] 안내가 포함되니, 승인 완료 전 Gmail에서 직접 발송하지 않도록 주의해 주세요.\n\n' +
          '계속 임시저장할까요?',
      )
      if (!confirmed) return
    }
    setDraftSaving(true)
    setDraftError('')
    setDraftResult(null)
    try {
      const res = await createChangeRequestGmailDraft(projectId, requestId, {
        to: to.trim(),
        subject: subject.trim(),
        body,
        quotation: !isUnapprovedDraft ? attachment?.quotation ?? undefined : undefined,
      })
      setDraftResult(res)
    } catch (e) {
      const info = classifyGmailActionError(e)
      setDraftError(info.uncertain ? `${info.message} · 저장 여부가 불확실하면 Gmail 임시보관함을 먼저 확인해 주세요.` : info.message)
      if (info.needsAuth) {
        void getMailConnection().then(setConnection).catch(() => undefined)
      }
    } finally {
      setDraftSaving(false)
    }
  }

  const handleOpenConfirm = () => {
    if (sendPhase === 'sending' || draftSaving) return
    if (attachmentBlocked) {
      triggerBlockedHighlight('attachment')
      return
    }
    if (!authState.ready) {
      triggerBlockedHighlight('auth')
      return
    }
    if (!validateBeforeAction()) return
    setSendError(null)
    setSendPhase('confirming')
  }

  const handleConfirmSend = async () => {
    if (!validateBeforeAction() || attachmentBlocked || !authState.ready || sendPhase === 'sending') return
    setSendPhase('sending')
    setSendError(null)
    try {
      const result = await sendChangeRequestGmailReply(projectId, requestId, {
        to: to.trim(),
        subject: subject.trim(),
        body,
        quotation: attachment?.quotation ?? undefined,
        idempotencyKey: idempotencyKeyRef.current,
        skippedTodoIds: openTodos.map((todo) => todo.todo_id),
      })
      setSendResult(result)
      setSendPhase('sent')
      idempotencyKeyRef.current = createIdempotencyKey()
      listChangeRequestGmailReplies(projectId, requestId).then(setReplyHistory).catch(() => undefined)
    } catch (e) {
      const info = classifyGmailActionError(e)
      setSendError(info)
      setSendPhase('error')
      if (info.needsAuth) {
        void getMailConnection().then(setConnection).catch(() => undefined)
      }
    }
  }

  const requesterRaw = requestDetail?.sources[0]?.requester || ''
  const detectedEmail = extractEmailAddress(requesterRaw)
  const primarySource = requestDetail?.sources[0]

  return (
    <AppFrame
      sidebar={{
        active: '변경 요청',
        favorite: project?.projectName || '현재 프로젝트',
        onFavorite: onBackToProject,
        onRequests: () => onBackToAnalysis(projectId, requestId),
      }}
    >
      <div className="wv-reply-mail">
        <div className="wv-reply-mail__body">
          <AppGnb onBack={() => onBackToAnalysis(projectId, requestId)} projectId={projectId} requestId={requestId} />
          <div className="wv-reply-mail__project-bar">
            <span>
              {project?.projectName || '프로젝트'} · {project?.customerName || '고객사 미지정'}
            </span>
            <span>{requestDetail?.crNumber || ''}</span>
          </div>

        <main className="wv-reply-mail__page">
          <div className="wv-reply-mail__back-row">
            <button
              type="button"
              className="wv-reply-mail__btn is-plain"
              onClick={() => onBackToAnalysis(projectId, requestId)}
            >
              <ArrowLeft size={15} aria-hidden="true" />
              AI 작업 및 판단으로 돌아가기
            </button>
            <button
              type="button"
              className="wv-reply-mail__btn"
              onClick={() => void loadAll()}
              disabled={loadingContext}
            >
              <RefreshCw size={14} aria-hidden="true" />
              상태 새로고침
            </button>
          </div>

          <header className="wv-reply-mail__header">
            <div>
              <h1>고객 회신 메일 검토 및 발송</h1>
              <p className="wv-reply-mail__subtitle">
                AI가 작성한 초안을 검토·수정하고, 수신자를 확인한 뒤 Gmail 임시저장 또는 실제 발송을 진행합니다.
              </p>
            </div>
            <div className="wv-reply-mail__header-actions">
              {authState.ready ? (
                <span className="wv-reply-mail__badge is-success">
                  <Mail size={13} aria-hidden="true" />
                  연결 계정: {authState.emailAddress}
                </span>
              ) : (
                <span className="wv-reply-mail__badge is-warning">Gmail 발송 권한 확인 필요</span>
              )}
            </div>
          </header>

          {loadError && (
            <div className="wv-reply-mail__banner is-error" role="alert">
              <div className="wv-reply-mail__banner-copy">
                <strong>요청 정보를 불러오지 못했습니다.</strong>
                <p>{loadError}</p>
              </div>
              <button type="button" className="wv-reply-mail__btn" onClick={() => void loadAll()}>
                다시 불러오기
              </button>
            </div>
          )}

          {/* Gmail 연결/권한 안내 배너 */}
          {!authState.ready && (
            <div
              ref={authBannerRef}
              className={`wv-reply-mail__banner ${authState.status === 'checking' ? 'is-info' : 'is-warning'}${highlightTarget === 'auth' ? ' is-highlighted' : ''}`}
              role="status"
            >
              <div className="wv-reply-mail__banner-copy">
                <strong>
                  {authState.status === 'not_connected'
                    ? 'Gmail 계정 연결이 필요합니다'
                    : authState.status === 'expired'
                      ? 'Gmail 인증을 다시 연결해 주세요'
                      : authState.status === 'needs_compose'
                        ? 'Gmail 발송·임시저장 권한 동의가 필요합니다'
                        : 'Gmail 연결 확인 중'}
                </strong>
                <p>{connectionError || authState.message}</p>
              </div>
              {authState.status !== 'checking' && (
                <button
                  type="button"
                  className="wv-reply-mail__btn is-primary"
                  disabled={authorizing}
                  onClick={() =>
                    void handleAuthorize(
                      authState.status === 'needs_compose'
                        ? 'compose'
                        : authState.status === 'expired'
                          ? 'reconnect'
                          : 'connect',
                    )
                  }
                >
                  {authorizing
                    ? '이동 중...'
                    : authState.status === 'needs_compose'
                      ? '발송 권한 연결'
                      : authState.status === 'expired'
                        ? 'Gmail 다시 연결'
                        : 'Gmail 계정 연결'}
                </button>
              )}
            </div>
          )}

          <div className="wv-reply-mail__grid">
            {/* 왼쪽: 메일 초안 검토·수정 및 발송 */}
            <section className="wv-reply-mail__card" aria-label="메일 초안 작성 및 발송">
              <div className="wv-reply-mail__card-head">
                <h2>회신 메일 작성</h2>
                {hasGmailThread && (
                  <span className="wv-reply-mail__badge is-info">기존 메일 스레드에 회신 연결</span>
                )}
              </div>

              {/* 초안 생성 상태 배너 */}
              {draftLoadState === 'loading' && (
                <div className="wv-reply-mail__banner is-info" role="status">
                  <div className="wv-reply-mail__banner-copy">
                    <strong>AI 초안과 요청 정보를 불러오는 중입니다...</strong>
                  </div>
                </div>
              )}
              {draftLoadState === 'analyzing' && (
                <div className="wv-reply-mail__banner is-info" role="status">
                  <div className="wv-reply-mail__banner-copy">
                    <strong>AI 분석이 아직 진행 중입니다.</strong>
                    <p>분석이 완료되면 생성된 초안을 불러올 수 있습니다. 필요한 경우 아래에 직접 작성해 발송할 수도 있습니다.</p>
                  </div>
                </div>
              )}
              {draftLoadState === 'failed' && (
                <div className="wv-reply-mail__banner is-error" role="alert">
                  <div className="wv-reply-mail__banner-copy">
                    <strong>AI 회신 초안 생성에 실패했습니다.</strong>
                    <p>원문을 참고해 직접 내용을 작성하거나, AI 분석 화면으로 돌아가 분석을 다시 실행해 주세요.</p>
                  </div>
                  <button
                    type="button"
                    className="wv-reply-mail__btn"
                    onClick={() => onBackToAnalysis(projectId, requestId)}
                  >
                    AI 분석 화면으로
                  </button>
                </div>
              )}
              {draftLoadState === 'empty' && (
                <div className="wv-reply-mail__banner" role="status">
                  <div className="wv-reply-mail__banner-copy">
                    <strong>아직 생성된 AI 회신 초안이 없습니다.</strong>
                    <p>수신자와 제목, 본문을 직접 입력해 임시저장하거나 발송할 수 있습니다.</p>
                  </div>
                </div>
              )}
              {draftLoadState === 'ready' && (
                <div className="wv-reply-mail__banner is-info" role="status">
                  <div className="wv-reply-mail__banner-copy">
                    <strong>{draftKindLabel(selectedKind || 'email')}을 불러왔습니다.</strong>
                    <p>AI가 작성한 내용은 발송 전 반드시 담당자가 검토하고 필요 시 수정해 주세요.</p>
                  </div>
                </div>
              )}

              {draftPick.availableDrafts.length > 1 && (
                <div className="wv-reply-mail__draft-chips" role="group" aria-label="AI 초안 종류 선택">
                  {draftPick.availableDrafts.map((doc) => (
                    <button
                      key={doc.kind}
                      type="button"
                      className={`wv-reply-mail__chip${selectedKind === doc.kind ? ' is-active' : ''}`}
                      onClick={() => handleSelectDraftKind(doc.kind)}
                    >
                      {doc.label}
                    </button>
                  ))}
                </div>
              )}

              <form
                className="wv-reply-mail__form"
                onSubmit={(e) => {
                  e.preventDefault()
                  handleOpenConfirm()
                }}
                noValidate
              >
                <div className={`wv-reply-mail__field${fieldErrors.to ? ' has-error' : ''}`}>
                  <label htmlFor="reply-mail-to" className="wv-reply-mail__field-label">
                    <span>받는 사람 이메일 (필수)</span>
                    {requesterRaw && <span>원문 요청자: {requesterRaw}</span>}
                  </label>
                  <input
                    id="reply-mail-to"
                    type="email"
                    maxLength={320}
                    placeholder="customer@company.com"
                    value={to}
                    onChange={(e) => {
                      toEdited.current = true
                      setTo(e.target.value)
                      setFieldErrors((prev) => ({ ...prev, to: undefined }))
                      resetSendKeyOnEdit()
                    }}
                  />
                  {!detectedEmail && !to.trim() && (
                    <span className="wv-reply-mail__hint">
                      요청 원문에서 수신자 이메일을 찾지 못했습니다. 회신할 고객 이메일 주소를 직접 입력해 주세요.
                    </span>
                  )}
                  {fieldErrors.to && (
                    <span className="wv-reply-mail__error" role="alert">
                      {fieldErrors.to}
                    </span>
                  )}
                </div>

                <div className={`wv-reply-mail__field${fieldErrors.subject ? ' has-error' : ''}`}>
                  <label htmlFor="reply-mail-subject" className="wv-reply-mail__field-label">
                    <span>제목 (필수)</span>
                    <span>{subject.length}/300</span>
                  </label>
                  <input
                    id="reply-mail-subject"
                    type="text"
                    maxLength={300}
                    placeholder="회신 메일 제목을 입력해 주세요"
                    value={subject}
                    onChange={(e) => {
                      subjectEdited.current = true
                      setSubject(e.target.value)
                      setFieldErrors((prev) => ({ ...prev, subject: undefined }))
                      resetSendKeyOnEdit()
                    }}
                  />
                  {fieldErrors.subject && (
                    <span className="wv-reply-mail__error" role="alert">
                      {fieldErrors.subject}
                    </span>
                  )}
                </div>

                <div className={`wv-reply-mail__field${fieldErrors.body ? ' has-error' : ''}`}>
                  <label htmlFor="reply-mail-body" className="wv-reply-mail__field-label">
                    <span>본문 (필수)</span>
                    <span>{body.length.toLocaleString('ko-KR')}/20,000</span>
                  </label>
                  <textarea
                    id="reply-mail-body"
                    rows={14}
                    maxLength={20000}
                    placeholder="고객에게 보낼 회신 내용을 작성해 주세요"
                    value={body}
                    onChange={(e) => {
                      bodyEdited.current = true
                      setBody(e.target.value)
                      setFieldErrors((prev) => ({ ...prev, body: undefined }))
                      resetSendKeyOnEdit()
                    }}
                  />
                  {fieldErrors.body && (
                    <span className="wv-reply-mail__error" role="alert">
                      {fieldErrors.body}
                    </span>
                  )}
                </div>

                {/* Gmail 스타일 메일 하단 첨부 파일 영역 */}
                {openTodos.length > 0 && (
                  <div
                    className="wv-reply-mail__field wv-reply-mail__attachment-box"
                    aria-label="이번 답장에서 제외되는 할 일"
                    style={{ border: '1px solid var(--wv-border, #e5e7eb)', borderRadius: 10, padding: '12px 14px', background: '#f8fafc', gap: 8 }}
                  >
                    <strong style={{ fontSize: 13 }}>이번 답장에서 제외되는 할 일 {openTodos.length}건</strong>
                    {openTodos.map((todo) => (
                      <div key={todo.todo_id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                        <span style={{ flex: 1 }}>{todo.title}</span>
                        <span style={{ color: '#868b94' }}>{TODO_OWNER_LABELS[todo.owner] ?? todo.owner}</span>
                      </div>
                    ))}
                  </div>
                )}

                {(attachment?.required || attachmentError) && (
                  <div
                    ref={attachmentBoxRef}
                    className={`wv-reply-mail__field wv-reply-mail__attachment-box${highlightTarget === 'attachment' ? ' is-highlighted' : ''}`}
                    aria-label="메일 본문 하단 첨부 파일"
                    style={{
                      border: '1px solid var(--wv-border, #e5e7eb)',
                      borderRadius: 10,
                      padding: '12px 14px',
                      background: '#f8fafc',
                      gap: 8,
                    }}
                  >
                    {attachmentError ? (
                      <p role="alert" style={{ margin: 0, fontSize: 13 }}>
                        첨부 확인 실패 · {attachmentError} · 상태 새로고침 후 다시 확인해 주세요.
                      </p>
                    ) : (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <strong style={{ fontSize: 13 }}>
                              📎 {attachment?.fileName || '변경견적서 PDF 1개'}
                            </strong>
                            <span style={{ fontSize: 12, color: '#4b5563' }}>
                              {attachment?.blockedReason || '이 변경견적서 PDF가 메일 발송·임시저장 시 함께 첨부됩니다.'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <ProposalPdfPanel
                              compact
                              proposalId={attachment?.quotation?.proposalId}
                              contentHash={attachment?.quotation?.contentHash}
                              approvalId={attachment?.quotation?.approvalId}
                              blockedReason={
                                attachment?.blockedReason ||
                                (!attachment?.quotation ? '변경견적서 PDF가 아직 준비되지 않았습니다.' : undefined)
                              }
                            />
                            {attachment?.blockedReason && (
                              <button
                                type="button"
                                className="wv-reply-mail__btn"
                                onClick={() =>
                                  attachment.blockedReason?.includes('재분석')
                                    ? onBackToAnalysis(projectId, requestId)
                                    : (onOpenProposal ?? onBackToAnalysis)(projectId, requestId)
                                }
                              >
                                {attachment.blockedReason.includes('재분석') ? '요청 분석에서 재분석하기' : '견적서 확인하기'}
                              </button>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* 임시저장/발송 결과 알림 */}
                {draftError && (
                  <div className="wv-reply-mail__banner is-error" role="alert">
                    <div className="wv-reply-mail__banner-copy">
                      <strong>Gmail 임시저장에 실패했습니다.</strong>
                      <p>{draftError}</p>
                    </div>
                  </div>
                )}

                {draftResult && (
                  <div className="wv-reply-mail__banner is-success" role="status">
                    <div className="wv-reply-mail__banner-copy">
                      <strong>Gmail 임시보관함에 저장했습니다. (고객에게 발송되지 않았습니다)</strong>
                      <p>Gmail 임시보관함에서 저장된 초안을 확인하거나, 아래 발송 버튼으로 바로 발송할 수 있습니다.</p>
                    </div>
                    <a
                      className="wv-reply-mail__btn"
                      href="https://mail.google.com/mail/#drafts"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Gmail 열기
                      <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  </div>
                )}

                {sendPhase === 'sending' && (
                  <div className="wv-reply-mail__banner is-info" role="status">
                    <div className="wv-reply-mail__banner-copy">
                      <strong>Gmail로 메일을 발송하고 있습니다...</strong>
                      <p>서버에서 실제 발송 응답을 확인할 때까지 잠시 기다려 주세요.</p>
                    </div>
                  </div>
                )}

                {sendPhase === 'sent' && sendResult && (
                  <div className="wv-reply-mail__banner is-success" role="status">
                    <div className="wv-reply-mail__banner-copy">
                      <strong>메일을 발송했습니다.</strong>
                      <p>
                        발신: {sendResult.fromEmail} → 수신: {sendResult.to}
                        {sendResult.alreadySent ? ' (동일 요청 중복 발송 방지 처리됨)' : ''}
                      </p>
                    </div>
                    <a
                      className="wv-reply-mail__btn"
                      href="https://mail.google.com/mail/#sent"
                      target="_blank"
                      rel="noreferrer"
                    >
                      보낸편지함 열기
                      <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  </div>
                )}

                {sendPhase === 'error' && sendError && (
                  <div className="wv-reply-mail__banner is-error" role="alert">
                    <div className="wv-reply-mail__banner-copy">
                      <strong>메일 발송에 실패했습니다.</strong>
                      <p>
                        {sendError.message}
                        {sendError.uncertain ? ' · 발송 여부가 불확실하면 보낸편지함을 먼저 확인한 뒤 재시도해 주세요.' : ''}
                      </p>
                    </div>
                    {sendError.needsAuth && sendError.authKind ? (
                      <button
                        type="button"
                        className="wv-reply-mail__btn is-primary"
                        disabled={authorizing}
                        onClick={() => void handleAuthorize(sendError.authKind!)}
                      >
                        Gmail 다시 연결
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="wv-reply-mail__btn"
                        onClick={() => void handleConfirmSend()}
                      >
                        다시 시도
                      </button>
                    )}
                  </div>
                )}

                {sendDisabledReason && (
                  <p className="wv-reply-mail__hint" role="status">
                    {sendDisabledReason}
                  </p>
                )}

                <div className="wv-reply-mail__actions">
                  <div className="wv-reply-mail__actions-group">
                    <button
                      type="button"
                      className="wv-reply-mail__btn"
                      onClick={() => void handleCopy()}
                      disabled={!subject.trim() && !body.trim()}
                    >
                      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                      {copied ? '복사됨' : '메일 내용 복사'}
                    </button>
                    <button
                      type="button"
                      className={`wv-reply-mail__btn${loadingContext || !authState.ready ? ' is-blocked' : ''}`}
                      aria-disabled={loadingContext || !authState.ready}
                      onClick={() => void handleSaveDraft()}
                      disabled={draftSaving || sendPhase === 'sending'}
                      title={
                        !authState.ready
                          ? sendDisabledReason
                          : isUnapprovedDraft
                            ? '내부 승인 전이므로 PDF 첨부 없이 본문만 Gmail 임시보관함에 저장합니다'
                            : '발송하지 않고 Gmail 임시보관함에만 저장합니다'
                      }
                    >
                      <FileText size={14} aria-hidden="true" />
                      {draftSaving ? '임시저장 중...' : 'Gmail에 임시저장'}
                    </button>
                  </div>

                  <button
                    type="submit"
                    className={`wv-reply-mail__btn is-primary${attachmentBlocked || !authState.ready ? ' is-blocked' : ''}`}
                    aria-disabled={attachmentBlocked || !authState.ready}
                    disabled={sendPhase === 'sending' || draftSaving}
                    title={sendDisabledReason || '수신자와 내용을 최종 확인한 뒤 발송합니다'}
                  >
                    <Send size={14} aria-hidden="true" />
                    {sendPhase === 'sending' ? '발송 중...' : '메일 발송'}
                  </button>
                </div>
              </form>
            </section>

            {/* 오른쪽: 관련 요청 원문 & 발송 이력 */}
            <aside className="wv-reply-mail__sidebar" aria-label="관련 요청 및 첨부 문서">
              <section className="wv-reply-mail__card" aria-label="관련 요청 원문 및 발송 이력">
              <div className="wv-reply-mail__card-head">
                <h2>관련 요청 정보</h2>
                <span className="wv-reply-mail__req-no">{requestDetail?.crNumber || '—'}</span>
              </div>

              <div className="wv-reply-mail__req">
                <strong className="wv-reply-mail__req-title">{requestDetail?.aiTitle || requestDetail?.title || '—'}</strong>
                {primarySource?.originalText && <pre className="wv-reply-mail__req-text">{primarySource.originalText}</pre>}
              </div>
              <dl className="wv-reply-mail__req-meta">
                <div>
                  <dt>요청자</dt>
                  <dd>
                    {requesterRaw ? senderName(requesterRaw) : '정보 없음'}
                    {requesterRaw && senderName(requesterRaw) !== requesterRaw && (
                      <small>{requesterRaw.match(/<([^>]+)>/)?.[1] ?? ''}</small>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>수신</dt>
                  <dd>
                    {channelLabel(primarySource?.channel) || '—'}
                    {primarySource?.receivedAt && <small>{primarySource.receivedAt.slice(0, 16).replace('T', ' ')}</small>}
                  </dd>
                </div>
              </dl>


              {replyHistory.length > 0 && (
                <div>
                  <div className="wv-reply-mail__field-label" style={{ marginBottom: 6 }}>
                    <span>이 요청에 발송된 회신 이력 ({replyHistory.length}건)</span>
                  </div>
                  <div className="wv-reply-mail__history-list">
                    {replyHistory.map((item) => (
                      <div key={item.mailReplyId} className="wv-reply-mail__history-item">
                        <strong>{item.subject}</strong>
                        <span>수신: {item.recipientEmail}</span>
                        <span>
                          {item.sentAt ? item.sentAt.slice(0, 16).replace('T', ' ') : '발송 완료'}
                          {item.fromEmail ? ` · 발신: ${item.fromEmail}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              </section>
              {/* 할 일 체크리스트 (AI 작업 화면에서 옮겨 옴, #208) */}
              {(orchestration?.todos?.length ?? 0) > 0 && (
                <section className="wv-reply-mail__card wv-reply-mail__todos" aria-label="할 일">
                  <strong>할 일 {(orchestration?.todos?.length ?? 0) - openTodos.length}/{orchestration?.todos?.length ?? 0}</strong>
                  <ul>
                    {orchestration?.todos?.map((todo) => (
                      <li key={todo.todo_id} className={`is-${todo.status}`}>
                        <span className="status">{TODO_STATUS_LABELS[todo.status] ?? todo.status}</span>
                        <span className="title">{todo.title}</span>
                        <span className="owner">{TODO_OWNER_LABELS[todo.owner] ?? todo.owner}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </aside>
          </div>
        </main>
      </div>

      {/* 명시적 최종 발송 확인 모달 */}
      {sendPhase === 'confirming' && (
        <div className="wv-reply-mail__modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="reply-send-confirm-title">
          <div className="wv-reply-mail__modal">
            <h2 id="reply-send-confirm-title">고객에게 회신 메일을 발송할까요?</h2>
            <p className="wv-reply-mail__subtitle">
              {attachment?.required && <span style={{ display: 'block' }}>첨부: {attachment.fileName} · 변경견적서 PDF 1개</span>}
              발송 버튼을 누르면 연결된 Gmail 계정에서 고객에게 실제 메일이 전송됩니다. 수신자와 내용을 한 번 더 확인해 주세요.
            </p>
            <div className="wv-reply-mail__preview-box">
              <div>
                <strong>보내는 계정:</strong> {authState.ready ? authState.emailAddress : '—'}
              </div>
              <div>
                <strong>받는 사람:</strong> {to.trim()}
              </div>
              <div>
                <strong>제목:</strong> {subject.trim()}
              </div>
              <div className="wv-reply-mail__preview-body">{body}</div>
            </div>
            <div className="wv-reply-mail__modal-actions">
              <button
                type="button"
                className="wv-reply-mail__btn"
                onClick={() => setSendPhase('idle')}
              >
                취소
              </button>
              <button
                type="button"
                className="wv-reply-mail__btn is-primary"
                onClick={() => void handleConfirmSend()}
              >
                <Send size={14} aria-hidden="true" />
                최종 발송하기
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </AppFrame>
  )
}
