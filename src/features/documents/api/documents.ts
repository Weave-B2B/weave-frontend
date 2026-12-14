/* 문서 · 기준선 (A파트) — 설계 앱(App) 프로젝트 상세 "문서 기준" 탭용.
 * 업로드 순서: 업로드 URL 발급 → 저장소(S3)에 직접 PUT → 업로드 완료 → 문서 등록.
 * 기준선은 바뀔 때마다 새 번호(#N+1)로 기록된다. AI 분석 화면(Live*)은 api/workflow.ts를 따로 쓴다. */
import { api, allPages, jsonBody } from '../../../shared/api/client'

export type DocumentType = 'CHANGE_ORDER' | 'CONTRACT' | 'SOW' | 'FUNCTIONAL_SPEC' | 'QUOTATION' | 'APPROVAL_EVIDENCE' | 'IMPACT_WORKBOOK' | 'OTHER'
export type DocumentCategory = 'CONTRACT_SCOPE' | 'PLANNING_SPEC' | 'ESTIMATE_COST' | 'AGREEMENT_APPROVAL' | 'OTHER'
export type ApprovalStatus = 'DRAFT' | 'APPROVED'
export type JudgmentRole = 'BASELINE' | 'REFERENCE'
export type RoleDisplay = 'APPLIED' | 'UNDER_REVIEW' | 'REFERENCE'
export type ProcessingStatus = 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED' | string

export type BaselineDocument = {
  documentId: string; documentTitle: string; documentCode: string; documentType: DocumentType
  documentVersionId: string; documentVersionNo: number; latestDocumentVersionNo: number | null
  documentApprovalStatus: ApprovalStatus; judgmentRole: JudgmentRole; roleDisplay: RoleDisplay
  documentEffectiveDate: string | null; registeredAt: string; processingStatus: ProcessingStatus
}
export type BaselineDetail = {
  baselineId: string; baselineVersionNo: number; baselineStatus: string; baselineEffectiveDate: string
  changeReason: string | null; createdAt: string; documents: BaselineDocument[]
  totalDocumentCount?: number; searchableDocumentCount?: number; failedDocumentCount?: number
}
export type CurrentBaseline = { currentBaseline: BaselineDetail | null; excludedDocuments: unknown[] }
export type SameFileDocument = {
  documentId: string; documentCode: string; documentTitle: string; documentType: DocumentType
  documentVersionNo: number; documentApprovalStatus: ApprovalStatus; processingStatus: ProcessingStatus
  includedInCurrentBaseline: boolean
}
export type DocumentSummary = {
  documentId: string; documentTitle: string; documentCode: string; documentType: DocumentType; category: DocumentCategory
  latestVersion: { documentVersionId: string; documentVersionNo: number; documentApprovalStatus: ApprovalStatus; documentEffectiveDate: string | null; processingStatus: ProcessingStatus; originalFilename?: string | null } | null
  includedInCurrentBaseline: boolean; createdAt: string; sameFileDocuments?: SameFileDocument[]
}
export type BaselineInput = { documentVersionId: string; judgmentRole: JudgmentRole; /** 이 문서를 넣은 이유 (AI 추천 근거 또는 직접 입력) */ selectionReason?: string | null }
type BaselineCreated = { baselineId: string; baselineVersionNo: number }

const base = (projectId: string) => `/api/v1/projects/${encodeURIComponent(projectId)}`
const id = encodeURIComponent

/** 계약·요청 첨부는 PDF. 일정·공수 전용 XLSX는 별도 용도로만 업로드한다. */
export const MAX_FILE_BYTES = 52_428_800
export const isAcceptedFile = (file: File) => !!file && file.size > 0 && file.size <= MAX_FILE_BYTES
  && ((file.type === 'application/pdf' && !/\.xlsx$/i.test(file.name)) || file.name.toLowerCase().endsWith('.pdf'))
export const IMPACT_WORKBOOK_LABEL = '일정·공수 자료'
export const MAX_WORKBOOK_BYTES = 10_485_760
export const isAcceptedWorkbookFile = (file: File) => !!file && file.size > 0 && file.size <= MAX_WORKBOOK_BYTES && /\.xlsx$/i.test(file.name)

export async function sha256Hex(file: File) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, '0')).join('')
}

/** 파일을 저장소에 올리고 fileObjectId를 돌려준다. 문서 등록은 따로 한다 */
export async function uploadFile(projectId: string, file: File, filePurpose: 'CONTRACT_DOCUMENT' | 'REQUEST_ATTACHMENT' | 'IMPACT_WORKBOOK' = 'CONTRACT_DOCUMENT'): Promise<string> {
  const impact = filePurpose === 'IMPACT_WORKBOOK'
  if (impact ? !isAcceptedWorkbookFile(file) : !isAcceptedFile(file)) throw new Error(impact ? '일정·공수 자료는 10MB 이하 XLSX 파일을 선택해 주세요.' : '50MB 이하 PDF 파일을 선택해 주세요.')
  const mimeType = impact ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf'
  const signed = await api<{ fileObjectId: string; uploadUrl: string; method: string; requiredHeaders: Record<string, string> }>(
    `${base(projectId)}/files/upload-url`,
    jsonBody({ originalFilename: file.name, mimeType, sizeBytes: file.size, sha256: await sha256Hex(file), filePurpose }))
  // Presigned URL에는 서명 헤더만 보낸다. API 인증 헤더·쿠키는 저장소로 보내지 않는다
  let response: Response
  try {
    response = await fetch(signed.uploadUrl, { method: signed.method, headers: signed.requiredHeaders, body: file, credentials: 'omit', signal: AbortSignal.timeout(120_000) })
  } catch {
    throw new Error('파일 저장소에 연결하지 못했어요. (저장소 CORS 또는 네트워크를 확인해 주세요)')
  }
  if (!response.ok) throw new Error(`파일 저장소 업로드에 실패했어요. (${response.status})`)
  await api(`${base(projectId)}/files/${id(signed.fileObjectId)}/complete`, jsonBody({}))
  return signed.fileObjectId
}

/** 문서 등록 (첫 버전). 기준선 반영은 여러 파일을 모아 한 번에 한다 */
export const createDocument = (projectId: string, values: {
  documentTitle: string; documentType: DocumentType; fileObjectId: string; documentApprovalStatus: ApprovalStatus; documentEffectiveDate: string | null
}) => api<{ documentId: string; documentVersionId: string; documentVersionNo: number; processingStatus: ProcessingStatus }>(`${base(projectId)}/documents`, jsonBody(values))

/** 문서 삭제 (소프트 삭제). 현재 기준선에 포함된 문서는 거절된다 */
export const deleteDocument = (projectId: string, documentId: string) =>
  api<void>(`${base(projectId)}/documents/${id(documentId)}`, { method: 'DELETE' })

/** 휴지통 문서. usedInBaselineHistory면 과거 기준선 기록 때문에 완전 삭제할 수 없다 */
export type TrashDocument = { documentId: string; documentTitle: string; documentCode: string; documentType: DocumentType; versionCount: number; deletedAt: string; usedInBaselineHistory: boolean }
export const listTrash = (projectId: string) => api<TrashDocument[]>(`${base(projectId)}/documents/trash`)
export const restoreDocument = (projectId: string, documentId: string) =>
  api<void>(`${base(projectId)}/documents/${id(documentId)}/restore`, { method: 'POST' })
/** 완전 삭제 — 휴지통 문서만. 되돌릴 수 없다 */
export const purgeDocument = (projectId: string, documentId: string) =>
  api<void>(`${base(projectId)}/documents/${id(documentId)}/permanent`, { method: 'DELETE' })

/** 같은 내용의 파일이 이 프로젝트에 이미 있는지 — 파일을 고른 순간 확인. 중복이면 안내 문구, 아니면 null */
export const checkDuplicateFile = async (projectId: string, file: File, options?: { documentType?: DocumentType }) => {
  const qs = new URLSearchParams({ sha256: await sha256Hex(file) })
  if (options?.documentType) qs.set('documentType', options.documentType)
  const r = await api<{ duplicate: boolean; message: string | null }>(`${base(projectId)}/documents/duplicate-check?${qs.toString()}`)
  return r.duplicate ? r.message || '같은 파일이 이미 올라가 있어요.' : null
}

export const listDocuments = (projectId: string) => allPages<DocumentSummary>(`${base(projectId)}/documents`)

export const getCurrentBaseline = (projectId: string) => api<CurrentBaseline>(`${base(projectId)}/baselines/current`)

/** 새 기준선 — documents가 새 기준선의 문서 "전체"다 */
export const createBaseline = (projectId: string, documents: BaselineInput[], baselineEffectiveDate: string | null) =>
  api<BaselineCreated>(`${base(projectId)}/baselines`, jsonBody({ documents, baselineEffectiveDate }))

/** 현재 기준 문서 + 추가 문서로 새 기준선 (현재 버전에 적용) */
export const addBaselineDocuments = (projectId: string, baselineId: string, documents: BaselineInput[], baselineEffectiveDate: string | null) =>
  api<BaselineCreated>(`${base(projectId)}/baselines/${id(baselineId)}/documents`, jsonBody({ documents, baselineEffectiveDate }))

export const changeBaselineDocumentRole = (projectId: string, baselineId: string, documentVersionId: string, judgmentRole: JudgmentRole) =>
  api<BaselineCreated>(`${base(projectId)}/baselines/${id(baselineId)}/documents/${id(documentVersionId)}`, { method: 'PATCH', body: JSON.stringify({ judgmentRole }) })

export const removeBaselineDocument = (projectId: string, baselineId: string, documentVersionId: string) =>
  api<BaselineCreated>(`${base(projectId)}/baselines/${id(baselineId)}/documents/${id(documentVersionId)}`, { method: 'DELETE' })

export const endBaseline = (projectId: string, baselineId: string) =>
  api<unknown>(`${base(projectId)}/baselines/${id(baselineId)}/end`, { method: 'POST' })

/** 문서 버전 승인 상태 — 화면 "기준 적용"(APPROVED) ↔ "검토 중"(DRAFT) */
export const setApprovalStatus = (projectId: string, documentId: string, documentVersionId: string, documentApprovalStatus: ApprovalStatus) =>
  api<unknown>(`${base(projectId)}/documents/${id(documentId)}/versions/${id(documentVersionId)}`, { method: 'PATCH', body: JSON.stringify({ documentApprovalStatus }) })
