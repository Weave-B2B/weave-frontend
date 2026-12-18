/* 문서·기준선 최종 디자인 화면(features/documents) 전용 조회 API.
 * 업로드·문서 등록·기준선 변경은 api/documents.ts를 그대로 쓰고, 여기에는 그 파일에 없는 조회만 둔다. */
import { api, allPages, jsonBody } from '../../../shared/api/client'
import type { ApprovalStatus, BaselineDetail, BaselineInput, DocumentType, JudgmentRole, ProcessingStatus } from './documents'

export type DocumentVersion = {
  documentVersionId: string; documentVersionNo: number; fileObjectId: string; originalFilename: string
  documentApprovalStatus: ApprovalStatus; documentEffectiveDate: string | null; processingStatus: ProcessingStatus
  extractionVersion: string | null; includedBaselineVersionNos: number[]; createdAt: string
  /** BE #126 */
  versionNote?: string | null; createdByName?: string | null
}
/** BE #126 세부 유형 코드 */
export type DocumentSubtype = 'CONTRACT' | 'AMENDMENT' | 'SUPPLEMENTARY_AGREEMENT' | 'STATEMENT_OF_WORK' | 'REQUIREMENTS_DEFINITION' | 'FUNCTIONAL_SPEC'
  | 'SCREEN_DESIGN' | 'QUOTATION' | 'COST_BREAKDOWN' | 'CONTRACT_AMOUNT' | 'CHANGE_REQUEST' | 'CHANGE_APPROVAL' | 'APPROVAL_CONFIRMATION' | 'ACCEPTANCE_CONFIRMATION' | 'INSPECTION_DEFECT_RECORD'
  | 'MEETING_MINUTES' | 'WORK_REPORT' | 'REQUIREMENTS_REVIEW_REPORT' | 'REFERENCE' | 'CUSTOMER_MATERIAL' | 'UNCLASSIFIED' | 'IMPACT_WORKBOOK'
/** A-11 문서 목록 항목의 BE #126 추가 필드 */
export type DocumentSummaryExtra = { documentSubtype?: DocumentSubtype; subtypeGroup?: string; subtypeLabel?: string; versionCount?: number; createdByName?: string | null
  /** 보관함 배지 (사용자별): 최근 7일 안에 올라와 내가 아직 보지 않은 최신 버전 */
  badge?: 'NEW' | 'NEW_VERSION' | null }

/** A-12 문서 등록 — 세부 유형·메모 포함 (BE #126). 기준선에는 넣지 않는다 (정책 3) */
export const createDocumentWithSubtype = (projectId: string, values: {
  documentTitle: string; documentType: DocumentType; documentSubtype: DocumentSubtype | null; fileObjectId: string
  documentApprovalStatus: ApprovalStatus; documentEffectiveDate: string | null; versionNote: string | null
}) => api<{ documentId: string; documentVersionId: string; documentVersionNo: number; processingStatus: ProcessingStatus }>(
  `/api/v1/projects/${encodeURIComponent(projectId)}/documents`, jsonBody(values))
export type BaselineSummary = {
  baselineId: string; baselineVersionNo: number; baselineStatus: string; baselineEffectiveDate: string
  changeReason: string | null; documentCount: number; createdAt: string
  /** 삭제할 수 없는 이유 (null이면 삭제 가능) · 휴지통에 넣은 시각 */
  deleteBlockedReason?: string | null; deletedAt?: string | null
}

const base = (projectId: string) => `/api/v1/projects/${encodeURIComponent(projectId)}`
const id = encodeURIComponent

/** A-14 문서 버전 이력 (최신순 여부는 서버 기준. 화면에서 번호로 다시 정렬한다) */
export const listDocumentVersions = (projectId: string, documentId: string) =>
  allPages<DocumentVersion>(`${base(projectId)}/documents/${id(documentId)}/versions`)

/** 기준선 이력 */
export const listBaselines = (projectId: string) => allPages<BaselineSummary>(`${base(projectId)}/baselines`)

/** 기준선 휴지통 — 현재·최근·판단에 쓰인 기준선은 서버가 거절한다 */
export const deleteBaseline = (projectId: string, baselineId: string) => api<void>(`${base(projectId)}/baselines/${encodeURIComponent(baselineId)}`, { method: 'DELETE' })
export const listBaselineTrash = (projectId: string) => api<BaselineSummary[]>(`${base(projectId)}/baselines/trash`)
export const restoreBaseline = (projectId: string, baselineId: string) => api<void>(`${base(projectId)}/baselines/${encodeURIComponent(baselineId)}/restore`, { method: 'POST' })
export const purgeBaseline = (projectId: string, baselineId: string) => api<void>(`${base(projectId)}/baselines/${encodeURIComponent(baselineId)}/permanent`, { method: 'DELETE' })

export const getBaseline = (projectId: string, baselineId: string) =>
  api<BaselineDetail>(`${base(projectId)}/baselines/${id(baselineId)}`)

/** A-13 기존 문서에 새 버전 등록 (기준선에는 넣지 않는다) */
export const addDocumentVersion = (projectId: string, documentId: string, values: { fileObjectId: string; documentApprovalStatus: ApprovalStatus; documentEffectiveDate: string | null; versionNote?: string | null }) =>
  api<{ documentId: string; documentVersionId: string; documentVersionNo: number; processingStatus: ProcessingStatus }>(
    `${base(projectId)}/documents/${id(documentId)}/versions`, jsonBody(values))

/** A-10 미리보기용 다운로드 URL (브라우저에서 바로 열기) */
export const getPreviewUrl = (projectId: string, fileObjectId: string) =>
  api<{ downloadUrl: string; originalFilename: string; mimeType: string; expiresAt: string }>(
    `${base(projectId)}/files/${id(fileObjectId)}/download-url?disposition=inline`)

/* 기준선 변경 — 문서·기준선 최종 화면 전용 (BE #125).
 * confirmBaselineDocuments=true: 판단 근거(BASELINE)로 넣는 버전을 확정본(APPROVED)으로 처리하고,
 * 판단 근거 변경은 PM·관리자, 참고용 추가는 프로젝트 멤버도 가능. 기존 "문서 기준" 탭은 api/documents.ts를 그대로 쓴다. */
type BaselineCreated = { baselineId: string; baselineVersionNo: number }
/** expectedCurrentBaselineId: 화면이 본 현재 기준선. 그 사이 바뀌었으면 서버가 거절(PROJECT_BASELINE_OUTDATED)해 앞선 변경을 덮지 않는다 */
export const createConfirmedBaseline = (projectId: string, documents: BaselineInput[], baselineEffectiveDate: string | null, changeReason?: string, expectedCurrentBaselineId?: string | null) =>
  api<BaselineCreated>(`${base(projectId)}/baselines`, jsonBody({ documents, baselineEffectiveDate, confirmBaselineDocuments: true, changeReason: changeReason ?? null, expectedCurrentBaselineId: expectedCurrentBaselineId ?? null }))
/** 기준선 AI 추천 — 지금 기준선에서 출발해 사용중·추가·교체·제외를 표시한 추천 세트 */
export type RecommendMark = 'KEEP' | 'ADD' | 'REPLACE' | 'EXCLUDE' | 'CANDIDATE'
export type RecommendRow = {
  mark: RecommendMark; documentId: string; documentVersionId: string; versionNo: number; fromVersionNo: number | null
  title: string; documentCode: string | null; documentType: DocumentType; documentSubtype: string | null; subtypeLabel: string | null; subtypeGroup: string | null
  role: JudgmentRole; processingStatus: string; reason: string | null; needsCheck: boolean; checkReason: string | null
  /** 넣지 않은 후보의 묶음 */ candidateGroup?: CandidateGroup | null; /** AI가 표지에서 읽은 프로젝트 이름 */ coverProject?: string | null
  /** AI가 표지에서 읽은 것 */ sameProject?: 'yes' | 'no' | 'unclear' | null; agreed?: 'agreed' | 'not_agreed' | 'unclear' | 'not_applicable' | null; coverEffectiveDate?: string | null; /** AI가 표지 글자를 읽었는지 */ coverRead?: boolean | null
}
export type CandidateGroup = 'CHECK' | 'NOT_AGREED' | 'REFERENCE' | 'OTHER_PROJECT' | 'WAITING'
export type BaselineRecommendation = {
  baseBaselineId: string | null; baseBaselineNo: number | null; included: RecommendRow[]; excluded: RecommendRow[]; candidates: RecommendRow[]
  missing: string[]; summary: string | null; suggestedEffectiveDate: string | null; effectiveDateReason: string | null; unchanged: boolean; aiAvailable: boolean; masking?: import('../../protection/Protection').Report
}
/** documentIds가 있으면 그 문서만 AI가 읽는다 */
export const recommendBaseline = (projectId: string, documentIds?: string[]) =>
  api<BaselineRecommendation>(`${base(projectId)}/baselines/recommendation`, { ...jsonBody(documentIds?.length ? { documentIds } : {}), timeoutMs: 120_000 })
export const getReanalysisTargets = (projectId: string, baselineId: string) =>
  api<{ baselineId: string; baselineVersionNo: number; reanalysisTargetCount: number }>(`${base(projectId)}/baselines/${id(baselineId)}/reanalysis-targets`)
export const addConfirmedBaselineDocuments = (projectId: string, baselineId: string, documents: BaselineInput[]) =>
  api<BaselineCreated>(`${base(projectId)}/baselines/${id(baselineId)}/documents`, jsonBody({ documents, confirmBaselineDocuments: true }))
export const changeConfirmedBaselineRole = (projectId: string, baselineId: string, documentVersionId: string, judgmentRole: JudgmentRole) =>
  api<BaselineCreated>(`${base(projectId)}/baselines/${id(baselineId)}/documents/${id(documentVersionId)}`,
    { method: 'PATCH', body: JSON.stringify({ judgmentRole, confirmBaselineDocuments: true }) })

/* ───────── 문서 검토 (BE #127 · AI #93, 정책 5·6) ───────── */
/** 문제 종류. UNCHECKED는 시스템이 표시한 미확인 */
export type FindingType = 'CHANGE' | 'SCOPE_MISMATCH' | 'MISSING' | 'VALUE_MISMATCH' | 'EFFECT_APPROVAL' | 'PRIOR_JUDGMENT_IMPACT' | 'UNCHECKED'
export type FindingHandling = 'UNREVIEWED' | 'CONFIRMED' | 'NO_ISSUE' | 'FOLLOW_UP'
export type ReviewTarget = {
  documentVersionId: string; documentId: string; documentTitle: string; documentType: DocumentType; documentSubtype: string | null
  documentVersionNo: number; extractionStatus: string; pageCount: number | null
}
export type ReviewFinding = {
  findingId: string; findingNo: number; type: FindingType; source: 'agent' | 'system'; change: 'added' | 'removed' | 'modified' | 'reverted' | null
  title: string; explanation: string | null; confidence: 'high' | 'medium' | 'low' | null
  /** "문서버전ID@v번호#청크ID" */
  itemKeys: string[]; handlingStatus: FindingHandling; handlingNote: string | null; handledBy: string | null; handledAt: string | null
}
export type DocumentReview = {
  documentReviewId: string; status: 'QUEUED' | 'COMPLETED' | 'FAILED'; reused: boolean; needsReReview: boolean; asOf: string; pageCount: number
  targets: ReviewTarget[]; errorCode: string | null; retryable: boolean; requestedAt: string; completedAt: string | null
  coverage: { items?: number; checked?: number; failed_documents?: number } | null
  unchecked: { document_id?: string; document_version_id?: string | null; key?: string; code?: string | null; reason?: string }[] | null
  findings: ReviewFinding[]
}
export type DocumentJudgmentRef = {
  changeRequestId: string; crNumber: string; changeRequestTitle: string; requestItemId: string; itemContent: string
  label: string | null; documentVersionId: string; documentChunkId: string; heading: string | null; pageNumber: number | null; quote: string | null
}
const reviews = (projectId: string) => `/api/v1/projects/${encodeURIComponent(projectId)}/document-reviews`
export const requestDocumentReview = (projectId: string, documentVersionIds: string[], asOf: string | null, force = false) =>
  api<DocumentReview>(reviews(projectId), jsonBody({ documentVersionIds, asOf, force }))
export const getDocumentReview = (projectId: string, reviewId: string, signal?: AbortSignal) =>
  api<DocumentReview>(`${reviews(projectId)}/${encodeURIComponent(reviewId)}`, { signal })
export const handleReviewFinding = (projectId: string, reviewId: string, findingId: string, handlingStatus: FindingHandling, note: string | null) =>
  api<ReviewFinding>(`${reviews(projectId)}/${encodeURIComponent(reviewId)}/findings/${encodeURIComponent(findingId)}`, { method: 'PATCH', body: JSON.stringify({ handlingStatus, note }) })
export const listVersionAiJudgments = (projectId: string, documentVersionId: string) =>
  api<{ judgments: DocumentJudgmentRef[] }>(`/api/v1/projects/${encodeURIComponent(projectId)}/document-versions/${encodeURIComponent(documentVersionId)}/ai-judgments`)
/** 항목 키에서 원문을 찾을 때 쓴다 (청크 ID → 쪽·원문) */
export const listVersionChunks = (projectId: string, documentId: string, documentVersionId: string) =>
  allPages<{ documentChunkId: string; heading?: string; masking?: Partial<import('../../protection/Protection').Example> & { status?: string }; chunkText: string; pageNumber: number | null }>(
    `/api/v1/projects/${encodeURIComponent(projectId)}/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(documentVersionId)}/chunks`)
/** "문서버전ID@v번호#청크ID" → 부분 */
export const parseItemKey = (key: string) => { const m = /^([^@]+)@v(\d+)#(.+)$/.exec(key); return m ? { versionId: m[1], versionNo: Number(m[2]), chunkId: m[3] } : null }
export type DocumentReviewSummary = { documentReviewId: string; status: DocumentReview['status']; needsReReview: boolean; targetCount: number; findingCount: number; requestedAt: string; completedAt: string | null; targets?: ReviewTarget[] }
/** 프로젝트의 최근 문서 검토 20건 (최근 순) */
export const listDocumentReviews = (projectId: string) => api<DocumentReviewSummary[]>(reviews(projectId))

/* ───────── 색인 상태·재시도 (A-21, #59) ───────── */
export type ProcessingStatusView = {
  documentVersionId: string; processingStatus: ProcessingStatus; failedStage: string | null; errorCode: string | null
  errorMessage: string | null; retryable: boolean | null; requestedAt: string | null; completedAt: string | null
}
const versionBase = (projectId: string, documentId: string, versionId: string) =>
  `${base(projectId)}/documents/${id(documentId)}/versions/${id(versionId)}`
export const getProcessingStatus = (projectId: string, documentId: string, versionId: string) =>
  api<ProcessingStatusView>(`${versionBase(projectId, documentId, versionId)}/processing`)
/** 추출 실패이면서 재시도 가능한 버전만 (프로젝트 PM). 그 밖은 PROJECT_PROCESSING_NOT_RETRYABLE */
/** 색인 중단 — 추출 대기 중일 때만. 중단하면 다시 색인할 수 있는 실패(STOPPED)가 된다 */
export const stopProcessing = (projectId: string, documentId: string, versionId: string) =>
  api<unknown>(`${versionBase(projectId, documentId, versionId)}/processing/stop`, jsonBody({}))

export const retryProcessing = (projectId: string, documentId: string, versionId: string) =>
  api<{ documentVersionId: string; processingStatus: ProcessingStatus; requestId: string }>(`${versionBase(projectId, documentId, versionId)}/processing/retry`, jsonBody({}))

/* ───────── 문서 자동 등록 (docs/document-auto-register.md) ───────── */
const docs = (projectId: string) => `/api/v1/projects/${encodeURIComponent(projectId)}/documents`
export type RegistrationJudgment = {
  masking?: import('../../protection/Protection').Report
  fileObjectId: string; status: 'JUDGED' | 'FAILED'
  documentSubtype: DocumentSubtype; documentType: DocumentType; subtypeGroup: string; subtypeLabel: string; subtypeConfident: boolean
  documentTitle: string; docNumber: string | null; versionLabel: string | null; documentEffectiveDate: string | null
  draftOrUnapproved: boolean; draftEvidence: string | null
  link: 'NEW' | 'NEW_VERSION' | 'SAME_AS_EXISTING'; linkDocumentId: string | null; linkDocumentTitle: string | null; linkConfident: boolean
  needsReview: boolean; scanned: boolean; reason: string | null; message: string | null
}
/** 올린 파일의 종류·새 문서/새 버전·문서명을 AI가 판단한다. 저장하지 않는다 */
export const judgeRegistration = (projectId: string, fileObjectId: string) =>
  api<RegistrationJudgment>(`${docs(projectId)}/registration-judgments`, jsonBody({ fileObjectId }))
export type VersionMoveResult = { documentId: string; documentVersionId: string; documentVersionNo: number; sourceDocumentId: string; sourceDeleted: boolean }
/** 되돌리기: 잘못 붙은 버전을 새 문서로 분리 */
export const splitDocumentVersion = (projectId: string, documentId: string, versionId: string, values: { documentTitle?: string | null; documentSubtype?: DocumentSubtype | null }) =>
  api<VersionMoveResult>(`${docs(projectId)}/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}/split`, jsonBody(values))
/** 되돌리기: 버전을 다른 문서의 새 버전으로 옮기기 */
export const moveDocumentVersion = (projectId: string, documentId: string, versionId: string, targetDocumentId: string) =>
  api<VersionMoveResult>(`${docs(projectId)}/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}/move`, jsonBody({ targetDocumentId }))
/** 문서명·세부 유형 수정 */
export const editDocument = (projectId: string, documentId: string, values: { documentTitle?: string | null; documentSubtype?: DocumentSubtype | null }) =>
  api<unknown>(`${docs(projectId)}/${encodeURIComponent(documentId)}`, { ...jsonBody(values), method: 'PATCH' })
/** 문서 버전을 봤다고 남긴다 — NEW·새 버전 배지를 내 화면에서 지운다 */
export const markVersionSeen = (projectId: string, documentId: string, versionId: string) =>
  api<void>(`${docs(projectId)}/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}/seen`, { method: 'POST' })
