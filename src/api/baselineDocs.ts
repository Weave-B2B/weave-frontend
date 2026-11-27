/* 문서·기준선 최종 디자인 화면(design/baseline) 전용 조회 API.
 * 업로드·문서 등록·기준선 변경은 api/documents.ts를 그대로 쓰고, 여기에는 그 파일에 없는 조회만 둔다. */
import { api, allPages, jsonBody } from './client'
import type { ApprovalStatus, BaselineDetail, BaselineInput, JudgmentRole, ProcessingStatus } from './documents'

export type DocumentVersion = {
  documentVersionId: string; documentVersionNo: number; fileObjectId: string; originalFilename: string
  documentApprovalStatus: ApprovalStatus; documentEffectiveDate: string | null; processingStatus: ProcessingStatus
  extractionVersion: string | null; includedBaselineVersionNos: number[]; createdAt: string
}
export type BaselineSummary = {
  baselineId: string; baselineVersionNo: number; baselineStatus: string; baselineEffectiveDate: string
  changeReason: string | null; documentCount: number; createdAt: string
}

const base = (projectId: string) => `/api/v1/projects/${encodeURIComponent(projectId)}`
const id = encodeURIComponent

/** A-14 문서 버전 이력 (최신순 여부는 서버 기준. 화면에서 번호로 다시 정렬한다) */
export const listDocumentVersions = (projectId: string, documentId: string) =>
  allPages<DocumentVersion>(`${base(projectId)}/documents/${id(documentId)}/versions`)

/** 기준선 이력 */
export const listBaselines = (projectId: string) => allPages<BaselineSummary>(`${base(projectId)}/baselines`)

export const getBaseline = (projectId: string, baselineId: string) =>
  api<BaselineDetail>(`${base(projectId)}/baselines/${id(baselineId)}`)

/** A-13 기존 문서에 새 버전 등록 (기준선에는 넣지 않는다) */
export const addDocumentVersion = (projectId: string, documentId: string, values: { fileObjectId: string; documentApprovalStatus: ApprovalStatus; documentEffectiveDate: string | null }) =>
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
export const createConfirmedBaseline = (projectId: string, documents: BaselineInput[], baselineEffectiveDate: string | null) =>
  api<BaselineCreated>(`${base(projectId)}/baselines`, jsonBody({ documents, baselineEffectiveDate, confirmBaselineDocuments: true }))
export const addConfirmedBaselineDocuments = (projectId: string, baselineId: string, documents: BaselineInput[]) =>
  api<BaselineCreated>(`${base(projectId)}/baselines/${id(baselineId)}/documents`, jsonBody({ documents, confirmBaselineDocuments: true }))
export const changeConfirmedBaselineRole = (projectId: string, baselineId: string, documentVersionId: string, judgmentRole: JudgmentRole) =>
  api<BaselineCreated>(`${base(projectId)}/baselines/${id(baselineId)}/documents/${id(documentVersionId)}`,
    { method: 'PATCH', body: JSON.stringify({ judgmentRole, confirmBaselineDocuments: true }) })
