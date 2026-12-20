/* 요청 최종 검토 (실서비스). 기존 AI 작업 화면의 판단 확정·검토 보류를 새 화면에 옮겼다.
 * 확정 전에 대응 전략(유상 변경합의·맞교환·무상 지원)을 고르고, 담당자 판단이 빠졌거나 '불명확'이면 확정을 막는다 */
import { useCallback, useState } from 'react'
import { CircleAlert } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import { STRATEGY_OPTIONS, type StrategyId } from '../ai-workspace/ai-task/AiTaskOverlays'
import { findPmJudgmentGaps } from '../ai-workspace/pmJudgmentGate'
import { makeEstimateNonBillable } from '../ai-workspace/freeSupport'
import type { OrchestrationRunner } from '../ai-workspace/ai-task/orchestrationRunner'
import type { ReviewDto } from '../ai-workspace/api/workflow'
import { UtModal } from '../../demo/ut56/ui'
import type { Judgments } from './useLiveRequestAnalysis'

type Props = {
  runner: OrchestrationRunner; review: ReviewDto | null; judgments: Judgments; canApprove: boolean; crNumber: string
  /** 판단이 필요한 항목으로 이동 (요청 항목 id) */
  onFocusItem: (requestItemId: string) => void
  onSaved: () => void
}

/** 확정을 막는 이유와 첫 대상 항목. 막을 이유가 없으면 null */
export const finalReviewBlock = (review: ReviewDto | null, judgments: Judgments) => {
  const { missing, unclear } = findPmJudgmentGaps(review?.items ?? [], judgments)
  const list = missing.length ? missing : unclear
  if (!list.length) return null
  const names = list.map((i) => i.content.split(' — ')[0]).join(', ')
  return { itemId: list[0].requestItemId, text: missing.length ? `담당자 판단이 필요한 항목이 ${missing.length}개 있어요: ${names}` : `판단 보류인 항목이 ${unclear.length}개 있어요: ${names}` }
}

export function FinalReview({ runner, review, judgments, canApprove, crNumber, onFocusItem, onSaved }: Props) {
  const block = finalReviewBlock(review, judgments)
  const [dialog, setDialog] = useState(false)
  const [strategy, setStrategy] = useState<StrategyId | null>(null)
  const [saving, setSaving] = useState<'approve' | 'hold' | null>(null)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const close = useCallback(() => { if (!saving) setDialog(false) }, [saving])

  const submit = async (decision: 'approve' | 'hold') => {
    setSaving(decision); setError(''); setDone('')
    try {
      if (decision === 'approve' && strategy === 'absorb_free') await makeEstimateNonBillable(review?.reviewVersionId)
      await runner.submitFinalReview(decision, { latest: decision === 'approve' && strategy === 'absorb_free' })
      setDialog(false)
      setDone(decision === 'approve' ? '판단을 확정했어요.' : '최종 검토를 보류했어요.')
      onSaved()
    } catch (e) { setError(errorMessage(e)) }
    finally { setSaving(null) }
  }

  return <section className="lra-section lra-final" aria-labelledby="lra-final">
    <div className="lra-section-head">
      <h2 id="lra-final">최종 검토</h2>
      <span className="ut-badge warning">담당자 확정 대기</span>
      <p>AI 분석이 끝났어요. 대응 전략을 골라 판단을 확정하거나 검토를 보류해요. 고객에게 보내지 않아요.</p>
    </div>
    {block && <p className="lra-error" role="status"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{block.text}
      <button type="button" className="lra-link" onClick={() => onFocusItem(block.itemId)}>위치 보기</button></p>}
    {!canApprove && <p className="lra-note">승인 권한이 있는 담당자만 확정하거나 보류할 수 있어요.</p>}
    <div className="lra-final-actions">
      <button type="button" className="ut-button secondary" disabled={!canApprove || !!saving} aria-busy={saving === 'hold'} onClick={() => void submit('hold')}>{saving === 'hold' ? '저장 중' : '검토 보류'}</button>
      <button type="button" className="ut-button primary" disabled={!canApprove || !!saving || !!block} onClick={() => { setStrategy(null); setError(''); setDialog(true) }}>판단 확정</button>
    </div>
    {done && <p className="lra-note" role="status">{done}</p>}
    {error && !dialog && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{error}</p>}
    {dialog && <UtModal title={`${crNumber} 판단을 확정할까요?`} width={480} onClose={close}
      footer={<>
        <button type="button" className="ut-button secondary" disabled={!!saving} onClick={close}>취소</button>
        <button type="button" className="ut-button primary" disabled={!strategy || !!saving} aria-busy={saving === 'approve'} onClick={() => void submit('approve')}>{saving === 'approve' ? '저장 중' : '판단 확정'}</button>
      </>}>
      <div className="lra-strategies" role="radiogroup" aria-label="대응 전략">
        {STRATEGY_OPTIONS.map((option) => {
          const [name, ...rest] = option.label.split(' · ')
          return <label key={option.id} className={`lra-strategy${strategy === option.id ? ' on' : ''}`}>
            <input type="radio" name="lra-strategy" checked={strategy === option.id} onChange={() => setStrategy(option.id)} />
            <span><strong>{name}</strong><small>{rest.join(' · ')}</small></span>
          </label>
        })}
      </div>
      {strategy === 'absorb_free' && <p className="lra-dialog-text">산정 항목을 모두 비청구로 바꾼 뒤 확정해요.</p>}
      {error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{error} 고른 전략은 그대로 있어요.</p>}
    </UtModal>}
  </section>
}
