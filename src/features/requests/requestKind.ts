/* 요청 종류 (#147): 문의·일정 메일도 요청으로 만들어지므로 변경요청과 나눠 보여 준다. 판정은 백엔드(항목 intent 기준) */
import type { RequestKind } from '../../shared/types/domain'

export const REQUEST_KIND_LABELS: Record<RequestKind, string> = { CHANGE: '변경 요청', INQUIRY: '문의·일정' }
export type RequestKindFilter = 'ALL' | RequestKind

/** 종류를 모르는 요청(구 서버·데모)은 변경요청으로 본다 */
export const kindOf = (kind: RequestKind | null | undefined): RequestKind => kind === 'INQUIRY' ? 'INQUIRY' : 'CHANGE'
export const matchesKind = (kind: RequestKind | null | undefined, filter: RequestKindFilter) => filter === 'ALL' || kindOf(kind) === filter

/** 종류별 개수 */
export const countKinds = (kinds: (RequestKind | null | undefined)[]) =>
  kinds.reduce<Record<RequestKind, number>>((sum, kind) => ({ ...sum, [kindOf(kind)]: sum[kindOf(kind)] + 1 }), { CHANGE: 0, INQUIRY: 0 })

/** 신규 수를 종류로 나눈다 (inquiry: 그중 문의·일정 수) */
export const splitNewCount = (total: number, inquiry: number) => ({ change: Math.max(0, total - inquiry), inquiry: Math.min(total, inquiry) })
