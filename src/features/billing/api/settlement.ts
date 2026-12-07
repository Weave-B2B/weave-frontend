import { api, jsonBody } from '../../../shared/api/client'
export type SettlementRow = { id: string; installment: string; name: string; basis: string; amount: number; billingDate: string | null; invoiceId: string | null }
export type SettlementPlan = { revision: number; confirmedChangeAmount?: number; contextHash: string; currency: string; targetAmount: number | null; plannedAmount: number | null; difference: number | null; contextStale: boolean; issuedAmount: number | null; awaitingReceipt: number | null; plannedBilling: number | null; rows: SettlementRow[]; receipts: { invoiceId: string; receivedAt: string; note: string; actor: string }[] }
export type FinancialChange = { requestId: string; agreementId: string; agreedAmount: number; estimatedCost: number | null; currency: string; decision: string }
const path = (projectId: string) => `/api/v1/billing/projects/${encodeURIComponent(projectId)}`
export const getSettlementPlan = (projectId: string, signal?: AbortSignal) => api<SettlementPlan>(`${path(projectId)}/settlement-plan`, { signal })
export const saveSettlementPlan = (projectId: string, payload: { expectedRevision: number; expectedContextHash: string; rows: SettlementRow[] }) => api<SettlementPlan>(`${path(projectId)}/settlement-plan`, { ...jsonBody(payload), method: 'PUT' })
export const getFinancialChanges = (projectId: string, signal?: AbortSignal) => api<FinancialChange[]>(`${path(projectId)}/financial-changes`, { signal })
export const confirmSettlementReceipt = (projectId: string, payload: { expectedRevision: number; invoiceId: string; receivedAt: string; note: string }) => api<SettlementPlan>(`${path(projectId)}/settlement-plan/receipts`, jsonBody(payload))
