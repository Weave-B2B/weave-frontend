import { UT_NOW, type UtAgreementRecord, type UtSnapshot } from '../contract'
import { EXECUTION_ASSIGNEES, type ExecutionItem } from './data'
import { projectSource } from './source'

/** 실행 항목 진행 상태(담당·연결). 초기화하면 함께 지워진다 */
export const EXECUTION_KEY = 'projects.execution'
type StoredExecution = { agreed?: boolean; assignee?: string; task?: string }
/** agreements는 공통 저장소의 합의 기록(최신이 앞). agreed는 진행자 시험용(합의 기록과 같은 효과) */
export type ExecutionState = StoredExecution & { agreements?: UtAgreementRecord[] }
export type ExecutionStatus = '담당 지정 대기' | '연동 업무 연결 대기' | '연결됨'
export type ExecutionView = ExecutionItem & { status: ExecutionStatus; assignee?: string; task?: string }

export const storedExecution = (snapshot: UtSnapshot) => (snapshot.local[EXECUTION_KEY] || {}) as StoredExecution
export const executionState = (snapshot: UtSnapshot): ExecutionState => ({ ...storedExecution(snapshot), agreements: snapshot.agreements })
/** EST-042-v3 → EST-042. 견적을 고쳐 저장하면 버전만 바뀐다 */
const docFamily = (docId: string) => docId.replace(/-v\d+$/, '')
/** 문서의 가장 최근 합의 기록. family면 같은 문서의 다른 버전(새로 저장한 버전 포함) 기록도 찾는다 */
export const latestAgreement = (state: ExecutionState, docId: string, family = false) =>
  state.agreements?.find((record) => family ? docFamily(record.docId) === docFamily(docId) : record.docId === docId)
/** 대체된 버전은 자기 기록만, 현재 버전은 같은 문서의 가장 최근 기록을 따른다 */
export const docAgreement = (state: ExecutionState, doc: { id: string; status: string }) => latestAgreement(state, doc.id, doc.status !== '대체됨')
export const assigneeLabel = (id?: string) => EXECUTION_ASSIGNEES.find((item) => item.id === id)?.label

/** 합의로 기록된 문서의 항목만 실행 항목이 된다 */
export const executionItems = (items: ExecutionItem[], state: ExecutionState): ExecutionView[] =>
  items.filter((item) => state.agreed || latestAgreement(state, item.docId, true)?.result === '합의').map((item) => ({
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

const RESULT_STATUS: Record<UtAgreementRecord['result'], string> = { 합의: '합의됨', 보류: '합의 보류', 거절: '합의 안 함' }
/** 합의 결과를 기록한 문서는 기록한 결과로 상태를 보인다 */
export const agreementStatus = (doc: { id: string; status: string }, state: ExecutionState) => {
  const record = docAgreement(state, doc)
  return record ? `${RESULT_STATUS[record.result]}${record.docId !== doc.id ? ` (${record.docId.slice(record.docId.lastIndexOf('-') + 1)})` : ''}` : doc.status
}
