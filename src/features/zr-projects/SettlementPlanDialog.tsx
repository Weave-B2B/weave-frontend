import { useRef, useState } from 'react'
import { UtButton, UtModal } from '../../demo/ut56/ui'
import { errorMessage } from '../../shared/api/client'
import { saveSettlementPlan, type SettlementPlan, type SettlementRow } from '../billing/api/settlement'
import { amount } from '../ai-workspace/impactFormat'

export type PlanInvoice = { id: string; description: string | null; subtotal: number }
export type PlanDialogProps = { projectId: string; current: SettlementPlan; invoices: PlanInvoice[]; onClose: () => void; onSaved: () => void }

type Draft = SettlementRow & { amountText: string }
const blank = (): Draft => ({ id: crypto.randomUUID(), installment: '', name: '', basis: '', amount: 0, billingDate: null, invoiceId: null, amountText: '' })

/** 08-6-5 정산 일정 등록·수정 (Dialog L). 저장은 기존 SettlementPlanDialog와 같은 saveSettlementPlan(revision·contextHash 확인) */
export function SettlementPlanLive({ projectId, current, invoices, onClose, onSaved }: PlanDialogProps) {
  const [rows, setRows] = useState<Draft[]>(() => current.rows.length ? current.rows.map((row) => ({ ...row, amountText: String(row.amount) })) : [blank()])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [tried, setTried] = useState(false)
  const sending = useRef(false)
  const editing = current.rows.length > 0
  const title = editing ? '정산 일정 수정' : '정산 일정 등록'
  const change = (id: string, patch: Partial<Draft>) => { setRows((old) => old.map((row) => row.id === id ? { ...row, ...patch } : row)); setError('') }
  const close = () => { if (!sending.current) onClose() }
  async function submit() {
    if (sending.current) return
    setTried(true)
    // 08-6-6: 빈 금액은 그 칸만 오류로 표시하고 입력한 회차는 그대로 둔다
    if (rows.some((row) => row.amountText.trim() === '')) { setError(''); return }
    const missing = rows.findIndex((row) => !row.installment.trim() || !row.name.trim() || !row.basis.trim())
    if (missing >= 0) { setError(`정산 회차 ${missing + 1}의 회차·구분·청구 기준을 모두 입력해 주세요.`); return }
    const bad = rows.findIndex((row) => !/^\d+(?:\.\d{1,2})?$/.test(row.amountText.trim()))
    if (bad >= 0) { setError(`정산 회차 ${bad + 1}의 금액은 0 이상 숫자로 입력해 주세요.`); return }
    const payload: SettlementRow[] = rows.map(({ amountText, ...row }) => ({ ...row, amount: Number(amountText.trim()) }))
    sending.current = true; setSaving(true); setError('')
    try {
      await saveSettlementPlan(projectId, { expectedRevision: current.revision, expectedContextHash: current.contextHash, rows: payload })
      onSaved()
    } catch (reason) { setError(errorMessage(reason)) } finally { sending.current = false; setSaving(false) }
  }
  return <UtModal title={title} onClose={close} width={720}
    footer={<><UtButton disabled={saving} onClick={close}>취소</UtButton><UtButton variant="primary" disabled={saving} onClick={() => void submit()}>{saving ? '저장 중…' : '변경 저장'}</UtButton></>}>
    <form className="utp-plan" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <p className="utp-muted">정산 대상 총액 {current.targetAmount == null ? '미확정' : amount(current.targetAmount, current.currency)} · VAT 별도. 계약 조건의 청구 회차를 적어 주세요.</p>
      {rows.map((row, index) => <fieldset key={row.id} className="utp-plan-row" disabled={saving}>
        <div className="utp-plan-head"><legend>정산 회차 {index + 1}</legend>
          <button type="button" className="utp-text-button" disabled={saving || rows.length === 1} onClick={() => setRows((old) => old.filter((item) => item.id !== row.id))}>회차 삭제</button></div>
        <div className="utp-plan-grid">
          <label className="utp-field"><span>회차</span><input className="utp-select-field" value={row.installment} placeholder={`${index + 1}차`} onChange={(event) => change(row.id, { installment: event.target.value })} /></label>
          <label className="utp-field"><span>구분</span><input className="utp-select-field" value={row.name} placeholder="착수금" onChange={(event) => change(row.id, { name: event.target.value })} /></label>
          <label className="utp-field"><span>청구 기준</span><input className="utp-select-field" value={row.basis} placeholder="계약 금액의 30%" onChange={(event) => change(row.id, { basis: event.target.value })} /></label>
          <label className="utp-field"><span>금액 (VAT 별도)</span><input className="utp-select-field" inputMode="decimal" value={row.amountText} placeholder="금액 입력" aria-invalid={tried && !row.amountText.trim()} onChange={(event) => change(row.id, { amountText: event.target.value })} />
            {tried && !row.amountText.trim() && <small className="utp-field-error" role="alert">금액을 입력해야 저장할 수 있어요.</small>}</label>
          <label className="utp-field"><span>청구일</span><input className="utp-select-field" type="date" value={row.billingDate ?? ''} onChange={(event) => change(row.id, { billingDate: event.target.value || null })} /></label>
          <label className="utp-field"><span>연결 청구서</span><select className="utp-select-field" value={row.invoiceId ?? ''} onChange={(event) => {
            const invoice = invoices.find((item) => item.id === event.target.value)
            change(row.id, { invoiceId: invoice?.id ?? null, ...(invoice ? { amountText: String(invoice.subtotal) } : {}) })
          }}><option value="">연결 없음 · 청구 예정</option>{invoices.map((invoice) => <option key={invoice.id} value={invoice.id}>{invoice.description || '청구서'} · {amount(invoice.subtotal, current.currency)}</option>)}</select></label>
        </div>
      </fieldset>)}
      <div><UtButton size="sm" disabled={saving || rows.length >= 100} onClick={() => setRows((old) => [...old, blank()])}>회차 추가</UtButton></div>
      <p className="utp-muted">합계가 다르더라도 입력은 보존돼요. 금액을 확인하기 전에는 청구 예정 합계를 확정하지 않아요.</p>
      {error && <p className="utp-field-error" role="alert">{error}</p>}
      <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
    </form>
  </UtModal>
}
