import { BILLING_AS_OF, BILLING_DECISIONS, BILLING_FETCHED_AT, BILLING_RECORDS, type BillingRecord } from './data'
import { billingStage, md, stageLabel } from './model'

/** 프로젝트 예산·정산 탭과 개요가 읽는 요약. 청구 화면과 같은 기록에서 센다 */
export type ProjectBilling = { pending: number; unpaid: number; asOf: string; rows: { id: string; title: string; period: string; status: string; scope: string }[] }

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** 화면이 읽는 유일한 입구. 지금은 UT 예시 데이터를 돌려주고, 실제 API(외부 청구 기록 동기화)가 생기면 이 파일의 구현만 바꾼다.
 * 청구서 발행·발송·입금 처리는 하지 않는다. 상태는 외부 기록을 가져올 때만 바뀐다 */
export const billingSource = {
  asOf: () => BILLING_AS_OF,
  fetchedAt: () => BILLING_FETCHED_AT,
  decisions: () => BILLING_DECISIONS,
  /** fail은 진행자 시험용 조회 실패 */
  load: async (projectIds: string[], fail = false): Promise<BillingRecord[]> => {
    await wait(300)
    if (fail) throw new Error('billing load failed')
    return BILLING_RECORDS.filter((record) => projectIds.includes(record.projectId))
  },
  /** UT 참가자는 청구를 볼 수 있다. 권한 없음은 시험할 때만 끈다 */
  access: (denied = false) => ({ view: !denied }),
  record: (id: string) => BILLING_RECORDS.find((record) => record.id === id),
  project: (projectId: string): ProjectBilling => {
    const records = BILLING_RECORDS.filter((record) => record.projectId === projectId)
    return {
      pending: records.filter((record) => billingStage(record) === 'pending').length,
      unpaid: records.filter((record) => billingStage(record) === 'unpaid').length,
      asOf: BILLING_AS_OF,
      rows: records.map((record) => ({
        id: record.id, title: record.title, status: stageLabel(record), scope: record.decision ? `추가 합의 · ${record.decision}` : record.basis,
        period: record.paidAt ? `입금 ${md(record.paidAt)}` : record.billedAt ? `청구 ${md(record.billedAt)} · 입금 기록 없음` : record.settledAt ? `정산 확정 ${md(record.settledAt)} · 청구 기록 없음` : '정산 전',
      })),
    }
  },
}
