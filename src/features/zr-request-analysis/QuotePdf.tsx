/* 견적서 PDF 미리보기·다운로드. 견적 화면과 고객 메일이 같은 견적 버전(proposalVersionId·contentHash)을 가리킨다.
 * 서버 문서는 '변경견적서' 한 종류이고, 협의 내용(범위·금액·일정 영향·본문)이 같은 PDF 안에 들어간다. 승인 전에는 미리보기만, 다운로드는 승인 뒤 */
import { useEffect, useState } from 'react'
import { Download, Eye } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import { fetchProposalPdf } from '../agreements/api/estimateAgreement'
import { UtModal } from '../../demo/ut56/ui'

export type QuotePdfRef = { proposalId: string; contentHash: string; approvalId?: string | null }

export function QuotePdfButtons({ quotation, label = '변경견적서', blockedReason }: { quotation: QuotePdfRef; label?: string; blockedReason?: string }) {
  const [busy, setBusy] = useState<'' | 'preview' | 'download'>('')
  const [failed, setFailed] = useState('')
  const [preview, setPreview] = useState('')
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const approvalId = quotation.approvalId || undefined
  const run = async (download: boolean) => {
    if (busy || blockedReason) return
    setBusy(download ? 'download' : 'preview'); setFailed('')
    try {
      const { blob, filename } = await fetchProposalPdf(quotation.proposalId, quotation.contentHash, 'QUOTATION', approvalId, download)
      const url = URL.createObjectURL(blob)
      if (!download) { setPreview(url); return }
      const link = document.createElement('a')
      link.href = url; link.download = filename || `${label}.pdf`
      document.body.appendChild(link); link.click(); link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) { setFailed(errorMessage(e)) } finally { setBusy('') }
  }
  const downloadBlock = blockedReason || (approvalId ? '' : '내부 확인(승인)을 마치면 PDF를 받을 수 있어요.')
  return <span className="lra-pdf">
    <button type="button" className="ut-button secondary sm" disabled={!!busy || !!blockedReason} title={blockedReason || undefined} aria-busy={busy === 'preview'} onClick={() => void run(false)}>
      <Eye size={16} strokeWidth={1.5} aria-hidden />{busy === 'preview' ? '만드는 중' : `${label} 미리보기`}</button>
    <button type="button" className="ut-button secondary sm" disabled={!!busy || !!downloadBlock} title={downloadBlock || undefined} aria-busy={busy === 'download'} onClick={() => void run(true)}>
      <Download size={16} strokeWidth={1.5} aria-hidden />{busy === 'download' ? '받는 중' : 'PDF 받기'}</button>
    {downloadBlock && !blockedReason && <small className="lra-pdf-note">{downloadBlock}</small>}
    {failed && <small className="lra-pdf-note danger" role="alert">PDF를 만들지 못했어요 · {failed}</small>}
    {preview && <UtModal title={`${label} 미리보기`} width={880} onClose={() => setPreview('')}>
      <iframe className="lra-pdf-frame" src={preview + (approvalId ? '' : '#toolbar=0')} title={`${label} PDF`} />
    </UtModal>}
  </span>
}
