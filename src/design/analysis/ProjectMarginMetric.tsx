import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, errorMessage } from '../../shared/api/client'
import { getProjectMargin, saveMarginBasis, type MarginPreview } from '../../api/projectMargin'
import { Modal } from '../../components/Modal'

const hints: Record<MarginPreview['status'], string> = {
  READY: '이번 변경을 반영한 예상치',
  PROVISIONAL: '잠정 · 이번 변경을 반영한 예상치',
  UNSUPPORTED_CONTRACT: '원화 도급 프로젝트에서 제공',
  BASIS_REQUIRED: '유효 계약금액과 완료 예상 직접원가 등록 필요',
  BASIS_STALE: '최종 합의 또는 통화 변경 · 기준값 재확인 필요',
  ESTIMATE_REQUIRED: '변경 후 이익률에는 저장된 최신 견적이 필요합니다.',
  ESTIMATE_STALE: '변경 후 이익률에는 현재 검토 버전의 견적이 필요합니다.',
  COST_REQUIRED: '이번 변경의 직접원가 미산정',
  NET_CHANGE_CONFIRMATION_REQUIRED: '이번 견적이 기존 범위 대비 순증분인지 확인해 주세요.',
  ALREADY_INCLUDED: '최종 합의에 반영된 항목이 있어 이번 견적은 다시 합산하지 않습니다.',
  ZERO_REVENUE: '매출이 0원인 경우 이익률을 계산할 수 없습니다.',
}
const percent = (value: number | null) => value === null ? '—' :
  new Intl.NumberFormat('ko-KR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value)
const points = new Intl.NumberFormat('ko-KR', { signDisplay: 'exceptZero', maximumFractionDigits: 1 })
const today = () => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date())

export function ProjectMarginMetric({ projectId, requestId, canView, show, hash, refreshVersion }: {
  projectId: string; requestId: string; canView: boolean; show: boolean; hash: string | null; refreshVersion: number
}) {
  const [confirmation, setConfirmation] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [editing, setEditing] = useState<MarginPreview | null>(null)
  const [result, setResult] = useState<{ key: string; data?: MarginPreview; error?: string; forbidden?: boolean } | null>(null)
  const confirmed = !!hash && confirmation === hash
  const key = JSON.stringify([projectId, requestId, hash, confirmed, reload, refreshVersion])

  useEffect(() => {
    if (!canView) return
    const controller = new AbortController()
    getProjectMargin(projectId, requestId, hash, confirmed, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ key, data })
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({
        key, error: errorMessage(error), forbidden: error instanceof ApiError && [401, 403].includes(error.status),
      })
    })
    return () => controller.abort()
  }, [projectId, requestId, hash, confirmed, key, canView])

  const data = result?.key === key ? result.data : undefined
  const error = result?.key === key ? result.error : undefined
  const forbidden = result?.key === key && result.forbidden
  const ready = data?.beforeRatio != null || data?.afterRatio != null
  const value = !canView || forbidden ? '권한 없음' : !show ? '비공개' : data && ready ? `${percent(data.beforeRatio)} → ${percent(data.afterRatio)}` : '—'
  const detail = !canView || forbidden ? '프로젝트 마진 조회 권한이 없습니다.'
    : error ? '프로젝트 마진 조회 실패'
    : !data ? '프로젝트 마진 조회 중'
    : !show && ready ? '내부 원가 표시를 켜면 볼 수 있습니다.'
    : hints[data.status]

  return <div className="wv-final-impact__metric">
    <dt>프로젝트 예상 직접 이익률</dt><dd>{value}</dd>
    <small>{detail}</small>
    {show && data?.basis && <small>기준일 {data.basis.asOf}{data.deltaPercentagePoints != null && ` · ${points.format(data.deltaPercentagePoints)}%p`}</small>}
    {show && canView && <small>무상 수용 시 {percent(data?.noChargeRatio ?? null)}</small>}
    <div className="wv-final-impact__actions">
      {show && data?.status === 'NET_CHANGE_CONFIRMATION_REQUIRED' && <button type="button"
        onClick={() => setConfirmation(hash)}>이 견적의 금액·원가가 순증분임을 확인</button>}
      {error && !forbidden && <button type="button" onClick={() => setReload((n) => n + 1)}>마진 다시 조회</button>}
    </div>
    {editing && canView && !forbidden && <MarginBasisDialog projectId={projectId} preview={editing} onClose={() => setEditing(null)}
      onSaved={() => { setEditing(null); setReload((n) => n + 1) }} />}
  </div>
}

function MarginBasisDialog({ projectId, preview, onClose, onSaved }: {
  projectId: string; preview: MarginPreview; onClose: () => void; onSaved: () => void
}) {
  const current = preview.basis
  const [asOf, setAsOf] = useState(today)
  const [revenue, setRevenue] = useState(current ? String(current.contractRevenue) : '')
  const [cost, setCost] = useState(current ? String(current.expectedDirectCost) : '')
  const [checked, setChecked] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (locked.current || !checked) return
    const money = /^\d{1,16}(?:\.\d{1,2})?$/
    if (!money.test(revenue.trim()) || !money.test(cost.trim())) {
      setError('0 이상이며 소수점 둘째 자리까지의 금액을 입력해 주세요.')
      return
    }

    locked.current = true
    setSaving(true)
    setError('')
    try {
      await saveMarginBasis(projectId, {
        expectedRevision: current?.revision ?? 0,
        asOf,
        contractRevenue: revenue.trim(),
        expectedDirectCost: cost.trim(),
        includedAgreementIds: preview.agreements.map(({ agreementId }) => agreementId),
      })
      onSaved()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      locked.current = false
      setSaving(false)
    }
  }

  return <Modal label="프로젝트 마진 기준값" className="wv-final-impact-dialog" onClose={() => { if (!saving) onClose() }}>
    <h2>프로젝트 마진 기준값</h2>
    <form onSubmit={submit}>
      <label>기준일<input type="date" required min={current?.asOf} max={today()} value={asOf} disabled={saving}
        onChange={(event) => setAsOf(event.target.value)} /></label>
      <label>유효 계약금액 (VAT 제외)<input inputMode="decimal" required value={revenue} disabled={saving}
        onChange={(event) => setRevenue(event.target.value)} /></label>
      <label>완료 예상 직접원가<input inputMode="decimal" required value={cost} disabled={saving}
        onChange={(event) => setCost(event.target.value)} /></label>
      <p>완료 예상 직접원가는 기준일까지의 실제 직접원가와 잔여 작업 예상 직접원가를 합친 값입니다.</p>
      {!!preview.agreements.length && <details><summary>기준값에 포함할 최종 합의 {preview.agreements.length}건</summary>
        <ul>{preview.agreements.map((agreement) => <li key={agreement.agreementId}>
          {agreement.finalizedAt.slice(0, 10)} · {new Intl.NumberFormat('ko-KR', { style: 'currency', currency: agreement.currency }).format(agreement.amount)} · {agreement.agreementId.slice(0, 8)}
        </li>)}</ul>
      </details>}
      <label><span><input type="checkbox" checked={checked} disabled={saving} onChange={(event) => setChecked(event.target.checked)} />
        {' '}기준일의 금액과 모든 최종 합의 반영 여부를 확인했습니다.</span></label>
      {error && <p role="alert" className="wv-final-impact-dialog__error">{error}</p>}
      <div className="wv-final-impact-dialog__actions">
        <button type="button" onClick={onClose} disabled={saving}>취소</button>
        <button type="submit" disabled={saving || !checked}>{saving ? '저장 중…' : '기준값 저장'}</button>
      </div>
    </form>
  </Modal>
}
