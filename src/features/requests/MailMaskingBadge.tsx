import { StatusBadge } from '../../components/Badge'
import type { MailMaskingStatus } from './api/changeRequests'

const labels: Record<MailMaskingStatus, string> = {
  MASKED: '마스킹 적용', CHECKED: '검사 완료 · 치환 없음', HELD: '전송 보류',
  OFF: '마스킹 OFF', UNKNOWN: '처리 결과 확인 불가',
}

export function MailMaskingBadge({ status, reason }: {
  status?: MailMaskingStatus | null
  reason?: string | null
}) {
  const label = status && Object.prototype.hasOwnProperty.call(labels, status) ? labels[status] : labels.UNKNOWN
  const held = status === 'HELD'
  const cause = reason === 'NER_UNAVAILABLE' ? 'NER 연결·인증 확인'
    : reason === 'PROJECT_POLICY_REQUIRED' ? '프로젝트 정책 확인'
    : reason === 'DESTINATION_DENIED' ? '모델 설정 확인' : '보안 정책 검토'
  return <StatusBadge tone={held || status === 'OFF' ? 'warn' : 'neutral'}>
    AI 메일 분류 · {label}{held ? ' · ' + cause : ''}
  </StatusBadge>
}
