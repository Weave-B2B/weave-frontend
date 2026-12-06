import { useEffect, useRef, useState } from 'react'
import { errorMessage } from '../../shared/api/client'
import { createDocument, isAcceptedWorkbookFile, listDocuments, uploadFile, type DocumentSummary } from '../../features/documents/api/documents'
import { confirmRateImport, previewRateImport, type RateImportPreview, type RateImportResult } from '../../api/rateCardImport'
import { Modal } from '../../components/Modal'

type Props = { projectId: string; canEdit: boolean; onRegistered: () => void; onClose?: () => void }
const gradeLabels = { UNSPECIFIED: '등급 미구분', JUNIOR: '초급', MID: '중급', SENIOR: '고급' }
const previewStatus: Record<string, string> = { BLANK: '단가표 시트가 비어 있습니다.', MISSING_SHEET: '단가표 시트를 찾을 수 없습니다.', ERROR: '입력 내용을 확인해 주세요.', UNCHANGED: '동일한 단가표가 이미 등록되어 있습니다.', SCHEDULED: '적용일이 미래인 단가표입니다.', READY: '등록 가능한 단가표입니다.' }
const money = (value: number | null) => value == null ? '—' : Number(value).toLocaleString('ko-KR')
export function RateCardImport({ projectId, canEdit, onRegistered, onClose }: Props) {
  const fileOnly = !!onClose
  const [file, setFile] = useState<File | null>(null)
  const [documents, setDocuments] = useState<DocumentSummary[]>([])
  const [documentsError, setDocumentsError] = useState('')
  const [documentId, setDocumentId] = useState<string | null>(null)
  const [preview, setPreview] = useState<RateImportPreview | null>(null)
  const [result, setResult] = useState<RateImportResult | null>(null)
  const [zeroConfirmed, setZeroConfirmed] = useState(false)
  const [modal, setModal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const operationId = useRef<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const confirmationTitle = useRef<HTMLHeadingElement>(null)
  const restoreFocus = useRef<HTMLButtonElement | null>(null)
  const alive = useRef(true)
  const lock = useRef(false)
  useEffect(() => {
    alive.current = true
    if (!fileOnly) listDocuments(projectId).then(items => { if (alive.current) setDocuments(items.filter(item => item.documentType === 'IMPACT_WORKBOOK' && item.latestVersion)) }).catch(reason => { if (alive.current) setDocumentsError(errorMessage(reason)) })
    return () => { alive.current = false }
  }, [fileOnly, projectId])
  useEffect(() => {
    if (modal) confirmationTitle.current?.focus()
    else if (restoreFocus.current) {
      const trigger = restoreFocus.current
      restoreFocus.current = null
      if (trigger.isConnected) trigger.focus()
      else fileInput.current?.focus()
    }
  }, [modal])
  const startPreview = async () => {
    if (lock.current || (!file && !documentId)) return
    if (file && !isAcceptedWorkbookFile(file)) { setError('10MB 이하의 XLSX 파일을 선택해 주세요.'); return }
    lock.current = true; setBusy(true); setError(''); setResult(null)
    try {
      let versionId = documentId
      if (!versionId && file) {
        const fileObjectId = await uploadFile(projectId, file, 'IMPACT_WORKBOOK')
        if (!alive.current) return
        const document = await createDocument(projectId, { documentTitle: file.name.replace(/\.xlsx$/i, ''), documentType: 'IMPACT_WORKBOOK', fileObjectId, documentApprovalStatus: 'DRAFT', documentEffectiveDate: null })
        versionId = document.documentVersionId
        if (alive.current) setDocumentId(versionId)
      }
      if (!alive.current) return
      if (!versionId) throw new Error('문서 버전을 선택해 주세요.')
      const next = await previewRateImport(projectId, versionId)
      if (alive.current) { setPreview(next); setZeroConfirmed(false); operationId.current = crypto.randomUUID() }
    } catch (reason) { if (alive.current) setError(errorMessage(reason)) }
    finally { lock.current = false; if (alive.current) setBusy(false) }
  }
  const confirm = async () => {
    if (!preview || !operationId.current || lock.current) return
    lock.current = true; setBusy(true); setError('')
    try {
      const response = await confirmRateImport(projectId, preview, operationId.current, zeroConfirmed)
      if (alive.current) { setResult(response); setModal(false); setPreview(null); onRegistered() }
    } catch (reason) { if (alive.current) { setModal(false); setError(`${errorMessage(reason)} 등록 결과를 확인하거나 미리보기를 다시 실행해 주세요.`) } }
    finally { lock.current = false; if (alive.current) setBusy(false) }
  }
  const confirmation = <>
    <h2 tabIndex={-1} ref={confirmationTitle}>이 단가표를 등록할까요?</h2>
    <p>{preview?.originalFilename} · 적용일 {preview?.rateEffectiveDate}</p>
    <p>적용일부터 이 프로젝트의 새 영향 산정에 사용됩니다. 기존 견적은 그대로 유지됩니다.</p>
    <footer><button type="button" disabled={busy} onClick={() => setModal(false)}>취소</button><button type="button" className="wv-rate-card-dialog__primary" disabled={busy} onClick={() => void confirm()}>{busy ? '등록 중…' : '등록 확정'}</button></footer>
  </>
  const form = <section className="wv-rate-import" aria-labelledby={fileOnly ? undefined : "rate-import-title"}>
    {fileOnly ? <p>이 프로젝트의 특약 단가 엑셀 파일(.xlsx)을 선택하세요. 일부 직군·등급만 등록할 수 있으며, 유효한 회사 표준과 통화·1MD 기준 시간이 같아야 합니다.</p> : <>
    <h3 id="rate-import-title">엑셀에서 단가표 등록</h3>
    <p>일정·공수 XLSX를 프로젝트 문서로 등록한 후 단가를 검증합니다. 기준선은 변경하지 않습니다.</p>
    <label>등록된 일정·공수 자료 <select disabled={busy} value={file ? '' : documentId ?? ''} onChange={event => { setFile(null); if (fileInput.current) fileInput.current.value = ''; setDocumentId(event.target.value || null); setPreview(null); setResult(null); setError(''); operationId.current = null }}><option value="">선택하세요</option>{documents.map(doc => <option key={doc.documentId} value={doc.latestVersion!.documentVersionId}>{doc.documentTitle} · v{doc.latestVersion!.documentVersionNo}</option>)}</select></label>
    {documentsError && <p role="alert">기존 문서 조회 실패 · {documentsError}</p>}
    </>}
    <label>엑셀 파일 <input ref={fileInput} type="file" accept=".xlsx" disabled={busy} onChange={event => { setFile(event.target.files?.[0] ?? null); setDocumentId(null); setPreview(null); setResult(null); setError(''); operationId.current = null }} /></label>
    <button type="button" disabled={(!file && !documentId) || busy} onClick={() => void startPreview()}>{busy ? '처리 중…' : '업로드 및 미리보기'}</button>
    {error && <p role="alert">{error}</p>}
    {result && <p role="status">{result.status === 'UNCHANGED' ? '동일한 기존 단가표' : result.status === 'SCHEDULED' ? '적용 예정 단가표' : '단가표 등록 완료'} · v{result.rateCardVersionNo} · 적용일 {result.rateEffectiveDate}{result.replayed ? ' · 기존 처리 결과' : ''}</p>}
    {preview && <div className="wv-rate-import__preview">
      <h4>단가표 미리보기 · {preview.originalFilename}</h4><p role="status">{previewStatus[preview.status] ?? preview.status}</p>
      <p>적용일 {preview.rateEffectiveDate ?? '—'} · {preview.hoursPerMd ?? '—'}시간/MD · {preview.rateCurrency ?? '—'} · 단가는 1MD 기준</p>
      <p>{preview.permissionNotice}{preview.unchanged && ` · 동일 단가표 v${preview.matchingRateCardVersionNo} 존재`}{preview.scheduled && ' · 적용 예정'}</p>
      {preview.errors.map((issue, i) => <p role="alert" key={`${issue.cell}-${i}`}>{issue.cell} · {issue.message}</p>)}
      {preview.zeroRateWarnings.map((issue, i) => <p key={`${issue.cell}-${i}`}>{issue.cell} · {issue.message}</p>)}
      <div className="wv-rate-card__scroll"><table><thead><tr><th>직군</th><th>등급</th><th>현재 내부 / 청구</th><th>파일 내부 / 청구</th><th>변경</th></tr></thead><tbody>{preview.roleRates.map(row => <tr key={`${row.jobRoleCode}:${row.grade ?? 'UNSPECIFIED'}`}><td>{row.jobRoleName}</td><td>{gradeLabels[row.grade ?? 'UNSPECIFIED']}</td><td>{money(row.currentInternalRate)} / {money(row.currentSellingRate)}</td><td>{money(row.importedInternalRate)} / {money(row.importedSellingRate)}</td><td>{row.changed ? '변경' : '동일'} {row.note ?? ''}</td></tr>)}</tbody></table></div>
      {preview.zeroRateWarnings.length > 0 && <label><input type="checkbox" checked={zeroConfirmed} onChange={event => setZeroConfirmed(event.target.checked)} /> 0원 단가를 확인했습니다.</label>}
      <button type="button" disabled={busy || !canEdit || !preview.canRegister || !preview.registerable || (preview.zeroRateWarnings.length > 0 && !zeroConfirmed)} onClick={event => { restoreFocus.current = event.currentTarget; setModal(true) }}>등록 확인</button>
    </div>}
    {!fileOnly && modal && preview && <Modal label="단가표 등록 확인" onClose={() => { if (!busy) setModal(false) }} className="wv-rate-card-dialog">{confirmation}</Modal>}
  </section>
  if (!onClose) return form
  return <Modal label={modal ? '단가표 등록 확인' : '새 단가표'} onClose={() => {
    if (!busy) {
      if (modal) setModal(false)
      else onClose()
    }
  }} className={`wv-rate-card-dialog${modal ? '' : ' wv-rate-card-dialog--import'}`}>
    {modal && confirmation}
    <div hidden={modal}>
      <header><h2>새 단가표</h2><button type="button" aria-label="닫기" disabled={busy} onClick={onClose}>×</button></header>
      {form}
    </div>
  </Modal>
}
