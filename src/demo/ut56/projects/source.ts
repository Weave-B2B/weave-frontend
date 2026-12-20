import { AGGREGATED_AT, AGREEMENTS, BILLING, DOCUMENTS, OPPORTUNITIES, PROJECT_EXTRAS, SYNCED_AT, WORK_RECORDS, type AgreementDoc, type BaselineDoc, type Billing, type Opportunity, type ProjectExtra, type WorkRecord } from './data'

/** 프로젝트 하나의 상세 기록. detailed는 개요 지표까지 그릴 수 있을 만큼 기록이 있는지 */
export type ProjectRecords = {
  detailed: boolean
  opportunities: Opportunity[]
  agreements: AgreementDoc[]
  documents: BaselineDoc[]
  work: WorkRecord[]
  billing: Billing | null
  syncedAt: string
}

const EMPTY: ProjectRecords = { detailed: false, opportunities: [], agreements: [], documents: [], work: [], billing: null, syncedAt: SYNCED_AT }
const SAMPLE: Record<string, ProjectRecords> = {
  'P-01': { detailed: true, opportunities: OPPORTUNITIES, agreements: AGREEMENTS, documents: DOCUMENTS, work: WORK_RECORDS, billing: BILLING, syncedAt: SYNCED_AT },
}

/** 화면이 읽는 유일한 입구. 지금은 UT 예시 데이터를 돌려주고, 실제 API가 생기면 이 파일의 구현만 바꾼다 */
export const projectSource = {
  aggregatedAt: () => AGGREGATED_AT,
  /** 공통 프로젝트 정보에 없는 목록용 값(내 조치·요청·기회·확인 필요 사유 등) */
  extra: (projectId: string): ProjectExtra | undefined => PROJECT_EXTRAS[projectId],
  records: (projectId: string): ProjectRecords => SAMPLE[projectId] || EMPTY,
}
