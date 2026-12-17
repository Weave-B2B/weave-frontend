import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Mail } from 'lucide-react'
import * as agreement from '../agreements/api/estimateAgreement'
import { errorMessage } from '../../shared/api/client'
import { answerOrchestration, reviewOrchestration, saveReviewQuestions, type OrchestrationView, type ReviewQuestionDto, type ReviewQuestionInput } from './api/workflow'
import { Modal } from '../../components/Modal'
import { ProposalPdfPanel } from '../agreements/ProposalPdfPanel'
import { amount, numeric, percent } from './impactFormat'
import type { FinalImpactData } from './useFinalImpactEstimate'
import { registrationMissing, proposalIsStale } from './impactViewState'
import { today } from '../../shared/lib/format'
import { amountConfirmed, costMissing } from './amountConfirm'
import { SpotlightOverlay, type SpotlightConfig } from './ai-task/SpotlightOverlay'
import { formatAssumptionEvidenceLabel } from './ai-task/WorkspaceQuestionCard'
export { ProjectFinancialView } from '../billing/ProjectFinancialView'

const PROPOSAL_ROLES: Record<string, string> = { BE: '백엔드', FE: '프런트엔드', UX: 'UX', QA: 'QA', PM: 'PM' }
const PROPOSAL_GRADES: Record<string, string> = { UNSPECIFIED: '등급 미구분', JUNIOR: '초급', MID: '중급', SENIOR: '고급' }

function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days))
  return dt.toISOString().slice(0, 10)
}

function monthEndIso(baseIso: string): string {
  const [y, m] = baseIso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m || 1, 0))
  return dt.toISOString().slice(0, 10)
}

export function ImpactCommercialTerms({ data, snapshot, showCosts, canViewCosts, canEditPricing }: {
  data: FinalImpactData; snapshot: agreement.EstimateSummaryResponse | null; showCosts: boolean; canViewCosts: boolean; canEditPricing: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [surcharge, setSurcharge] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const pricing = snapshot?.pricing, adjustments = pricing?.inputs?.request ? pricing.inputs.request.adjustments ?? { expenses_state: pricing.expenses_state || 'NOT_ENTERED' } : undefined
  const mode = adjustments?.vat_mode || (pricing?.vat_included ? 'INCLUSIVE' : numeric(pricing?.vat_ratio) === 0 ? 'EXEMPT' : 'EXCLUSIVE')
  const costLabel = canViewCosts ? '비공개' : '권한 없음'
  const save = (patch: Partial<agreement.PricingAdjustments>) => {
    if (!canEditPricing || !data.state.reviewId || !pricing?.input_hash || !adjustments) return
    void data.act('상업 조건 저장', async () => {
      await agreement.updateEstimatePricing(data.state.reviewId!, { expectedInputHash: pricing.input_hash!, adjustments: { ...adjustments, ...patch }, reason: 'PM 상업 조건 변경' })
      return '상업 조건과 최신 서버 계산을 저장했습니다. 기존 문서는 다시 검토해 주세요.'
    }).then(ok => { if (ok) setSurcharge(null) })
  }
  return <section className="wv-final-impact__panel">
    <h2>상업 조건 및 최종 금액</h2>
    {pricing?.provisional && <AmountConfirmStatus pricing={pricing} canConfirm={canEditPricing && !!adjustments && !!pricing.input_hash && !!data.state.reviewId} onConfirm={() => setConfirming(true)} />}
    <dl className="wv-final-impact__values">
      <div><dt>청구 대상 합계 (공급가액)</dt><dd>{amount(snapshot?.subtotal, snapshot?.currency)}</dd></div>
      <div><dt><button className="is-plain" type="button" disabled={!canEditPricing || !adjustments} onClick={() => setEditing(true)}>계약 할인{adjustments?.discount?.ratio != null ? ` (${adjustments.discount.ratio * 100}%)` : ''}</button></dt><dd>{amount(snapshot?.discount == null ? null : -snapshot.discount, snapshot?.currency)}</dd></div>
      <div><dt>긴급 할증 · 추가 조정</dt><dd className="wv-final-impact__inline"><label><input aria-label="긴급 할증 비율" type="number" min="0" max="100" step="1" disabled={!canEditPricing || !adjustments} value={surcharge ?? (adjustments?.surcharge_ratio ?? 0) * 100}
        onChange={e => setSurcharge(e.target.value)} onBlur={() => { if (surcharge !== null && surcharge.trim() && Number(surcharge) >= 0 && Number(surcharge) <= 100) save({ surcharge_ratio: Number(surcharge) / 100 }) }} /> %</label><span>{amount(snapshot ? pricing?.surcharge_amount ?? 0 : null, snapshot?.currency)}</span></dd></div>
      {numeric(snapshot?.contingency) !== null && snapshot?.contingency !== 0 && <div><dt>계산 정책 예비비</dt><dd>{amount(snapshot?.contingency, snapshot?.currency)}</dd></div>}
      <div className="is-emphasis"><dt>최종 제안 금액 (VAT 별도)</dt><dd>{amount(snapshot?.supplyAmount, snapshot?.currency)}</dd></div>
      <div><dt>부가세</dt><dd><fieldset className="wv-final-impact__vat" disabled={!canEditPricing || !adjustments}><legend className="wv-sr-only">부가세 처리</legend>
        {([['EXCLUSIVE','별도'],['INCLUSIVE','포함'],['EXEMPT','면세']] as const).map(([value,label]) => <label key={value}><input type="radio" name="quote-vat" value={value} checked={mode === value} onChange={() => save({ vat_mode: value })} />{label}</label>)}
      </fieldset></dd></div>
      <div><dt>최종 청구 총액 (VAT 포함)</dt><dd>{amount(snapshot?.grandTotal, snapshot?.currency)}</dd></div>
      <div><dt>건별 예상 이익 · 마진율</dt><dd>{showCosts ? `${amount(pricing?.profit, snapshot?.currency)} · ${percent(pricing?.profit_ratio)}` : costLabel}</dd></div>
    </dl><p className="wv-final-impact__muted">고객 합의 전 내부 산정입니다. 정산에서는 고객 합의가 확인된 금액만 표시됩니다.</p>
    {confirming && adjustments && pricing?.input_hash && data.state.reviewId && <AmountConfirmDialog data={data} adjustments={adjustments} reviewId={data.state.reviewId} hash={pricing.input_hash} policyStatus={pricing.policy_status} onClose={() => setConfirming(false)} />}
    {editing && adjustments && pricing?.input_hash && data.state.reviewId && <PricingDialog data={data} adjustments={adjustments} reviewId={data.state.reviewId} hash={pricing.input_hash} onClose={() => setEditing(false)} />}
  </section>
}

function AmountConfirmStatus({ pricing, canConfirm, onConfirm }: { pricing: agreement.EstimatePricing; canConfirm: boolean; onConfirm: () => void }) {
  if (amountConfirmed(pricing)) {
    const ack = pricing.policy_acknowledgement
    return <div className="wv-final-impact__banner is-info" role="status"><strong>금액 확정됨</strong>
      <p>{ack?.acknowledged_at ? `${new Date(ack.acknowledged_at).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })} 확정` : '확정'} · 금액이 바뀌면 다시 확정해야 합니다. AI 재분석은 공수를 다시 산정해 확정이 풀릴 수 있습니다.</p></div>
  }
  if (costMissing(pricing)) return <div className="wv-final-impact__banner is-warning" role="status"><strong>단가표 원가가 비어 있습니다</strong>
    <p>원가를 등록한 뒤 다시 산정해야 금액을 확정할 수 있습니다.</p></div>
  return <div className="wv-final-impact__banner is-warning" role="status"><strong>금액 확정이 필요합니다</strong>
    <p>경비와 계산 정책을 확인해야 최종 검토로 넘어갈 수 있습니다.{canConfirm ? '' : ' 승인 권한자만 확정할 수 있습니다.'}</p>
    {canConfirm && <button type="button" onClick={onConfirm}>금액 확정</button>}</div>
}

type ExpenseRow = { name: string; cost: string; billable: boolean }

function AmountConfirmDialog({ data, adjustments, reviewId, hash, policyStatus, onClose }: { data: FinalImpactData; adjustments: agreement.PricingAdjustments; reviewId: string; hash: string; policyStatus?: string | null; onClose: () => void }) {
  const entered = adjustments.expenses_state === 'ENTERED' && !!adjustments.expenses?.length
  const [mode, setMode] = useState<'NONE' | 'ENTERED' | ''>(entered ? 'ENTERED' : adjustments.expenses_state === 'CONFIRMED_NONE' ? 'NONE' : '')
  const [rows, setRows] = useState<ExpenseRow[]>(entered ? adjustments.expenses!.map(e => ({ name: e.name, cost: String(e.internal_cost ?? ''), billable: !!e.billable })) : [{ name: '', cost: '', billable: true }])
  const [ack, setAck] = useState(false), [error, setError] = useState('')
  const synthetic = !policyStatus || policyStatus !== 'CONFIRMED'
  const setRow = (i: number, patch: Partial<ExpenseRow>) => setRows(rows.map((row, j) => j === i ? { ...row, ...patch } : row))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!mode) { setError('경비가 없는지, 있는지 선택해 주세요.'); return }
    const expenses = mode === 'ENTERED' ? rows.map(r => ({ name: r.name.trim(), cost: numeric(r.cost), billable: r.billable })) : []
    if (mode === 'ENTERED' && (!expenses.length || expenses.some(e => !e.name || e.cost === null || e.cost < 0))) { setError('경비 항목명과 0 이상의 금액을 입력해 주세요.'); return }
    if (synthetic && !ack) { setError('합성 가정값으로 산정된 금액임을 확인해 주세요.'); return }
    const next: agreement.PricingAdjustments = { ...adjustments, expenses_state: mode === 'NONE' ? 'CONFIRMED_NONE' : 'ENTERED',
      expenses: mode === 'NONE' ? null : expenses.map(e => ({ name: e.name, internal_cost: e.cost!, billable: e.billable, billable_amount: e.billable ? e.cost! : 0 })) }
    const changed = JSON.stringify([adjustments.expenses_state, adjustments.expenses ?? null]) !== JSON.stringify([next.expenses_state, next.expenses ?? null])
    void data.act('금액 확정', async () => {
      let current = hash
      if (changed) {
        const updated = await agreement.updateEstimatePricing(reviewId, { expectedInputHash: hash, adjustments: next, reason: 'PM 금액 확정 · 경비 확인' })
        current = updated.pricing?.input_hash || ''
        if (!current) throw new Error('경비를 저장했지만 최신 계산을 확인하지 못했습니다. 화면을 새로고침해 주세요.')
      }
      await agreement.confirmEstimatePricing(reviewId, { expectedInputHash: current, acknowledgeSyntheticPolicy: ack || !synthetic })
      // 다시 산정하지 않고 멈춘 지점부터 이어가 최종 검토를 다시 요청한다(재산정하면 금액이 바뀌어 확정이 풀린다).
      const resumed = await data.continueAfterConfirm().then(() => true, () => false)
      return resumed ? '금액을 확정했습니다. 이어서 최종 검토 요청을 진행합니다.' : '금액을 확정했지만 작업을 이어가지 못했습니다. AI 재분석은 금액을 다시 산정하므로, 잠시 후 새로고침해 상태를 확인해 주세요.'
    }).then(ok => { if (ok) onClose() })
  }
  return <Modal label="금액 확정" className="wv-final-impact-dialog wv-amount-confirm" onClose={() => { if (!data.busy) onClose() }}><h2>금액 확정</h2>
    <form onSubmit={submit}>
      <p><strong>경비</strong></p><fieldset className="wv-amount-confirm__modes"><legend className="wv-sr-only">경비</legend>
        <label className="wv-amount-confirm__choice"><input type="radio" name="expense-mode" checked={mode === 'NONE'} onChange={() => setMode('NONE')} />경비 없음</label>
        <label className="wv-amount-confirm__choice"><input type="radio" name="expense-mode" checked={mode === 'ENTERED'} onChange={() => setMode('ENTERED')} />경비 입력</label>
      </fieldset>
      {mode === 'ENTERED' && <div>{rows.map((row, i) => <div key={i} className="wv-amount-confirm__expense">
        <input aria-label={`경비 ${i + 1} 항목명`} placeholder="항목명 (예: 출장비)" value={row.name} onChange={e => setRow(i, { name: e.target.value })} />
        <input aria-label={`경비 ${i + 1} 금액`} type="number" min="0" step="1" placeholder="금액" value={row.cost} onChange={e => setRow(i, { cost: e.target.value })} />
        <label className="wv-amount-confirm__choice"><input type="checkbox" checked={row.billable} onChange={e => setRow(i, { billable: e.target.checked })} />고객 청구</label>
        {rows.length > 1 && <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))}>삭제</button>}
      </div>)}<button type="button" className="is-plain" onClick={() => setRows([...rows, { name: '', cost: '', billable: true }])}>경비 추가</button></div>}
      {synthetic && <label className="wv-amount-confirm__choice"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} />합성 가정값(확정되지 않은 계산 정책)으로 산정된 금액임을 확인합니다</label>}
      <p className="wv-final-impact__muted">확정한 사람과 시각이 기록됩니다. 이후 금액이 바뀌면 다시 확정해야 합니다.</p>
      {(error || data.actionError) && <p role="alert">{error || data.actionError}</p>}
      <div className="wv-final-impact-dialog__actions"><button type="button" disabled={data.busy} onClick={onClose}>취소</button><button disabled={data.busy}>확정</button></div>
    </form></Modal>
}

function PricingDialog({ data, adjustments, reviewId, hash, onClose }: { data: FinalImpactData; adjustments: agreement.PricingAdjustments; reviewId: string; hash: string; onClose: () => void }) {
  const [mode,setMode] = useState(adjustments.discount?.amount == null ? 'ratio' : 'amount')
  const [value,setValue] = useState(String(adjustments.discount?.amount ?? (adjustments.discount?.ratio ?? 0) * 100))
  const [reason,setReason] = useState(''), [error,setError] = useState('')
  return <Modal label="계약 할인 수정" className="wv-final-impact-dialog" onClose={() => { if (!data.busy) onClose() }}><h2>계약 할인 수정</h2>
    <form onSubmit={event => { event.preventDefault(); const n=numeric(value); if (n===null || n<0 || (mode==='ratio' && n>100) || !reason.trim()) {setError('유효한 할인 값과 변경 사유를 입력해 주세요.');return}
      void data.act('할인 저장',async()=>{await agreement.updateEstimatePricing(reviewId,{expectedInputHash:hash,reason:reason.trim(),adjustments:{...adjustments,discount:mode==='ratio'?{ratio:n/100}:{amount:n}}});return '할인 조건을 저장했습니다.'}).then(ok=>{if(ok)onClose()}) }}>
      <label>할인 방식<select value={mode} onChange={e=>{setMode(e.target.value);setValue('')}}><option value="ratio">할인율 (%)</option><option value="amount">할인 금액</option></select></label>
      <label>할인 값<input type="number" min="0" step="any" required value={value} onChange={e=>setValue(e.target.value)} /></label>
      <label>변경 사유<input required value={reason} onChange={e=>setReason(e.target.value)} /></label>
      {(error||data.actionError)&&<p role="alert">{error||data.actionError}</p>}
      <div className="wv-final-impact-dialog__actions"><button type="button" disabled={data.busy} onClick={onClose}>취소</button><button disabled={data.busy}>변경 저장</button></div>
    </form></Modal>
}

const autoSaveAction = '견적서 자동 저장'
const confirmAndMailAction = '견적 확정 및 메일 작성'
const requestReviewAction = '내부 승인 요청'

export function ImpactProposalDraft({ data,title,schedule,canUseCurrent,canApprove,showImpact,supervisor,onOpenReplyMail,initialGuide }: {
  data: FinalImpactData; title: string; schedule: string; canUseCurrent: boolean; canApprove: boolean; showImpact: () => void; supervisor: OrchestrationView | null
  onOpenReplyMail?: () => void
  initialGuide?: string | null
}) {
  const model = data.proposal.data?.reviewId===data.state.reviewId ? data.proposal.data : null
  const proposal=model?.proposal, snapshot=data.state.summary, hash=snapshot?.pricing?.input_hash, price=snapshot?.supplyAmount
  const stale=proposalIsStale(proposal,hash,price,!!data.state.loadError)
  const approval=model?.approval
  const needsReanalysis = Boolean(data.state.request?.value?.needsReanalysis)
  const pending=!stale && approval?.internalApprovalStatus==='PENDING' && approval.approvedContentHash===proposal?.contentHash
  const approved=!stale && approval?.internalApprovalStatus==='APPROVED' && approval.approvedContentHash===proposal?.contentHash
  const [draft,setDraft]=useState<agreement.RegistrationDetails & {body:string}|null>(null)
  const [newVersion,setNewVersion]=useState(false)
  const defaultRecipient = '고객사 담당자'
  const values=draft ?? {
    title:proposal?.registrationDetails?.title?.trim() ? proposal.registrationDetails.title : title,
    recipient:proposal?.registrationDetails?.recipient?.trim() ? proposal.registrationDetails.recipient : defaultRecipient,
    validUntil:proposal?.registrationDetails?.validUntil || addDaysIso(today(), 14),
    deliveryImpact:proposal?.registrationDetails?.deliveryImpact?.trim() ? proposal.registrationDetails.deliveryImpact : schedule,
    body:proposal?.proposalText ?? supervisor?.documents?.agreement?.body ?? '',
  }
  const change=(key:keyof typeof values,value:string)=>setDraft({...values,[key]:value})
  const [validation,setValidation]=useState(false), [dialog,setDialog]=useState<'review'|'compare'|'approve'|null>(null)
  const [approvalReason,setApprovalReason]=useState('')
  const [reviewers,setReviewers]=useState<{companyMemberId:string;memberName:string}[]>([]),[reviewer,setReviewer]=useState(''),[memo,setMemo]=useState(''),[reviewerError,setReviewerError]=useState('')
  const savedForReview = useRef<Pick<agreement.ProposalResponse, 'proposalVersionId' | 'contentHash'> | null>(null)
  const writable=canUseCurrent && data.state.reviewStatus==='FROZEN' && !pending && (!approved || newVersion) && (proposal?.status!=='DELIVERED' || newVersion) && !data.proposal.loading && !data.proposal.error
  const missing=registrationMissing(values,today())
  const draftSaveFailed = data.actionError.startsWith(`${autoSaveAction} 실패 · `)
  const reviewRequestFailed = data.actionError.startsWith(`${requestReviewAction} 실패 · `)
  useEffect(()=>{
    if(dialog!=='review'||!data.state.reviewId)return
    const controller=new AbortController(); setReviewerError('')
    agreement.listEstimateReviewers(data.state.reviewId,controller.signal).then(rows=>{if(!controller.signal.aborted){setReviewers(rows);setReviewer(rows[0]?.companyMemberId??'')}}).catch(error=>{if(!controller.signal.aborted)setReviewerError(errorMessage(error))})
    return()=>controller.abort()
  },[dialog,data.state.reviewId])
  const persist=async()=>{
    if(!data.state.reviewId||!hash||price==null)throw new Error('최신 산정 결과가 필요합니다.')
    const {body,...details}=values
    const payload={proposalText:body.trim()||`${values.title}\n${values.deliveryImpact}`,proposedAmount:price,currency:snapshot?.currency??'KRW',registrationDetails:details,calculationSnapshotHash:hash}
    return proposal && !newVersion ? agreement.updateProposalDraft(proposal.proposalVersionId,{...payload,expectedContentHash:proposal.contentHash}) : agreement.createProposal({...payload,reviewVersionId:data.state.reviewId})
  }
  const writeBlockedReason = needsReanalysis
    ? '요청 내용 또는 기준 문서가 변경되어 재분석이 필요합니다. 영향 산정 화면에서 재분석을 먼저 진행해 주세요.'
    : stale
      ? '산정이 변경되었습니다. 변경 비교 후 현재 산정을 먼저 반영해 주세요.'
    : data.proposal.loading
      ? '견적서 정보를 불러오는 중입니다. 잠시 후 다시 시도해 주세요.'
      : data.proposal.error
        ? '견적서 조회에 실패했습니다. 다시 시도해 주세요.'
        : data.state.reviewStatus !== 'FROZEN'
          ? '총괄의 최종 검토(최종 승인)를 완료한 후 견적서를 저장할 수 있습니다.'
          : !canUseCurrent
            ? '최신 영향 산정 결과가 확정된 후 견적서를 저장할 수 있습니다.'
            : pending
              ? '이미 내부 확인이 요청되어 대기 중입니다.'
              : approved && !newVersion
                ? '이미 내부 확인이 완료되었습니다. 수정하려면 새 견적 버전 작성을 눌러 주세요.'
                : proposal?.status === 'DELIVERED' && !newVersion
                  ? '이미 고객에게 전달된 견적서입니다. 새 견적 버전 작성을 눌러 주세요.'
                  : ''
  const closeReview = () => {
    savedForReview.current = null
    setDialog(null)
  }
  const canRequestReview = writable && !stale && !missing.length && !!reviewer && !!memo.trim()
  const requestReview = (event: FormEvent) => {
    event.preventDefault()
    if (!canRequestReview) return
    void data.act(requestReviewAction, async () => {
      const saved = savedForReview.current ?? await persist()
      savedForReview.current = saved
      await agreement.requestEstimateReview(saved.proposalVersionId, {
        reviewerMemberId: reviewer, expectedContentHash: saved.contentHash, memo: memo.trim(),
      })
      return '내부 확인을 요청했습니다. 고객에게 자동으로 발송되지 않습니다.'
    }).then(ok => {
      if (ok) { setDraft(null); setNewVersion(false); closeReview() }
    })
  }
  const [dismissedGuideStep, setDismissedGuideStep] = useState<string | null>(null)
  const [autoSaving, setAutoSaving] = useState(false)
  const needsAutoSave = writable && !stale && !missing.length && (Boolean(draft) || newVersion || !proposal || !proposal.registrationDetails?.recipient?.trim() || !proposal.registrationDetails?.validUntil)

  useEffect(() => {
    if (!needsAutoSave || data.busy || dialog) return
    const timer = window.setTimeout(() => {
      setAutoSaving(true)
      void data.act(autoSaveAction, async () => {
        await persist()
        return '견적서 초안을 자동 저장했습니다.'
      }).then((ok) => {
        setAutoSaving(false)
        if (ok) { setDraft(null); setNewVersion(false) }
      })
    }, 800)
    return () => window.clearTimeout(timer)
  }, [needsAutoSave, data.busy, dialog, draft, newVersion, proposal?.proposalVersionId, proposal?.contentHash])

  const openReview = () => {
    if (writeBlockedReason) { window.alert(writeBlockedReason); return }
    setValidation(true)
    if (missing.length) return
    setDialog('review')
  }

  const confirmAndOpenMail = () => {
    if (needsReanalysis) {
      window.alert('요청 내용 또는 기준 문서가 변경되어 재분석이 필요합니다. 영향 산정 화면으로 이동해 재분석을 먼저 진행해 주세요.')
      return
    }
    if (!canApprove) {
      if (approved && !newVersion && !stale && canUseCurrent) onOpenReplyMail?.()
      return
    }
    if (approved && !newVersion && !draft && !stale && canUseCurrent) {
      onOpenReplyMail?.()
      return
    }
    if (pending && proposal && !newVersion && !stale && canUseCurrent) {
      void data.act(confirmAndMailAction, async () => {
        await agreement.approveProposal(proposal.proposalVersionId, {
          expectedContentHash: proposal.contentHash,
          reason: 'PM 견적 확정 및 내부 승인',
        })
        return '견적을 확정하고 내부 승인을 완료했습니다.'
      }).then((ok) => {
        if (ok) onOpenReplyMail?.()
      })
      return
    }
    if (writeBlockedReason) { window.alert(writeBlockedReason); return }
    setValidation(true)
    if (missing.length) return
    void data.act(confirmAndMailAction, async () => {
      const saved = await persist()
      await agreement.approveProposal(saved.proposalVersionId, {
        expectedContentHash: saved.contentHash,
        reason: 'PM 견적 확정 및 내부 승인',
      })
      return '견적을 확정하고 내부 승인을 완료했습니다.'
    }).then((ok) => {
      if (ok) {
        setDraft(null)
        setNewVersion(false)
        onOpenReplyMail?.()
      }
    })
  }

  const guideActive = initialGuide === 'approve'
  const guideStep: { id: string; spotlight: SpotlightConfig } | null = (() => {
    if (!guideActive) return null
    if (needsReanalysis) {
      return {
        id: 'reanalysis',
        spotlight: {
          badge: '진행 단계 안내',
          targetSelector: '[data-spotlight-target="proposal-go-impact"]',
          title: '1단계 · 변경요청 재분석 필요',
          itemLabel: null,
          description: '요청 내용이나 기준 문서가 변경되어 영향 산정 화면으로 이동해 재분석을 먼저 완료해야 메일을 발송할 수 있습니다.',
        },
      }
    }
    if (data.state.reviewStatus !== 'FROZEN') {
      return {
        id: 'final-review',
        spotlight: {
          badge: '진행 단계 안내',
          targetSelector: '[data-spotlight-target="proposal-go-impact"]',
          title: '1단계 · 최종 검토 완료 필요',
          itemLabel: null,
          description: '영향 산정 화면으로 이동해 총괄 최종 검토를 먼저 완료해 주세요.',
        },
      }
    }
    if (missing.length > 0) {
      return {
        id: 'fields',
        spotlight: {
          badge: '진행 단계 안내',
          targetSelector: '[data-spotlight-target="proposal-fields"]',
          title: '1단계 · 필수 항목 확인',
          itemLabel: null,
          description: `비어 있는 필수 항목(${missing.join(', ')})을 확인해 주세요. 입력 시 자동 저장됩니다.`,
        },
      }
    }
    if (canApprove) {
      return {
        id: 'confirm-mail',
        spotlight: {
          badge: '진행 단계 안내',
          targetSelector: '[data-spotlight-target="proposal-confirm-mail"]',
          title: '다음 단계 · 견적 확정 및 메일 작성',
          itemLabel: null,
          description: "'견적 확정 및 메일 작성'을 누르면 내부 승인이 완료되고 고객 회신 메일 화면으로 이동합니다.",
        },
      }
    }
    if (!pending && !approved) {
      return {
        id: 'review',
        spotlight: {
          badge: '진행 단계 안내',
          targetSelector: '[data-spotlight-target="proposal-review"]',
          title: '다음 단계 · 내부 승인 요청',
          itemLabel: null,
          description: "'내부 승인 요청' 버튼을 눌러 승인 권한자에게 검토를 요청해 주세요.",
        },
      }
    }
    if (pending) {
      return {
        id: 'pending-wait',
        spotlight: {
          badge: '진행 단계 안내',
          targetSelector: '[data-spotlight-target="proposal-pending-banner"]',
          title: '내부 승인 대기 중',
          itemLabel: null,
          description: '승인 권한자의 내부 승인이 완료되면 고객 회신 메일을 발송할 수 있습니다.',
        },
      }
    }
    if (approved) {
      return {
        id: 'confirm-mail',
        spotlight: {
          badge: '진행 단계 안내',
          targetSelector: '[data-spotlight-target="proposal-confirm-mail"]',
          title: '마지막 단계 · 고객 회신 메일 작성',
          itemLabel: null,
          description: "내부 승인이 완료되었어요! '고객 회신 메일 작성'을 눌러 메일을 발송하세요.",
        },
      }
    }
    return null
  })()
  return <>
    <header className="wv-final-impact__header"><div><div className="wv-final-impact__heading"><h1>견적서 등록</h1><span className="wv-final-impact__badge">{newVersion?'새 버전 작성 중':stale?'재검토 필요':pending?'내부 승인 대기':approved?'내부 승인 완료':'초안 · 자동 저장'}</span></div><p>{title} · 영향 산정 기준 · {autoSaving ? '자동 저장 중…' : '변경 시 자동 저장됩니다'}</p></div>
      <div className="wv-final-impact__actions">
        {approved && !newVersion && <button type="button" disabled={!canUseCurrent || stale || data.busy} onClick={()=>{setNewVersion(true);setDraft({...values})}}>새 견적 버전 작성</button>}
        {newVersion && <button type="button" disabled={data.busy} onClick={()=>{setNewVersion(false);setDraft(null)}}>새 버전 작성 취소</button>}
        {canApprove ? (
          <button
            type="button"
            data-spotlight-target="proposal-confirm-mail"
            className="is-primary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            disabled={data.busy || stale || !canUseCurrent}
            onClick={confirmAndOpenMail}
          >
            {approved && !newVersion && !draft ? '고객 회신 메일 작성' : '견적 확정 및 메일 작성'}
            <Mail size={15} aria-hidden="true" />
          </button>
        ) : (!approved || newVersion) ? (
          <button
            type="button"
            data-spotlight-target="proposal-review"
            className="is-primary"
            aria-disabled={!!writeBlockedReason}
            disabled={data.busy || pending}
            onClick={openReview}
          >
            {pending ? '내부 승인 대기 중' : '내부 승인 요청'}
          </button>
        ) : (
          onOpenReplyMail && <button
            type="button"
            data-spotlight-target="proposal-confirm-mail"
            className="is-primary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            disabled={data.busy || stale || !canUseCurrent}
            onClick={onOpenReplyMail}
          >
            고객 회신 메일 작성
            <Mail size={15} aria-hidden="true" />
          </button>
        )}
      </div></header>
    {newVersion && <div role="status" className="wv-final-impact__banner is-info">기존 승인본은 보존됩니다. 새 버전은 수정 후 다시 내부 승인이 필요합니다.</div>}
    {validation && missing.length>0 && <div role="alert" className="wv-final-impact__banner is-warning"><strong>필수 항목 {missing.length}개를 입력해 주세요</strong><p>{missing.join(', ')}을 입력해야 다음 단계를 진행할 수 있습니다. 입력한 다른 내용은 유지됩니다.</p></div>}
    {data.actionError && !(reviewRequestFailed && dialog === 'review') && <div role="alert" className="wv-final-impact__banner is-error">
      {draftSaveFailed && <strong>초안을 자동 저장하지 못했습니다</strong>}
      {reviewRequestFailed && <strong>내부 승인을 요청하지 못했습니다</strong>}
      <p>{data.actionError} · 입력한 내용은 유지됩니다.</p>
    </div>}
    {data.actionNotice && <div role="status" className="wv-final-impact__banner is-info">{data.actionNotice}</div>}
    {data.proposal.error && <div role="alert" className="wv-final-impact__banner is-error">견적서 조회 실패 · {data.proposal.error}<button onClick={data.reload}>다시 시도</button></div>}
    {pending && <div role="status" data-spotlight-target="proposal-pending-banner" className="wv-final-impact__banner is-info"><strong>내부 확인을 요청했습니다</strong><p>확인 결과는 이 문서 버전에 기록됩니다. 고객에게 자동으로 발송되지 않습니다.</p>{canApprove && <button type="button" data-spotlight-target="proposal-approve" onClick={()=>setDialog('approve')}>내부 확인하기</button>}</div>}
    {stale && <div role="status" className="wv-final-impact__banner is-warning"><strong>영향 산정이 변경되었습니다</strong><p>기존 문서와 금액을 유지합니다. 변경 사항을 비교한 뒤 현재 산정을 반영해 주세요.</p><button onClick={()=>setDialog('compare')}>자세히 보기</button></div>}
    <div className="wv-final-impact__proposal-grid"><section className="wv-final-impact__panel"><h2>기본 정보</h2>
      <div className="wv-final-impact__fields" data-spotlight-target="proposal-fields"><label className="is-wide">견적서 제목<input value={values.title} disabled={!writable} aria-invalid={validation&&!values.title.trim()} onChange={e=>change('title',e.target.value)} /></label>
      <label>수신 (고객사 담당자)<input value={values.recipient} disabled={!writable} aria-invalid={validation&&!values.recipient.trim()} onChange={e=>change('recipient',e.target.value)} placeholder="고객사 · 담당자 이름" /></label>
      <label>견적 번호<input disabled value={newVersion?'저장 시 새 버전 부여':proposal?`견적 v${proposal.versionNo}`:'저장 시 부여'} /></label>
      <label>유효 기간
        <input
          type="date"
          min={today()}
          value={values.validUntil}
          disabled={!writable}
          aria-invalid={validation&&!values.validUntil}
          onClick={(e)=>{if(writable)try{(e.currentTarget as HTMLInputElement&{showPicker?:()=>void}).showPicker?.()}catch{}}}
          onChange={e=>change('validUntil',e.target.value)}
        />
        {writable&&<span className="wv-final-impact__date-presets">
          {([['+7일',7],['+14일',14],['+30일',30]] as const).map(([label,days])=>(
            <button key={label} type="button" onClick={()=>change('validUntil',addDaysIso(today(),days))}>{label}</button>
          ))}
          <button type="button" onClick={()=>change('validUntil',monthEndIso(today()))}>이달 말</button>
        </span>}
      </label>
      <label>납기 영향<input value={values.deliveryImpact} disabled={!writable} onChange={e=>change('deliveryImpact',e.target.value)} /></label></div>
      <h2 className="wv-final-impact__proposal-divider">견적 항목</h2><div className="wv-final-impact__table-scroll"><table className="wv-final-impact__table wv-final-impact__proposal-table"><thead><tr><th>항목</th><th>내용</th><th>직군·등급</th><th>공수</th><th>금액</th></tr></thead><tbody>
      {!stale ? data.state.lines?.filter(l=>l.billable!==false).map(line=>{
        const fullItem=data.state.request?.review?.items?.find(i=>i.requestItemId===line.requestItemId)?.content
        const shortItem=fullItem?fullItem.split(/\s+[—–]\s+/)[0].trim():'공통'
        const rateOptions=data.rateCard.data?.rateCardVersionId===data.rateCardId?data.rateCard.data?.roleRates??[]:[]
        const matchedRate=rateOptions.find(r=>r.jobRoleId===line.jobRoleId&&(!line.roleRateId||line.roleRateId===r.roleRateId))
        const roleName=matchedRate?.jobRoleName||rateOptions.find(r=>r.jobRoleId===line.jobRoleId)?.jobRoleName||PROPOSAL_ROLES[line.jobRoleCode]||line.jobRoleCode||'—'
        const gradeName=PROPOSAL_GRADES[matchedRate?.grade??'UNSPECIFIED']??'등급 미구분'
        return <tr key={line.estimateLineId}><td title={fullItem&&fullItem!==shortItem?fullItem:undefined}>{shortItem||'공통'}</td><th scope="row">{line.task}</th><td>{`${roleName} · ${gradeName}`}</td><td>{line.estimatedMd*(Number(snapshot?.pricing?.hours_per_md)||8)}h</td><td>{amount(line.sellingAmount,snapshot?.currency)}</td></tr>
      }) : <tr><td colSpan={5}>기존 문안과 저장 금액을 유지합니다. 변경 비교 후 최신 항목을 반영할 수 있습니다.</td></tr>}
      </tbody></table></div><p className="wv-final-impact__muted">비청구 과업과 내부 원가·마진 정보는 견적서에 표시하지 않습니다.</p>
      <h2 className="wv-final-impact__proposal-divider">금액</h2><dl className="wv-final-impact__values">
      {!stale&&<><div><dt>공급가액</dt><dd>{amount(snapshot?.subtotal,snapshot?.currency)}</dd></div><div><dt>계약 할인</dt><dd>{amount(snapshot?.discount==null?null:-snapshot.discount,snapshot?.currency)}</dd></div></>}
      <div className="is-emphasis"><dt>제안 금액 (VAT 별도)</dt><dd>{amount(stale?proposal?.proposedAmount:price,snapshot?.currency)}</dd></div>
      <div><dt>부가세</dt><dd>{stale?'—':amount(snapshot?.vat,snapshot?.currency)}</dd></div><div><dt>총액 (VAT 포함)</dt><dd>{stale?'—':amount(snapshot?.grandTotal,snapshot?.currency)}</dd></div></dl>
      <h2 className="wv-final-impact__proposal-divider">상세 검토 내용 · 협의 사항</h2><p>이 본문은 변경견적서 PDF에 포함됩니다. 범위·가정·고객 확인 사항과 협의 조건을 검토해 주세요.</p><div className="wv-final-impact__fields"><label className="is-wide"><span className="wv-sr-only">조건 및 비고</span><textarea rows={6} value={values.body} disabled={!writable} onChange={e=>change('body',e.target.value)} /></label></div>
    </section><aside className="wv-final-impact__proposal-side">
      <section className="wv-final-impact__panel"><div className="wv-final-impact__section-head"><h2>산정 연결</h2><span className="wv-final-impact__badge">{stale?'재검토':'잠정'}</span></div><p>검토 v{data.state.request?.review?.reviewVersionNo??'—'} 기준입니다. 산정이 바뀌면 이 견적서에 재검토 필요가 표시됩니다.</p><button className="is-plain" data-spotlight-target="proposal-go-impact" onClick={showImpact}>영향 산정 보기</button>
      {data.state.reviewStatus!=='FROZEN'&&<p role="status">총괄의 최종 검토를 완료한 후 견적서를 저장할 수 있습니다.</p>}</section>
      <section className="wv-final-impact__panel"><h2>등록 전 확인</h2><dl className="wv-final-impact__values"><div><dt>청구 대상 항목 반영</dt><dd>{stale?'재검토':'완료'}</dd></div><div><dt>고객 확인 질문</dt><dd>{(data.state.request?.review?.questions??[]).some(q=>!q.retired&&q.questionStatus==='OPEN')?'답변 대기':'확인됨'}</dd></div><div><dt>내부 원가·마진 제외</dt><dd>완료</dd></div><div><dt>필수 항목 입력</dt><dd>{missing.length?`${missing.length}개 누락`:'완료'}</dd></div></dl></section>
      <section className="wv-final-impact__panel"><h2>진행 상태</h2><dl className="wv-final-impact__values"><div><dt>견적서</dt><dd>{newVersion?'새 버전 작성 중':proposal?'초안 저장됨':'초안'}</dd></div><div><dt>내부 확인</dt><dd>{newVersion?'새 버전 확인 필요':stale?'재검토 필요':pending?'확인 대기':approved?'승인 완료':'미요청'}</dd></div><div><dt>고객 협의</dt><dd>{!newVersion && proposal?.status==='DELIVERED'?'전달 기록 있음':'미전달'}</dd></div></dl><p>내부 확인과 고객 발송은 별개 단계입니다. 견적서를 저장해도 고객 합의로 기록되지 않습니다.</p></section>
      <ProposalPdfPanel key={JSON.stringify([proposal?.proposalVersionId, proposal?.contentHash, approved, stale, canUseCurrent, !!draft])}
        proposalId={proposal?.proposalVersionId} contentHash={proposal?.contentHash}
        approvalId={approved ? approval?.internalApprovalId : undefined}
        blockedReason={stale || !canUseCurrent ? '최신 산정을 견적서에 반영한 뒤 다시 확인해 주세요.'
          : draft || !proposal ? '변경 내용을 자동 저장 중입니다. 잠시 후 미리 볼 수 있습니다.' : undefined} />
    </aside></div>
    {dialog==='compare'&&<Modal label="영향 산정 변경 비교" className="wv-final-impact-dialog" onClose={()=>setDialog(null)}><h2>영향 산정 변경 비교</h2><p>기존 제안 금액 {amount(proposal?.proposedAmount,snapshot?.currency)}</p><p>현재 제안 금액 {amount(price,snapshot?.currency)}</p><p>현재 산정을 반영하면 기존 내부 확인은 무효화됩니다.</p><div className="wv-final-impact-dialog__actions"><button onClick={()=>setDialog(null)}>닫기</button><button disabled={!writable} onClick={()=>{void data.act('최신 산정 반영',async()=>{await persist();return '현재 산정을 반영했습니다. 내부 확인을 다시 요청해 주세요.'}).then(ok=>{if(ok){setDraft(null);setDialog(null)}})}}>현재 산정 반영</button></div></Modal>}
    {dialog==='approve' && proposal && <Modal label="견적서 내부 확인" className="wv-final-impact-dialog" onClose={()=>{if(!data.busy)setDialog(null)}}><h2>견적서 내부 확인</h2><p>{values.title} · 견적 v{proposal.versionNo} · {amount(price,snapshot?.currency)} (VAT 별도)</p><p>내용을 확인한 뒤 이 버전을 승인합니다. 고객 합의나 발송은 이뤄지지 않습니다.</p><form onSubmit={e=>{e.preventDefault();if(!approvalReason.trim() || !pending || !canApprove)return;void data.act('내부 확인',async()=>{await agreement.approveProposal(proposal.proposalVersionId,{expectedContentHash:proposal.contentHash,reason:approvalReason.trim()});return '이 견적 버전의 내부 확인을 완료했습니다.'}).then(ok=>{if(ok){setDialog(null);setApprovalReason('')}})}}><label>확인 사유<textarea required value={approvalReason} onChange={e=>setApprovalReason(e.target.value)} /></label>{data.actionError && <p role="alert">{data.actionError}</p>}<div className="wv-final-impact-dialog__actions"><button type="button" onClick={()=>setDialog(null)} disabled={data.busy}>취소</button><button disabled={data.busy || !approvalReason.trim()}>내부 확인 완료</button></div></form></Modal>}
    {dialog==='review'&&<Modal label="내부 확인 요청" className="wv-final-impact-dialog is-review-request" onClose={()=>{if(!data.busy)closeReview()}}><div className="wv-final-impact__section-head"><h2>내부 확인을 요청할까요?</h2><button type="button" aria-label="내부 확인 요청 닫기" disabled={data.busy} onClick={closeReview}>×</button></div><dl className="wv-final-impact__values"><div><dt>견적서</dt><dd>{values.title}</dd></div><div><dt>제안 금액 (VAT 별도)</dt><dd>{amount(price,snapshot?.currency)}</dd></div></dl><form onSubmit={requestReview}>
      <label>확인자<select required value={reviewer} disabled={data.busy} onChange={e=>setReviewer(e.target.value)}><option value="">확인자 선택</option>{reviewers.map(r=><option key={r.companyMemberId} value={r.companyMemberId}>{r.memberName} · 내부 승인 권한</option>)}</select></label><p className="wv-final-impact__muted">금액 승인 권한이 있는 구성원만 선택할 수 있습니다.</p>
      <label>요청 메모<textarea required rows={4} value={memo} onChange={e=>setMemo(e.target.value)} disabled={data.busy} /></label>
      {(reviewerError||reviewRequestFailed)&&<p role="alert">{reviewerError||data.actionError}</p>}<p className="wv-final-impact__muted">요청 이후에도 고객에게 자동으로 발송되지 않습니다. 확인 결과는 진행 상태에 기록됩니다.</p>
      <div className="wv-final-impact-dialog__actions"><button type="button" disabled={data.busy} onClick={closeReview}>취소</button><button disabled={!canRequestReview}>확인 요청</button></div></form></Modal>}
    {approved&&canApprove&&<p className="wv-final-impact__muted">승인된 문서는 고객 협의 화면에서 확인할 수 있습니다.</p>}
    {guideStep && !dialog && !data.busy && guideStep.id !== dismissedGuideStep && (
      <SpotlightOverlay
        spotlight={guideStep.spotlight}
        onClose={() => setDismissedGuideStep(guideStep.id)}
      />
    )}
  </>
}

export function ImpactQuestionDraft({ data, projectId, requestId, questions, canEdit, canAnswer, onClose }: {
  data: FinalImpactData; projectId: string; requestId: string; questions?: ReviewQuestionDto[]; canEdit: boolean; canAnswer: boolean; onClose: () => void
}) {
  const [composing, setComposing] = useState(false)
  const [draft, setDraft] = useState('')
  const review = data.state.request?.review
  const itemRevision = review?.itemRevision
  const questionRevision = review?.questionRevision
  const canSave = canEdit && !!review && !!questions && itemRevision != null && questionRevision != null
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!canSave || !draft.trim()) return
    const existing: ReviewQuestionInput[] = questions.map(({ questionAnswerId, requestItemId, question, answer }) => ({ questionAnswerId, requestItemId, question, answer }))
    void data.act('질문 초안 저장', async () => {
      await saveReviewQuestions(projectId, requestId, review.reviewVersionId, {
        expectedItemRevision: itemRevision, expectedQuestionRevision: questionRevision, reason: '영향·견적 화면에서 질문 초안 추가',
        questions: [...existing, { questionAnswerId: null, requestItemId: null, question: draft.trim(), answer: null }],
      })
      return '질문 초안을 내부 검토 버전에 저장했습니다.'
    }).then((saved) => { if (saved) { setDraft(''); setComposing(false) } })
  }
  return <Modal label="AI Workspace · 확인 질문" className="wv-final-impact-dialog" onClose={() => { if (!data.busy) onClose() }}>
    <h2>확인 질문</h2>
    {(data.supervisor.data?.questions ?? []).filter(q => q.status === 'open').map(question => <SupervisorQuestionAnswer key={question.question_id} data={data} question={question} canEdit={canAnswer} />)}
    {questions ? (questions.length > 0 ? <ul className="wv-final-impact-dialog__questions">{questions.map((question) => <li key={question.questionAnswerId}>
      <strong>{question.question}</strong><p>{question.answer || '답변 없음'}</p></li>)}</ul> : <p>저장된 질문이 없습니다.</p>) : <p>검토 버전의 질문을 조회하지 못했습니다.</p>}
    {composing && <form onSubmit={save}><label>질문 내용<textarea rows={3} required value={draft} onChange={(event) => setDraft(event.target.value)} disabled={data.busy} /></label>
      <button disabled={!canSave || !draft.trim()}>내부 초안 저장</button></form>}
    {data.actionError && <p role="alert" className="wv-final-impact-dialog__error">{data.actionError}</p>}
    {data.actionNotice && <p role="status">{data.actionNotice}</p>}
    <p>PM이 질문 내용을 확인할 수 있습니다. 고객 발송은 지원되지 않습니다.</p>
    <div className="wv-final-impact-dialog__actions"><button type="button" disabled>질문 보내기</button>
      {!composing && <button type="button" disabled={!canSave} onClick={() => setComposing(true)}>초안 작성</button>}
      <button type="button" disabled={data.busy} onClick={onClose}>닫기</button></div>
  </Modal>
}

export function SupervisorReview({ data, supervisor, disabled, autoOpen = false, onAutoOpened, approvalBlockedReason = null }: {
  data: FinalImpactData; supervisor: OrchestrationView; disabled: boolean
  /** true면 창을 열고 '최종 승인 필요' 안내를 함께 보여 준다 (제안·합의서 생성 버튼에서 사용).
   * 한 번 열면 onAutoOpened로 부모가 끄게 해서, 재조회로 이 컴포넌트가 다시 그려져도 또 열리지 않게 한다 */
  autoOpen?: boolean
  onAutoOpened?: () => void
  /** 담당자 판단 누락 등으로 최종 승인을 막는 이유. 보류·반려는 그대로 가능 */
  approvalBlockedReason?: string | null
}) {
  const [open, setOpen] = useState(false)
  const [requiredNotice, setRequiredNotice] = useState(false)
  useEffect(() => {
    if (!autoOpen) return
    setRequiredNotice(true)
    setOpen(true)
    onAutoOpened?.()
  }, [autoOpen, onAutoOpened])
  const decide = (decision: 'approve' | 'hold' | 'reject') => {
    if (disabled) return
    void data.act('Supervisor 최종 검토', async () => {
      await reviewOrchestration(data.projectId, data.requestId, { expectedStateRevision: supervisor.stateRevision, operationId: crypto.randomUUID(), decision })
      return 'Supervisor 검토 결정을 저장했습니다.'
    }).then((saved) => { if (saved) setOpen(false) })
  }
  return <>
    <button type="button" onClick={() => { setRequiredNotice(false); setOpen(true) }}>Supervisor 최종 검토 보기</button>
    {open && <Modal label="Supervisor 최종 검토" className="wv-final-impact-dialog" onClose={() => { if (!data.busy) setOpen(false) }}>
      <h2>Supervisor 최종 검토</h2>
      {requiredNotice && <p role="status" className="wv-final-impact__banner is-warning">제안·합의서를 생성하려면 먼저 최종 승인이 필요합니다.</p>}
      {approvalBlockedReason && <p role="status" className="wv-final-impact__banner is-warning">{approvalBlockedReason}. 요청 분석 화면에서 항목별 담당자 판단을 저장한 뒤 승인해 주세요.</p>}
      {!data.busy && disabled && <p role="status">현재 결과 또는 승인 권한을 확인해 주세요.</p>}
      {supervisor.assumptions && supervisor.assumptions.length > 0 && (
        <div style={{ padding: '10px 14px', background: 'var(--wv-color-bg-subtle, #f8f9fa)', borderRadius: 6, margin: '10px 0', border: '1px solid #e5e7eb' }}>
          <strong style={{ fontSize: '13px' }}>질문하지 않고 진행한 조건 {supervisor.assumptions.length}건</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {supervisor.assumptions.map((a, idx) => (
              <li key={idx} style={{ fontSize: '12px', margin: '3px 0' }}>
                {a.text}
                {a.evidence && a.evidence.length > 0 && (
                  <span style={{ color: '#666', marginLeft: 6 }}>
                    (근거: {Array.from(new Set(a.evidence.map(formatAssumptionEvidenceLabel))).join(', ')})
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {Object.entries(supervisor.documents ?? {}).filter(([, document]) => document.body?.trim()).map(([kind, document]) =>
        <details key={kind}><summary>{document.subject || (kind === 'agreement' ? '변경 합의서 초안' : '고객 안내 초안')}</summary>
          <pre className="wv-final-impact-dialog__document">{document.body}</pre></details>)}
      {data.actionError && <p role="alert">{data.actionError}</p>}
      <div className="wv-final-impact-dialog__actions">
        <button type="button" disabled={data.busy} onClick={() => setOpen(false)}>닫기</button>
        <button type="button" disabled={disabled} onClick={() => decide('reject')}>반려</button>
        <button type="button" disabled={disabled} onClick={() => decide('hold')}>보류</button>
        <button type="button" disabled={disabled || !!approvalBlockedReason} title={approvalBlockedReason ?? undefined} onClick={() => decide('approve')}>최종 승인</button>
      </div>
    </Modal>}
  </>
}


function SupervisorQuestionAnswer({ data, question, canEdit }: { data: FinalImpactData; question: NonNullable<OrchestrationView['questions']>[number]; canEdit: boolean }) {
  const [choice, setChoice] = useState(''), [other, setOther] = useState('')
  const value = choice === 'other' ? other.trim() : choice
  // 선택지나 '기타 직접 입력'으로만 답한다. 답을 모르면 답하지 않고 두면 분석이 대기한다.
  const submit = () => {
    const view = data.supervisor.data
    const finalVal = value
    if (!view || !finalVal || data.busy) return
    void data.act('확인 질문 답변', async () => {
      const updated = await answerOrchestration(data.projectId, data.requestId, {
        expectedStateRevision: view.stateRevision,
        operationId: crypto.randomUUID(),
        questionId: question.question_id,
        answer: finalVal,
        disposition: 'provided',
      })
      return updated.reason || (updated.status === 'held' || updated.status === 'error' ? '답변을 저장했습니다. 추가 검토가 필요합니다.' : '답변을 저장하고 총괄 실행을 이어갑니다.')
    })
  }

  return (
    <form className="wv-final-impact__runtime-question" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <strong>{question.text}</strong>
      <p className="wv-final-impact__muted">추가 확인이 필요한 항목 · {question.stage || '총괄'}</p>
      {question.assumption_if_unknown && (
        <div style={{ padding: '6px 10px', background: '#f8f9fa', borderRadius: 4, margin: '6px 0', fontSize: '12px' }}>
          <span>ℹ️ 미확인 시 가정: <strong>{question.assumption_if_unknown}</strong></span>
        </div>
      )}
      {[...(question.choices ?? []), ...(question.allow_other !== false ? ['other'] : [])].map((val) => (
        <label key={val} style={{ display: 'block', margin: '4px 0' }}>
          <span>
            <input
              type="radio"
              name={question.question_id}
              value={val}
              checked={choice === val}
              disabled={!canEdit || data.busy}
              onChange={() => setChoice(val)}
            />{' '}
            {val === 'other' ? '기타 직접 입력' : val}
          </span>
        </label>
      ))}
      {choice === 'other' && (
        <label>
          답변
          <textarea rows={3} required value={other} disabled={!canEdit || data.busy} onChange={(e) => setOther(e.target.value)} />
        </label>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button type="submit" disabled={!canEdit || data.busy || !value}>
          답변 저장 후 계속
        </button>
      </div>
    </form>
  )
}
