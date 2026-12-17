/**
 * 요청 항목의 범위 판정 대상 규칙 (#142, 서버 ItemIntents·AI is_scope_target과 같은 규칙).
 * item_type = 무엇에 관한 항목인지, intent = 고객이 원하는 행위.
 * intent가 없으면 이전 기준으로 분석된 항목이다: 일정·조건·의존이 아니면 대상, question은 판단이 기록된 경우에만 대상.
 */
const NON_SCOPE_TYPES = new Set(['constraint', 'deadline', 'dependency'])
const SCOPE_INTENTS = new Set(['change_request', 'confirmation', 'defect', 'issue_report'])

const norm = (value: string | null | undefined) => (value ?? '').trim().toLowerCase()

/** 이전 기준으로 분석된 항목 (intent 없음). 재분석 권장 대상 */
export function isLegacyItem(intent: string | null | undefined): boolean {
  return !norm(intent)
}

/** 이전 기준 question 항목. 담당자 판단이 기록된 경우에만 판정 대상 */
export function isLegacyQuestion(itemType: string | null | undefined, intent: string | null | undefined): boolean {
  return norm(itemType) === 'question' && isLegacyItem(intent)
}

/** 범위 판정 대상인지. hasJudgment는 이전 question 항목에만 쓴다 */
export function isScopeTarget(itemType: string | null | undefined, intent: string | null | undefined, hasJudgment = false): boolean {
  const type = norm(itemType)
  if (NON_SCOPE_TYPES.has(type)) return false
  if (isLegacyItem(intent)) return type === 'question' ? hasJudgment : true
  return SCOPE_INTENTS.has(norm(intent))
}

/** 현재 기준 item_type 한글명. 여기 있는 값만 화면에 보이고 고를 수 있다 */
export const ITEM_TYPE_LABELS: Record<string, string> = {
  function: '기능',
  deadline: '일정·기한',
  constraint: '조건',
  dependency: '협의/선행 필요',
}

const INTENT_LABELS: Record<string, string> = {
  change_request: '변경 요청',
  confirmation: '확인 문의',
  defect: '오류 발견',
  issue_report: '문제 제보',
  status_check: '진행 확인',
  estimate_request: '견적 요청',
  estimate_only: '견적 우선 요청',
  inform: '전달사항',
  schedule: '일정 조율',
}

/** 항목 구분·의도 표시 문구. 이전 기준 값(item_type question, intent constraint)과 모르는 값은 표시하지 않는다 */
export function itemKindLabel(itemType: string | null | undefined, intent: string | null | undefined): string {
  return [ITEM_TYPE_LABELS[norm(itemType)], INTENT_LABELS[norm(intent)]].filter(Boolean).join(' · ')
}
