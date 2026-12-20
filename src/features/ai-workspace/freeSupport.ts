import { getEstimateSummary, updateEstimateLine } from '../agreements/api/estimateAgreement'

/** 대응 전략 무상 지원: 산정 줄을 모두 비청구로 바꾼다 (영향 산정 화면과 같은 API). 이미 비청구인 줄은 건너뛴다 */
export async function makeEstimateNonBillable(reviewVersionId: string | null | undefined) {
  const summary = reviewVersionId ? await getEstimateSummary(reviewVersionId) : null
  for (const line of summary?.lines ?? []) {
    if (line.billable === false) continue
    await updateEstimateLine(line.estimateLineId, {
      task: line.task, jobRoleId: line.jobRoleId, roleRateId: line.roleRateId, estimatedMd: line.estimatedMd,
      assumptions: line.assumptions, estimateEditReason: '대응 전략 무상 지원', billable: false,
    })
  }
}
