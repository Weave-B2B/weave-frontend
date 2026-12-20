/* 견적 작성·고치기 (실서비스). 기존 영향·견적 화면의 견적서 등록(제목·수신·유효 기간·일정 영향·본문)을 새 화면 창으로 옮겼다.
 * 금액은 최신 산정의 대외 금액만 쓴다. 초안은 고치고, 내부 확인 요청·승인·전달된 견적이나 산정이 바뀐 견적은 새 버전으로 만든다 */
import { useState } from 'react'
import { CircleAlert } from 'lucide-react'
import { ApiError, errorMessage } from '../../shared/api/client'
import { createProposal, updateProposalDraft, type ProposalResponse } from '../agreements/api/estimateAgreement'
import { registrationMissing } from '../ai-workspace/impactViewState'
import type { EstimateSummaryDto } from '../ai-workspace/api/workflow'
import { UtModal } from '../../demo/ut56/ui'
import { quoteWon } from './QuoteLive'

const isoDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const plusDays = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return isoDay(d) }

/** 견적을 쓸 수 없는 이유. 쓸 수 있으면 빈 문자열 (기존 화면과 같은 순서) */
export const quoteWriteBlock = (reviewStatus: string | undefined, estimate: EstimateSummaryDto | null) =>
  reviewStatus !== 'FROZEN' ? '산정 최종 검토(판단 확정)가 끝나야 견적을 쓸 수 있어요.'
  : !estimate?.pricing?.input_hash || estimate.supplyAmount == null ? '최신 산정 금액이 확정돼야 견적을 쓸 수 있어요.'
  : ''

export function QuoteEditor({ reviewId, estimate, base, mode, defaultTitle, onClose, onSaved }: {
  reviewId: string; estimate: EstimateSummaryDto; base: ProposalResponse | null; mode: 'edit' | 'create'; defaultTitle: string
  onClose: () => void; onSaved: (saved: ProposalResponse) => void
}) {
  const details = base?.registrationDetails
  const [values, setValues] = useState({
    title: details?.title?.trim() || defaultTitle, recipient: details?.recipient?.trim() || '고객사 담당자',
    validUntil: mode === 'edit' && details?.validUntil ? details.validUntil : plusDays(14), deliveryImpact: details?.deliveryImpact ?? '', body: base?.proposalText ?? '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const missing = registrationMissing(values, isoDay(new Date()))
  const amount = estimate.supplyAmount!
  const currency = estimate.currency || 'KRW'
  const set = (key: keyof typeof values) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }))
  const save = async () => {
    setSaving(true); setError('')
    const { body, ...registrationDetails } = values
    const payload = { proposalText: body.trim() || `${values.title}\n${values.deliveryImpact}`, proposedAmount: amount, currency, registrationDetails, calculationSnapshotHash: estimate.pricing!.input_hash! }
    try { onSaved(mode === 'edit' && base ? await updateProposalDraft(base.proposalVersionId, { ...payload, expectedContentHash: base.contentHash }) : await createProposal({ ...payload, reviewVersionId: reviewId })) }
    catch (e) { setError(e instanceof ApiError && e.status === 409 ? '다른 곳에서 먼저 견적이 바뀌었어요. 창을 닫고 다시 불러온 뒤 확인해 주세요.' : errorMessage(e)) }
    finally { setSaving(false) }
  }
  return <UtModal title={mode === 'edit' && base ? `견적 v${base.versionNo} 고치기` : base ? `견적 새 버전 만들기 (v${base.versionNo} 다음)` : '견적 만들기'} width={640} onClose={() => { if (!saving) onClose() }}
    footer={<>
      <button type="button" className="ut-button secondary" disabled={saving} onClick={onClose}>취소</button>
      <button type="button" className="ut-button primary" disabled={saving || missing.length > 0} aria-busy={saving} onClick={() => void save()}>{saving ? '저장 중' : mode === 'edit' ? '저장' : '초안 만들기'}</button>
    </>}>
    <div className="ute-dialog">
      <p className="lra-dialog-text">저장해도 고객에게 보내지 않아요. 내부 확인을 받은 뒤 고객 전달을 기록해요.</p>
      <div className="lra-fields">
        <label className="ute-field"><span>견적 제목</span><input value={values.title} disabled={saving} onChange={set('title')} /></label>
        <label className="ute-field"><span>받는 분</span><input value={values.recipient} disabled={saving} onChange={set('recipient')} /></label>
        <label className="ute-field"><span>유효 기한</span><input type="date" value={values.validUntil} disabled={saving} onChange={set('validUntil')} /></label>
        <label className="ute-field"><span>일정 영향</span><input value={values.deliveryImpact} disabled={saving} placeholder="예: 1주 추가" onChange={set('deliveryImpact')} /></label>
      </div>
      <label className="ute-field"><span>본문 (고객에게 보일 내용)</span><textarea rows={6} value={values.body} disabled={saving} onChange={set('body')} /></label>
      <dl className="ute-dl"><div><dt>대외 금액 (VAT 별도)</dt><dd>{quoteWon(amount, currency)} · 최신 산정 금액</dd></div></dl>
      {missing.length > 0 && <p className="lra-error" role="status"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{missing.join(', ')}을 확인해 주세요.</p>}
      {error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{error} 적은 내용은 그대로 있어요.</p>}
    </div>
  </UtModal>
}
