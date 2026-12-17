import type { MailMaskingStatus } from './api/changeRequests'

const labels: Record<MailMaskingStatus, string> = {
  MASKED: '마스킹 적용', CHECKED: '검사 완료 · 치환 없음', HELD: '전송 보류',
  OFF: '마스킹 OFF', UNKNOWN: '처리 결과 확인 불가',
}

export function MailMaskingBadge({ status, reason }: {
  status?: MailMaskingStatus | null
  reason?: string | null
}) {
  const state = status && Object.prototype.hasOwnProperty.call(labels, status) ? status : 'UNKNOWN'
  const held = status === 'HELD'
  const cause = reason === 'NER_UNAVAILABLE' ? 'NER 연결·인증 확인'
    : reason === 'PROJECT_POLICY_REQUIRED' ? '프로젝트 정책 확인'
    : reason === 'FINANCIAL_REVIEW' || reason === 'PRICE_REVIEW' ? '재무 정보 검토'
    : reason === 'UNSTRUCTURED_CONTACT' ? '연락처 형식 확인'
    : reason === 'CONTEXT_REQUIRED' ? '서명·인용 문맥 확인'
    : reason === 'COMPANY_POLICY_BLOCKED' ? '회사 정책으로 차단'
    : reason === 'POLICY_UNAVAILABLE' ? '회사 정책 조회 실패'
    : reason === 'DLP_REQUIRED' ? '마스킹 설정 확인'
    : reason === 'DESTINATION_DENIED' ? '모델 설정 확인' : '보안 정책 검토'
  return <span className="wv-pd-tag wv-mail-masking" data-status={state}>
    AI 메일 분류 · {labels[state]}{held ? ' · ' + cause : ''}
  </span>
}
