import { api, allPages, jsonBody } from './client'
import type { Project, ProjectDocument, BaselineVersion, ChangeRequest, RequestItem } from '../WorkflowApp'

export type ProjectDto = {
  projectId: string; projectName: string; customerName: string; projectStatus: string
  contractType: string; projectCurrency: string; startDate: string | null; endDate: string | null; createdAt: string
  currentBaseline: { baselineVersionNo: number } | null
  summary: { changeRequestCount: number; agreedAmount: number; billedAmount: number; pendingBillingAmount: number }
}
type DocumentDto = {
  documentId: string; documentTitle: string; documentType: string; includedInCurrentBaseline: boolean
  latestVersion: { documentVersionId: string; documentVersionNo: number; documentApprovalStatus: string; documentEffectiveDate: string | null; processingStatus: string } | null
}
type BaselineDto = { baselineId: string; baselineVersionNo: number; baselineEffectiveDate: string; changeReason: string; createdAt: string; documentCount: number }
type CurrentBaseline = { currentBaseline: (BaselineDto & { documents: { documentId: string; documentVersionId: string }[] }) | null }
export type RequestDto = { changeRequestId: string; projectId: string; title: string; crNumber: string; progressStatus: string; createdAt: string; reviewVersionId: string | null }
export type SourceDto = { requestSourceId: string; originalText: string; requester: string; channel: string; receivedAt: string }
export type RequestDetailDto = RequestDto & { sources: SourceDto[] }
export type ReviewDto = { reviewVersionId: string; reviewStatus: string; itemRevision: number; items: { requestItemId: string; itemType: string; content: string; requestSourceId: string | null; sourceStart: number | null; sourceEnd: number | null; changeKind?: string | null }[] }
export const documentTypes: Record<string, string> = { CHANGE_ORDER: '변경 합의서', CONTRACT: '계약서', SOW: 'SOW', FUNCTIONAL_SPEC: '명세서', QUOTATION: '견적서', OTHER: '기타' }
const version = (value: number) => `v${String(value).padStart(2, '0')}`
const date = (value: string | null) => value ? value.slice(0, 10).replace(/-/g, '.') : '미지정'
const base = (id: string) => `/api/v1/projects/${encodeURIComponent(id)}`
export function projectModel(value: ProjectDto): Project {
  return { id: value.projectId, name: value.projectName, client: value.customerName,
    status: ({ PREPARING: '준비 중', ACTIVE: '진행 중', IN_PROGRESS: '진행 중', COMPLETED: '완료', CLOSED: '완료', ARCHIVED: '보관' } as Record<string, string>)[value.projectStatus] || value.projectStatus,
    baseline: value.currentBaseline ? version(value.currentBaseline.baselineVersionNo) : '미지정', documents: 0,
    requests: value.summary.changeRequestCount, updated: date(value.createdAt), color: 'green',
    startDate: value.startDate || undefined, endDate: value.endDate || undefined }
}
export const getProject = (id: string, signal?: AbortSignal) => api<ProjectDto>(base(id), { signal })
export type LiveDocumentFields = { versionId: string; approved: boolean; included: boolean; effectiveDate: string | null; processingStatus: string | null }
export async function getDocuments(id: string, signal?: AbortSignal): Promise<(ProjectDocument & LiveDocumentFields)[]> {
  const values = await allPages<DocumentDto>(`${base(id)}/documents`, signal)
  return values.map((value) => ({ id: value.documentId, projectId: id, title: value.documentTitle,
    type: documentTypes[value.documentType] || value.documentType, version: value.latestVersion ? version(value.latestVersion.documentVersionNo) : '미등록',
    effective: date(value.latestVersion?.documentEffectiveDate || null), indexing: value.latestVersion?.processingStatus === 'READY' ? '완료' : value.latestVersion?.processingStatus === 'FAILED' ? '실패' : '처리 중',
    fileName: value.latestVersion ? `문서 버전 ${value.latestVersion.documentVersionNo}` : '버전 없음',
    versionId: value.latestVersion?.documentVersionId || '', approved: value.latestVersion?.documentApprovalStatus === 'APPROVED', included: value.includedInCurrentBaseline,
    effectiveDate: value.latestVersion?.documentEffectiveDate?.slice(0, 10) || null, processingStatus: value.latestVersion?.processingStatus || null }))
}
export async function getBaselines(id: string, signal?: AbortSignal) {
  const [history, active] = await Promise.all([
    allPages<BaselineDto>(`${base(id)}/baselines`, signal), api<CurrentBaseline>(`${base(id)}/baselines/current`, { signal }),
  ])
  const currentId = active.currentBaseline?.baselineId
  const values: BaselineVersion[] = history.map((value) => ({ id: value.baselineId, projectId: id, version: version(value.baselineVersionNo),
    effectiveDate: value.baselineEffectiveDate, reason: value.changeReason, createdAt: date(value.createdAt),
    documentIds: value.baselineId === currentId ? active.currentBaseline!.documents.map((document) => document.documentId) : [], documentCount: value.documentCount }))
  values.sort((a, b) => a.id === currentId ? -1 : b.id === currentId ? 1 : Number(b.version.slice(1)) - Number(a.version.slice(1)))
  return { history: values, ids: active.currentBaseline?.documents.map((document) => document.documentId) || [] }
}
export async function createProject(data: FormData) {
  return api<{ projectId: string }>('/api/v1/projects', jsonBody({ projectName: String(data.get('name')).trim(), customerName: String(data.get('client')).trim(),
    contractType: data.get('contractType'), projectCurrency: data.get('currency'), startDate: data.get('startDate') || null, endDate: data.get('endDate') || null }))
}
export async function uploadDocument(id: string, data: FormData) {
  const file = data.get('file') as File
  if (!file?.size || file.size > 52_428_800 || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) throw new Error('50MB 이하의 PDF 파일을 선택해 주세요.')
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  const sha256 = Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, '0')).join('')
  const signed = await api<{ fileObjectId: string; uploadUrl: string; method: string; requiredHeaders: Record<string, string> }>(`${base(id)}/files/upload-url`, jsonBody({ originalFilename: file.name, mimeType: 'application/pdf', sizeBytes: file.size, sha256, filePurpose: 'CONTRACT_DOCUMENT' }))
  // Presigned URL의 서명 헤더만 전달한다. API 인증 헤더는 저장소로 보내지 않는다.
  const response = await fetch(signed.uploadUrl, { method: signed.method, headers: signed.requiredHeaders, body: file, credentials: 'omit', signal: AbortSignal.timeout(120_000) })
  if (!response.ok) throw new Error(`파일 저장소 업로드에 실패했습니다. (${response.status})`)
  await api(`${base(id)}/files/${signed.fileObjectId}/complete`, jsonBody({}))
  await api(`${base(id)}/documents`, jsonBody({ documentTitle: String(data.get('title')).trim(), documentType: data.get('type'), fileObjectId: signed.fileObjectId, documentApprovalStatus: data.get('approval'), documentEffectiveDate: data.get('effective') || null }))
}
export type DocumentVersionChanges = { documentApprovalStatus?: 'DRAFT' | 'APPROVED'; documentEffectiveDate?: string }
const versionPath = (id: string, documentId: string, versionId: string) => `${base(id)}/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}`
/** A-34 승인 상태·적용일 변경. 바뀐 필드만 보낸다 (null·누락 필드는 백엔드가 그대로 둔다) */
export const updateDocumentVersion = (id: string, documentId: string, versionId: string, changes: DocumentVersionChanges) =>
  api(versionPath(id, documentId, versionId), { method: 'PATCH', body: JSON.stringify(changes) })
/** A-21 색인 재시도 */
export const retryDocumentProcessing = (id: string, documentId: string, versionId: string) =>
  api(`${versionPath(id, documentId, versionId)}/processing/retry`, jsonBody({}))
export const createBaseline = (id: string, documentVersionIds: string[], effectiveDate: string, reason: string) => api(`${base(id)}/baselines`, jsonBody({ documentVersionIds, baselineEffectiveDate: effectiveDate, changeReason: reason }))
export async function getRequests(id: string, signal?: AbortSignal) {
  const values: RequestDto[] = []
  for (let page = 0; ; page++) {
    const response = await api<{ items: RequestDto[]; hasNext: boolean }>(`${base(id)}/change-requests?page=${page}&size=100`, { signal })
    values.push(...response.items)
    if (!response.hasNext) return values.map(requestModel)
  }
}
export function requestModel(value: RequestDto): ChangeRequest {
  return { id: value.changeRequestId, number: value.crNumber, projectId: value.projectId, title: value.title, status: value.progressStatus,
    received: date(value.createdAt), requester: '상세에서 확인', channel: '미지정', originalText: '', stage: 'review', items: [], reviewVersionId: value.reviewVersionId || undefined }
}
export async function getRequest(id: string, requestId: string, signal?: AbortSignal) {
  const value = await api<RequestDetailDto>(`${base(id)}/change-requests/${requestId}`, { signal })
  const review = value.reviewVersionId ? await api<ReviewDto>(`${base(id)}/change-requests/${requestId}/review-versions/${value.reviewVersionId}`, { signal }) : null
  const items: RequestItem[] = review?.items.map((item) => ({ id: item.requestItemId, content: item.content, kind: item.itemType })) || []
  return { value, review, model: { ...requestModel(value), requester: value.sources[0]?.requester || '미지정', channel: value.sources[0]?.channel || '미지정', originalText: value.sources.map((source) => source.originalText).join('\n\n'), items } }
}
export const createRequest = (id: string, data: FormData) => api<{ changeRequestId: string }>(`${base(id)}/change-requests`, jsonBody({ title: String(data.get('title')).trim(), priority: data.get('priority'), originalText: String(data.get('originalText')).trim(), requester: data.get('requester') || null, channel: data.get('channel'), receivedAt: new Date(String(data.get('receivedAt'))).toISOString(), fileObjectIds: [] }))
export const createReview = (id: string, requestId: string) => api<{ reviewVersionId: string }>(`${base(id)}/change-requests/${requestId}/review-versions`, jsonBody({ sourceReviewVersionId: null }))
export const decomposeReview = (id: string, requestId: string, reviewId: string) => api<ReviewDto>(`${base(id)}/change-requests/${requestId}/review-versions/${reviewId}/decompose`, jsonBody({}))
export const saveItems = (id: string, requestId: string, reviewId: string, payload: unknown) => api<ReviewDto>(`${base(id)}/change-requests/${requestId}/review-versions/${reviewId}/items`, { method: 'PUT', body: JSON.stringify(payload) })
export const saveJudgment = (id: string, itemId: string, scopeStatus: string, judgmentReason: string | null, evidenceIds: string[] = []) => api(`${base(id)}/request-items/${itemId}/judgments`, jsonBody({ scopeStatus, judgmentReason, evidenceIds }))

/* C-01·C-04 범위 분석(Agent 2) */
export type ScopeLabel = 'IN_SCOPE' | 'OUT_OF_SCOPE' | 'UNCLEAR' | 'APPROVED_CHANGE'
export type EvidenceSourceDto = { documentChunkId: string; documentId: string; documentTitle: string; documentType: string; documentVersionId: string; documentVersionNo: number; pageNumber: number | null; paragraphRef: string | null; startOffset: number | null; endOffset: number | null }
export type ScopeItemDto = { requestItemId: string; label: ScopeLabel | null; rationale: string | null; evidenceLevel: string | null; missingInfo: string[] | null; uncertainties: string[] | null; approvedChangeRef: string | null; evidences: { itemEvidenceId: string; quote: string; locationVerified: boolean | null; excluded: boolean; source: EvidenceSourceDto | null }[] }
export type ScopeAnalysisDto = { changeRequestId: string; reviewVersionId: string | null; latestStatus: string | null; analysis: { aiAnalysisId: string; analysisStatus: string; resultStatus: string | null; requestedAt: string; completedAt: string | null } | null; items: ScopeItemDto[] }
export type JudgmentHistoryDto = { requestItemId: string; judgments: { pmJudgmentId: string; version: number; scopeStatus: 'IN_SCOPE' | 'OUT_OF_SCOPE' | 'UNCLEAR'; judgmentReason: string | null; judgedAt: string }[] }
export const requestScopeAnalysis = (id: string, requestId: string) => api<{ aiAnalysisId: string; reviewVersionId: string; status: string }>(`${base(id)}/change-requests/${requestId}/scope-analysis`, jsonBody({}))
export const getScopeAnalysis = (id: string, requestId: string, signal?: AbortSignal) => api<ScopeAnalysisDto>(`${base(id)}/change-requests/${requestId}/scope-analysis`, { signal })
export const getJudgments = (id: string, itemId: string, signal?: AbortSignal) => api<JudgmentHistoryDto>(`${base(id)}/request-items/${itemId}/judgments`, { signal })

/* D 견적 라인 (EST-READ) */
export type EstimateLineDto = { estimateLineId: string; requestItemId: string; jobRoleCode: string; task: string; estimatedMd: number; internalAmount: number; sellingAmount: number; assumptions: string | null; estimateStatus: string; itemIds: string[] | null }
export type EstimateSummaryDto = { totalMd: number | null; mdByRole: Record<string, number> | null; totalCost: number | null; totalPrice: number | null; margin: number | null; currency: string | null; lines: EstimateLineDto[] }
export const getEstimate = (reviewVersionId: string, signal?: AbortSignal) => api<EstimateSummaryDto>(`/api/v1/estimates/reviews/${reviewVersionId}`, { signal })

/* D 영향 산정(Agent 3) 단독 실행 — 현재 검토 버전의 DB 항목·범위 분석·PM 판단·현재 단가표로 산정한다 */
export type ImpactStatusDto = { changeRequestId: string; reviewVersionId: string | null; aiAnalysisId: string | null; analysisStatus: string | null; resultStatus: string | null; errorCode: string | null; retryable: boolean; requestedAt: string | null; completedAt: string | null; estimateApplicationStatus?: 'APPLIED' | 'PRESERVED_PM_EDIT' | 'PRESERVED_CONFIRMED' | null }
export const requestImpactAnalysis = (id: string, requestId: string) => api<{ aiAnalysisId: string; reviewVersionId: string; status: string }>(`${base(id)}/change-requests/${requestId}/impact-analysis`, jsonBody({}))
export const getImpactAnalysis = (id: string, requestId: string, signal?: AbortSignal) => api<ImpactStatusDto>(`${base(id)}/change-requests/${requestId}/impact-analysis`, { signal })
