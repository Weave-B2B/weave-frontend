import type { ProposalResponse, RegistrationDetails } from '../../features/agreements/api/estimateAgreement'
import type { SettlementPlan } from '../../features/billing/api/settlement'

export function registrationMissing(values: RegistrationDetails, today: string) {
  return [!values.title.trim() && '견적서 제목', !values.recipient.trim() && '수신 (고객사 담당자)',
    (!values.validUntil || values.validUntil < today) && '유효 기간'].filter(Boolean) as string[]
}
export const proposalIsStale = (proposal: ProposalResponse | null | undefined, hash: string | null | undefined, amount: number | null | undefined, failed: boolean) =>
  !!proposal && (!hash || proposal.calculationSnapshotHash !== hash || proposal.proposedAmount !== amount || failed)

export function settlementDisplayState(plan: SettlementPlan) {
  if (!plan.rows.length) return 'empty'
  if (plan.contextStale || (plan.difference != null && plan.difference !== 0)) return 'mismatch'
  if (plan.targetAmount == null) return 'unverified'
  return 'ready'
}
export function kstToday() {
  return new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
}
