import type { EstimatePricing } from '../agreements/api/estimateAgreement'

/** 잠정 사유가 정책 미확정뿐인지. 경비·원가 미입력은 금액 확정으로 풀 수 없다. */
export const onlyPolicyPending = (pricing?: EstimatePricing | null) =>
  !!pricing?.provisional_reasons?.length && pricing.provisional_reasons.every(reason => reason.startsWith('policy:'))

/** 현재 금액(입력 해시)에 대한 PM 금액 확정이 있는지. 금액이 바뀌면 자동으로 무효가 된다. */
export const amountConfirmed = (pricing?: EstimatePricing | null) =>
  !!pricing?.input_hash && pricing.policy_acknowledgement?.input_hash === pricing.input_hash && onlyPolicyPending(pricing)

/** 단가표 원가가 비어 있어 금액 확정으로도 풀리지 않는지. */
export const costMissing = (pricing?: EstimatePricing | null) => !!pricing?.provisional_reasons?.includes('cost:NOT_ENTERED')
