/* 08-6-7~10 예산·정산 금액 보기 (새 디자인). 기존 billing/ProjectFinancialView의 예산·정산 보기를 흡수한다.
 * 불러오기·계산·저장은 그 화면과 같다: 청구서·변경 요청·예산 기준(getProjectBudget)·정산 계획·확정 합의, 행별 견적 요약은 4개씩.
 * 값이 없으면 '—'이고 0으로 쓰지 않는다 */
import { useEffect, useState, type ReactNode } from 'react'
import { AlertTriangle, Info } from 'lucide-react'
import { api, errorMessage } from '../../shared/api/client'
import { today } from '../../shared/lib/format'
import { listChangeRequests, type ChangeRequestListItem } from '../requests/api/changeRequests'
import { getEstimateSummary, type EstimateSummaryResponse } from '../agreements/api/estimateAgreement'
import { getProjectBudget, saveMarginBasis, type MarginPreview } from '../billing/api/projectMargin'
import { getSettlementPlan, getFinancialChanges, type FinancialChange, type SettlementPlan } from '../billing/api/settlement'
import { budgetIncluded } from '../billing/BudgetBasisSettings'
import { settlementDisplayState } from '../ai-workspace/impactViewState'
import { amount, numeric, percent } from '../ai-workspace/impactFormat'
import type { ProjectOverviewDetail } from '../projects/api/projects'
import { UtButton, UtModal } from '../../demo/ut56/ui'
import { Metric, SectionHead, StateBox, Tag } from '../../demo/ut56/projects/ui'
import { ReceiptModal } from '../zr-billing'
import { SettlementPlanLive } from './SettlementPlanDialog'
import { yearDate } from './model'

type Invoice = { id: string; status: 'DRAFT' | 'ISSUED'; description: string | null; subtotal: number; tax: number; total: number; billingDate: string | null; dueDate: string | null }
type BudgetRow = { request: ChangeRequestListItem; summary: EstimateSummaryResponse | null; error?: string }
type FinancialData = { invoices: Invoice[]; margin: MarginPreview | null; rows: BudgetRow[]; plan: SettlementPlan; financialChanges: FinancialChange[]; marginError?: string }
export type FinancialView = 'budget' | 'settlement'

const Callout = ({ tone, title, children, action }: { tone: 'info' | 'warning'; title?: string; children?: ReactNode; action?: ReactNode }) =>
  <div className={`utp-callout ${tone} utp-fin-callout`} role={tone === 'warning' ? 'alert' : 'note'}>
    {tone === 'warning' ? <AlertTriangle size={18} strokeWidth={1.5} aria-hidden="true" /> : <Info size={18} strokeWidth={1.5} aria-hidden="true" />}
    <div>{title && <strong>{title}</strong>}{children && <p>{children}</p>}</div>{action && <div className="utp-fin-callout-action">{action}</div>}
  </div>
const dot = (date: string | null) => date ? date.replace(/-/g, '. ') + '.' : '미정'

export function FinancialLive({ projectId, project, projectError, view, canManage, reloadKey, onEditBasics, onDocs, onPlanSaved }: {
  projectId: string; project: ProjectOverviewDetail | null; projectError?: string; view: FinancialView; canManage: boolean; reloadKey: number
  onEditBasics?: () => void; onDocs: () => void; onPlanSaved: () => void
}) {
  const [result, setResult] = useState<FinancialData | null>(null)
  const [failure, setFailure] = useState('')
  const [reload, setReload] = useState(0)
  const [detail, setDetail] = useState<Invoice | null>(null)
  const [planOpen, setPlanOpen] = useState(false)
  const [receipt, setReceipt] = useState<string | null>(null)
  const [basisOpen, setBasisOpen] = useState(false)
  useEffect(() => {
    const controller = new AbortController(); setResult(null); setFailure('')
    void (async () => {
      const [invoices, changes, marginResult, plan, financialChanges] = await Promise.all([
        api<Invoice[]>(`/api/v1/billing/projects/${encodeURIComponent(projectId)}/invoices`, { signal: controller.signal }),
        listChangeRequests(projectId, controller.signal),
        getProjectBudget(projectId, controller.signal).then((data) => ({ data, error: '' })).catch((error) => ({ data: null, error: errorMessage(error) })),
        getSettlementPlan(projectId, controller.signal), getFinancialChanges(projectId, controller.signal),
      ])
      const rows: BudgetRow[] = []
      // 동시 요청 수를 4로 묶는다. 한 행이 실패해도 0원이 아니라 그 행에 '조회 실패'로 남긴다
      for (let index = 0; index < changes.length && !controller.signal.aborted; index += 4) {
        rows.push(...await Promise.all(changes.slice(index, index + 4).map(async (request) => {
          if (!request.reviewVersionId) return { request, summary: null }
          try { return { request, summary: await getEstimateSummary(request.reviewVersionId, controller.signal) } } catch (error) { return { request, summary: null, error: errorMessage(error) } }
        })))
      }
      if (!controller.signal.aborted) setResult({ invoices, rows, plan, financialChanges, margin: marginResult.data, marginError: marginResult.error })
    })().catch((error) => { if (!controller.signal.aborted) setFailure(errorMessage(error)) })
    return () => controller.abort()
  }, [projectId, reload, reloadKey])
  const retry = () => setReload((n) => n + 1)
  const currency = project?.projectCurrency ?? 'KRW'
  const basis = result?.margin?.basis, basisStale = result?.margin?.status === 'BASIS_STALE'
  const effectiveRevenue = basis && !basisStale ? basis.contractRevenue : null
  const ratio = !basisStale && !result?.marginError ? result?.margin?.beforeRatio : null
  const marginBase = numeric(ratio) === null ? null : numeric(effectiveRevenue)
  const marginDesc = marginBase === null ? '협의 중인 변경 미반영' : `유효 계약금액 ${amount(marginBase, result?.margin?.currency)} (VAT 별도) · 협의 중인 변경 미반영`
  const contractMissing = project != null && project.contractAmount == null
  const title = view === 'budget' ? '예산' : '정산'
  const desc = view === 'budget' ? '계약 금액과 고객 합의가 확인된 변경 요청을 기준으로 예상 원가와 마진을 확인해요. 협의 중인 금액은 따로 표시해요.' : '계약 조건의 청구 회차와 고객 합의가 확인된 변경 금액의 청구·입금 상태를 확인해요.'
  const unsupported = result?.margin?.status === 'UNSUPPORTED_CONTRACT'
  const noPlan = !!result && result.plan.rows.length === 0
  const basisAction = view === 'budget' && canManage && result?.margin && !contractMissing
    ? unsupported ? <span className="utp-muted">예상 원가·마진 기준은 현재 원화 도급 계약에서 등록할 수 있어요.</span>
      : <UtButton size="sm" onClick={() => setBasisOpen(true)}>{result.margin.basis ? '예산 기준 수정' : '예산 기준 등록'}</UtButton>
    : undefined

  return <>
    <section className="ut-section utp-section" aria-label={title}>
      <SectionHead title={title} desc={desc}>{basisAction}</SectionHead>
      {failure || projectError ? <div className="ut-table-wrap"><StateBox kind="error" title={`${title} 정보를 불러오지 못했어요`} desc={`다시 불러오기 전에는 금액을 0으로 보지 않아요. ${failure || projectError}`} action="다시 불러오기" onAction={retry} /></div>
        : !result || !project ? <StateBox kind="loading" title={`${title} 정보를 불러오고 있어요`} />
        : contractMissing ? <div className="ut-table-wrap"><StateBox kind="empty" title="계약 금액이 등록되지 않았어요" desc="프로젝트 기본 정보에서 계약 금액을 확인해 주세요. 금액이 없으면 예상 원가와 마진을 계산하지 않아요." />
          <div className="utp-fin-empty-actions">{onEditBasics && <UtButton variant="primary" size="sm" onClick={onEditBasics}>기본 정보 확인</UtButton>}<UtButton size="sm" onClick={onDocs}>계약 문서 보기</UtButton></div></div>
        : view === 'budget' ? <>
          <div className="utp-metrics">
            <Metric label="원계약 금액" value={amount(project.contractAmount, currency)} desc={project.currentBaseline ? `기준선 v${project.currentBaseline.baselineVersionNo} · VAT 별도` : 'VAT 별도'} />
            <Metric label="확정 변경 금액" value={amount(result.plan.confirmedChangeAmount, currency)} muted={numeric(result.plan.confirmedChangeAmount) === null} desc="등록된 최종 합의 기준" />
            <Metric label="예상 총원가" value={basisStale ? '재확인 필요' : amount(basis?.expectedDirectCost, currency)} muted={basisStale || !basis} desc={basis ? `원가 기준일 ${yearDate(basis.asOf)}` : '원가 기준 미등록'} />
            <Metric label="예상 마진" value={basisStale ? '재확인 필요' : percent(ratio)} muted={basisStale || numeric(ratio) === null} desc={marginDesc} />
          </div>
          {result.marginError && <p className="utp-field-error" role="alert">예상 원가·마진 조회 실패 · {result.marginError} <button type="button" className="utp-link" onClick={retry}>다시 시도</button></p>}
        </> : <>
          <div className="utp-metrics">
            <Metric label="정산 대상 총액" value={amount(result.plan.targetAmount ?? effectiveRevenue, currency)} muted={numeric(result.plan.targetAmount ?? effectiveRevenue) === null} desc={effectiveRevenue == null ? '유효 계약금액 확인 필요' : '최종 합의를 포함한 유효 계약금액'} />
            {/* 08-6-10: 정산 일정이 없으면 청구 집계는 확인 불가('—')로 두고 서버 값을 쓰지 않는다 */}
            <Metric label="청구 완료" value={noPlan ? '—' : amount(result.plan.issuedAmount, currency)} muted={noPlan || numeric(result.plan.issuedAmount) === null} desc="발행된 청구 기록 기준" />
            <Metric label="입금 대기" value={noPlan ? '—' : amount(result.plan.awaitingReceipt, currency)} muted={noPlan || numeric(result.plan.awaitingReceipt) === null} desc="발행 후 입금 미확인" />
            <Metric label="청구 예정" value={noPlan ? '—' : amount(result.plan.plannedBilling, currency)} muted={noPlan || numeric(result.plan.plannedBilling) === null} desc="아직 청구하지 않은 회차 합계" />
          </div>
          {settlementDisplayState(result.plan) === 'mismatch' && <Callout tone="warning" title="정산 일정 합계가 정산 대상 총액과 달라요"
            action={canManage ? <button type="button" className="utp-text-button" onClick={() => setPlanOpen(true)}>금액 확인</button> : undefined}>
            회차 합계 {amount(result.plan.plannedAmount, currency)} · 정산 대상 {amount(result.plan.targetAmount, currency)}{result.plan.difference != null && ` · 차이 ${amount(result.plan.difference, currency)}`}. 확인 전까지 청구 예정 금액을 확정하지 않아요.</Callout>}
        </>}
    </section>

    {result && project && !contractMissing && !failure && view === 'budget' && <>
      <section className="ut-section utp-section" aria-label="원가 집행">
        <SectionHead title="원가 집행" desc={`실제 투입 — / 예상 총원가 ${amount(basis?.expectedDirectCost, currency)}`} />
        <p className="utp-fin-note"><Info size={16} strokeWidth={1.5} aria-hidden="true" />프로젝트 전체의 실제 투입 원가 집계가 연결되면 집행률을 표시해요. 청구 금액과 별도로 관리돼요.</p>
      </section>
      <section className="ut-section utp-section" aria-label="변경 요청별 예산 영향">
        <SectionHead title="변경 요청별 예산 영향" desc={`확정 합의 · 고객 합의 총액 ${amount(result.plan.confirmedChangeAmount, currency)} · 협의 중인 견적은 확정 합계에 포함하지 않아요.`} />
        <div className="ut-table-wrap"><table className="ut-table utp-table utp-fin-table">
          <colgroup><col /><col style={{ width: 120 }} /><col style={{ width: 148 }} /><col style={{ width: 120 }} /><col style={{ width: 88 }} /><col style={{ width: 120 }} /><col style={{ width: 120 }} /></colgroup>
          <thead><tr><th>변경 요청</th><th>처리 방향</th><th className="num">청구액</th><th className="num">예상 원가</th><th className="num">마진</th><th>고객 협의</th><th>예산 반영</th></tr></thead>
          <tbody>{result.rows.map((row) => {
            const confirmed = result.financialChanges.filter((f) => f.requestId === row.request.changeRequestId)
            const finalized = confirmed.length === 1 ? confirmed[0] : null
            const rowCurrency = finalized?.currency || row.summary?.currency || currency
            const included = budgetIncluded(result.margin, confirmed.map((item) => item.agreementId))
            return <tr key={row.request.changeRequestId}>
              <td><strong>{row.request.aiTitle || row.request.title}</strong><small>{row.request.crNumber}</small></td>
              <td>{finalized?.decision === 'FREE' ? '무상 처리' : row.summary?.lines.length ? '추가 비용 협의' : '미산정'}</td>
              <td className="num">{(() => { const value = finalized?.agreedAmount ?? (confirmed.length ? null : row.summary?.supplyAmount); return `${amount(value, rowCurrency)}${!confirmed.length && numeric(value) !== null ? ' (잠정)' : ''}` })()}</td>
              <td className="num">{row.error ? '조회 실패' : amount(confirmed.length ? finalized?.estimatedCost : row.summary?.totalCost, rowCurrency)}</td>
              <td className="num">{confirmed.length ? '—' : percent(row.summary?.pricing?.profit_ratio)}</td>
              <td>{confirmed.length ? <Tag tone="success">합의 확인 {confirmed.length}건</Tag> : <Tag>협의 중</Tag>}</td>
              <td>{included ? <Tag tone="brand">반영됨</Tag> : confirmed.length ? <Tag tone="warning">기준 반영 확인 필요</Tag> : <Tag>미반영</Tag>}</td>
            </tr>
          })}
          {!result.rows.length && <tr><td colSpan={7} className="utp-fin-empty">등록된 변경 요청이 없어요.</td></tr>}</tbody>
        </table></div>
      </section>
    </>}

    {result && project && !contractMissing && !failure && view === 'settlement' && <>
      <section className="ut-section utp-section" aria-label="정산 일정">
        <SectionHead title="정산 일정" count={result.plan.rows.length || undefined} />
        {!result.plan.rows.length ? <div className="ut-table-wrap"><StateBox kind="empty" title="등록된 정산 일정이 없어요" desc="계약 조건의 청구 회차를 등록하면 청구 예정과 입금 상태를 확인할 수 있어요."
          action={canManage ? '정산 일정 등록' : undefined} onAction={canManage ? () => setPlanOpen(true) : undefined} /></div>
          : <div className="ut-table-wrap"><table className="ut-table utp-table utp-fin-table">
            <colgroup><col style={{ width: 80 }} /><col /><col style={{ width: 180 }} /><col style={{ width: 148 }} /><col style={{ width: 128 }} /><col style={{ width: 172 }} /><col style={{ width: 88 }} /></colgroup>
            <thead><tr><th>회차</th><th>구분</th><th>청구 기준</th><th className="num">청구 금액</th><th>청구일</th><th>상태</th><th aria-label="상세" /></tr></thead>
            <tbody>{result.plan.rows.map((row) => {
              const invoice = result.invoices.find((i) => i.id === row.invoiceId), paid = result.plan.receipts.find((r) => r.invoiceId === row.invoiceId)
              return <tr key={row.id}><td>{row.installment}</td><td>{row.name}</td><td>{row.basis}</td><td className="num">{amount(row.amount, currency)}</td><td>{dot(row.billingDate)}</td>
                <td>{paid ? <Tag tone="success">입금 확인</Tag> : invoice?.status === 'ISSUED' ? <Tag tone="brand">청구 완료 · 입금 대기</Tag> : <Tag>청구 예정</Tag>}</td>
                <td className="num">{invoice ? <button type="button" className="utp-link" onClick={() => setDetail(invoice)}>상세</button> : canManage ? <button type="button" className="utp-link" onClick={() => setPlanOpen(true)}>상세</button> : null}</td></tr>
            })}</tbody>
          </table></div>}
      </section>
      <Callout tone="info" title="협의 중인 변경은 정산 대상에 포함하지 않아요">고객 합의가 확인되면 정산 대상에 추가할 수 있어요. 견적서 저장이나 발송만으로는 추가되지 않아요.</Callout>
    </>}

    {canManage && planOpen && result && <SettlementPlanLive projectId={projectId} current={result.plan} invoices={result.invoices} onClose={() => setPlanOpen(false)} onSaved={() => { setPlanOpen(false); retry(); onPlanSaved() }} />}
    {canManage && basisOpen && result?.margin && <BasisDialog projectId={projectId} current={result.margin} contractAmount={project?.contractAmount ?? null} onClose={() => setBasisOpen(false)} onSaved={() => { setBasisOpen(false); retry() }} />}
    {detail && <UtModal title={detail.description || '청구 상세'} onClose={() => setDetail(null)} width={440}
      footer={<>{!result?.plan.receipts.find((r) => r.invoiceId === detail.id) && canManage && detail.status === 'ISSUED' && result?.plan.rows.some((r) => r.invoiceId === detail.id)
        && <UtButton variant="primary" onClick={() => { setReceipt(detail.id); setDetail(null) }}>입금 확인</UtButton>}<UtButton onClick={() => setDetail(null)}>닫기</UtButton></>}>
      <dl className="utp-fin-values"><dt>공급가액</dt><dd>{amount(detail.subtotal, currency)}</dd><dt>부가세</dt><dd>{amount(detail.tax, currency)}</dd><dt>총액</dt><dd>{amount(detail.total, currency)}</dd>
        <dt>청구일</dt><dd>{detail.billingDate || '미등록'}</dd><dt>지급 기한</dt><dd>{detail.dueDate || '미등록'}</dd>
        {result?.plan.receipts.find((r) => r.invoiceId === detail.id) && <><dt>입금일</dt><dd>{result.plan.receipts.find((r) => r.invoiceId === detail.id)?.receivedAt}</dd></>}</dl>
    </UtModal>}
    {canManage && receipt && <ReceiptModal projectId={projectId} invoiceId={receipt} onClose={() => setReceipt(null)} onSaved={() => { setReceipt(null); retry() }} />}
  </>
}

/** 예산 기준 등록·수정 (기존 BudgetBasisSettings와 같은 검증·저장) */
function BasisDialog({ projectId, current, contractAmount, onClose, onSaved }: { projectId: string; current: MarginPreview; contractAmount: number | null; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState(today())
  const [revenue, setRevenue] = useState(String(current.basis?.contractRevenue ?? contractAmount ?? ''))
  const [cost, setCost] = useState(String(current.basis?.expectedDirectCost ?? ''))
  const [checked, setChecked] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const title = current.basis ? '예산 기준 수정' : '예산 기준 등록'
  const submit = () => {
    if (saving) return
    const r = revenue.trim(), c = cost.trim()
    if (!date) { setError('기준일을 입력해 주세요.'); return }
    if (!/^\d{1,16}(\.\d{1,2})?$/.test(r) || !/^\d{1,16}(\.\d{1,2})?$/.test(c)) { setError('금액은 소수점 두 자리 이하의 0 이상 숫자로 입력해 주세요.'); return }
    if (current.agreements.length > 0 && !checked) { setError('확정 합의를 모두 반영했는지 확인해 주세요.'); return }
    setSaving(true); setError('')
    void saveMarginBasis(projectId, { expectedRevision: current.basis?.revision ?? 0, asOf: date, contractRevenue: r, expectedDirectCost: c, includedAgreementIds: current.agreements.map((a) => a.agreementId) })
      .then(onSaved).catch((reason) => setError(errorMessage(reason))).finally(() => setSaving(false))
  }
  return <UtModal title={title} onClose={() => { if (!saving) onClose() }} width={480}
    footer={<><UtButton disabled={saving} onClick={onClose}>취소</UtButton><UtButton variant="primary" disabled={saving} onClick={submit}>{saving ? '저장 중…' : '저장'}</UtButton></>}>
    <form className="utp-modal-stack" onSubmit={(event) => { event.preventDefault(); submit() }}>
      <p className="utp-muted">확정된 고객 합의를 모두 포함한 계약 매출과 예상 총원가를 입력해요. 실제 집행 원가나 AI 추정값이 자동으로 저장되지는 않아요.</p>
      <fieldset className="utp-fieldset" disabled={saving}>
        <label className="utp-field"><span>기준일</span><input className="utp-select-field" type="date" required min={current.basis?.asOf} max={today()} value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label className="utp-field"><span>유효 계약 매출 (KRW · VAT 별도)</span><input className="utp-select-field" inputMode="decimal" value={revenue} onChange={(event) => setRevenue(event.target.value)} /></label>
        <label className="utp-field"><span>예상 총원가 (KRW)</span><input className="utp-select-field" inputMode="decimal" value={cost} onChange={(event) => setCost(event.target.value)} /></label>
        {current.agreements.length > 0 && <label className="utp-check-line"><input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />확정 합의 {current.agreements.length}건을 입력한 매출·원가와 기준일에 모두 반영했어요.</label>}
      </fieldset>
      {error && <p className="utp-field-error" role="alert">{error}</p>}
      <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
    </form>
  </UtModal>
}
