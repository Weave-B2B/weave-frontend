/** 청구 기록 기준일과 조회 시각. 업무 현황·프로젝트 개요의 '청구 기록 12. 20. 기준'과 같은 값 */
export const BILLING_AS_OF = '12. 20.'
export const BILLING_FETCHED_AT = '12. 21. 09:30'

/** 정산 대상 한 건. 날짜가 null이면 그 단계 기록이 아직 없다. 금액·VAT·청구 번호는 원본에만 있다 */
export type BillingRecord = {
  id: string
  projectId: string
  title: string
  basis: string
  /** 추가 합의에서 생긴 청구면 그 결정(요청 항목). 계약 기본 업무면 null */
  decision: string | null
  settledAt: string | null
  settledBy: string | null
  billedAt: string | null
  paidAt: string | null
}

export const BILLING_RECORDS: BillingRecord[] = [
  { id: 'BL-P01-2611', projectId: 'P-01', title: '11월 운영 정산', basis: '계약 기본 업무', decision: null, settledAt: '2026-12-05', settledBy: '김하늘 PM', billedAt: null, paidAt: null },
  { id: 'BL-P02-2610', projectId: 'P-02', title: '10월 정산', basis: '계약 기본 업무', decision: null, settledAt: '2026-11-14', settledBy: '김하늘 PM', billedAt: '2026-11-20', paidAt: '2026-12-05' },
  { id: 'BL-P01-2610', projectId: 'P-01', title: '10월 운영 정산', basis: '계약 기본 업무', decision: null, settledAt: '2026-11-05', settledBy: '김하늘 PM', billedAt: '2026-11-10', paidAt: '2026-11-30' },
]

/** 청구와 연결될 수 있는 결정. 합의가 기록된 추가 범위 항목만 들어온다 */
export const BILLING_DECISIONS = ['CR-042 R-3']
