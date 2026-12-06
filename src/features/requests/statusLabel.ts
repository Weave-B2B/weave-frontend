/* 변경 요청 진행 상태 코드 → 화면 문구 */
const statuses: Record<string, string> = { RECEIVED: '접수', IN_REVIEW: '검토 중', REVIEWING: '검토 중', NEGOTIATING: '고객 협의', APPROVED: '승인', CLOSED: '종료', CANCELLED: '취소' }
export const statusLabel = (code: string | undefined) => code ? statuses[code] || code : '-'
