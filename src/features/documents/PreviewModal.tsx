import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Modal } from '../../components/Modal'
import type { Preview, Source } from './baselineDocsModel'

/* 미리보기 · Panel */
/** 브라우저에서 바로 열리는 형식. 그 외(eml·docx 등)는 내려받기로 연다 */
const PREVIEWABLE = /\.(pdf|png|jpe?g|gif|webp|txt)$/i
export function PreviewModal({ preview, source, onClose }: { preview: NonNullable<Preview>; source: Pick<Source, 'previewUrl'>; onClose: () => void }) {
  const [url, setUrl] = useState<string | null | 'loading' | 'error'>('loading')
  // 부모가 다시 그려질 때마다 새 source·preview 객체가 와도 같은 파일이면 서명 URL을 다시 받지 않는다
  const sourceRef = useRef(source)
  sourceRef.current = source
  useEffect(() => {
    let alive = true
    setUrl('loading')
    sourceRef.current.previewUrl(preview.fileObjectId).then((value) => { if (alive) setUrl(value) }).catch(() => { if (alive) setUrl('error') })
    return () => { alive = false }
  }, [preview.fileObjectId])
  return <Modal label={`${preview.title} 미리보기`} onClose={onClose} className="wv-bd-modal is-preview">
    <div className="wv-bd-modal__head"><h2>{preview.title} <small>{preview.label} 미리보기</small></h2><button type="button" aria-label="닫기" onClick={onClose}><X size={20} /></button></div>
    {url === 'loading' ? <p className="wv-bd-modal__label">불러오는 중…</p> : url === 'error' ? <p className="wv-bd__field-error">문서를 불러오지 못했어요. 접근 권한이 없거나 파일을 찾을 수 없어요.</p>
      : url && /\.xlsx$/i.test(preview.filename || '') ? <div className="wv-bd-modal__placeholder"><p>엑셀 파일은 화면에서 미리보기를 지원하지 않아요.</p><a className="wv-bd__retry" href={url} download={preview.filename}>파일 내려받기</a></div>
      : url && preview.filename && !PREVIEWABLE.test(preview.filename) ? <div className="wv-bd-modal__placeholder"><a className="wv-bd__retry" href={url} download={preview.filename}>파일 내려받기</a></div>
      : url ? <iframe title={`${preview.title} 미리보기`} src={url} /> : <p className="wv-bd-modal__placeholder">실제 서비스에서는 이 영역에 해당 버전의 PDF 원문을 표시합니다.</p>}
  </Modal>
}
