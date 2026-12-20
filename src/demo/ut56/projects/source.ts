import { AGGREGATED_AT, AGREEMENTS, DOCUMENTS, EXECUTION_ITEMS, OPPORTUNITIES, PROJECT_EXTRAS, SYNCED_AT, WORK_RECORDS, type AgreementDoc, type BaselineDoc, type ExecutionItem, type Opportunity, type ProjectExtra, type WorkRecord } from './data'
import { billingSource, type ProjectBilling } from '../billing/source'

/** 프로젝트 하나의 상세 기록. detailed는 개요 지표까지 그릴 수 있을 만큼 기록이 있는지 */
export type ProjectRecords = {
  detailed: boolean
  opportunities: Opportunity[]
  agreements: AgreementDoc[]
  documents: BaselineDoc[]
  work: WorkRecord[]
  /** 합의가 기록되면 생길 실행 항목 */
  executions: ExecutionItem[]
  billing: ProjectBilling | null
  syncedAt: string
}

const EMPTY: ProjectRecords = { detailed: false, opportunities: [], agreements: [], documents: [], work: [], executions: [], billing: null, syncedAt: SYNCED_AT }
const SAMPLE: Record<string, ProjectRecords> = {
  'P-01': { detailed: true, opportunities: OPPORTUNITIES, agreements: AGREEMENTS, documents: DOCUMENTS, work: WORK_RECORDS, executions: EXECUTION_ITEMS, billing: billingSource.project('P-01'), syncedAt: SYNCED_AT },
}

/** 지금 사용자의 이 프로젝트 권한. cost: 계약 금액·원가·마진을 볼 수 있는지 */
export type ProjectAccess = { cost: boolean }

/** 화면이 읽는 유일한 입구. 지금은 UT 예시 데이터를 돌려주고, 실제 API가 생기면 이 파일의 구현만 바꾼다 */
export const projectSource = {
  aggregatedAt: () => AGGREGATED_AT,
  /** 공통 프로젝트 정보에 없는 목록용 값(내 조치·요청·기회·확인 필요 사유 등) */
  extra: (projectId: string): ProjectExtra | undefined => PROJECT_EXTRAS[projectId],
  records: (projectId: string): ProjectRecords => SAMPLE[projectId] || EMPTY,
  /** UT 참가자는 원가 권한이 없다. 시험할 때만 costGranted로 켠다 */
  access: (_projectId: string, costGranted = false): ProjectAccess => ({ cost: costGranted }),
}

export type LinkableTask = { key: string; title: string }
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** 화면이 쓰는 변경 명령. 지금은 지연만 흉내 내고, 결과는 화면이 공통 저장소에 남긴다. fail은 진행자 시험용 실패 */
export const projectCommands = {
  assignExecution: async (_executionId: string, _assignee: string, fail: boolean) => {
    await wait(500)
    if (fail) throw new Error('assign failed')
  },
  /** 연동 도구에 이미 있는 업무만 고를 수 있다. Zipper는 업무를 만들거나 고치지 않는다 */
  linkableTasks: async (_executionId: string): Promise<LinkableTask[]> => {
    await wait(400)
    return []
  },
}
