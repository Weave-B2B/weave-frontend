/* 요청 분석 화면 전용 내용 — 요청·항목 ID로 공통 시드(seed.ts)에 붙인다. 가상의 UT 예시이며 실제 AI 분석 결과가 아니다 */
import type { UtRequest, UtRequestItem } from '../contract'

export type Response = 'simple' | 'in-scope' | 'free' | 'extra' | 'ask' | 'hold' | 'not-proceed'
export const responseLabel: Record<Response, string> = {
  simple: '단순 이행', 'in-scope': '범위 안 대안', free: '무상 지원', extra: '추가 비용 협의', ask: '고객에게 확인', hold: '보류', 'not-proceed': '진행 안 함',
}
export const responseHint: Record<Response, string> = {
  simple: '계약 범위 안에서 그대로 진행합니다.',
  'in-scope': '계약 범위 안의 다른 방법으로 대응합니다.',
  free: '추가 청구 없이 지원합니다. 실제 투입은 지난 결정에 남습니다.',
  extra: '추가 공수를 산정하고 비용 협의로 넘깁니다.',
  ask: '고객에게 확인할 질문을 남기고 응답을 기다립니다. 자동으로 보내지 않아요.',
  hold: '지금 판단하지 않고 사유를 남깁니다.',
  'not-proceed': '이 항목은 진행하지 않습니다. 사유를 남깁니다.',
}
export const responseOrder: Response[] = ['simple', 'in-scope', 'free', 'extra', 'ask', 'hold', 'not-proceed']
/** 항목마다 이유나 질문을 따로 적어야 해서 여러 항목을 한 번에 처리할 수 없는 대응 */
export const singleOnly: Response[] = ['simple', 'ask']
/** 사유를 적어야 저장되는 대응 */
export const needsNote: Response[] = ['hold', 'not-proceed']

export type Clause = { source: string; page: string; text: string }
export type ItemDetail = { ai: string; impact: string; requirement: string; constraint?: Clause; questions: string[] }
export type CitationKind = 'original' | 'contract' | 'baseline'
export type AiReply = { text: string; citations?: CitationKind[]; draft?: string }

const clause14: Clause = { source: '기능명세서 v1.0', page: '14쪽', text: '회원 등급별 분기 처리 및 결제 실패 횟수 누적 집계 로직은 본 계약 범위에서 제외한다.' }

/** 요청 단위: 원문 수신 정보와 AI 종합 분석 한 줄 */
export const requestSummary: Record<string, string> = {
  'CR-042': 'VIP용 SMS와 2회 연속 결제 실패 시 추가 발송은 계약 제외 조항과 관련돼요.',
  'CR-041': '두 열 모두 기존 정산 데이터로 만들 수 있어요. 수수료 산식은 고객 확인이 필요해요.',
  'CR-040': '직접 등록한 요청이라 고객 원문 대신 등록 메모를 보여 줘요.',
  'CR-039': '오류 원인 확인은 하자 보수, 차단 규칙은 범위 판단이 필요해요.',
  'CR-036': '현재 기준 안내는 범위 안, 횟수 확대는 발송 비용과 함께 판단이 필요해요.',
  'CR-035': '연장 대상 범위를 고객에게 확인하고 있어요.',
  'CR-033': '발신자 이름 변경은 운영 범위 안의 설정 변경이에요.',
  'CR-032': '브랜드 가이드 변경에 따른 교체라 추가 합의로 처리했어요.',
}

const generic = (title: string): ItemDetail => ({ ai: `${title}의 범위 판단에 필요한 근거를 원문에서 찾았어요. 계약 근거는 담당자가 확인해 주세요.`, impact: '미산정', requirement: title, questions: [] })

const details: Record<string, ItemDetail> = {
  'CR-042/R-1': { ai: '기존 안내 문구 교체는 운영 범위 안의 문구 수정이에요.', impact: '범위 안 · 0.5h', requirement: '결제 실패 안내 문구를 고객이 보낸 새 문구로 바꿔 주세요.',
    constraint: { source: '운영 계약서 v1.2', page: '3쪽', text: '화면 문구와 알림 문구의 단순 수정은 월 운영 범위에 포함한다.' }, questions: [] },
  'CR-042/R-2': { ai: 'VIP 구분 기준과 SMS 발송 시점이 정해져야 공수와 비용을 산정할 수 있습니다.', impact: '공수·비용·일정 미산정',
    requirement: 'VIP 고객에게는 별도 SMS를 보내 주세요. 최종 문구는 운영팀에서 검토하고 있어요.', constraint: clause14,
    questions: ['기존에 승인된 VIP 구분 기준이 있나요?', '발송 시점이 정해졌나요?'] },
  'CR-042/R-3': { ai: '실패 횟수 누적 집계가 새로 필요해 계약 제외 조항에 해당할 가능성이 높아요.', impact: '공수·비용·일정 미산정',
    requirement: '두 번 연속 결제에 실패한 고객에게 추가 안내를 보내 주세요.', constraint: clause14,
    questions: ['‘2회 연속’을 판단하는 기간이 정해져 있나요?', '자동 재시도 실패도 횟수에 포함하나요?'] },
  'CR-039/R-1': { ai: '쿠폰 적용 오류는 하자 보수 범위로 보여요.', impact: '범위 안 · 3h', requirement: '쿠폰이 함께 적용된 원인을 확인해 주세요.',
    constraint: { source: '운영 계약서 v1.2', page: '5쪽', text: '납품 기능의 오류 수정은 하자 보수 기간 동안 무상으로 처리한다.' }, questions: [] },
  'CR-039/R-2': { ai: '새 할인 정책 규칙이라 범위 판단이 필요해요.', impact: '미산정', requirement: '정기결제 쿠폰과 첫 결제 쿠폰이 함께 적용되지 않게 막아 주세요.',
    questions: ['막아야 하는 쿠폰 조합이 정해져 있나요?'] },
  'CR-036/R-2': { ai: '재시도 횟수를 늘리면 발송 비용이 늘어 범위 판단이 필요해요.', impact: '미산정', requirement: '알림톡 재시도를 3회까지 늘려 주세요.',
    questions: ['늘어나는 발송 비용은 누가 부담하나요?'] },
}
export const itemDetail = (request: UtRequest, item: UtRequestItem): ItemDetail => details[`${request.id}/${item.id}`] || generic(item.title)

const replies: Record<string, { evidence: AiReply; draft: AiReply }> = {
  'CR-042/R-1': {
    evidence: { text: '고객은 기존 결제 실패 안내 문구를 새 문구로 바꿔 달라고 했어요. 운영 계약서 v1.2 3쪽은 알림 문구의 단순 수정을 월 운영 범위에 넣고 있어요. 그래서 범위 안 후보로 정리했어요.', citations: ['original', 'contract'] },
    draft: { text: '질문 초안이에요. 고객에게 보내기 전에 고쳐 쓸 수 있어요.', draft: '새 결제 실패 안내 문구의 최종본을 보내 주실 수 있나요?' },
  },
  'CR-042/R-2': {
    evidence: { text: '고객은 VIP 고객에게 별도 SMS를 요청했어요. 계약 기능명세서 v1.0 14쪽은 회원 등급별 분기 처리를 범위에서 빼고, 기준선 v1.0도 같은 조항을 기준으로 써요. 그래서 계약 밖 후보로 정리했어요.', citations: ['original', 'contract', 'baseline'] },
    draft: { text: '질문 초안이에요. 고객에게 보내기 전에 고쳐 쓸 수 있어요.', draft: 'VIP 고객 구분 기준과 SMS를 보낼 시점을 알려 주실 수 있나요?' },
  },
  'CR-042/R-3': {
    evidence: { text: '고객은 두 번 연속 결제에 실패하면 추가 안내를 요청했어요. 몇 번째 실패부터 보낼지는 운영팀이 정해 알려 준다고 했어요. 계약 기능명세서 v1.0 14쪽 결제 실패 안내에는 추가 발송 조건이 없어요.', citations: ['original', 'contract', 'baseline'] },
    draft: { text: '질문 초안이에요. 고객에게 보내기 전에 고쳐 쓸 수 있어요.', draft: '추가 안내를 몇 번째 결제 실패부터 보내면 될까요?' },
  },
}
const fallbackReply = (request: UtRequest, item: UtRequestItem): { evidence: AiReply; draft: AiReply } => ({
  evidence: { text: `${item.id}는 원문의 해당 문장을 근거로 정리했어요. 계약 근거가 연결되지 않아 범위 판단은 담당자가 원문과 계약서를 함께 확인해 주세요.`, citations: ['original'] },
  draft: { text: '질문 초안이에요. 고객에게 보내기 전에 고쳐 쓸 수 있어요.', draft: `${item.title}의 적용 범위와 희망 일정을 알려 주실 수 있나요? (${request.id})` },
})
export const aiReply = (request: UtRequest, item: UtRequestItem, prompt: string) => {
  const set = replies[`${request.id}/${item.id}`] || fallbackReply(request, item)
  return prompt.includes('초안') ? set.draft : set.evidence
}

export const citationLabel = (kind: CitationKind, request: UtRequest, item: UtRequestItem, detail: ItemDetail) => {
  const d = new Date(new Date(request.receivedAt).getTime() + 9 * 3_600_000)
  if (kind === 'original') return `원문 · ${d.getUTCMonth() + 1}. ${d.getUTCDate()}. ${request.channel === 'mail' ? '메일' : request.channel === 'slack' ? '메시지' : '등록 메모'} ${item.id} 문단`
  if (kind === 'contract') return detail.constraint ? `계약 · ${detail.constraint.source} ${detail.constraint.page}` : '계약 · 연결된 조항 없음'
  return '기준선 · v1.0 범위 제외 항목'
}
