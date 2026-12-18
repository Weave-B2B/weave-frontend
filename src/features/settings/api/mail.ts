import { ApiError, api, errorMessage, jsonBody } from '../../../shared/api/client'

const root = '/api/v1/mail/gmail'
export type MailConnection = {
  mailConnectionId: string; emailAddress: string; connectionStatus: 'ACTIVE' | 'REVOKED' | 'EXPIRED' | 'ERROR'
  watching: boolean; watchExpiresAt: string | null; lastSyncedAt: string | null
  createdAt: string; tokenExpiresAt: string | null
  canCompose: boolean
}
export type SenderRule = {
  mailSenderRuleId: string; projectId: string; senderEmail: string; enabled: boolean; createdAt: string
}
export type SyncSummary = { mailConnectionId: string; result: 'OK' | 'STARTED' | 'EXPIRED' | 'RETRY_LATER' | 'SKIPPED_INACTIVE'; outcomes: Record<string, number> }
export const getMailConnection = (signal?: AbortSignal) => api<MailConnection | null>(`${root}/connection`, { signal })
export const getMailAuthorizeUrl = () => api<{ authorizeUrl: string }>(`${root}/authorize-url`)
export const getMailComposeAuthorizeUrl = () => api<{ authorizeUrl: string }>(`${root}/compose/authorize-url`)
export const disconnectMail = () => api<void>(`${root}/connection`, { method: 'DELETE' })
export const listSenderRules = (signal?: AbortSignal) => api<SenderRule[]>(`${root}/sender-rules`, { signal })
export const addSenderRule = (projectId: string, senderEmail: string) =>
  api<SenderRule>(`${root}/sender-rules`, jsonBody({ projectId, senderEmail: senderEmail.trim().toLowerCase() }))
export const disableSenderRule = (id: string) => api<void>(`${root}/sender-rules/${encodeURIComponent(id)}`, { method: 'DELETE' })
export function syncMail(sinceDays?: number) {
  if (sinceDays !== undefined && (!Number.isInteger(sinceDays) || sinceDays < 1 || sinceDays > 30)) {
    return Promise.reject(new Error('재수집 기간은 1~30일 사이의 정수여야 합니다.'))
  }
  return api<SyncSummary>(`${root}/sync${sinceDays === undefined ? '' : `?sinceDays=${sinceDays}`}`, { method: 'POST', timeoutMs: 120_000 })
}

export function mailAuthorizeTarget(authorizeUrl: string) {
  const url = new URL(authorizeUrl)
  if (url.protocol !== 'https:' || url.hostname !== 'accounts.google.com' || url.username || url.password || url.port) {
    throw new Error('올바르지 않은 Google 인증 주소입니다.')
  }
  return url.href
}

export function syncResultMessage(summary: SyncSummary) {
  const failures: Record<string, string> = {
    EXPIRED: 'Google 인증이 만료되었습니다. Gmail을 다시 연결해 주세요.',
    RETRY_LATER: '동기화가 중단되었습니다. 일부 메일만 수집되었을 수 있습니다. 잠시 후 다시 시도해 주세요.',
    SKIPPED_INACTIVE: '비활성 연결입니다. Gmail을 다시 연결해 주세요.',
  }
  const labels: Record<string, string> = { COLLECTED: '수집', COLLECTED_NO_BASELINE: '수집(기준선 등록 후 분석)', DUPLICATE: '중복 제외', NOT_FOUND: '원문 없음', SENDER_NOT_ALLOWED: '수집 대상 아님', EMPTY: '본문 없음', FAILED: '수집 실패' }
  const counts = Object.entries(summary.outcomes).map(([key, count]) => `${labels[key] || key} ${count}건`).join(' / ')
  if (failures[summary.result]) throw new Error(`${failures[summary.result]}${counts ? ` · ${counts}` : ''}`)
  if (summary.result !== 'OK' && summary.result !== 'STARTED') throw new Error('동기화 결과를 확인할 수 없습니다. 연결 상태를 새로고침해 주세요.')
  if ((summary.outcomes.FAILED || 0) > 0) throw new Error(`일부 메일 수집에 실패했습니다. 프로젝트 권한과 수집 대상을 확인해 주세요. · ${counts}`)
  return `${summary.result === 'STARTED' ? '증분 동기화 기준을 설정했습니다' : '동기화 완료'} · ${counts || '새 메일 없음'}`
}

/** OAuth 콜백은 일반 query에, 앱 경로는 hash에 있다. 둘을 섞지 않는다. */
export function mailCallback(search: string, hash: string) {
  const query = new URLSearchParams(search)
  const hashQuery = new URLSearchParams(hash.split('?')[1] || '')
  const status = query.get('gmail') || hashQuery.get('gmail')
  if (status !== 'connected' && status !== 'error') return null
  return { status, reason: query.get('reason') || hashQuery.get('reason') || '' }
}

export type ChangeRequestGmailDraftResponse = { draftId: string; threadId: string | null }
export type ChangeRequestGmailSendResponse = {
  messageId: string; threadId: string | null; fromEmail: string; to: string; sentAt: string; alreadySent: boolean
}
export type ChangeRequestGmailReplyItem = {
  mailReplyId: string; fromEmail: string | null; recipientEmail: string; subject: string
  gmailMessageId: string | null; gmailThreadId: string | null; sentAt: string | null
}

const crMailPath = (projectId: string, changeRequestId: string) =>
  `/api/v1/projects/${encodeURIComponent(projectId)}/change-requests/${encodeURIComponent(changeRequestId)}`

export type QuotationAttachmentRef = { proposalId: string; contentHash: string; approvalId: string }
export type QuotationAttachmentView = {
  required: boolean; quotation: QuotationAttachmentRef | null; fileName: string | null; blockedReason: string | null
}
export const getChangeRequestQuotationAttachment = (projectId: string, requestId: string, signal?: AbortSignal) =>
  api<QuotationAttachmentView>(`${crMailPath(projectId, requestId)}/gmail-attachment`, { signal })

export const createChangeRequestGmailDraft = (
  projectId: string,
  changeRequestId: string,
  payload: { to: string; subject: string; body: string; quotation?: QuotationAttachmentRef },
) => api<ChangeRequestGmailDraftResponse>(`${crMailPath(projectId, changeRequestId)}/gmail-drafts`, jsonBody(payload))

export const sendChangeRequestGmailReply = (
  projectId: string,
  changeRequestId: string,
  payload: { to: string; subject: string; body: string; idempotencyKey: string; quotation?: QuotationAttachmentRef; skippedTodoIds?: string[] },
) => api<ChangeRequestGmailSendResponse>(`${crMailPath(projectId, changeRequestId)}/gmail-send`, jsonBody(payload))

export const listChangeRequestGmailReplies = (
  projectId: string,
  changeRequestId: string,
  signal?: AbortSignal,
) => api<ChangeRequestGmailReplyItem[]>(`${crMailPath(projectId, changeRequestId)}/gmail-replies`, { signal })

export type GmailActionErrorInfo = {
  message: string
  needsAuth: boolean
  authKind: 'connect' | 'compose' | 'reconnect' | null
  uncertain: boolean
  retryable: boolean
}

export function classifyGmailActionError(error: unknown): GmailActionErrorInfo {
  if (error instanceof ApiError) {
    if (error.code === 'MAIL_CONNECTION_NOT_FOUND') {
      return { message: '연결된 Gmail 계정이 없습니다. Gmail 계정을 먼저 연결해 주세요.', needsAuth: true, authKind: 'connect', uncertain: false, retryable: false }
    }
    if (error.code === 'MAIL_COMPOSE_SCOPE_REQUIRED') {
      return { message: 'Gmail 임시저장·발송 권한이 필요합니다. 권한 연결 후 다시 시도해 주세요.', needsAuth: true, authKind: 'compose', uncertain: false, retryable: false }
    }
    if (error.code === 'MAIL_CONNECTION_REVOKED') {
      return { message: 'Gmail 인증이 만료되었거나 해제되었습니다. 다시 연결해 주세요.', needsAuth: true, authKind: 'reconnect', uncertain: false, retryable: false }
    }
    if (error.code === 'MAIL_SEND_IN_PROGRESS') {
      return { message: '이미 메일을 발송 중입니다. 잠시 후 발송 이력을 확인해 주세요.', needsAuth: false, authKind: null, uncertain: true, retryable: true }
    }
    if (error.code === 'MAIL_TODOS_PENDING') {
      return { message: errorMessage(error), needsAuth: false, authKind: null, uncertain: false, retryable: false }
    }
    if (error.code === 'MAIL_INVALID_RECIPIENT') {
      return { message: '수신자 이메일 주소가 올바르지 않습니다. 주소를 확인해 주세요.', needsAuth: false, authKind: null, uncertain: false, retryable: false }
    }
    const uncertain = error.status === 0 || error.status >= 500 || error.code === 'MAIL_GMAIL_UNAVAILABLE'
    return { message: errorMessage(error), needsAuth: false, authKind: null, uncertain, retryable: uncertain || error.retryable }
  }
  return { message: errorMessage(error), needsAuth: false, authKind: null, uncertain: true, retryable: true }
}

export type MailPolicy = { companyId: string; mode: 'PROJECT' | 'ALLOW' | 'BLOCK'; revision: number }
const policyUrl = root + '/company-ai-policy'
export const getMailPolicy = (signal: AbortSignal) => api<MailPolicy>(policyUrl, { signal })
export const updateMailPolicy = ({ companyId, revision }: MailPolicy, mode: 'ALLOW' | 'BLOCK') =>
  api<MailPolicy>(policyUrl, { ...jsonBody({ companyId, revision, mode }), method: 'PUT' })
