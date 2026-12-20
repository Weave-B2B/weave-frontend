import { UT_NOW, type UtSnapshot } from '../contract'
import { EXECUTION_ASSIGNEES, type ExecutionItem } from './data'
import { projectSource } from './source'

/** 실행 항목 진행 상태. 초기화하면 함께 지워진다 */
export const EXECUTION_KEY = 'projects.execution'
export type AgreementResult = '합의' | '보류' | '거절'
export type AgreementRecord = { docId: string; result: AgreementResult; evidence: string; note?: string; at: string }
/** agreed는 진행자 시험용(합의 기록과 같은 효과) */
export type ExecutionState = { agreed?: boolean; agreement?: AgreementRecord; assignee?: string; task?: string }
export type ExecutionStatus = '담당 지정 대기' | '연동 업무 연결 대기' | '연결됨'
export type ExecutionView = ExecutionItem & { status: ExecutionStatus; assignee?: string; task?: string }

export const executionState = (snapshot: UtSnapshot) => (snapshot.local[EXECUTION_KEY] || {}) as ExecutionState
export const assigneeLabel = (id?: string) => EXECUTION_ASSIGNEES.find((item) => item.id === id)?.label

/** 합의가 기록되기 전에는 실행 항목이 없다 */
export const executionItems = (items: ExecutionItem[], state: ExecutionState): ExecutionView[] =>
  !(state.agreed || state.agreement?.result === '합의') ? [] : items.map((item) => ({
    ...item, assignee: state.assignee, task: state.task,
    status: !state.assignee ? '담당 지정 대기' : !state.task ? '연동 업무 연결 대기' : '연결됨',
  }))

/** 개요·업무 현황의 처리할 일 한 줄 (업무 현황 할 일과 같은 모양). 연결까지 끝나면 할 일에서 빠진다 */
export const executionTodo = (projectId: string, state: ExecutionState) => {
  const item = executionItems(projectSource.records(projectId).executions, state).find((row) => row.status !== '연결됨')
  if (!item) return null
  const assign = item.status === '담당 지정 대기'
  return {
    id: `T-${item.id}`, state: 'todo' as const, projectId,
    type: assign ? '담당 지정' : '연동 업무 연결',
    title: assign ? '실행 담당을 정해요 · 합의가 기록됐어요' : '연동 도구의 업무를 연결해요 · 담당이 정해졌어요',
    target: `${item.requestId} ${item.itemId} · ${item.title}`,
    owner: assign ? '김하늘' : assigneeLabel(item.assignee)!.replace(' 담당', ''),
    due: null, impact: '추가 합의 · 금액은 원본', updatedAt: UT_NOW,
    open: { screen: 'projects' as const, projectId, tab: 'work', from: 'home' as const },
  }
}

const RESULT_STATUS: Record<AgreementResult, string> = { 합의: '합의됨', 보류: '합의 보류', 거절: '합의 안 함' }
/** 합의 결과를 기록한 문서는 기록한 결과로 상태를 보인다 */
export const agreementStatus = (doc: { id: string; status: string }, state: ExecutionState) =>
  state.agreement?.docId === doc.id ? RESULT_STATUS[state.agreement.result] : doc.status
