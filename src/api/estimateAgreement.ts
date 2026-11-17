import { api, jsonBody } from './client'

export interface EstimateLineResponse {
  estimateLineId: string
  requestItemId: string
  jobRoleId: string
  jobRoleCode: string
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
}

export interface EstimateLineUpdateRequest {
  task: string
  jobRoleId: string
  roleRateId?: string | null
  estimatedMd: number
  assumptions?: string | null
  estimateEditReason: string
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
  internalApprovalStatus: 'APPROVED' | 'SUPERSEDED' | 'REJECTED'
  approvalReason: string
  approvedContentHash: string
  requestedAt: string
  approvalDecidedAt: string
}

export type ProposalStatus = 'DRAFT' | 'DELIVERED'
export type CustomerResponseStatus = 'APPROVED' | 'REJECTED' | 'RENEGOTIATION_REQUESTED'
export type DeliveryChannel = 'EMAIL' | 'MESSENGER' | 'MEETING' | 'OTHER'

export interface ProposalCreateRequest {
  reviewVersionId: string
  proposalText: string
  proposedAmount: number
  currency: string
}

export interface ProposalUpdateRequest {
  proposalText: string
  proposedAmount: number
  currency: string
}

export interface ProposalResponse {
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
