import { useState } from 'react'
import { Link } from 'lucide-react'
import { getPreviewUrl } from '../../api/baselineDocs'
import { PreviewModal } from '../../design/baseline/BaselineDocsScreen'
import './request-attachments.css'

export type RequestAttachmentFile = { fileObjectId: string; fileName: string; fileSize: number | null }

export const attachmentSize = (bytes: number | null) => bytes === null ? '' : bytes < 1024 * 1024 ? ` · ${Math.max(1, Math.round(bytes / 1024))} KB` : ` · ${(bytes / 1024 / 1024).toFixed(1)} MB`

/** 원문 첨부 — 요청 원문 뒤에 붙는 파일 버튼. 누르면 문서함 미리보기로 연다 */
export function RequestAttachments({ projectId, files }: { projectId: string; files: RequestAttachmentFile[] }) {
  const [open, setOpen] = useState<RequestAttachmentFile | null>(null)
  if (!files.length) return null
  return <div className="wv-req-attach-list">
    {files.map((file) => {
      const label = `${file.fileName}${attachmentSize(file.fileSize)}`
      return <button key={file.fileObjectId} type="button" className="wv-req-attach" title={label} onClick={() => setOpen(file)}>
        <span className="wv-req-attach__icon" aria-hidden="true"><Link size={16} strokeWidth={1.5} /></span>
        <span className="wv-req-attach__label">{label}</span>
      </button>
    })}
    {open && <PreviewModal preview={{ title: open.fileName, label: '', fileObjectId: open.fileObjectId, filename: open.fileName }}
      source={{ previewUrl: async (id) => (await getPreviewUrl(projectId, id)).downloadUrl }} onClose={() => setOpen(null)} />}
  </div>
}
