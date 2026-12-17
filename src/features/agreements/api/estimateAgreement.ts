import { api, apiDownload, jsonBody } from '../../../shared/api/client'

export interface EstimateLineResponse {
  estimateLineId: string
  requestItemId: string
  jobRoleId: string
  jobRoleCode: string
  roleRateId?: string | null
  task: string
  estimatedMd: number
  internalRateSnapshot: number
  sellingRateSnapshot: number
  internalAmount: number
  sellingAmount: number
  assumptions: string | null
  sharedWorkKey: string | null
  estimateStatus: 'DRAFT' | 'CONFIRMED'
  estimateEditReason: string | null
  createdAt: string
  createdBy: string
  confirmedAt: string | null
  confirmedBy: string | null
  itemIds: string[]
  billable?: boolean
  effortRule?: { kind: 'general_test' | 'matched_test'; id: string; version: string } | null
}

export interface EstimateLineUpdateRequest {
  task: string
  jobRoleId: string
  roleRateId?: string | null
  estimatedMd: number
  assumptions?: string | null
  estimateEditReason: string
  billable?: boolean
}

export interface EstimationBasis {
  rateCards: { versionId: string; versionNo: number }[]
  rateCardsComplete: boolean
  baselineVersionNo: number | null
  reviewVersionNo: number | null
  appliedAt: string | null
}

export interface EstimateSummaryResponse {
  totalMd: number
  mdByRole: Record<string, number>
  totalCost: number
  totalPrice: number
  margin: number | null
  currency: string
  lines: EstimateLineResponse[]
  subtotal: number | null
  discount: number | null
  contingency: number | null
  supplyAmount: number | null
  vat: number | null
  grandTotal: number | null
  scheduleDays: number | null
  estimatedCompletionDate: string | null
  pricing?: EstimatePricing | null
  estimationBasis?: EstimationBasis | null
}

export interface PricingAdjustments {
  surcharge_ratio?: number | null
  vat_mode?: 'EXCLUSIVE' | 'INCLUSIVE' | 'EXEMPT' | null
  expenses_state?: string | null
  expenses?: { name: string; internal_cost?: number; billable?: boolean; billable_amount?: number; markup_ratio?: number; markup_amount?: number }[] | null
  separate_items?: { name: string; amount: number; cost: number }[] | null
  discount?: { amount?: number | null; ratio?: number | null } | null
}

export interface EstimatePricing {
  input_hash?: string | null
  rate_card_id?: string | null
  hours_per_md?: string | null
  total_hours?: string | null
  surcharge_amount?: number | null
  vat_included?: boolean
  vat_ratio?: string | null
  direct_cost?: number | null
  profit?: number | null
  profit_ratio?: string | null
  expenses_state?: string
  provisional?: boolean
  provisional_reasons?: string[]
  policy_status?: string | null
  /** PM 금액 확정 기록. input_hash가 현재 견적과 같을 때만 유효하다. */
  policy_acknowledgement?: { input_hash?: string; policy_status?: string; acknowledged_by?: string; acknowledged_at?: string } | null
  inputs?: { project_id?: string | null; request?: { adjustments?: PricingAdjustments | null } }
}

export interface ApprovalRequest {
  expectedContentHash: string
  reason: string
}

export interface InternalApprovalResponse {
  internalApprovalId: string
  proposalVersionId: string
  companyMemberId: string
  requesterMemberId: string
  internalApprovalStatus: 'APPROVED' | 'PENDING' | 'SUPERSEDED' | 'REJECTED'
  approvalReason: string
  approvedContentHash: string
  requestedAt: string
  approvalDecidedAt: string
}

export type ProposalStatus = 'DRAFT' | 'DELIVERED'
export type CustomerResponseStatus = 'APPROVED' | 'REJECTED' | 'RENEGOTIATION_REQUESTED'
export type DeliveryChannel = 'EMAIL' | 'MESSENGER' | 'MEETING' | 'OTHER'

export type RegistrationDetails = { title: string; recipient: string; validUntil: string; deliveryImpact: string }

export interface ProposalCreateRequest {
  registrationDetails?: RegistrationDetails
  reviewVersionId: string
  proposalText: string
  proposedAmount: number
  currency: string
  calculationSnapshotHash?: string
}

export interface ProposalUpdateRequest {
  registrationDetails?: RegistrationDetails
  calculationSnapshotHash?: string
  expectedContentHash?: string
  proposalText: string
  proposedAmount: number
  currency: string
}

export interface ProposalResponse {
  registrationDetails?: RegistrationDetails | null
  proposalVersionId: string
  reviewVersionId: string
  versionNo: number
  proposalText: string
  proposedAmount: number
  currency: string
  contentHash: string
  status: ProposalStatus
  frozenAt: string | null
  createdAt: string
  createdBy: string
  calculationSnapshotHash?: string | null
}

export interface DeliveryCreateRequest {
  internalApprovalId: string
  recipient: string
  channel: DeliveryChannel
  sentAt: string
  note?: string | null
}

export interface DeliveryResponse {
  deliveryRecordId: string
  proposalVersionId: string
  internalApprovalId: string
  recipient: string
  channel: DeliveryChannel
  sentAt: string
  note: string | null
  createdBy: string
}

export interface CustomerResponseCreateRequest {
  status: CustomerResponseStatus
  originalText?: string | null
  responderName: string
  responderPosition?: string | null
  confirmedAt: string
}

export interface CustomerResponseView {
  customerResponseId: string
  deliveryRecordId: string
  status: CustomerResponseStatus
  originalText: string | null
  responderName: string
  responderPosition: string | null
  confirmedAt: string
}

export interface HistoryEvent {
  type: string
  occurredAt: string
  referenceId: string
  status: string
  summary: string
}

// ==========================================
// API Methods
// ==========================================

export const getEstimateSummary = (reviewVersionId: string, signal?: AbortSignal) =>
  api<EstimateSummaryResponse>(`/api/v1/estimates/reviews/${encodeURIComponent(reviewVersionId)}`, { signal })

export const updateEstimateLine = (estimateLineId: string, payload: EstimateLineUpdateRequest) =>
  api<EstimateLineResponse>(`/api/v1/estimates/lines/${encodeURIComponent(estimateLineId)}`, {
    ...jsonBody(payload),
    method: 'PATCH',
  })

export const updateEstimatePricing = (reviewVersionId: string, payload: { expectedInputHash: string; adjustments: PricingAdjustments; reason: string }) =>
  api<EstimateSummaryResponse>(`/api/v1/estimates/reviews/${encodeURIComponent(reviewVersionId)}/pricing`, {
    ...jsonBody(payload),
    method: 'PATCH',
  })

export const confirmEstimatePricing = (reviewVersionId: string, payload: { expectedInputHash: string; acknowledgeSyntheticPolicy: boolean }) =>
  api<EstimateSummaryResponse>(`/api/v1/estimates/reviews/${encodeURIComponent(reviewVersionId)}/pricing/confirm`, {
    ...jsonBody(payload),
    method: 'POST',
  })

export const getInternalApproval = (proposalVersionId: string, signal?: AbortSignal) =>
  api<InternalApprovalResponse>(`/api/v1/estimates/proposals/${encodeURIComponent(proposalVersionId)}/approval`, { signal })

export const approveProposal = (proposalVersionId: string, payload: ApprovalRequest) =>
  api<InternalApprovalResponse>(`/api/v1/estimates/proposals/${encodeURIComponent(proposalVersionId)}/approval`, jsonBody(payload))

export const createProposal = (payload: ProposalCreateRequest) =>
  api<ProposalResponse>('/api/v1/agreements/proposals', jsonBody(payload))

export const listProposals = (reviewVersionId: string, signal?: AbortSignal) =>
  api<ProposalResponse[]>(`/api/v1/agreements/reviews/${encodeURIComponent(reviewVersionId)}/proposals`, { signal })

export const getProposal = (proposalVersionId: string, signal?: AbortSignal) =>
  api<ProposalResponse>(`/api/v1/agreements/proposals/${encodeURIComponent(proposalVersionId)}`, { signal })

export const updateProposalDraft = (proposalVersionId: string, payload: ProposalUpdateRequest) =>
  api<ProposalResponse>(`/api/v1/agreements/proposals/${encodeURIComponent(proposalVersionId)}`, {
    ...jsonBody(payload),
    method: 'PATCH',
  })

export const recordDelivery = (proposalVersionId: string, payload: DeliveryCreateRequest) =>
  api<DeliveryResponse>(`/api/v1/agreements/proposals/${encodeURIComponent(proposalVersionId)}/deliveries`, jsonBody(payload))

export const getAgreementHistory = (reviewVersionId: string, signal?: AbortSignal) =>
  api<HistoryEvent[]>(`/api/v1/agreements/reviews/${encodeURIComponent(reviewVersionId)}/history`, { signal })

export const recordCustomerResponse = (deliveryRecordId: string, payload: CustomerResponseCreateRequest) =>
  api<CustomerResponseView>(`/api/v1/agreements/deliveries/${encodeURIComponent(deliveryRecordId)}/responses`, jsonBody(payload))

export const addEstimateLine = (reviewId: string, payload: { requestItemId: string; expectedInputHash: string | null; task: string; jobRoleId: string; roleRateId?: string; estimatedMd: number; billable: boolean; reason: string }) =>
  api<EstimateLineResponse>(`/api/v1/estimates/reviews/${encodeURIComponent(reviewId)}/lines`, jsonBody(payload))
export const listEstimateReviewers = (reviewId: string, signal?: AbortSignal) => api<{ companyMemberId: string; memberName: string; memberEmail: string }[]>(`/api/v1/estimates/reviews/${encodeURIComponent(reviewId)}/reviewers`, { signal })
export const requestEstimateReview = (proposalId: string, payload: { reviewerMemberId: string; expectedContentHash: string; memo: string }) =>
  api<InternalApprovalResponse>(`/api/v1/estimates/proposals/${encodeURIComponent(proposalId)}/review-requests`, jsonBody(payload))


export type ProposalPdfKind = 'QUOTATION'

export const createProposalGmailDraft = (proposalId: string, payload: {
  expectedContentHash: string; approvalId: string; to: string; subject: string; body: string
}) => api<{ draftId: string }>(`/api/v1/agreements/proposals/${encodeURIComponent(proposalId)}/gmail-drafts`, jsonBody(payload))

export async function fetchProposalPdf(proposalId: string, contentHash: string, kind: ProposalPdfKind,
    approvalId: string | undefined, download: boolean, signal?: AbortSignal) {
  const query = new URLSearchParams({ expectedContentHash: contentHash, download: String(download) })
  if (approvalId) query.set('approvalId', approvalId)
  const file = await apiDownload(`/api/v1/agreements/proposals/${encodeURIComponent(proposalId)}/pdf/${kind}?${query}`, signal)
  if (file.blob.type !== 'application/pdf') throw new Error('서버가 PDF 파일을 반환하지 않았습니다.')
  return file
}
