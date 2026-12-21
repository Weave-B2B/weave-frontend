/**
 * 고객 메일 목적과 보내기 조건. 서버 규칙(ChangeRequestQuotationAttachmentService·ChangeRequestMailService)을 그대로 따르고 우회하지 않는다.
 *  - 산정 결과(견적 줄)가 없는 요청: required=false. 견적서 없이 보낸다.
 *  - 산정 결과가 있는 요청: required=true. 보낼 때 승인된 최신 견적서를 꼭 붙여야 서버가 받는다 (없으면 APPROVAL_REQUIRED / PROPOSAL_PDF_STALE).
 *  - Gmail 임시저장은 승인 전이면 본문만, 승인됐으면 서버가 견적서를 붙인다.
 *  - 보내면 서버가 요청을 '처리 완료'(CLOSED)로 바꾸고, 견적서를 붙였으면 고객 전달 기록을 남긴다. 판단·AI 할 일·확인 질문은 바꾸지 않는다.
 */
import type { QuotationAttachmentView } from '../settings/api/mail'

export type MailPurpose = 'reply' | 'quote'
export type AttachState = 'loading' | 'error' | 'none' | 'ready' | 'blocked'
export const PURPOSE_LABEL: Record<MailPurpose, string> = { reply: '일반 회신', quote: '견적서 전달' }

/** 견적서 첨부 상태: 첨부할 견적 없음 · 승인된 견적 첨부 가능 · 승인 전이라 붙일 수 없음 · 확인 실패 */
export const attachmentState = (a: QuotationAttachmentView | null | undefined, failed = false): AttachState =>
  failed ? 'error' : !a ? 'loading' : a.required && (!a.quotation || a.blockedReason) ? 'blocked' : a.quotation ? 'ready' : 'none'

export type MailRules = {
  /** 보내기를 막는 이유. 보낼 수 있으면 빈 문자열 */
  sendBlock: string
  /** 보낼 때 견적서를 붙인다 */
  attach: boolean
  /** Gmail 임시저장 결과 안내 */
  draftNote: string
  /** 일반 회신을 보낼 수 없을 때 쓸 수 있는 다른 길 */
  alternative: '' | 'switch-quote' | 'gmail-draft'
}

export function mailRules(purpose: MailPurpose, state: AttachState, view: QuotationAttachmentView | null, gmailReady: boolean, gmailMessage = 'Gmail 연결 뒤 보낼 수 있어요.'): MailRules {
  const blockedReason = view?.blockedReason || '견적서 내부 확인(승인)이 끝나야 보낼 수 있어요.'
  const gmail = (rules: MailRules): MailRules => gmailReady ? rules : { ...rules, sendBlock: gmailMessage }
  if (state === 'loading') return gmail({ sendBlock: '견적서 첨부 상태를 확인하고 있어요.', attach: false, draftNote: '', alternative: '' })
  if (purpose === 'reply') {
    if (state === 'none') return gmail({ sendBlock: '', attach: false, draftNote: '본문만 Gmail 임시보관함에 저장돼요.', alternative: '' })
    if (state === 'error') return gmail({ sendBlock: '', attach: false, draftNote: '본문만 저장을 시도해요.', alternative: '' })
    // 산정 결과가 있는 요청: 서버가 견적서 없는 발송을 받지 않는다
    return gmail({
      sendBlock: state === 'ready'
        ? '이 요청은 산정 결과가 있어 서버 규칙상 견적서 없이 보낼 수 없어요. 견적서 전달로 보내거나, Gmail에 임시저장한 뒤 Gmail에서 보내 주세요.'
        : `이 요청은 산정 결과가 있어 서버 규칙상 승인된 견적서를 붙여야 보낼 수 있어요. 지금은 Gmail에 본문만 임시저장한 뒤 Gmail에서 보낼 수 있어요.`,
      attach: false,
      draftNote: state === 'ready' ? '임시저장에는 승인된 견적서가 함께 붙어요(서버 규칙). Gmail에서 지우고 보낼 수 있어요.' : '본문만 Gmail 임시보관함에 저장돼요.',
      alternative: state === 'ready' ? 'switch-quote' : 'gmail-draft',
    })
  }
  if (state === 'ready') return gmail({ sendBlock: '', attach: true, draftNote: '승인된 견적서와 함께 Gmail 임시보관함에 저장돼요.', alternative: '' })
  if (state === 'blocked') return gmail({ sendBlock: blockedReason, attach: false, draftNote: '승인 전이라 본문만 Gmail 임시보관함에 저장돼요.', alternative: 'gmail-draft' })
  if (state === 'none') return gmail({ sendBlock: '보낼 견적서가 없어요. 산정을 마치고 견적을 만든 뒤 내부 확인 승인을 받아야 해요. 견적 없이 답하려면 일반 회신으로 보내 주세요.', attach: false, draftNote: '본문만 Gmail 임시보관함에 저장돼요.', alternative: '' })
  return gmail({ sendBlock: '견적서 상태를 확인하지 못했어요. 다시 불러온 뒤 보내 주세요.', attach: false, draftNote: '', alternative: '' })
}

/** 보내기 확인 창에 적는 '보내면 바뀌는 것' (서버 동작 그대로) */
export function sendEffects(purpose: MailPurpose, attach: boolean, quoteVersion?: number | null) {
  return [
    '고객 메일함에 바로 도착하고 되돌릴 수 없어요.',
    "이 요청은 '처리 완료'로 바뀌어요(서버 규칙). 고객이 다시 메일을 보내면 다시 열려요.",
    ...(attach ? [`견적${quoteVersion ? ` v${quoteVersion}` : ''} 고객 전달 기록이 자동으로 남아요.`] : []),
    `담당자 판단·AI 할 일·확인 질문은 바뀌지 않아요.${purpose === 'reply' ? ' 견적 전달로도 기록되지 않아요.' : ''}`,
  ]
}
