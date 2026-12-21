/** AI 확인 질문 분류·정렬·묶음. 서버 질문 값으로만 나누고, 질문을 합치거나 빼지 않는다 (기존 질문 카드와 같은 기준) */
import type { OrchestrationQuestionDto } from '../ai-workspace/api/workflow'
import type { MergedWorkspaceItem } from '../ai-workspace/ai-task/workspaceItem'
import { questionTitle } from './questionText'

export type Question = OrchestrationQuestionDto & { field?: string | null }

/** 모름으로 넘긴 답은 보완 대상, 최종 확정 전에만 필요한 질문은 분석을 멈추지 않는다 */
export const isSupplement = (q: Question) => q.status === 'resolved' && q.disposition === 'unknown'
export const isFinalOnly = (q: Question) => q.policy?.block_level === 'final_review'
export const questionStops = (q: Question) => q.status === 'open' && q.blocking !== false && !isFinalOnly(q)
export const isReplyQuestion = (q: Pick<Question, 'question_id' | 'field'>) => q.field === 'reply' || q.question_id.startsWith('reply-')
/** 질문에 연결된 항목 (AI 항목 ID 또는 저장 항목 ID로 찾는다). 연결이 없으면 요청 전체 질문이다 */
export const questionItems = (q: Question, items: MergedWorkspaceItem[]) =>
  (q.item_ids || []).flatMap((id) => items.filter((i) => i.orchestrationItemId === id || i.requestItemId === id).slice(0, 1))

/** 분석을 멈춘 질문 → 최종 확정 전 질문 → 그 밖의 열린 질문 → 보완할 질문 → 답한 질문 순 */
const questionRank = (q: Question) => q.status === 'resolved' ? (isSupplement(q) ? 3 : 4) : isFinalOnly(q) ? 1 : q.blocking !== false ? 0 : 2
export const orderQuestions = <T extends Question>(list: T[]) => list.map((q, i) => [q, i] as const).sort((a, b) => questionRank(a[0]) - questionRank(b[0]) || a[1] - b[1]).map(([q]) => q)

/** 질문 종류 배지: 무엇 때문에 답해야 하는지 한 단어로 */
export function questionKind(q: Question): { label: string; tone: string; priority: boolean } {
  if (isSupplement(q)) return { label: '보완 필요', tone: 'warning', priority: false }
  if (q.status === 'resolved') return { label: '답변 완료', tone: 'success', priority: false }
  if (isFinalOnly(q)) return { label: '최종 확정 전', tone: 'warning', priority: true }
  if (q.blocking !== false) return { label: '분석 대기', tone: 'warning', priority: true }
  return isReplyQuestion(q) ? { label: '회신', tone: 'neutral', priority: false } : { label: '확인 권장', tone: 'neutral', priority: false }
}
const KIND_ORDER = ['분석 대기', '최종 확정 전', '회신', '확인 권장', '보완 필요', '답변 완료']
export function questionSummary(list: Question[]) {
  const labels = list.map((q) => questionKind(q).label)
  return KIND_ORDER.map((k) => [k, labels.filter((l) => l === k).length] as const).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(' · ')
}
/** 제목이 항목 문장을 그대로 쓰면(회신 질문) 항목 이름을 앞에서 뗀다 */
export function questionHeading(q: Question, name: string | null) {
  const title = questionTitle(q)
  if (!name) return title
  const rest = title.startsWith(name) ? title.slice(name.length).replace(/^\s*[—–:-]\s*/, '').trim() : ''
  return rest || title
}

/** AI 어시스턴트에서 고른 항목 기준으로 질문을 나눈다: 이 항목의 질문 → 요청 전체 질문 → 다른 항목의 질문.
 *  여러 항목에 걸린 질문은 고른 항목이 하나라도 들어 있으면 이 항목의 질문이다. 연결이 없는 질문은 어느 항목에도 넣지 않는다 */
export function groupQuestions<T extends Question>(list: T[], items: MergedWorkspaceItem[], selectedKey: string | null) {
  const mine: T[] = [], general: T[] = [], others: T[] = []
  for (const q of orderQuestions(list)) {
    const linked = questionItems(q, items)
    if (!linked.length) general.push(q)
    else if (selectedKey && linked.some((i) => i.key === selectedKey)) mine.push(q)
    else others.push(q)
  }
  return { mine, general, others }
}
