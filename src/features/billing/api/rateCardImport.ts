import { api, jsonBody } from '../../../shared/api/client'
import { track } from '../../../shared/lib/analytics'

type Issue = { cell: string; code: string; message: string }
type Diff = { jobRoleCode: string; grade?: 'UNSPECIFIED' | 'JUNIOR' | 'MID' | 'SENIOR'; jobRoleName: string; currentInternalRate: number | null; currentSellingRate: number | null; importedInternalRate: number | null; importedSellingRate: number | null; changed: boolean; note: string | null }
export type RateImportPreview = { documentVersionId: string; documentTitle: string; originalFilename: string; sourceSha256: string; normalizedInputHash: string; status: string; registerable: boolean; canRegister: boolean; permissionNotice: string; unchanged: boolean; scheduled: boolean; currentRateCardVersionId: string | null; currentRateCardVersionNo: number | null; matchingRateCardVersionNo: number | null; rateEffectiveDate: string | null; hoursPerMd: number | null; rateCurrency: string | null; roleRates: Diff[]; errors: Issue[]; zeroRateWarnings: Issue[] }
export type RateImportResult = { status: string; rateCardVersionNo: number; rateEffectiveDate: string; replayed: boolean }
const path = (projectId: string) => `/api/v1/projects/${encodeURIComponent(projectId)}/rate-card-imports`
export const previewRateImport = (projectId: string, documentVersionId: string) => api<RateImportPreview>(`${path(projectId)}/preview`, jsonBody({ documentVersionId }))
export const confirmRateImport = (projectId: string, preview: RateImportPreview, operationId: string, confirmZeroRates: boolean) => api<RateImportResult>(`${path(projectId)}/confirm`, jsonBody({ documentVersionId: preview.documentVersionId, sourceSha256: preview.sourceSha256, normalizedInputHash: preview.normalizedInputHash, expectedCurrentRateCardVersionId: preview.currentRateCardVersionId, operationId, confirmZeroRates }))
  .then((result) => { track('rate_card_registered', { scope: 'project_document', zero_rates_confirmed: confirmZeroRates, replayed: result.replayed }); return result })
