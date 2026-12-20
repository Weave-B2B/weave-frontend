/* 실서비스 견적 화면 — 내부 확인 요청 → 승인 → 고객 전달 기록 → 고객 응답 기록. 기존 견적·합의 API만 쓴다.
 * Ziper는 고객에게 아무것도 보내지 않는다. 반려 API가 없어 반려는 준비 중으로 보인다. 견적 작성·편집은 기존 작업 화면에서 한다 */
import { useCallback, useEffect, useState } from 'react'
import { ApiError, errorMessage } from '../../shared/api/client'
import * as agreement from '../agreements/api/estimateAgreement'
import type { EstimateSummaryDto } from '../ai-workspace/api/workflow'
import { proposalIsStale } from '../ai-workspace/impactViewState'
import { UtButton, UtModal } from '../../demo/ut56/ui'
import { Bar, Header, Notice, Section } from '../../demo/ut56/requests/estimate/parts'
import { DeliveryDrawer } from '../../demo/ut56/requests/estimate/delivery'
import type { DeliveryInput } from '../../demo/ut56/requests/estimate/model'
import { josa, stamp } from '../../demo/ut56/requests/estimate/model'

type Props = {
  reviewId: string; reviewStatus: string; crNumber: string
  versions: agreement.ProposalResponse[]; history: agreement.HistoryEvent[]; estimate: EstimateSummaryDto | null
  proposalId: string; canApprove: boolean
  onBack: () => void; onSelect: (proposalVersionId: string) => void; onChanged: () => void; onOpenWorkspace?: () => void
}
type Approval = { status: 'loading' } | { status: 'ready'; value: agreement.InternalApprovalResponse | null } | { status: 'error'; message: string }
type Dialog = 'request' | 'approve' | 'deliver' | 'respond' | 'versions' | null
type Phase = 'old' | 'stale' | 'draft' | 'pending' | 'approved'

const CHANNELS = [
  { id: 'EMAIL', label: '메일', description: '회사 메일로 견적 문서를 보냈어요' },
  { id: 'MEETING', label: '회의·통화', description: '회의나 통화에서 견적 내용을 설명했어요' },
  { id: 'MESSENGER', label: '메신저', description: '메신저로 견적 내용을 전달했어요' },
  { id: 'OTHER', label: '기타', description: '다른 방법으로 전달했어요' },
] as const satisfies readonly { id: agreement.DeliveryChannel; label: string; description: string }[]
const CHANNEL_BY_LABEL = Object.fromEntries(CHANNELS.map((c) => [c.label, c.id])) as Record<string, agreement.DeliveryChannel>
const DELIVERY_METHODS = CHANNELS.map((c) => ({ id: c.label, description: c.description }))
const RESPONSES: { id: agreement.CustomerResponseStatus; label: string; description: (v: number) => string }[] = [
  { id: 'APPROVED', label: '합의', description: (v) => `견적 v${v}로 진행해요. 합의 금액이 예산·정산에 반영돼요.` },
  { id: 'RENEGOTIATION_REQUESTED', label: '재협의 요청', description: () => '고객이 금액이나 범위를 다시 정하자고 했어요. 이유를 남겨요.' },
  { id: 'REJECTED', label: '거절', description: () => '이번에는 진행하지 않아요. 이유를 남겨요.' },
]

export const quoteWon = (amount: number, currency: string) => currency === 'KRW' ? `${Math.round(amount).toLocaleString('ko-KR')}원` : `${amount.toLocaleString('ko-KR')} ${currency}`
const isDelivery = (h: agreement.HistoryEvent) => /DELIVER/i.test(h.type) && !/RESPON/i.test(h.type)
const isResponse = (h: agreement.HistoryEvent) => /RESPON/i.test(h.type)
const after = (iso: string | null | undefined) => (h: agreement.HistoryEvent) => !iso || Date.parse(h.occurredAt) >= Date.parse(iso)
const newest = (rows: agreement.HistoryEvent[]) => [...rows].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0]
const localNow = () => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000); return d.toISOString().slice(0, 16) }
const toIso = (local: string) => new Date(local).toISOString()

/** 화면 단계. 최신 버전이고 산정이 그대로일 때만 내부 확인·전달·응답을 기록한다 */
export const quotePhase = (proposal: agreement.ProposalResponse, isLatest: boolean, stale: boolean, approval: agreement.InternalApprovalResponse | null): Phase => {
  if (!isLatest) return 'old'
  if (stale) return 'stale'
  const matched = approval?.approvedContentHash === proposal.contentHash
  return matched && approval?.internalApprovalStatus === 'APPROVED' ? 'approved' : matched && approval?.internalApprovalStatus === 'PENDING' ? 'pending' : 'draft'
}

export function QuoteLive({ reviewId, reviewStatus, crNumber, versions, history, estimate, proposalId, canApprove, onBack, onSelect, onChanged, onOpenWorkspace }: Props) {
  const sorted = [...versions].sort((a, b) => b.versionNo - a.versionNo)
  const proposal = sorted.find((v) => v.proposalVersionId === proposalId) || sorted[0]
  const v = proposal.versionNo
  const isLatest = proposal.proposalVersionId === sorted[0].proposalVersionId
  const [approval, setApproval] = useState<Approval>({ status: 'loading' })
  const [reload, setReload] = useState(0)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState('')
  const [delivery, setDelivery] = useState<agreement.DeliveryResponse | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setApproval({ status: 'loading' })
    agreement.getInternalApproval(proposal.proposalVersionId, controller.signal)
      .then((value) => { if (!controller.signal.aborted) setApproval({ status: 'ready', value }) })
      .catch((error) => { if (!controller.signal.aborted) setApproval(error instanceof ApiError && error.status === 404 ? { status: 'ready', value: null } : { status: 'error', message: errorMessage(error) }) })
    return () => controller.abort()
  }, [proposal.proposalVersionId, reload])

  const current = approval.status === 'ready' ? approval.value : null
  const stale = proposalIsStale(proposal, estimate?.pricing?.input_hash, estimate?.supplyAmount, !estimate)
  const phase = quotePhase(proposal, isLatest, stale, current)
  const decidedAt = phase === 'approved' ? current?.approvalDecidedAt : null
  const deliveries = history.filter(isDelivery).filter(after(decidedAt))
  const responses = history.filter(isResponse).filter(after(decidedAt))
  const deliveryId = delivery?.deliveryRecordId || newest(deliveries)?.referenceId
  const lastResponse = newest(responses)
  const amount = quoteWon(proposal.proposedAmount, proposal.currency)
  const title = proposal.registrationDetails?.title?.trim() || proposal.proposalText.split('\n')[0] || '견적'
  const frozen = reviewStatus === 'FROZEN'

  const close = useCallback(() => { if (!saving) { setDialog(null); setFailed('') } }, [saving])
  const run = async (task: () => Promise<unknown>) => {
    if (saving) return false
    setSaving(true); setFailed('')
    try { await task(); setDialog(null); setReload((n) => n + 1); onChanged(); return true }
    catch (error) { setFailed(error instanceof ApiError && error.status === 409 ? '다른 곳에서 먼저 바뀌었어요. 창을 닫고 다시 불러온 뒤 확인해 주세요.' : errorMessage(error)); return false }
    finally { setSaving(false) }
  }
  const submitDelivery = (input: DeliveryInput<string>) => {
    if (!current) return
    void run(async () => setDelivery(await agreement.recordDelivery(proposal.proposalVersionId, {
      internalApprovalId: current.internalApprovalId, recipient: input.to.trim(), channel: CHANNEL_BY_LABEL[input.method] || 'OTHER', sentAt: toIso(input.at), note: input.note?.trim() || null,
    })))
  }

  const versionsButton = <UtButton variant="secondary" aria-haspopup="dialog" onClick={() => setDialog('versions')}>버전 기록</UtButton>
  const checking = approval.status === 'loading'
  const bar = phase === 'old' ? <Bar label="견적" target={title} next={`이전 버전이에요 · 기록은 최신 견적 v${sorted[0].versionNo}에서 해요`}>
      {versionsButton}
      <UtButton variant="primary" onClick={() => onSelect(sorted[0].proposalVersionId)}>최신 버전 보기</UtButton>
    </Bar>
    : phase === 'stale' ? <Bar label="견적" target={title} next={estimate ? '산정이 바뀌었어요 · 새 산정으로 견적 버전을 다시 만들어야 해요' : '산정을 불러오지 못해 견적이 최신인지 확인할 수 없어요'}>
      {versionsButton}
      {onOpenWorkspace && <UtButton variant="primary" onClick={onOpenWorkspace}>기존 작업 화면에서 새 버전 만들기</UtButton>}
    </Bar>
    : phase === 'pending' && canApprove ? <Bar label="견적" target={title} next={`내부 확인 요청을 받았어요 · ${current ? stamp(current.requestedAt) : ''}`}>
      {versionsButton}
      <UtButton variant="primary" aria-haspopup="dialog" onClick={() => setDialog('approve')}>승인</UtButton>
      <UtButton variant="secondary" disabled>반려 · 준비 중</UtButton>
    </Bar>
    : phase === 'pending' ? <Bar label="견적" target={title} next={`내부 확인을 요청했어요 · ${current ? stamp(current.requestedAt) : ''} · 승인되면 전달과 응답을 기록해요`}>
      {versionsButton}
      <UtButton variant="secondary" disabled>고객 전달 기록</UtButton>
      <UtButton variant="primary" disabled>고객 응답 기록</UtButton>
    </Bar>
    : phase === 'approved' ? <Bar label="견적" target={title} next={`내부 확인 승인 · ${decidedAt ? stamp(decidedAt) : ''} · ${deliveryId ? `전달 기록 ${Math.max(deliveries.length, 1)}건` : '전달 기록 없음'}${lastResponse ? ` · ${lastResponse.summary}` : ''}`}>
      {versionsButton}
      <UtButton variant="secondary" aria-haspopup="dialog" onClick={() => setDialog('deliver')}>고객 전달 기록</UtButton>
      <UtButton variant="primary" aria-haspopup="dialog" disabled={!deliveryId} title={deliveryId ? undefined : '고객 전달을 먼저 기록해요'} onClick={() => setDialog('respond')}>{lastResponse ? '고객 응답 다시 기록' : '고객 응답 기록'}</UtButton>
    </Bar>
    : <Bar label="견적" target={title} next={checking ? '내부 확인 상태를 확인하고 있어요' : approval.status === 'error' ? '내부 확인 상태를 불러오지 못했어요' : !frozen ? '산정 최종 검토가 끝나야 내부 확인을 요청할 수 있어요' : '고객에게 전달하기 전에 내부 확인이 필요해요'}>
      {versionsButton}
      <UtButton variant="secondary" disabled>고객 전달 기록</UtButton>
      {approval.status === 'error' ? <UtButton variant="primary" onClick={() => setReload((n) => n + 1)}>다시 불러오기</UtButton>
        : <UtButton variant="primary" aria-haspopup="dialog" disabled={checking || !frozen} onClick={() => setDialog('request')}>내부 확인 요청</UtButton>}
    </Bar>

  return <>
    <section className="ut-workspace" aria-label={`${crNumber} 견적 v${v}`}>
      <div className="ut-scroll"><div className="ut-page ute-page ute-quote">
        {phase === 'approved' && lastResponse && <Notice tone={/APPROVED|합의/.test(lastResponse.status) ? 'positive' : 'info'} role="status" title={`고객 응답을 기록했어요 · ${stamp(lastResponse.occurredAt)}`}>
          {lastResponse.summary} · 청구는 만들지 않았고 고객에게 보내지 않았어요.</Notice>}
        {phase === 'stale' && estimate && <Notice tone="warning" role="status" title="견적 재검토가 필요해요">견적 v{v}를 만든 뒤 산정이 바뀌었어요. 견적 v{v}는 그대로이고, 기존 작업 화면에서 새 산정으로 새 버전을 만들어요.</Notice>}
        <Header backLabel="요청 분석으로 돌아가기" onBack={onBack} title={title}
          badge={`견적 v${v}${phase === 'approved' ? ' · 승인' : phase === 'pending' ? ' · 확인 대기' : proposal.status === 'DELIVERED' ? ' · 고객 전달' : ''}`} badgeTone={phase === 'approved' ? 'success' : 'brand'}
          meta={`견적 v${v} · ${stamp(proposal.createdAt)} 저장 · ${crNumber} · 보기 상태예요`}
          action={onOpenWorkspace && <UtButton variant="secondary" onClick={onOpenWorkspace}>기존 화면에서 편집</UtButton>} />
        <Notice tone="info" title="고객에게는 표시한 내용만 보여요">내부 원가, 마진, 내부 메모, AI 판단, 내부 링크는 고객용 미리보기와 고객 문서에 들어가지 않아요.</Notice>
        <Section id="ute-customer" title="고객에게 보일 내용" desc="이 내용만 고객용 미리보기와 고객 문서에 들어가요. 고치려면 기존 화면에서 편집해요.">
          <div className="ute-panel"><p className="ute-small">견적 v{v} · {stamp(proposal.createdAt)} 저장 · 견적과 산정 버전은 따로 올라가요</p>
            <dl className="ute-rows">{[
              ['견적 제목', title],
              ['받는 분', proposal.registrationDetails?.recipient || '없음'],
              ['유효 기한', proposal.registrationDetails?.validUntil || '없음'],
              ['일정 영향', proposal.registrationDetails?.deliveryImpact || '없음'],
              ['본문', proposal.proposalText || '없음'],
            ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></div>
        </Section>
        <Section id="ute-amount" title="금액" desc="고객 문서에 들어가는 금액이에요.">
          <div className="ute-panel"><span className="ute-small">고객 문서에는 대외 금액만 들어가요.</span>
            <dl className="ute-rows"><div><dt>대외 금액</dt><dd>{amount} · VAT 별도</dd></div></dl></div>
        </Section>
        <Section id="ute-internal" title="내부에만 보여요" desc="고객용 미리보기와 고객 문서에는 들어가지 않아요.">
          <div className="ute-panel"><dl className="ute-rows">
            <div><dt>내부 확인</dt><dd>{checking ? '확인 중' : approval.status === 'error' ? `불러오지 못했어요 · ${approval.message}`
              : !current || current.approvedContentHash !== proposal.contentHash ? '요청 전'
              : current.internalApprovalStatus === 'APPROVED' ? `승인 · ${stamp(current.approvalDecidedAt)}${current.approvalReason ? ` · ${current.approvalReason}` : ''}`
              : current.internalApprovalStatus === 'PENDING' ? `확인 대기 · ${stamp(current.requestedAt)} 요청` : '다시 요청 필요'}</dd></div>
            <div><dt>고객 전달</dt><dd>{deliveries.length ? deliveries.map((d) => `${stamp(d.occurredAt)} · ${d.summary}`).join(' / ') : delivery ? `${stamp(delivery.sentAt)} · ${delivery.recipient}` : `견적 v${v} 전달 기록 없음`}</dd></div>
          </dl></div>
        </Section>
      </div></div>
      {bar}
    </section>
    <aside className="ute-preview" aria-label="고객용 미리보기">
      <h2>고객용 미리보기</h2>
      <p>고객에게 보일 모습이에요 · 읽기 전용 · 견적 v{v}</p>
      <dl>
        <dt>견적</dt><dd>{title}</dd>
        {proposal.proposalText && <><dt>내용</dt><dd>{proposal.proposalText}</dd></>}
        {proposal.registrationDetails?.deliveryImpact && <><dt>일정</dt><dd>{proposal.registrationDetails.deliveryImpact}</dd></>}
        <dt>금액</dt><dd>{amount}</dd>
      </dl>
    </aside>
    {dialog === 'versions' && <UtModal title="견적 버전 기록" width={480} onClose={close}>
      <p className="ute-dialog-sub">{crNumber} 견적 · 버전을 고르면 그 버전을 봐요. 기록은 최신 버전에만 남겨요.</p>
      <ul className="lra-versions">{sorted.map((row) => <li key={row.proposalVersionId}>
        <button type="button" aria-current={row.proposalVersionId === proposal.proposalVersionId || undefined} onClick={() => { onSelect(row.proposalVersionId); setDialog(null) }}>
          <strong>견적 v{row.versionNo}{row === sorted[0] ? ' · 최신' : ''}</strong><span>{stamp(row.createdAt)} · {quoteWon(row.proposedAmount, row.currency)}{row.status === 'DELIVERED' ? ' · 고객 전달' : ''}</span>
        </button></li>)}</ul>
    </UtModal>}
    {dialog === 'request' && <RequestDialog reviewId={reviewId} proposal={proposal} title={title} amount={amount} saving={saving} failed={failed} onClose={close}
      onSubmit={(reviewerMemberId, memo) => run(() => agreement.requestEstimateReview(proposal.proposalVersionId, { reviewerMemberId, expectedContentHash: proposal.contentHash, memo }))} />}
    {dialog === 'approve' && current && <ApproveDialog proposal={proposal} title={title} amount={amount} requestedAt={current.requestedAt} saving={saving} failed={failed} onClose={close}
      onSubmit={(reason) => run(() => agreement.approveProposal(proposal.proposalVersionId, { expectedContentHash: proposal.contentHash, reason }))} />}
    {dialog === 'deliver' && <DeliveryDrawer quoteVersion={v} saving={saving} failed={!!failed} methods={DELIVERY_METHODS} timeInput nextStep="고객 응답 기록" onClose={close} onSubmit={submitDelivery} />}
    {dialog === 'respond' && deliveryId && <RespondDialog crNumber={crNumber} proposal={proposal} title={title} saving={saving} failed={failed} onClose={close}
      onSubmit={(payload) => run(() => agreement.recordCustomerResponse(deliveryId, payload))} />}
  </>
}

type DialogBase = { proposal: agreement.ProposalResponse; title: string; saving: boolean; failed: string; onClose: () => void }

function Failed({ title, message }: { title: string; message: string }) {
  return message ? <Notice tone="danger" role="alert" title={title}>{message} 적은 내용은 그대로 있어요.</Notice> : null
}

function RequestDialog({ reviewId, proposal, title, amount, saving, failed, onClose, onSubmit }: DialogBase & { reviewId: string; amount: string; onSubmit: (reviewerMemberId: string, memo: string) => void }) {
  const [reviewers, setReviewers] = useState<{ companyMemberId: string; memberName: string }[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [reviewer, setReviewer] = useState('')
  const [memo, setMemo] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    agreement.listEstimateReviewers(reviewId, controller.signal)
      .then((rows) => { if (!controller.signal.aborted) { setReviewers(rows); setReviewer(rows[0]?.companyMemberId || '') } })
      .catch((error) => { if (!controller.signal.aborted) setLoadError(errorMessage(error)) })
    return () => controller.abort()
  }, [reviewId])
  const v = proposal.versionNo
  return <UtModal title={`견적 v${v} 내부 확인을 요청할까요?`} width={560} onClose={onClose} footer={<>
    <UtButton variant="secondary" disabled={saving} onClick={onClose}>취소</UtButton>
    <UtButton variant="primary" disabled={!reviewer || saving} aria-busy={saving} onClick={() => onSubmit(reviewer, memo.trim())}>{saving ? '요청 중' : failed ? '다시 요청' : '확인 요청'}</UtButton>
  </>}>
    <div className="lra-dialog"><p className="ute-dialog-sub">승인되면 고객 전달 기록과 고객 응답 기록을 할 수 있어요. 고객에게는 아무것도 보내지 않아요.</p>
    <Failed title="내부 확인을 요청하지 못했어요" message={failed} />
    <dl className="ute-dl lra-dl">
      <dt>견적 <span className="ut-badge neutral">v{v}</span></dt><dd>{title} · 견적 v{v} · {stamp(proposal.createdAt)}</dd>
      <dt>금액 <span className="ut-badge neutral">대외 금액</span></dt><dd>{amount} · VAT 별도</dd>
      <dt>확인하는 사람 <span className="ut-badge neutral">승인 권한</span></dt>
      <dd>{loadError ? <span className="danger" role="alert">확인할 사람을 불러오지 못했어요. {loadError}</span>
        : !reviewers ? '불러오는 중'
        : !reviewers.length ? '이 프로젝트에 승인 권한이 있는 멤버가 없어요. 설정에서 멤버 권한을 확인해 주세요.'
        : reviewers.length === 1 ? reviewers[0].memberName
        : <select className="lra-select" aria-label="확인하는 사람" value={reviewer} disabled={saving} onChange={(e) => setReviewer(e.target.value)}>
          {reviewers.map((r) => <option key={r.companyMemberId} value={r.companyMemberId}>{r.memberName}</option>)}</select>}</dd>
    </dl>
    <label className="ute-field"><span>확인할 사람에게 남길 말 (선택)</span>
      <textarea rows={3} value={memo} disabled={saving} placeholder={`예) 금액은 산정 기준이에요`} onChange={(e) => setMemo(e.target.value)} />
      <small>변경 이력에 남아요.</small></label>
    <Notice tone="info" title="승인 전에는 전달·응답을 기록할 수 없어요">요청 뒤 견적을 고치면 다시 요청해야 해요.</Notice></div>
  </UtModal>
}

function ApproveDialog({ proposal, title, amount, requestedAt, saving, failed, onClose, onSubmit }: DialogBase & { amount: string; requestedAt: string; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState('')
  const v = proposal.versionNo
  return <UtModal title={`견적 v${v}${josa(v, '을', '를')} 승인할까요?`} width={560} onClose={onClose} footer={<>
    <UtButton variant="secondary" disabled={saving} onClick={onClose}>취소</UtButton>
    <UtButton variant="primary" disabled={!reason.trim() || saving} aria-busy={saving} onClick={() => onSubmit(reason.trim())}>{saving ? '승인 중' : failed ? '다시 승인' : '승인'}</UtButton>
  </>}>
    <div className="lra-dialog"><p className="ute-dialog-sub">승인하면 담당자가 고객 전달과 고객 응답을 기록할 수 있어요. 고객에게는 아무것도 보내지 않아요.</p>
    <Failed title="승인하지 못했어요" message={failed} />
    <dl className="ute-dl lra-dl">
      <dt>견적 <span className="ut-badge neutral">v{v}</span></dt><dd>{title} · 견적 v{v} · {stamp(proposal.createdAt)}</dd>
      <dt>금액 <span className="ut-badge neutral">대외 금액</span></dt><dd>{amount} · VAT 별도</dd>
      <dt>요청 <span className="ut-badge neutral">대기</span></dt><dd>{stamp(requestedAt)}</dd>
    </dl>
    <label className="ute-field"><span>승인 사유</span>
      <textarea rows={3} value={reason} disabled={saving} placeholder="예) 산정 기준 금액 확인" onChange={(e) => setReason(e.target.value)} />
      <small>승인 기록과 변경 이력에 남아요.</small></label>
    <Notice tone="info" title="반려는 아직 준비 중이에요">고칠 점이 있으면 요청한 사람에게 따로 알려 주세요. 승인하지 않으면 견적은 대기로 남아요.</Notice></div>
  </UtModal>
}

function RespondDialog({ crNumber, proposal, title, saving, failed, onClose, onSubmit }: DialogBase & { crNumber: string; onSubmit: (payload: agreement.CustomerResponseCreateRequest) => void }) {
  const [status, setStatus] = useState<agreement.CustomerResponseStatus>()
  const [name, setName] = useState('')
  const [position, setPosition] = useState('')
  const [at, setAt] = useState(localNow)
  const [text, setText] = useState('')
  const needsText = !!status && status !== 'APPROVED' && !text.trim()
  const ready = !!status && !!name.trim() && !!at && !needsText
  const v = proposal.versionNo
  return <UtModal title="고객 응답을 기록할까요?" width={560} onClose={onClose} footer={<>
    <UtButton variant="secondary" disabled={saving} onClick={onClose}>취소</UtButton>
    <UtButton variant="primary" disabled={!ready || saving} aria-busy={saving}
      onClick={() => status && onSubmit({ status, responderName: name.trim(), responderPosition: position.trim() || null, confirmedAt: toIso(at), originalText: text.trim() || null })}>{saving ? '저장 중' : failed ? '다시 저장' : '기록 저장'}</UtButton>
  </>}>
    <div className="lra-dialog"><p className="ute-dialog-sub">고객이 답한 내용을 담당자가 기록해요. 고객에게 보내지 않아요.</p>
    <Failed title="고객 응답을 기록하지 못했어요" message={failed} />
    <dl className="ute-dl"><dt>견적</dt><dd>{crNumber} · 견적 v{v} · {title}</dd></dl>
    <div className="lra-fields">
      <label className="ute-field"><span>응답한 사람</span><input value={name} disabled={saving} placeholder="이름" onChange={(e) => setName(e.target.value)} /></label>
      <label className="ute-field"><span>직책 (선택)</span><input value={position} disabled={saving} placeholder="예) 매니저" onChange={(e) => setPosition(e.target.value)} /></label>
      <label className="ute-field"><span>응답 받은 시각</span><input type="datetime-local" value={at} disabled={saving} onChange={(e) => setAt(e.target.value)} /></label>
    </div>
    <fieldset className="ute-radios" disabled={saving}>
      <legend>결과</legend>
      {RESPONSES.map((option) => <label key={option.id}>
        <input type="radio" name="lra-response" checked={status === option.id} onChange={() => setStatus(option.id)} />
        <span><strong>{option.label}</strong><small>{option.description(v)}</small></span>
      </label>)}
    </fieldset>
    <label className="ute-field">
      <span>고객 응답 원문·메모{status && status !== 'APPROVED' ? '' : ' (선택)'}</span>
      <textarea rows={3} value={text} disabled={saving} aria-invalid={needsText || undefined} placeholder="재협의 요청·거절은 이유를 꼭 적어요." onChange={(e) => setText(e.target.value)} />
      <small className={needsText ? 'danger' : undefined}>{needsText ? '이유를 적어야 저장할 수 있어요.' : '변경 이력에 남아요.'}</small>
    </label>
    <div className="ute-unchanged"><strong>바뀌지 않는 것</strong><p>청구는 만들지 않아요. 고객에게 아무것도 보내지 않아요. 예산·정산에는 합의 금액만 반영돼요.</p></div></div>
  </UtModal>
}
