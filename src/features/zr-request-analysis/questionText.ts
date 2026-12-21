import type { OrchestrationQuestionDto } from '../ai-workspace/api/workflow'

/** AI가 질문 문장 앞에 붙인 항목 번호(R2 등). 번호는 화면이 연결된 항목 ID로 다시 찾아 '대상'에 보여 준다 */
const LEADING_ITEM_NO = /^\s*R\d+\s+/
/** PM 회신 질문(reply-)은 'R2 확인문의 답변: 항목 문장' 형식으로 온다 */
const REPLY_TEXT = /^\s*R\d+\s+[^:]+:\s*(.+)$/s

/** 질문 제목에서 고정된 항목 번호·내부 업무 이름을 뺀다. 서버 값은 바꾸지 않고 표시만 바꾼다 */
export function questionTitle(question: Pick<OrchestrationQuestionDto, 'question_id' | 'text'>): string {
  const text = question.text || ''
  if (question.question_id.startsWith('reply-')) {
    const match = REPLY_TEXT.exec(text)
    if (match) return match[1].trim()
  }
  return text.replace(LEADING_ITEM_NO, '')
}
