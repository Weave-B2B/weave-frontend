import { BudgetBasisSettings, budgetIncluded } from './BudgetBasisSettings'
import { CalendarDays, Github, Mail, FileText } from 'lucide-react'
import { useEffect, useState, type ComponentType } from 'react'
import { api, errorMessage } from '../../shared/api/client'
import { listChangeRequests, type ChangeRequestListItem } from '../requests/api/changeRequests'
import { getEstimateSummary, type EstimateSummaryResponse } from '../agreements/api/estimateAgreement'
import { getProjectMargin, getProjectBudget, type MarginPreview } from './api/projectMargin'
import type { ProjectDetailData } from '../projects/api/projects'
import { getSettlementPlan, saveSettlementPlan, getFinancialChanges, confirmSettlementReceipt, type FinancialChange, type SettlementPlan, type SettlementRow } from './api/settlement'
import { settlementDisplayState } from '../ai-workspace/impactViewState'
import { Modal } from '../../components/Modal'
import { amount, numeric, percent } from '../ai-workspace/impactFormat'
import { ImpactMetric } from '../ai-workspace/ImpactMetric'

type Invoice = { id: string; status: 'DRAFT' | 'ISSUED'; description: string | null; subtotal: number; tax: number; total: number; billingDate: string | null; dueDate: string | null }
type BudgetRow = { request: ChangeRequestListItem; summary: EstimateSummaryResponse | null; error?: string }
type FinancialData = { invoices: Invoice[]; margin: MarginPreview | null; rows: BudgetRow[]; plan: SettlementPlan; financialChanges: FinancialChange[]; marginError?: string }

/** All amounts come from the backend. A draft invoice is never a customer agreement or receipt. */
export function ProjectFinancialView({ projectId, requestId, project, view, setView, onProjectBack, onRequestInbox, onDocuments, embedded = false, canManage = true, PlanDialog }: {
  /** 새 디자인 화면이 정산 일정 창을 바꿔 끼울 때. 저장 로직은 같은 saveSettlementPlan */
  PlanDialog?: ComponentType<{ projectId: string; current: SettlementPlan; invoices: Invoice[]; onClose: () => void; onSaved: () => void }>
  embedded?: boolean; canManage?: boolean
  projectId: string; requestId: string; project: { data: ProjectDetailData | null; loading: boolean; error: string }; view: 'budget' | 'settlement'; setView: (view: 'budget' | 'settlement') => void
  onProjectBack: () => void; onRequestInbox: () => void; onDocuments: () => void
}) {
  const [result, setResult] = useState<FinancialData | null>(null), [failure, setFailure] = useState(''), [reload, setReload] = useState(0)
  const [detail, setDetail] = useState<Invoice | null>(null)
  const [planOpen,setPlanOpen]=useState(false),[receiptOpen,setReceiptOpen]=useState<string|null>(null),[writing,setWriting]=useState(false),[writeError,setWriteError]=useState('')
  useEffect(() => {
    const controller = new AbortController(); setResult(null); setFailure('')
    void (async () => {
      const [invoices, changes, marginResult, plan, financialChanges] = await Promise.all([
        api<Invoice[]>(`/api/v1/billing/projects/${encodeURIComponent(projectId)}/invoices`, { signal: controller.signal }),
        listChangeRequests(projectId, controller.signal),
        (embedded ? getProjectBudget(projectId, controller.signal) : getProjectMargin(projectId, requestId, null, false, controller.signal)).then(data => ({ data, error: '' })).catch(error => ({ data: null, error: errorMessage(error) })),
        getSettlementPlan(projectId,controller.signal), getFinancialChanges(projectId,controller.signal),
      ])
      const rows: BudgetRow[] = []
      // Bound request concurrency; one failure remains visible on its row rather than becoming a zero cost.
      for (let index = 0; index < changes.length && !controller.signal.aborted; index += 4) {
        rows.push(...await Promise.all(changes.slice(index, index + 4).map(async request => {
          if (!request.reviewVersionId) return { request, summary: null }
          try { return { request, summary: await getEstimateSummary(request.reviewVersionId, controller.signal) } }
          catch (error) { return { request, summary: null, error: errorMessage(error) } }
        })))
      }
      if (!controller.signal.aborted) setResult({ invoices, rows, plan, financialChanges, margin: marginResult.data, marginError: marginResult.error })
    })().catch(error => { if (!controller.signal.aborted) setFailure(errorMessage(error)) })
    return () => controller.abort()
  }, [projectId, requestId, reload, embedded])
  const p = project.data, currency = p?.projectCurrency ?? 'KRW'
  const basis = result?.margin?.basis, basisStale = result?.margin?.status === 'BASIS_STALE'
  const effectiveRevenue = basis && !basisStale ? basis.contractRevenue : null
  const budgetMarginRatio = !basisStale && !result?.marginError ? result?.margin?.beforeRatio : null
  const marginBasisAmount = numeric(budgetMarginRatio) === null ? null : numeric(effectiveRevenue)
  const marginDetail = marginBasisAmount === null ? '협의 중인 변경 미반영'
    : `유효 계약금액 ${amount(marginBasisAmount,result?.margin?.currency)} (VAT 별도) · 협의 중인 변경 미반영`
  const contractMissing = p != null && p.contractAmount == null
  const retry = () => setReload(n => n + 1)
  return <>
    {!embedded && <><header className="wv-final-impact__header"><div><h1>{p?.projectName ?? '프로젝트'}</h1><p className="wv-final-impact__actions"><Mail size={16} aria-label="메일 연동 정보" /><FileText size={16} aria-label="문서 연동 정보" /><Github size={16} aria-label="Git 연동 정보" /></p></div><span className="wv-final-impact__actions"><CalendarDays size={16} />{p?.startDate || '시작일 미등록'} – {p?.endDate || '종료일 미등록'}</span></header>
    <dl className="wv-final-impact__metrics"><ImpactMetric title="청구 제외 시간" value="—" detail="실적 집계 미연결" /><ImpactMetric title="지연된 작업" value="—" detail="현재 작업 일정 기준 필요" /><ImpactMetric title="실제 비용" value="—" detail="실제 투입 원가 집계 미연결" /><ImpactMetric title="최종 예상 비용" value={basisStale ? '재확인 필요' : amount(basis?.expectedDirectCost,currency)} /></dl>
    <nav className="wv-final-impact__tabs" aria-label="프로젝트 메뉴"><button onClick={onProjectBack}>개요</button><button onClick={onProjectBack}>작업·일정</button><button onClick={onRequestInbox}>변경 요청</button><button onClick={onProjectBack}>제안·합의</button><button className="is-active" onClick={()=>setView('budget')}>예산·정산</button><button onClick={onDocuments}>문서</button><button onClick={onProjectBack}>멤버</button></nav></>}
    <nav className="wv-final-impact__tabs is-subtabs" aria-label="예산·정산"><button type="button" className={view==='budget'?'is-active':''} aria-current={view==='budget'?'page':undefined} onClick={()=>setView('budget')}>예산</button><button type="button" className={view==='settlement'?'is-active':''} aria-current={view==='settlement'?'page':undefined} onClick={()=>setView('settlement')}>정산</button></nav>
    <section className="wv-final-impact__financial"><h2>{view==='budget'?'예산':'정산'}</h2><p className="wv-final-impact__muted">{view==='budget'?'계약 금액과 고객 합의가 확인된 변경 요청을 기준으로 예상 원가와 마진을 확인합니다. 협의 중인 금액은 따로 표시합니다.':'계약 조건의 청구 회차와 고객 합의가 확인된 변경 금액의 청구·입금 상태를 확인합니다.'}</p>
    {failure || project.error ? <div className="wv-final-impact__banner is-error" role="alert"><strong>{view==='budget'?'예산':'정산'} 정보를 불러오지 못했습니다</strong><p>{failure || project.error}</p><button onClick={retry}>다시 시도</button></div>
    : !result || project.loading ? <p role="status">{view==='budget'?'예산':'정산'} 정보를 불러오는 중입니다…</p>
    : contractMissing ? <div className="wv-final-impact__banner"><strong>계약 금액이 등록되지 않았습니다</strong><p>프로젝트 기본 정보에서 계약 금액을 확인해 주세요.</p><button onClick={onProjectBack}>기본 정보 확인</button><button onClick={onDocuments}>계약 문서 보기</button></div>
    : <>
      {view==='budget' ? <>
        {canManage && result.margin && <BudgetBasisSettings projectId={projectId} current={result.margin} contractAmount={p?.contractAmount??null} onSaved={retry}/>}
        <dl className="wv-final-impact__metrics"><ImpactMetric title="원계약 금액" value={amount(p?.contractAmount,currency)} detail={p?.currentBaseline?`기준선 v${p.currentBaseline.baselineVersionNo} · VAT 별도`:undefined} /><ImpactMetric title="확정 변경 금액" value={amount(result.plan.confirmedChangeAmount,currency)} detail="등록된 최종 합의 기준" /><ImpactMetric title="예상 총원가" value={basisStale?'재확인 필요':amount(basis?.expectedDirectCost,currency)} detail={basis?`원가 기준일 ${basis.asOf}`:'원가 기준 미등록'} /><ImpactMetric title="예상 마진" value={basisStale?'재확인 필요':percent(budgetMarginRatio)} detail={marginDetail} /></dl>
        {result.marginError && <p role="alert">예상 원가·마진 조회 실패 · {result.marginError}<button onClick={retry}>다시 시도</button></p>}
        <div className="wv-final-impact__section-head"><h2>원가 집행</h2><span>실제 투입 — / 예상 총원가 {amount(basis?.expectedDirectCost,currency)}</span></div><div className="wv-final-impact__progress is-unavailable" aria-label="원가 집행률 미집계" /><p className="wv-final-impact__muted">프로젝트 전체의 실제 투입 원가 집계가 연결되면 집행률을 표시합니다. 청구 금액과 별도로 관리됩니다.</p>
        <div className="wv-final-impact__section-head"><h2>변경 요청별 예산 영향</h2></div><div className="wv-final-impact__table-scroll"><table className="wv-final-impact__table"><thead><tr><th>변경 요청</th><th>처리 방향</th><th>청구액</th><th>예상 원가</th><th>마진</th><th>고객 협의</th><th>예산 반영</th></tr></thead><tbody>
          {result.rows.map(row=>{const confirmed=result.financialChanges.filter(f=>f.requestId===row.request.changeRequestId);const finalized=confirmed.length===1?confirmed[0]:null;const rowCurrency=finalized?.currency || row.summary?.currency || currency;return <tr key={row.request.changeRequestId}><th scope="row"><small>{row.request.crNumber}</small>{row.request.aiTitle||row.request.title}</th><td>{finalized?.decision==='FREE'?'무상 처리':row.summary?.lines.length?'추가 비용 협의':'미산정'}</td><td>{amount(finalized?.agreedAmount ?? (confirmed.length?null:row.summary?.supplyAmount),rowCurrency)}{confirmed.length?'':' (잠정)'}</td><td>{row.error?'조회 실패':amount(confirmed.length?finalized?.estimatedCost:row.summary?.totalCost,rowCurrency)}</td><td>{confirmed.length?'—':percent(row.summary?.pricing?.profit_ratio)}</td><td><span className="wv-final-impact__badge">{confirmed.length?`합의 확인 ${confirmed.length}건`:'협의 중'}</span></td><td><span className="wv-final-impact__badge">{budgetIncluded(result.margin,confirmed.map(item=>item.agreementId))?'반영됨':confirmed.length?'기준 반영 확인 필요':'미반영'}</span></td></tr>})}
          {!result.rows.length&&<tr><td colSpan={7}>등록된 변경 요청이 없습니다.</td></tr>}
        </tbody><tfoot><tr><td colSpan={7}>확정 합의 · 고객 합의 총액 {amount(result.plan.confirmedChangeAmount,currency)} · 협의 중인 견적은 확정 합계에 포함하지 않습니다.</td></tr></tfoot></table></div>
      </> : <>
        <dl className="wv-final-impact__metrics"><ImpactMetric title="정산 대상 총액" value={amount(result.plan.targetAmount??effectiveRevenue,currency)} detail={effectiveRevenue==null?'유효 계약금액 확인 필요':'최종 합의를 포함한 유효 계약금액'} /><ImpactMetric title="청구 완료" value={amount(result.plan.issuedAmount,currency)} detail="발행된 청구 기록 기준" /><ImpactMetric title="입금 대기" value={amount(result.plan.awaitingReceipt,currency)} detail="발행 후 입금 미확인" /><ImpactMetric title="청구 예정" value={amount(result.plan.plannedBilling,currency)} detail="백엔드 미청구 집계" /></dl>
        {(settlementDisplayState(result.plan)==='mismatch') && <div role="alert" className="wv-final-impact__banner is-dark"><strong>정산 일정 합계가 정산 대상 총액과 다릅니다</strong><p>회차 합계 {amount(result.plan.plannedAmount,currency)} · 정산 대상 {amount(result.plan.targetAmount,currency)}{result.plan.difference!=null&&` · 차이 ${amount(result.plan.difference,currency)}`} · 확인 전까지 청구 예정 금액을 확정하지 않습니다.</p>{canManage && <button onClick={()=>setPlanOpen(true)}>금액 확인</button>}</div>}
        <div className="wv-final-impact__section-head"><h2>정산 일정</h2>{canManage && !!result.plan.rows.length&&<button onClick={()=>setPlanOpen(true)}>정산 일정 수정</button>}</div>
        {!result.plan.rows.length ? <div className="wv-final-impact__empty-state"><strong>등록된 정산 일정이 없습니다</strong><p>계약 조건의 청구 회차를 등록하면 청구 예정과 입금 상태를 확인할 수 있습니다.</p>{canManage && <button onClick={()=>setPlanOpen(true)}>정산 일정 등록</button>}</div> : <div className="wv-final-impact__table-scroll"><table className="wv-final-impact__table"><thead><tr><th>회차</th><th>구분</th><th>청구 기준</th><th>청구 금액</th><th>청구일</th><th>상태</th><th /></tr></thead><tbody>{result.plan.rows.map(row=>{const invoice=result.invoices.find(i=>i.id===row.invoiceId), receipt=result.plan.receipts.find(r=>r.invoiceId===row.invoiceId);return <tr key={row.id}><td>{row.installment}</td><th scope="row">{row.name}</th><td>{row.basis}</td><td>{amount(row.amount,currency)}</td><td>{row.billingDate||'미정'}</td><td><span className="wv-final-impact__badge">{receipt?'입금 확인':invoice?.status==='ISSUED'?'청구 완료 · 입금 대기':'청구 예정'}</span></td><td>{invoice?<button className="is-plain" onClick={()=>setDetail(invoice)}>상세</button>:canManage ? <button className="is-plain" onClick={()=>setPlanOpen(true)}>상세</button> : null}</td></tr>})}</tbody></table></div>}
        <div className="wv-final-impact__banner is-dark"><strong>협의 중인 변경은 정산 대상에 포함하지 않습니다</strong><p>고객 합의가 확인되면 정산 대상에 추가할 수 있습니다. 견적서 저장이나 발송만으로는 추가되지 않습니다.</p></div>
      </>}
    </>}
    </section>
    {canManage && planOpen && result && PlanDialog && <PlanDialog projectId={projectId} current={result.plan} invoices={result.invoices} onClose={()=>setPlanOpen(false)} onSaved={()=>{setPlanOpen(false);retry()}} />}
    {canManage && planOpen && result && !PlanDialog && <SettlementPlanDialog projectId={projectId} current={result.plan} invoices={result.invoices} onClose={()=>setPlanOpen(false)} onSaved={()=>{setPlanOpen(false);retry()}} />}
    {canManage && receiptOpen && result && <Modal label="입금 확인" className="wv-final-impact-dialog" onClose={()=>{if(!writing)setReceiptOpen(null)}}><h2>입금을 확인할까요?</h2><p>실제 입금일과 확인 내용을 기록합니다. 고객 합의나 청구서는 변경하지 않습니다.</p><form onSubmit={event=>{event.preventDefault();const form=new FormData(event.currentTarget);setWriting(true);setWriteError('');void confirmSettlementReceipt(projectId,{expectedRevision:result.plan.revision,invoiceId:receiptOpen,receivedAt:String(form.get('date')),note:String(form.get('note'))}).then(()=>{setReceiptOpen(null);setDetail(null);retry()}).catch(error=>setWriteError(errorMessage(error))).finally(()=>setWriting(false))}}><label>실제 입금일<input name="date" type="date" required /></label><label>확인 내용<textarea name="note" required rows={3} /></label>{writeError&&<p role="alert">{writeError}</p>}<div className="wv-final-impact-dialog__actions"><button type="button" disabled={writing} onClick={()=>setReceiptOpen(null)}>취소</button><button disabled={writing}>입금 확인</button></div></form></Modal>}
    {detail&&<Modal label="청구 상세" className="wv-final-impact-dialog" onClose={()=>setDetail(null)}><h2>{detail.description||'청구 상세'}</h2><dl className="wv-final-impact__values"><div><dt>공급가액</dt><dd>{amount(detail.subtotal,currency)}</dd></div><div><dt>부가세</dt><dd>{amount(detail.tax,currency)}</dd></div><div><dt>총액</dt><dd>{amount(detail.total,currency)}</dd></div><div><dt>청구일</dt><dd>{detail.billingDate||'미등록'}</dd></div><div><dt>지급 기한</dt><dd>{detail.dueDate||'미등록'}</dd></div></dl>{result?.plan.receipts.find(r=>r.invoiceId===detail.id)?<p>입금일 {result.plan.receipts.find(r=>r.invoiceId===detail.id)?.receivedAt}</p>:canManage && detail.status==='ISSUED'&&result?.plan.rows.some(r=>r.invoiceId===detail.id)&&<button onClick={()=>{setReceiptOpen(detail.id);setDetail(null)}}>입금 확인</button>}<button onClick={()=>setDetail(null)}>닫기</button></Modal>}
  </>
}

function SettlementPlanDialog({projectId,current,invoices,onClose,onSaved}:{projectId:string;current:SettlementPlan;invoices:Invoice[];onClose:()=>void;onSaved:()=>void}) {
  const blank=():SettlementRow=>({id:crypto.randomUUID(),installment:'',name:'',basis:'',amount:0,billingDate:null,invoiceId:null})
  const [rows,setRows]=useState<SettlementRow[]>(current.rows.length?current.rows:[blank()]),[saving,setSaving]=useState(false),[error,setError]=useState('')
  const change=(id:string,patch:Partial<SettlementRow>)=>setRows(old=>old.map(r=>r.id===id?{...r,...patch}:r))
  return <Modal label="정산 일정 등록" className="wv-final-impact-dialog is-wide" onClose={()=>{if(!saving)onClose()}}><h2>정산 일정 등록</h2><p>정산 대상 총액 {amount(current.targetAmount,current.currency)} · VAT 별도</p><form onSubmit={event=>{event.preventDefault();setSaving(true);setError('');void saveSettlementPlan(projectId,{expectedRevision:current.revision,expectedContextHash:current.contextHash,rows}).then(onSaved).catch(error=>setError(errorMessage(error))).finally(()=>setSaving(false))}}>
    {rows.map((row,index)=><fieldset key={row.id} disabled={saving} className="wv-final-impact__plan-row"><legend>정산 회차 {index+1}</legend><label>회차<input required value={row.installment} onChange={e=>change(row.id,{installment:e.target.value})} placeholder="1차" /></label><label>구분<input required value={row.name} onChange={e=>change(row.id,{name:e.target.value})} placeholder="착수금" /></label><label>청구 기준<input required value={row.basis} onChange={e=>change(row.id,{basis:e.target.value})} placeholder="계약 금액의 30%" /></label><label>금액 (VAT 별도)<input required type="number" min="0" step="0.01" value={row.amount} onChange={e=>change(row.id,{amount:Number(e.target.value)})} /></label><label>청구일<input type="date" value={row.billingDate??''} onChange={e=>change(row.id,{billingDate:e.target.value||null})} /></label><label>연결 청구서<select value={row.invoiceId??''} onChange={e=>{const invoice=invoices.find(i=>i.id===e.target.value);change(row.id,{invoiceId:invoice?.id??null,...(invoice?{amount:invoice.subtotal}: {})})}}><option value="">연결 없음 · 청구 예정</option>{invoices.map(i=><option key={i.id} value={i.id}>{i.description||'청구서'} · {amount(i.subtotal,current.currency)}</option>)}</select></label><button type="button" disabled={saving||rows.length===1} onClick={()=>setRows(old=>old.filter(r=>r.id!==row.id))}>회차 삭제</button></fieldset>)}
    <button type="button" disabled={saving||rows.length>=100} onClick={()=>setRows(old=>[...old,blank()])}>회차 추가</button>{error&&<p role="alert">{error}</p>}<p className="wv-final-impact__muted">합계가 다르더라도 입력은 보존됩니다. 금액을 확인하기 전에는 청구 예정 합계를 확정하지 않습니다.</p><div className="wv-final-impact-dialog__actions"><button type="button" disabled={saving} onClick={onClose}>취소</button><button disabled={saving}>변경 저장</button></div></form></Modal>
}
