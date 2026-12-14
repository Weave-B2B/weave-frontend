import type { MailConnection } from '../../settings/api/mail'
import type { OrchestrationView } from '../api/workflow'

export type ReplyDraftDoc = {
  kind: string
  label: string
  subject: string
  body: string
}

export type ReplyFormValues = {
  to: string
  subject: string
  body: string
}

export type ReplyFormErrors = {
  to?: string
  subject?: string
  body?: string
}

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/
const HEADER_CONTROL_RE = /[\r\n]/
const RECIPIENT_FORBIDDEN_RE = /[\r\n,;<>]/

/** `"홍길동" <hong@example.com>` 또는 `hong@example.com`에서 단일 이메일 주소를 추출한다. */
export function extractEmailAddress(raw: string | null | undefined): string {
  if (!raw) return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const angle = trimmed.match(/<([^<>\s,;]+@[^<>\s,;]+)>/)
  if (angle && isValidEmail(angle[1])) return angle[1].trim()
  if (isValidEmail(trimmed)) return trimmed
  const inline = trimmed.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)
  return inline && isValidEmail(inline[0]) ? inline[0] : ''
}

export function isValidEmail(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 320) return false
  if (RECIPIENT_FORBIDDEN_RE.test(trimmed)) return false
  return EMAIL_RE.test(trimmed)
}

export function draftKindLabel(kind: string): string {
  switch (kind) {
    case 'scope_reply':
      return '범위 확인 회신 초안'
    case 'email':
      return '고객 안내 메일 초안'
    case 'needs_info':
      return '추가 정보 요청 초안'
    case 'in_scope':
      return '범위 내 요청 회신 초안'
    case 'agreement':
      return '변경 합의 안내 초안'
    default:
      return 'AI 회신 초안'
  }
}

const DRAFT_PRIORITY = ['email', 'scope_reply', 'needs_info', 'in_scope']

export function collectReplyDrafts(documents: OrchestrationView['documents'] | undefined): ReplyDraftDoc[] {
  if (!documents) return []
  const toDoc = (kind: string): ReplyDraftDoc => ({
    kind,
    label: draftKindLabel(kind),
    subject: documents[kind]?.subject?.trim() || '',
    body: documents[kind]?.body?.trim() || '',
  })
  // 고객 안내 메일 초안(email)이 있으면 메인 메일 본문으로 단독 사용한다.
  if (documents.email?.body?.trim()) {
    return [toDoc('email')]
  }
  const keys = Object.keys(documents).filter((k) => k !== 'agreement' && Boolean(documents[k]?.body?.trim()))
  keys.sort((a, b) => {
    const ia = DRAFT_PRIORITY.indexOf(a)
    const ib = DRAFT_PRIORITY.indexOf(b)
    if (ia === -1 && ib === -1) return a.localeCompare(b)
    if (ia === -1) return 1
    if (ib === -1) return -1
    return ia - ib
  })
  return keys.map(toDoc)
}

export function pickReplyDraft(
  documents: OrchestrationView['documents'] | undefined,
  preferredKind?: string | null,
  fallbackTitle?: string,
): {
  selectedKind: string | null
  subject: string
  body: string
  hasAiDraft: boolean
  availableDrafts: ReplyDraftDoc[]
} {
  const availableDrafts = collectReplyDrafts(documents)
  const preferred = preferredKind
    ? availableDrafts.find((d) => d.kind === preferredKind)
    : undefined
  const chosen = preferred ?? availableDrafts[0] ?? null
  const defaultSubject = fallbackTitle?.trim() ? `Re: ${fallbackTitle.trim()}` : ''
  if (!chosen) {
    return {
      selectedKind: null,
      subject: defaultSubject,
      body: '',
      hasAiDraft: false,
      availableDrafts,
    }
  }
  return {
    selectedKind: chosen.kind,
    subject: chosen.subject || defaultSubject,
    body: chosen.body,
    hasAiDraft: true,
    availableDrafts,
  }
}

export function validateReplyForm(values: ReplyFormValues): ReplyFormErrors {
  const errors: ReplyFormErrors = {}
  const to = values.to.trim()
  const subject = values.subject.trim()
  const body = values.body.trim()

  if (!to) {
    errors.to = '받는 사람 이메일을 입력해 주세요.'
  } else if (!isValidEmail(to)) {
    errors.to = '올바른 단일 이메일 주소 형식으로 입력해 주세요.'
  }

  if (!subject) {
    errors.subject = '메일 제목을 입력해 주세요.'
  } else if (subject.length > 300 || HEADER_CONTROL_RE.test(subject)) {
    errors.subject = '제목은 줄바꿈 없이 300자 이내로 입력해 주세요.'
  }

  if (!body) {
    errors.body = '메일 본문을 입력해 주세요.'
  } else if (values.body.length > 20000) {
    errors.body = '본문은 20,000자 이내로 입력해 주세요.'
  }

  return errors
}

export type GmailAuthState =
  | { ready: false; status: 'checking'; message: string }
  | { ready: false; status: 'not_connected'; message: string }
  | { ready: false; status: 'expired'; message: string }
  | { ready: false; status: 'needs_compose'; message: string }
  | { ready: true; status: 'ready'; emailAddress: string }

export function evaluateGmailAuthState(connection: MailConnection | null | undefined, nowMs = Date.now()): GmailAuthState {
  if (connection === undefined) {
    return { ready: false, status: 'checking', message: 'Gmail 연결 상태를 확인하고 있습니다.' }
  }
  if (connection === null) {
    return {
      ready: false,
      status: 'not_connected',
      message: '연결된 Gmail 계정이 없습니다. 메일을 임시저장하거나 발송하려면 Gmail 계정을 연결해 주세요.',
    }
  }
  const tokenExpired = connection.tokenExpiresAt ? Date.parse(connection.tokenExpiresAt) <= nowMs : false
  if (connection.connectionStatus !== 'ACTIVE' || tokenExpired) {
    return {
      ready: false,
      status: 'expired',
      message: 'Gmail 인증이 만료되었거나 해제되었습니다. 다시 연결한 뒤 발송해 주세요.',
    }
  }
  if (!connection.canCompose) {
    return {
      ready: false,
      status: 'needs_compose',
      message: '현재 Gmail 읽기 권한만 연결되어 있습니다. 메일 임시저장 및 발송 권한(gmail.compose) 동의가 필요합니다.',
    }
  }
  return {
    ready: true,
    status: 'ready',
    emailAddress: connection.emailAddress,
  }
}

export function createIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  return `mail-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}
