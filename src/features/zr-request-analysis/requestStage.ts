/**
 * 요청 하나의 지금 단계. 수신함 카드·요청 상세 맨 위·검색 결과가 같은 이름을 쓴다.
 * 서버가 주는 값(실행 상태·진행 상태·항목·판단·질문)으로만 고르고 새 상태를 만들지 않는다.
 */
export type StageKind = 'analyzing' | 'failed' | 'start' | 'answer' | 'judge' | 'unclear' | 'final' | 'reply' | 'reanalyze' | 'held' | 'quote' | 'estimate' | 'impact' | 'reviewed' | 'negotiating' | 'closed' | 'other'
export type StageTone = 'brand' | 'warning' | 'danger' | 'success' | 'neutral'

export const STAGE_LABEL: Record<StageKind, string> = {
  analyzing: '분석 중', failed: '분석 실패', start: '분석 전', answer: '추가 확인 필요', judge: '담당자 판단 필요', unclear: '담당자 판단 필요',
  final: '최종 검토 필요', reply: '확인 질문 남음', reanalyze: '다시 분석 필요', held: '담당자 확인 필요', quote: '견적 있음', estimate: '견적 작성 가능', impact: '산정 확인', reviewed: '검토 완료',
  negotiating: '고객 협의', closed: '처리 완료', other: '',
}
export const STAGE_TONE: Record<StageKind, StageTone> = {
  analyzing: 'brand', failed: 'danger', start: 'neutral', answer: 'warning', judge: 'warning', unclear: 'warning', final: 'brand', reply: 'brand', reanalyze: 'brand', held: 'warning',
  quote: 'success', estimate: 'brand', impact: 'brand', reviewed: 'success', negotiating: 'neutral', closed: 'success', other: 'neutral',
}
/** 수신함 '내 확인 필요'에 넣는 단계: 담당자가 답하거나 정해야 다음으로 넘어간다 */
export const needsMe = (kind: StageKind) => kind === 'answer' || kind === 'judge' || kind === 'unclear' || kind === 'final' || kind === 'reply' || kind === 'reanalyze' || kind === 'held'

/** 상세에서 고른 단계를 수신함 카드가 그대로 쓰도록 남기는 값 */
export type StageMark = { kind: StageKind; label: string }
