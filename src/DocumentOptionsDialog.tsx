import { useState, type FormEvent } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { Field, type ProjectDocument } from './WorkflowApp'
import { ApiError, errorMessage } from './api/client'
import type { DocumentVersionChanges, LiveDocumentFields } from './api/workflow'

type Props = {
  projectName: string
  document: ProjectDocument & LiveDocumentFields
  onClose: () => void
  onSave: (changes: DocumentVersionChanges) => Promise<void>
  onRetry: () => Promise<void>
}

const processingLabel: Record<string, string> = { STORED: '저장 완료 · 임베딩 제외', READY: '완료', FAILED: '실패', PENDING: '처리 중' }

/** 백엔드 에러 코드를 화면에서 이해할 수 있는 문장으로 바꾼다 */
export function documentOptionError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 403) return '이 프로젝트의 PM만 문서 옵션을 수정할 수 있습니다.'
    if (error.code === 'PROJECT_DOCUMENT_VERSION_IN_BASELINE') return '기준선에 포함된 승인 문서는 초안으로 되돌릴 수 없습니다. 판단 근거를 보존하기 위한 규칙입니다.'
  }
  return errorMessage(error)
}

/** 바뀐 필드만 담는다. 적용일을 비우는 것은 백엔드가 지원하지 않아 변경으로 보지 않는다 */
export function documentChanges(document: Pick<LiveDocumentFields, 'approved' | 'effectiveDate'>, approval: string, effective: string): DocumentVersionChanges {
  const changes: DocumentVersionChanges = {}
  if ((approval === 'APPROVED') !== document.approved) changes.documentApprovalStatus = approval === 'APPROVED' ? 'APPROVED' : 'DRAFT'
  if (effective && effective !== document.effectiveDate) changes.documentEffectiveDate = effective
  return changes
}

export function DocumentOptionsDialog({ projectName, document, onClose, onSave, onRetry }: Props) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const busyClose = () => { if (!saving) onClose() }
  const act = async (action: () => Promise<void>) => {
    if (saving) return
    setSaving(true); setError('')
    try { await action() } catch (reason) { setError(documentOptionError(reason)) } finally { setSaving(false) }
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const changes = documentChanges(document, String(data.get('approval')), String(data.get('effective') || ''))
    if (Object.keys(changes).length === 0) { onClose(); return }
    void act(() => onSave(changes))
  }
  const status = document.processingStatus ? processingLabel[document.processingStatus] || document.processingStatus : '알 수 없음'

  return <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) busyClose() }}><section className="dialog-panel" role="dialog" aria-modal="true" aria-labelledby="document-options-title">
    <header className="dialog-heading"><div><span>{projectName}</span><h2 id="document-options-title">문서 옵션 수정</h2><p>{document.title} · {document.version}</p></div><button className="icon-button" aria-label="닫기" onClick={busyClose} disabled={saving}><X size={18} /></button></header>
    <form onSubmit={submit}>
      <div className="form-two">
        <Field label="승인 상태"><select name="approval" defaultValue={document.approved ? 'APPROVED' : 'DRAFT'} disabled={saving}><option value="DRAFT">초안</option><option value="APPROVED">승인 완료</option></select></Field>
        <Field label="적용일"><input name="effective" type="date" defaultValue={document.effectiveDate || ''} disabled={saving} /></Field>
      </div>
      <p className="dialog-note">{document.processingStatus === 'STORED' ? '승인된 일정·공수 자료만 영향 산정에 사용합니다. 계약 기준선과 임베딩에는 포함되지 않습니다.' : '승인 완료 문서만 기준선에 포함할 수 있습니다. 기준선에 들어간 승인 문서는 초안으로 되돌릴 수 없습니다.'}</p>
      <div className="form-field"><span>처리 상태</span><div className="document-processing-row"><strong>{status}</strong>{document.processingStatus === 'FAILED' && <button type="button" className="secondary-button" disabled={saving} onClick={() => void act(onRetry)}><RefreshCw size={14} />색인 재시도</button>}</div></div>
      {error && <p className="live-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="secondary-button" onClick={busyClose} disabled={saving}>취소</button><button type="submit" className="primary-button" disabled={saving}>{saving ? '저장 중…' : '저장'}</button></div>
    </form>
  </section></div>
}
