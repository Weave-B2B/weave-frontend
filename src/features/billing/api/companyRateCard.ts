import { api } from '../../../shared/api/client'
import { track } from '../../../shared/lib/analytics'

type Issue = { cell: string; code: string; message: string }
type Row = { rowNumber: number; jobRoleCode: string; displayName: string; grade: string | null; internalRate: number | null; sellingRate: number | null; note: string | null }
export type CompanyRatePreview = { sourceSha256: string; currentVersionId: string | null; parsed: { status: string; rateEffectiveDate: string | null; hoursPerMd: number | null; rateCurrency: string | null; roleRates: Row[]; errors: Issue[]; zeroRateWarnings: Issue[]; normalizedInputHash: string } }
export type CompanyRateCurrent = { versionId: string; versionNo: number; effectiveDate: string; hoursPerMd: number; currency: string; rows: { roleCode: string; grade: string | null; displayName: string; internalRate: number | null; sellingRate: number | null }[] }
export const getCompanyRateCurrent = () => api<CompanyRateCurrent | null>('/api/v1/company/rate-cards/current')
export function previewCompanyRate(file: File) { const body = new FormData(); body.append('file', file); return api<CompanyRatePreview>('/api/v1/company/rate-card-imports/preview', { method: 'POST', body }) }
export function confirmCompanyRate(file: File, preview: CompanyRatePreview, operationId: string, confirmZeroRates: boolean) {
  const body = new FormData(); body.append('file', file); body.append('sourceSha256', preview.sourceSha256); body.append('normalizedInputHash', preview.parsed.normalizedInputHash); if (preview.currentVersionId) body.append('expectedCurrentVersionId', preview.currentVersionId); body.append('operationId', operationId); body.append('confirmZeroRates', String(confirmZeroRates))
  return api<{ versionId: string; versionNo: number; replayed: boolean }>('/api/v1/company/rate-card-imports/confirm', { method: 'POST', body })
    .then((result) => { track('rate_card_registered', { scope: 'company', zero_rates_confirmed: confirmZeroRates, replayed: result.replayed }); return result })
}
