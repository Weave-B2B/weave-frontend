/* 변경 요청 진행 상태 코드 → 화면 문구 */
const statuses: Record<string, string> = { RECEIVED: '접수', IN_REVIEW: '검토 중', REVIEWING: '검토 중', NEGOTIATING: '고객 협의', APPROVED: '승인', CLOSED: '완료', CANCELLED: '취소' }
export const statusLabel = (code: string | undefined) => code ? statuses[code] || code : '-'
/** 끝난 요청(완료·취소·제외 메일) — BE ProgressStatuses.CLOSED_STATUSES와 같다. 요청 수신함·개요 집계에는 끝나지 않은 요청만 쓴다 */
const FINISHED = ['CLOSED', 'CANCELLED', 'DISMISSED']
export const isOpenRequest = (code: string | undefined) => !code || !FINISHED.includes(code.toUpperCase())
