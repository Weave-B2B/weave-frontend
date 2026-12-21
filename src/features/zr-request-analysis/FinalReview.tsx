/* 요청 최종 검토 (05-F10·F10b, 실서비스). 기존 AI 작업 화면의 판단 확정·검토 보류를 새 화면에 옮겼다.
 * 대응 전략(유상 변경 합의·맞교환·무상 지원)을 본문에서 고르고, 확정·보류는 하단 액션 바에서 한다.
 * 담당자 판단이 빠졌거나 '불명확'이면 확정을 막는다 */
import { useState } from 'react'
import { CircleAlert, Info, TriangleAlert } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import type { StrategyId } from '../ai-workspace/ai-task/AiTaskOverlays'
import { findPmJudgmentGaps } from '../ai-workspace/pmJudgmentGate'
import { isScopeTarget } from '../ai-workspace/itemScope'
import { makeEstimateNonBillable } from '../ai-workspace/freeSupport'
import type { OrchestrationRunner } from '../ai-workspace/ai-task/orchestrationRunner'
import type { ReviewDto } from '../ai-workspace/api/workflow'
import type { Judgments } from './useLiveRequestAnalysis'
import { Drawer } from './Drawer'

type ItemNo = (requestItemId: string) => string

export const STRATEGIES: { id: StrategyId; name: string; text: string }[] = [
  { id: 'paid_change', name: '유상 변경 합의', text: '범위 밖 항목을 추가 비용으로 견적에 올려요.' },
  { id: 'trade_off', name: '맞교환', text: '범위 밖 항목 대신 계약 안 다른 작업을 빼요. 빼는 작업은 산정 화면에서 골라요.' },
  { id: 'absorb_free', name: '무상 지원', text: '추가 비용 없이 진행해요. 산정 줄은 청구하지 않음으로 바꾼 뒤 확정돼요.' },
]

/** '…로/…으로' (받침이 있으면 '으로', ㄹ 받침은 '로') */
const withRo = (word: string) => { const code = word.charCodeAt(word.length - 1) - 0xac00; const final = code >= 0 && code < 11172 ? code % 28 : 0; return `${word}${final && final !== 8 ? '으로' : '로'}` }

/** 확정을 막는 이유와 첫 대상 항목. 막을 이유가 없으면 null */
export const finalReviewBlock = (review: ReviewDto | null, judgments: Judgments, itemNo: ItemNo = () => '') => {
  const { missing, unclear } = findPmJudgmentGaps(review?.items ?? [], judgments)
  const list = missing.length ? missing : unclear
  if (!list.length) return null
  const names = list.map((i) => itemNo(i.requestItemId) || i.content.split(' — ')[0]).join(', ')
  const first = itemNo(list[0].requestItemId)
  return { itemId: list[0].requestItemId, link: first ? `${first} 위치 보기` : '위치 보기',
    text: missing.length ? `${names} 판단이 없어 확정할 수 없어요. 판단을 마치면 확정할 수 있어요.` : `${names} 판단이 보류라 확정할 수 없어요. 범위 안·밖으로 정하면 확정할 수 있어요.` }
}

/** 범위 판정 대상 항목의 최신 담당자 판단 집계 */
export const judgmentCounts = (review: ReviewDto | null, judgments: Judgments) => {
  const counts = { out: [] as string[], in: 0, none: 0 }
  for (const item of review?.items ?? []) {
    const list = judgments[item.requestItemId] ?? []
    if (!isScopeTarget(item.itemType, item.intent, list.length > 0)) continue
    const latest = list[0]?.scopeStatus
    if (latest === 'OUT_OF_SCOPE') counts.out.push(item.requestItemId)
    else if (latest === 'IN_SCOPE') counts.in++
    else counts.none++
  }
  return counts
}

export function useFinalReview(runner: OrchestrationRunner, review: ReviewDto | null, onSaved: () => void) {
  const [strategy, setStrategy] = useState<StrategyId | null>(null)
  const [saving, setSaving] = useState<'approve' | 'hold' | null>(null)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const submit = async (decision: 'approve' | 'hold') => {
    setSaving(decision); setError(''); setDone('')
    try {
      if (decision === 'approve' && strategy === 'absorb_free') await makeEstimateNonBillable(review?.reviewVersionId)
      await runner.submitFinalReview(decision, { latest: decision === 'approve' && strategy === 'absorb_free' })
      setDone(decision === 'approve' ? '판단을 확정했어요.' : '최종 검토를 보류했어요.')
      onSaved()
    } catch (e) { setError(errorMessage(e)) }
    finally { setSaving(null) }
  }
  return { strategy, setStrategy, saving, error, done, submit }
}
export type FinalReviewState = ReturnType<typeof useFinalReview>

/** 하단 액션 바의 최종 검토 버튼 */
export function FinalReviewActions({ state, blocked, canApprove }: { state: FinalReviewState; blocked: boolean; canApprove: boolean }) {
  const reason = !canApprove ? '승인 권한이 있는 담당자만 확정하거나 보류할 수 있어요.' : blocked ? '판단이 끝나지 않은 항목이 있어요.' : !state.strategy ? '대응 전략을 먼저 골라 주세요.' : undefined
  return <>
    {reason && <span className="lra-bar-note" role="status">{reason}</span>}
    <button type="button" className="ut-button secondary" disabled={!canApprove || !!state.saving} aria-busy={state.saving === 'hold'} onClick={() => void state.submit('hold')}>{state.saving === 'hold' ? '저장 중' : '검토 보류'}</button>
    <button type="button" className="ut-button primary" disabled={!!reason || !!state.saving} title={reason} aria-busy={state.saving === 'approve'} onClick={() => void state.submit('approve')}>{state.saving === 'approve' ? '저장 중' : '판단 확정'}</button>
  </>
}

export function FinalReview({ state, review, judgments, canApprove, crNumber, itemNo, amount, onFocusItem }: {
  state: FinalReviewState; review: ReviewDto | null; judgments: Judgments; canApprove: boolean; crNumber: string; itemNo: ItemNo
  /** 최신 산정의 대외 금액 문구. 없으면 null */
  amount: string | null
  /** 판단이 필요한 항목으로 이동 (요청 항목 id) */
  onFocusItem: (requestItemId: string) => void
}) {
  const block = finalReviewBlock(review, judgments, itemNo)
  const counts = judgmentCounts(review, judgments)
  const [comparing, setComparing] = useState(false)
  const outNos = counts.out.map(itemNo).join(', ') || '범위 밖 항목'
  const compare: Record<StrategyId, [string, string, string]> = {
    paid_change: [amount ? `추가 비용 ${amount}` : '추가 비용 (산정 금액)', `${outNos}를 변경 범위로 더해요`, '견적 작성 → 내부 확인 → 고객 전달'],
    trade_off: ['추가 비용 없음', `${outNos} 대신 계약 안 작업을 같은 공수만큼 빼요`, '산정 화면에서 뺄 작업 선택'],
    absorb_free: ['추가 비용 없음 · 회사가 공수 부담', `${outNos}를 청구 없이 진행해요`, '산정 줄을 청구하지 않음으로 바꾼 뒤 확정'],
  }
  return <section className="lra-section lra-final" aria-labelledby="lra-final">
    <div className="lra-section-head">
      <h2 id="lra-final">최종 검토</h2>
      <button type="button" className="lra-link lra-final-compare" onClick={() => setComparing(true)}>대응 전략 비교</button>
      <p>항목 판단을 모아 요청 전체의 대응 전략을 정해요. 확정하면 영향 산정과 견적으로 이어져요. 고객에게 보내지 않아요.</p>
    </div>
    <div className="lra-final-counts"><strong>항목 판단</strong>
      <span className="ut-badge warning">범위 밖 {counts.out.length}</span><span className="ut-badge success">범위 안 {counts.in}</span>
      {counts.none > 0 && <span className="ut-badge danger">판단 없음 {counts.none}</span>}</div>
    <fieldset className="lra-strategy-list" disabled={!canApprove || !!state.saving}>
      <legend>대응 전략</legend>
      {STRATEGIES.map((s) => <label key={s.id} className="lra-strategy-row">
        <input type="radio" name="lra-strategy" checked={state.strategy === s.id} onChange={() => state.setStrategy(s.id)} />
        <span><strong>{s.name}</strong><small>{s.text}</small></span>
      </label>)}
    </fieldset>
    {block && <div className="lra-final-block"><p className="lra-error" role="status"><TriangleAlert size={16} strokeWidth={1.5} aria-hidden />{block.text}</p>
      <button type="button" className="lra-link" onClick={() => onFocusItem(block.itemId)}>{block.link}</button></div>}
    {!canApprove && <p className="lra-note">승인 권한이 있는 담당자만 확정하거나 보류할 수 있어요.</p>}
    {state.done && <p className="lra-note" role="status">{state.done}</p>}
    {state.error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{state.error} 고른 전략은 그대로 있어요.</p>}
    {comparing && <Drawer title="대응 전략 비교" description={`${crNumber} · ${counts.out.length ? `범위 밖 ${outNos} 기준` : '범위 밖으로 판단한 항목 없음'}${amount ? ` · 산정 금액 ${amount}` : ''}`} onClose={() => setComparing(false)}
      footer={<>
        <button type="button" className="ut-button secondary" onClick={() => setComparing(false)}>닫기</button>
        {state.strategy && canApprove && <button type="button" className="ut-button primary" onClick={() => setComparing(false)}>{withRo(STRATEGIES.find((s) => s.id === state.strategy)!.name)} 선택</button>}
      </>}>
      {STRATEGIES.map((s) => <button key={s.id} type="button" className={`lra-compare${state.strategy === s.id ? ' on' : ''}`} disabled={!canApprove} aria-pressed={state.strategy === s.id} onClick={() => state.setStrategy(s.id)}>
        <strong>{s.name}{state.strategy === s.id && <span className="ut-badge brand">선택됨</span>}</strong>
        <dl>{(['고객 부담', '계약 범위', '다음 단계'] as const).map((label, i) => <div key={label}><dt>{label}</dt><dd>{compare[s.id][i]}</dd></div>)}</dl>
      </button>)}
      <div className="lra-notice" role="note"><Info size={20} strokeWidth={1.5} aria-hidden />
        <div><strong>전략은 담당자가 정해요</strong><p>AI는 판단 근거만 보여 줘요. 고른 전략은 판단 확정 때 기록돼요.</p></div></div>
    </Drawer>}
  </section>
}
