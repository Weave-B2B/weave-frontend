/* 문서 옵션 수정 (A-34 승인 상태·적용일, A-21 색인 재시도) — 프로젝트 상세의 문서 메뉴에서 연다 */
import { useState, type FormEvent } from 'react'
import { Field } from '../../components/Field'
import { Modal } from '../../components/Modal'
import { ApiError, errorMessage } from '../../shared/api/client'
import type { DocumentVersionChanges } from '../../api/workflow'
import './live-request.css'

/** 옵션 창이 읽는 문서 버전 정보 */
export type DocumentOptionTarget = { title: string; version: string; approved: boolean; effectiveDate: string | null; processingStatus: string | null }

type Props = {
  document: DocumentOptionTarget
  onClose: () => void
  onSave: (changes: DocumentVersionChanges) => Promise<void>
  onRetry: () => Promise<void>
}

const processingLabel: Record<string, string> = { STORED: '저장 완료 · 임베딩 제외', READY: '완료', FAILED: '실패', PENDING: '처리 중', PROCESSING: '처리 중' }

/** 백엔드 에러 코드를 화면에서 이해할 수 있는 문장으로 바꾼다 */
export function documentOptionError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 403) return '이 프로젝트의 PM만 문서 옵션을 수정할 수 있습니다.'
    if (error.code === 'PROJECT_DOCUMENT_VERSION_IN_BASELINE') return '기준선에 포함된 승인 문서는 초안으로 되돌릴 수 없습니다. 판단 근거를 보존하기 위한 규칙입니다.'
  }
  return errorMessage(error)
}

/** 바뀐 필드만 담는다. 적용일을 비우는 것은 백엔드가 지원하지 않아 변경으로 보지 않는다 */
export function documentChanges(document: Pick<DocumentOptionTarget, 'approved' | 'effectiveDate'>, approval: string, effective: string): DocumentVersionChanges {
  const changes: DocumentVersionChanges = {}
  if ((approval === 'APPROVED') !== document.approved) changes.documentApprovalStatus = approval === 'APPROVED' ? 'APPROVED' : 'DRAFT'
  if (effective && effective !== document.effectiveDate) changes.documentEffectiveDate = effective
  return changes
}

export function DocumentOptionsDialog({ document, onClose, onSave, onRetry }: Props) {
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

  return <Modal label="문서 옵션 수정" onClose={busyClose} className="wv-doc-modal wv-doc-options">
    <h2 className="wv-modal-title">문서 옵션 수정</h2>
    <p className="wv-doc-options-note">{document.title} · {document.version}</p>
    <form className="wv-modal-form" onSubmit={submit}>
      <Field label="승인 상태"><select name="approval" defaultValue={document.approved ? 'APPROVED' : 'DRAFT'} disabled={saving}><option value="DRAFT">초안</option><option value="APPROVED">승인 완료</option></select></Field>
      <Field label="적용일"><input name="effective" type="date" defaultValue={document.effectiveDate?.slice(0, 10) || ''} disabled={saving} /></Field>
      <p className="wv-doc-options-note">{document.processingStatus === 'STORED' ? '승인된 일정·공수 자료만 영향 산정에 사용합니다. 계약 기준선과 임베딩에는 포함되지 않습니다.' : '승인 완료 문서만 기준선에 포함할 수 있습니다. 기준선에 들어간 승인 문서는 초안으로 되돌릴 수 없습니다.'}</p>
      <div className="wv-doc-options-status"><span className="wv-field-label">처리 상태</span><strong>{status}</strong>{document.processingStatus === 'FAILED' && <button type="button" className="wv-secondary" disabled={saving} onClick={() => void act(onRetry)}>색인 재시도</button>}</div>
      {error && <p className="wv-field-error" role="alert">{error}</p>}
      <div className="wv-modal-actions"><button type="button" className="wv-secondary" onClick={busyClose} disabled={saving}>취소</button><button type="submit" className="wv-primary" disabled={saving}>{saving ? '저장 중…' : '저장'}</button></div>
    </form>
  </Modal>
}
