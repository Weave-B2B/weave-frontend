import { useRef, useState } from 'react'
import { errorMessage } from '../../shared/api/client'
import { isAcceptedWorkbookFile } from '../documents/api/documents'
import { confirmCompanyRate, previewCompanyRate, type CompanyRatePreview } from './api/companyRateCard'
import { confirmDirectProjectRate, previewDirectProjectRate, type DirectRatePreview } from './api/directProjectRateCard'
import { Modal } from '../../components/Modal'

export function CompanyRateImport({ onClose, onRegistered, projectId }: { onClose: () => void; onRegistered: () => void; projectId?: string }) {
  const title = projectId ? '프로젝트 특약 단가표' : '회사 표준 단가표'
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<CompanyRatePreview | DirectRatePreview | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [zeroConfirmed, setZeroConfirmed] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const operationId = useRef('')
  const runPreview = async () => {
    if (!file || busy) return
    if (!isAcceptedWorkbookFile(file)) { setError('10MB 이하의 XLSX 파일을 선택해 주세요.'); return }
    setBusy(true); setError(''); setPreview(null)
    try { const result = projectId ? await previewDirectProjectRate(projectId, file) : await previewCompanyRate(file); setPreview(result); setZeroConfirmed(false); operationId.current = crypto.randomUUID() }
    catch (reason) { setError(errorMessage(reason)) } finally { setBusy(false) }
  }
  const confirm = async () => {
    if (!file || !preview || busy) return
    setBusy(true); setError('')
    try { if (projectId) await confirmDirectProjectRate(projectId, file, preview as DirectRatePreview, operationId.current, zeroConfirmed); else await confirmCompanyRate(file, preview, operationId.current, zeroConfirmed); onRegistered(); onClose() }
    catch (reason) { setConfirming(false); setError(`${errorMessage(reason)} 등록 결과를 확인하거나 미리보기를 다시 실행해 주세요.`) } finally { setBusy(false) }
  }
  const parsed = preview?.parsed
  return <Modal label={`${title} 등록`} onClose={() => { if (!busy) onClose() }} className="wv-rate-card-dialog wv-rate-card-dialog--import">
    <header><h2>{title}</h2><button type="button" aria-label="닫기" disabled={busy} onClick={onClose}>×</button></header>
    {confirming ? <><p>이 {title}를 등록할까요? 적용일 {parsed?.rateEffectiveDate ?? '—'}</p><footer><button type="button" disabled={busy} onClick={() => setConfirming(false)}>취소</button><button type="button" className="wv-rate-card-dialog__primary" disabled={busy} onClick={() => void confirm()}>등록 확정</button></footer></> : <section className="wv-rate-import">
      <p>{projectId ? '일부 직군·등급만 등록할 수 있으며, 유효한 회사 표준과 통화·1MD 기준 시간이 같아야 합니다.' : '회사 표준 단가표 엑셀(.xlsx) 파일을 선택해 주세요.'}</p>
      <p><a href={`${import.meta.env.BASE_URL}templates/impact-workbook-template.xlsx`} download>일정·공수 및 단가표 양식 다운로드</a></p>
      <div className="wv-rate-import__file">
        <input type="file" accept=".xlsx" aria-label="엑셀 파일" disabled={busy} onChange={e => { setFile(e.target.files?.[0] ?? null); setPreview(null); setError('') }} />
        <button type="button" className="wv-rate-card-dialog__primary" disabled={!file || busy} onClick={() => void runPreview()}>{busy ? '처리 중…' : '미리보기'}</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {parsed && <div className="wv-rate-import__preview"><p className="wv-rate-import__status" role="status">{parsed.status} · 적용일 {parsed.rateEffectiveDate ?? '—'} · {parsed.hoursPerMd ?? '—'}시간/MD · {parsed.rateCurrency ?? '—'}</p>
        {preview && 'compatibilityIssue' in preview && preview.compatibilityIssue && <p role="alert">{preview.compatibilityIssue}</p>}
        {parsed.errors.map((issue, i) => <p role="alert" key={i}>{issue.cell} · {issue.message}</p>)}
        {parsed.zeroRateWarnings.map((issue, i) => <p key={i}>{issue.cell} · {issue.message}</p>)}
        <div className="wv-rate-card__scroll"><table><thead><tr><th>직군</th><th>등급</th><th>내부 단가</th><th>청구 단가</th></tr></thead><tbody>{parsed.roleRates.map(row => <tr key={row.rowNumber}><td>{row.displayName}</td><td>{row.grade ?? '등급 미구분'}</td><td>{row.internalRate?.toLocaleString('ko-KR') ?? '—'}</td><td>{row.sellingRate?.toLocaleString('ko-KR') ?? '—'}</td></tr>)}</tbody></table></div>
        {parsed.zeroRateWarnings.length > 0 && <label><input type="checkbox" checked={zeroConfirmed} onChange={e => setZeroConfirmed(e.target.checked)} /> 0원 단가를 확인했습니다.</label>}
        <footer><button type="button" disabled={busy} onClick={onClose}>취소</button><button type="button" className="wv-rate-card-dialog__primary" disabled={busy || (preview && 'registerable' in preview && !preview.registerable) || parsed.status !== 'READY' || parsed.errors.length > 0 || !parsed.normalizedInputHash || (parsed.zeroRateWarnings.length > 0 && !zeroConfirmed)} onClick={() => setConfirming(true)}>등록 확인</button></footer>
      </div>}
    </section>}
  </Modal>
}
