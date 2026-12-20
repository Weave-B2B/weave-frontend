/* 근거·채팅 인용에서 계약 문서 원본을 연다. 기존 문서 API(버전 목록 → 미리보기 주소)만 쓰고, 열 수 없으면 이유를 돌려준다 */
import { errorMessage } from '../../shared/api/client'
import { getPreviewUrl, listDocumentVersions } from '../documents/api/baselineDocs'

export type DocumentRef = { documentId: string | null; documentVersionId: string | null; pageNumber?: number | null }

export const canOpenDocument = (ref: DocumentRef) => !!ref.documentId

/** 팝업 차단을 피하려고 창을 먼저 열고, 주소를 받으면 옮긴다 */
export async function openDocument(projectId: string, ref: DocumentRef): Promise<string | null> {
  if (!ref.documentId) return '문서 정보가 없어 원본을 열 수 없어요.'
  const target = window.open('', '_blank')
  try {
    const versions = await listDocumentVersions(projectId, ref.documentId)
    const version = versions.find((v) => v.documentVersionId === ref.documentVersionId) ?? (ref.documentVersionId ? undefined : versions[0])
    if (!version) { target?.close(); return '인용한 문서 버전을 찾지 못했어요.' }
    const { downloadUrl } = await getPreviewUrl(projectId, version.fileObjectId)
    const url = ref.pageNumber ? `${downloadUrl}#page=${ref.pageNumber}` : downloadUrl
    if (target) { target.opener = null; target.location.href = url } else window.open(url, '_blank', 'noopener')
    return null
  } catch (error) {
    target?.close()
    return `원본을 열지 못했어요. ${errorMessage(error)}`
  }
}
