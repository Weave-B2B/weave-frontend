import { useEffect, useState } from 'react'
import { errorMessage } from '../../shared/api/client'
import { fetchProposalPdf, type ProposalPdfKind } from './api/estimateAgreement'
import { Modal } from '../../components/Modal'

const labels = { QUOTATION: '변경견적서' }

type Props = {
  proposalId: string | undefined
  contentHash: string | undefined
  approvalId: string | undefined
  blockedReason?: string
  compact?: boolean
}

export function ProposalPdfPanel({ proposalId, contentHash, approvalId, blockedReason, compact = false }: Props) {
  const [action, setAction] = useState<{ kind: ProposalPdfKind; download: boolean } | null>(null)
  const [preview, setPreview] = useState<{ label: string; url: string } | null>(null)
  const [failure, setFailure] = useState('')
  const previewUrl = preview?.url
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

  useEffect(() => {
    if (!action || !proposalId || !contentHash || blockedReason) return
    const controller = new AbortController()
    const { kind, download } = action
    void fetchProposalPdf(proposalId, contentHash, kind, approvalId, download, controller.signal).then(({ blob, filename }) => {
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(blob)
      if (download) {
        const link = document.createElement('a')
        link.href = url
        link.download = filename || labels[kind] + '.pdf'
        document.body.appendChild(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      } else {
        setPreview({ label: labels[kind], url })
      }
    }).catch(error => {
      if (!controller.signal.aborted) setFailure(errorMessage(error))
    }).finally(() => {
      if (!controller.signal.aborted) setAction(null)
    })
    return () => controller.abort()
  }, [action, approvalId, blockedReason, contentHash, proposalId])

  const start = (kind: ProposalPdfKind, download: boolean) => {
    if (blockedReason) {
      window.alert(blockedReason)
      return
    }
    if (download && !approvalId) {
      window.alert('내부 확인을 완료하면 PDF를 다운로드할 수 있습니다.')
      return
    }
    setFailure('')
    setAction({ kind, download })
  }
  const entries = compact ? ([['QUOTATION', labels.QUOTATION]] as const) : Object.entries(labels)
  return <section className={compact ? "wv-proposal-pdf is-compact" : "wv-final-impact__panel wv-proposal-pdf"} style={compact ? { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } : undefined}>
    {!compact && <h2>고객 발송 준비</h2>}
    {!compact && (blockedReason || !approvalId) && <p>{blockedReason || '내부 확인을 완료하면 PDF를 다운로드할 수 있습니다.'}</p>}
    {entries.map(([key, label]) => {
      const kind = key as ProposalPdfKind
      const isBlocked = !!blockedReason
      const isDownloadBlocked = !!blockedReason || !approvalId
      return <div className="wv-proposal-pdf__document" key={kind} style={compact ? { display: 'inline-flex', alignItems: 'center', gap: 8, margin: 0, padding: 0, border: 0 } : undefined}>
        {!compact && <h3>{label}</h3>}
        <div className="wv-proposal-pdf__actions" style={compact ? { display: 'inline-flex', alignItems: 'center', gap: 8 } : undefined}>
          <button type="button" className={compact ? "wv-reply-mail__btn" : undefined} aria-label={label + ' 미리보기'} aria-disabled={isBlocked} disabled={!!action} onClick={() => start(kind, false)}>미리보기</button>
          <button type="button" className={compact ? "wv-reply-mail__btn" : undefined} aria-label={label + ' PDF 다운로드'} aria-disabled={isDownloadBlocked} disabled={!!action} onClick={() => start(kind, true)}>PDF 다운로드</button>
        </div>
      </div>
    })}
    {action && <p role="status">{labels[action.kind]} PDF를 생성하고 있습니다…</p>}
    {failure && <p role="alert">PDF 생성 실패 · {failure}</p>}
    {preview && <Modal label={preview.label + ' 미리보기'} className="wv-final-impact-dialog wv-proposal-pdf__modal" onClose={() => setPreview(null)}>
      <div className="wv-final-impact__section-head"><h2>{preview.label} 미리보기</h2><button type="button" onClick={() => setPreview(null)}>닫기</button></div>
      <iframe src={preview.url + (approvalId ? '' : '#toolbar=0')} title={preview.label + ' PDF'} />
    </Modal>}
  </section>
}
