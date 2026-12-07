import { ApiError } from '../../../shared/api/client'
import { answerOrchestration, getOrchestrationStatus, type OrchestrationQuestionDto, type OrchestrationView } from '../api/workflow'

type AnswerApi = {
  getStatus: typeof getOrchestrationStatus
  answer: typeof answerOrchestration
}

export const isPendingQuestion = (q: OrchestrationQuestionDto) =>
  q.status === 'open' || (q.status === 'resolved' && q.disposition === 'unknown')

/** Reconcile an uncertain write before doing anything that could restart analysis. */
export async function answerQuestionSafely(
  projectId: string, requestId: string, current: OrchestrationView,
  questionId: string, answer: string, disposition: 'provided' | 'unknown',
  api: AnswerApi = { getStatus: getOrchestrationStatus, answer: answerOrchestration },
): Promise<OrchestrationView> {
  const original = current.questions?.find((q) => q.question_id === questionId)
  const supplement = original?.status === 'resolved' && original.disposition === 'unknown'
  const unknownWords = ['모름', '모르겠어요', 'unknown', '확인 필요', '현재 확인 불가']
  const effectiveDisposition = unknownWords.includes(answer.trim().toLowerCase()) ? 'unknown' : disposition
  const inspect = (view: OrchestrationView) => {
    if (view.runId !== current.runId) throw new Error('분석 실행이 변경되었습니다. 최신 질문을 확인해 주세요.')
    const q = view.questions?.find((q) => q.question_id === questionId)
    if (!q) throw new Error('최신 실행에서 질문을 찾을 수 없습니다. 상태를 새로고침해 주세요.')
    if (q.status === 'resolved' && q.answer?.trim() === answer.trim() && (q.disposition ?? 'provided') === effectiveDisposition) return true
    if (view.status === 'completed' || view.status === 'error') throw new Error('종료된 분석입니다. 최신 실행을 확인해 주세요.')
    if (supplement && q.status === 'resolved' && q.disposition === 'unknown') return false
    if (!supplement && q.status === 'open') return false
    throw new Error('이미 다른 답변으로 처리된 질문입니다. 최신 답변을 확인해 주세요.')
  }
  let latest = await api.getStatus(projectId, requestId)
  if (inspect(latest)) return latest
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await api.answer(projectId, requestId, {
        expectedStateRevision: latest.stateRevision, operationId: crypto.randomUUID(), questionId, answer, disposition: effectiveDisposition, runId: current.runId, supplement,
      })
    } catch (error) {
      // The server may already have saved the answer and dispatched analysis.
      // A failed status read never grants permission to resend the write.
      latest = await api.getStatus(projectId, requestId).catch(() => { throw error })
      if (inspect(latest)) return latest
      if (!(error instanceof ApiError) || error.status !== 409 || attempt > 0) throw error
    }
  }
  throw new Error('답변 처리 상태를 확인해 주세요.')
}
