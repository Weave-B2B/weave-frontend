import { api } from '../../../shared/api/client'
import { track } from '../../../shared/lib/analytics'
import type { CompanyRatePreview } from './companyRateCard'

export type DirectRatePreview = CompanyRatePreview & { normalizedInputHash: string; status: string; registerable: boolean; compatibilityIssue: string | null; currentCompanyVersionId: string | null }
const base = (projectId: string) => `/api/v1/projects/${encodeURIComponent(projectId)}/rate-card-imports/direct`
export function previewDirectProjectRate(projectId: string, file: File) {
  const body = new FormData(); body.append('file', file)
  return api<DirectRatePreview>(`${base(projectId)}/preview`, { method: 'POST', body })
}
export function confirmDirectProjectRate(projectId: string, file: File, preview: DirectRatePreview, operationId: string, confirmZeroRates: boolean) {
  const body = new FormData(); body.append('file', file); body.append('sourceSha256', preview.sourceSha256); body.append('normalizedInputHash', preview.normalizedInputHash); if (preview.currentVersionId) body.append('expectedCurrentVersionId', preview.currentVersionId); if (preview.currentCompanyVersionId) body.append('expectedCompanyVersionId', preview.currentCompanyVersionId); body.append('operationId', operationId); body.append('confirmZeroRates', String(confirmZeroRates))
  return api<{ versionId: string; versionNo: number; replayed: boolean }>(`${base(projectId)}/confirm`, { method: 'POST', body })
    .then((result) => { track('rate_card_registered', { scope: 'project_direct', zero_rates_confirmed: confirmZeroRates, replayed: result.replayed }); return result })
}
