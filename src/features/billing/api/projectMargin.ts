import { api, jsonBody } from '../../../shared/api/client'

export type MarginBasis = {
  revision: number
  asOf: string
  contractRevenue: number
  expectedDirectCost: number
  includedAgreementIds: string[]
}
export type MarginPreview = {
  status: 'READY' | 'PROVISIONAL' | 'UNSUPPORTED_CONTRACT' | 'BASIS_REQUIRED' | 'BASIS_STALE'
    | 'ESTIMATE_REQUIRED' | 'ESTIMATE_STALE' | 'COST_REQUIRED' | 'NET_CHANGE_CONFIRMATION_REQUIRED'
    | 'ALREADY_INCLUDED' | 'ZERO_REVENUE'
  currency: string
  basis: MarginBasis | null
  agreements: { agreementId: string; amount: number; currency: string; finalizedAt: string }[]
  beforeRatio: number | null
  afterRatio: number | null
  deltaPercentagePoints: number | null
  noChargeRatio?: number | null
}

type SaveBasis = Omit<MarginBasis, 'revision' | 'contractRevenue' | 'expectedDirectCost'> & {
  expectedRevision: number
  contractRevenue: string
  expectedDirectCost: string
}

const projectPath = (projectId: string) => `/api/v1/projects/${encodeURIComponent(projectId)}`

export function getProjectMargin(projectId: string, requestId: string, hash: string | null,
  confirmed: boolean, signal: AbortSignal) {
  const query = new URLSearchParams()
  if (hash) query.set('estimateInputHash', hash)
  if (confirmed && hash) query.set('confirmNetChange', 'true')
  return api<MarginPreview>(`${projectPath(projectId)}/change-requests/${encodeURIComponent(requestId)}/margin-preview?${query}`, { signal })
}

export const saveMarginBasis = (projectId: string, payload: SaveBasis) =>
  api<MarginBasis>(`${projectPath(projectId)}/margin-basis`, jsonBody(payload))

/** Project budget, including projects without a change request. */
export const getProjectBudget = (projectId: string, signal: AbortSignal) => api<MarginPreview>(`${projectPath(projectId)}/margin-basis`, { signal })
