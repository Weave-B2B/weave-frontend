import type { ResolvedContractEvidence } from './contractEvidence'

export interface MergedWorkspaceItem {
  key: string
  displayNo: string
  text: string
  itemType: string
  intent: string | null
  /** 이전 기준으로 분석된 항목(저장된 intent 없음). 재분석 권장 */
  legacy: boolean
  requestItemId: string | null
  orchestrationItemId: string | null
  aiLabel: 'IN_SCOPE' | 'OUT_OF_SCOPE' | 'UNCLEAR' | 'APPROVED_CHANGE' | null
  rationale: string | null
  evidenceLevel: string | null
  missingInfo: string[]
  uncertainties: string[]
  evidences: ResolvedContractEvidence[]
}

export function normalizeScopeLabel(raw: string | null | undefined): MergedWorkspaceItem['aiLabel'] {
  if (!raw) return null
  const upper = raw.toUpperCase()
  if (upper === 'IN_SCOPE' || upper === 'OUT_OF_SCOPE' || upper === 'UNCLEAR' || upper === 'APPROVED_CHANGE') {
    return upper
  }
  return null
}

// 기승인 변경은 범위 내로 보이고, 변경합의서로 승인된 것임을 보조 표시(tag)로 구분한다
export function aiScopeText(label: MergedWorkspaceItem['aiLabel']): { main: string; sub: string; tag?: string } {
  switch (label) {
    case 'IN_SCOPE':
      return { main: '범위 내', sub: '신규 견적 불필요' }
    case 'OUT_OF_SCOPE':
      return { main: '범위 밖 가능성', sub: '추가 공수·협의 검토' }
    case 'APPROVED_CHANGE':
      return { main: '범위 내', sub: '변경합의로 승인된 내용 · 신규 견적 제외', tag: '변경합의' }
    case 'UNCLEAR':
      return { main: '판단 보류', sub: '추가 확인 필요' }
    default:
      return { main: '분석 전', sub: 'AI 검토 대기' }
  }
}

export function channelKorean(code: string | null | undefined): string {
  switch ((code || '').toUpperCase()) {
    case 'EMAIL':
      return '이메일'
    case 'GMAIL_AUTO':
      return '이메일(자동)'
    case 'MEETING':
      return '회의'
    case 'MESSENGER':
      return '메신저'
    case 'PHONE':
      return '전화'
    default:
      return code || '기타'
  }
}

export function formatMoney(value: number | null | undefined, currency = 'KRW'): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return `${value.toLocaleString('ko-KR')}${currency === 'KRW' ? '원' : ` ${currency}`}`
}
