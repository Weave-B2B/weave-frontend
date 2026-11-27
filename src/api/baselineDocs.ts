/* 문서·기준선 최종 디자인 화면(design/baseline) 전용 조회 API.
 * 업로드·문서 등록·기준선 변경은 api/documents.ts를 그대로 쓰고, 여기에는 그 파일에 없는 조회만 둔다. */
import { api, allPages, jsonBody } from './client'
import type { ApprovalStatus, BaselineDetail, ProcessingStatus } from './documents'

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
