import { useRef, useState } from 'react'
import { errorMessage } from '../../shared/api/client'
import { isAcceptedWorkbookFile } from '../documents/api/documents'
import { confirmCompanyRate, previewCompanyRate, type CompanyRatePreview } from './api/companyRateCard'
import { confirmDirectProjectRate, previewDirectProjectRate, type DirectRatePreview } from './api/directProjectRateCard'
import { Modal } from '../../components/Modal'
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'
import { UtButton, UtModal } from '../../demo/ut56/ui'
import { plainError } from '../../shared/lib/plainError'

const ZR_STATUS: Record<string, string> = { BLANK: '단가표 시트가 비어 있어요. 파일을 확인해 주세요.', MISSING_SHEET: '단가표 시트를 찾지 못했어요. 양식 파일을 확인해 주세요.', UNCHANGED: '같은 단가표가 이미 등록되어 있어요.' }
/** 27. 1. 1. 처럼 짧은 날짜 (10-8-17) */
const krDate = (value: string | null) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value.slice(2, 4)}. ${Number(value.slice(5, 7))}. ${Number(value.slice(8, 10))}.` : value ?? '—'
/** zr: 10-8-3·17·18·19 신규 디자인 창. 미리보기·검증·등록 API와 조건은 같다 */
export function CompanyRateImport({ onClose, onRegistered, projectId, zr = false }: { onClose: () => void; onRegistered: () => void; projectId?: string; zr?: boolean }) {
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
  const blocked = busy || (preview && 'registerable' in preview && !preview.registerable) || parsed?.status !== 'READY' || !!parsed?.errors.length || !parsed?.normalizedInputHash || (!!parsed?.zeroRateWarnings.length && !zeroConfirmed)
  if (zr) {
    const close = () => { if (!busy) onClose() }
    const templateLink = <a className="zr-rate-import__template" href={`${import.meta.env.BASE_URL}templates/impact-workbook-template.xlsx`} download>일정·공수 및 단가표 양식 다운로드</a>
    if (confirming) return <UtModal title={title} onClose={() => { if (!busy) setConfirming(false) }} width={400}
      footer={<><UtButton disabled={busy} onClick={() => setConfirming(false)}>취소</UtButton><UtButton variant="primary" disabled={busy} onClick={() => void confirm()}>{busy ? '등록 중…' : '등록 확정'}</UtButton></>}>
      <div className="utp-modal-stack">
        <p className="utp-muted">이 {title}를 등록할까요? 적용일 {krDate(parsed?.rateEffectiveDate ?? null)}</p>
        <p className="zr-inline-note info"><Info size={16} strokeWidth={1.5} aria-hidden="true" />적용일부터 새 영향 산정에 이 단가를 써요. 이미 만든 산정과 견적서의 금액은 바뀌지 않아요.</p>
      </div>
    </UtModal>
    return <UtModal title={title} onClose={close} width={parsed ? 560 : 400}
      footer={<><UtButton disabled={busy} onClick={close}>취소</UtButton>{parsed
        ? <UtButton variant="primary" disabled={blocked} onClick={() => setConfirming(true)}>등록 확인</UtButton>
        : <UtButton variant="primary" disabled={!file || busy} onClick={() => void runPreview()}>{busy ? '확인하는 중…' : '미리보기'}</UtButton>}</>}>
      <div className="utp-modal-stack zr-rate-import">
        <p className="utp-muted">{projectId ? '프로젝트 특약 단가표 엑셀(.xlsx) 파일을 선택해 주세요. 일부 직군·등급만 등록할 수 있고, 회사 표준과 통화·1MD 기준 시간이 같아야 해요.' : '회사 표준 단가표 엑셀(.xlsx) 파일을 선택해 주세요.'}</p>
        <label className="utp-field"><span>엑셀 파일</span>
          <span className="zr-rate-import__file">
            <input type="file" accept=".xlsx" aria-label="엑셀 파일" disabled={busy} onChange={e => { setFile(e.target.files?.[0] ?? null); setPreview(null); setError('') }} />
            <span className={file ? '' : 'is-placeholder'}>{file?.name ?? '10MB 이하의 XLSX 파일을 선택해 주세요.'}</span>
          </span>
        </label>
        <span className="zr-rate-import__links">{templateLink}{parsed && <button type="button" className="utp-text-button" disabled={!file || busy} onClick={() => void runPreview()}>{busy ? '확인하는 중…' : '다시 미리보기'}</button>}</span>
        {error && <p className="zr-inline-note danger" role="alert"><XCircle size={16} strokeWidth={1.5} aria-hidden="true" />{plainError(error)}</p>}
        {!parsed && !error && <p className="zr-inline-note info"><Info size={16} strokeWidth={1.5} aria-hidden="true" />파일을 고르면 직군·등급·내부 단가·청구 단가 미리보기를 확인한 뒤 등록을 확정해요.</p>}
        {parsed && <>
          {parsed.status === 'READY' && !parsed.errors.length
            ? <p className="zr-inline-note success" role="status"><CheckCircle2 size={16} strokeWidth={1.5} aria-hidden="true" />검사 통과 · 적용일 {krDate(parsed.rateEffectiveDate)} · {parsed.hoursPerMd ?? '—'}시간/MD · {parsed.rateCurrency ?? '—'} · 직군·등급 {parsed.roleRates.length}개</p>
            : <p className="zr-inline-note danger" role="status"><XCircle size={16} strokeWidth={1.5} aria-hidden="true" />{parsed.errors.length ? `검사 실패 · 고칠 항목 ${parsed.errors.length}개 · 파일을 고친 뒤 다시 미리보기 해 주세요.` : (ZR_STATUS[parsed.status] ?? '이 파일은 등록할 수 없어요. 파일을 확인한 뒤 다시 미리보기 해 주세요.')}</p>}
          {preview && 'compatibilityIssue' in preview && preview.compatibilityIssue && <p className="zr-inline-note danger" role="alert"><XCircle size={16} strokeWidth={1.5} aria-hidden="true" />{preview.compatibilityIssue}</p>}
          {parsed.errors.map((issue, i) => <p className="zr-inline-note danger" role="alert" key={i}><XCircle size={16} strokeWidth={1.5} aria-hidden="true" />{issue.cell} · {issue.message}</p>)}
          {parsed.zeroRateWarnings.map((issue, i) => <p className="zr-inline-note warning" key={i}><AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />{issue.cell} · {issue.message}</p>)}
          <div className="zr-rate-import__table"><table><thead><tr><th>직군</th><th>등급</th><th>내부 단가</th><th>청구 단가</th></tr></thead><tbody>{parsed.roleRates.map(row => <tr key={row.rowNumber}><td>{row.displayName}</td><td>{row.grade ?? '등급 미구분'}</td><td>{row.internalRate?.toLocaleString('ko-KR') ?? '—'}</td><td>{row.sellingRate?.toLocaleString('ko-KR') ?? '—'}</td></tr>)}</tbody></table></div>
          {parsed.zeroRateWarnings.length > 0 && <label className="zr-check"><input type="checkbox" checked={zeroConfirmed} onChange={e => setZeroConfirmed(e.target.checked)} /> 0원 단가를 확인했어요</label>}
        </>}
      </div>
    </UtModal>
  }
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
        <footer><button type="button" disabled={busy} onClick={onClose}>취소</button><button type="button" className="wv-rate-card-dialog__primary" disabled={blocked} onClick={() => setConfirming(true)}>등록 확인</button></footer>
      </div>}
    </section>}
  </Modal>
}
