/* 영향 산정 공수 편집 (실서비스). 기존 영향·견적 화면의 줄별 공수·직군·등급·청구 처리 방식 수정과 과업 추가를 새 화면 창으로 옮겼다.
 * 공수는 0.25 MD 단위, 저장 사유는 기존 화면과 같은 규칙으로 바뀐 내용에서 만든다. 직군·등급은 산정에 쓴 단가표 하나가 확인될 때만 고른다 */
import { useEffect, useState } from 'react'
import { CircleAlert } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import { addEstimateLine, getEstimateSummary, updateEstimateLine, type EstimateLineResponse, type EstimateSummaryResponse } from '../agreements/api/estimateAgreement'
import { getEstimateRateCard, type EstimateRoleRate } from '../projects/api/projects'
import { UtModal } from '../../demo/ut56/ui'

type Draft = { md: string; billable: boolean; roleRateId: string }
type NewLine = { itemId: string; task: string; roleRateId: string; md: string; billable: boolean }
/** 0 이상, 0.25 MD 단위만 받는다 (기존 화면의 시간 입력과 같은 규칙) */
export const validMd = (text: string) => { const value = Number(text); return text.trim() !== '' && Number.isFinite(value) && value >= 0 && (value * 4) % 1 === 0 }
export const editReason = (mdChanged: boolean, billableChanged: boolean, roleChanged = false) => `PM ${[mdChanged && '공수', roleChanged && '직군·등급', billableChanged && '청구 처리 방식'].filter(Boolean).join('·')} 일괄 수정`
/** 산정에 쓴 단가표 (기존 영향·견적 화면과 같은 규칙). 하나로 정해지지 않으면 null */
export const summaryRateCardId = (summary: Pick<EstimateSummaryResponse, 'pricing' | 'estimationBasis'>) => summary.estimationBasis
  ? (summary.estimationBasis.rateCardsComplete && summary.estimationBasis.rateCards.length === 1 ? summary.estimationBasis.rateCards[0].versionId : null)
  : summary.pricing?.rate_card_id || null
const GRADES: Record<string, string> = { UNSPECIFIED: '등급 미구분', JUNIOR: '초급', MID: '중급', SENIOR: '고급' }
const rateLabel = (rate: EstimateRoleRate) => `${rate.jobRoleName} · ${GRADES[rate.grade ?? 'UNSPECIFIED']}`

export function EffortEditor({ projectId, reviewId, items, roleName, itemNo, onClose, onSaved, onOpenLegacy }: {
  projectId: string; reviewId: string; items: { requestItemId: string; label: string }[]
  roleName: (code: string) => string; itemNo: (id: string) => string; onClose: () => void; onSaved: () => void; onOpenLegacy?: () => void
}) {
  const [lines, setLines] = useState<EstimateLineResponse[] | null>(null)
  const [inputHash, setInputHash] = useState<string | null>(null)
  const [rates, setRates] = useState<EstimateRoleRate[] | null>(null)
  const [added, setAdded] = useState<NewLine[]>([])
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    getEstimateSummary(reviewId, controller.signal).then((summary) => {
      if (controller.signal.aborted) return
      setLines(summary.lines)
      setInputHash(summary.pricing?.input_hash ?? null)
      setDrafts(Object.fromEntries(summary.lines.map((line) => [line.estimateLineId, { md: String(line.estimatedMd), billable: line.billable !== false, roleRateId: line.roleRateId ?? '' }])))
      const rateCardId = summaryRateCardId(summary)
      if (rateCardId) getEstimateRateCard(projectId, rateCardId, controller.signal).then((card) => { if (!controller.signal.aborted) setRates(card.roleRates) }, () => undefined)
    }).catch((e) => { if (!controller.signal.aborted) setError(errorMessage(e)) })
    return () => controller.abort()
  }, [projectId, reviewId])
  const editable = (lines ?? []).filter((line) => line.estimateStatus !== 'CONFIRMED')
  const invalid = editable.filter((line) => !validMd(drafts[line.estimateLineId]?.md ?? ''))
  const roleChanged = (line: EstimateLineResponse) => !!drafts[line.estimateLineId]?.roleRateId && drafts[line.estimateLineId].roleRateId !== (line.roleRateId ?? '')
  const changes = editable.filter((line) => { const d = drafts[line.estimateLineId]; return d && validMd(d.md) && (Number(d.md) !== line.estimatedMd || d.billable !== (line.billable !== false) || roleChanged(line)) })
  const addedReady = added.filter((a) => a.task.trim() && a.roleRateId && validMd(a.md) && Number(a.md) > 0)
  const addedInvalid = added.length !== addedReady.length
  const patchAdded = (i: number, patch: Partial<NewLine>) => setAdded((all) => all.map((a, j) => j === i ? { ...a, ...patch } : a))
  const save = async () => {
    setSaving(true); setError('')
    try {
      // 과업 추가는 지금 산정 기준(input hash)으로 먼저 보낸다. 줄 수정은 기준값을 받지 않는다
      for (const a of addedReady) {
        const rate = rates!.find((r) => r.roleRateId === a.roleRateId)!
        await addEstimateLine(reviewId, { requestItemId: a.itemId, expectedInputHash: inputHash, task: a.task.trim(), jobRoleId: rate.jobRoleId, roleRateId: rate.roleRateId, estimatedMd: Number(a.md), billable: a.billable, reason: 'PM 과업 수동 추가' })
      }
      for (const line of changes) {
        const d = drafts[line.estimateLineId]
        const rate = roleChanged(line) ? rates?.find((r) => r.roleRateId === d.roleRateId) : undefined
        await updateEstimateLine(line.estimateLineId, {
          task: line.task, jobRoleId: rate?.jobRoleId ?? line.jobRoleId, roleRateId: rate?.roleRateId ?? line.roleRateId, estimatedMd: Number(d.md), assumptions: line.assumptions,
          estimateEditReason: editReason(Number(d.md) !== line.estimatedMd, d.billable !== (line.billable !== false), !!rate), billable: d.billable,
        })
      }
      onSaved()
    } catch (e) { setError(`${errorMessage(e)} 저장하지 못한 줄이 있어요. 다시 열어 확인해 주세요.`) }
    finally { setSaving(false) }
  }
  return <UtModal title="공수 편집" width={760} onClose={() => { if (!saving) onClose() }}
    footer={<>
      {onOpenLegacy && <button type="button" className="lra-link lra-footer-left" disabled={saving} onClick={onOpenLegacy}>경비·할인 등 산정 상세 (기존 화면)</button>}
      <button type="button" className="ut-button secondary" disabled={saving} onClick={onClose}>취소</button>
      <button type="button" className="ut-button primary" disabled={saving || (!changes.length && !addedReady.length) || invalid.length > 0 || addedInvalid} aria-busy={saving} onClick={() => void save()}>{saving ? '저장 중' : '저장'}</button>
    </>}>
    <div className="ute-dialog">
      <p className="lra-dialog-text">공수·직군·청구 여부를 바꾸거나 과업을 더하면 금액·일정이 다시 계산돼요. 확정된 줄은 바꿀 수 없어요.</p>
      {lines && !rates && <p className="lra-note">산정에 쓴 단가표를 하나로 확인할 수 없어 직군·등급 변경과 과업 추가는 기존 화면에서 해요.</p>}
      {!lines && !error && <p className="lra-note" role="status">산정 줄을 불러오는 중이에요.</p>}
      {lines && <div className="ut-table-wrap"><table className="ut-table lra-effort-table">
        <thead><tr><th>작업</th><th>직군</th><th>항목</th><th className="num">공수 MD</th><th>청구</th></tr></thead>
        <tbody>{lines.map((line) => {
          const d = drafts[line.estimateLineId]
          const locked = line.estimateStatus === 'CONFIRMED'
          const bad = !locked && d && !validMd(d.md)
          return <tr key={line.estimateLineId}>
            <td>{line.task}</td>
            <td>{rates && !locked ? <select aria-label={`${line.task} 직군·등급`} value={d?.roleRateId ?? ''} disabled={saving}
              onChange={(e) => setDrafts((all) => ({ ...all, [line.estimateLineId]: { ...all[line.estimateLineId], roleRateId: e.target.value } }))}>
              {!rates.some((r) => r.roleRateId === d?.roleRateId) && <option value={d?.roleRateId ?? ''}>{roleName(line.jobRoleCode)}</option>}
              {rates.map((r) => <option key={r.roleRateId} value={r.roleRateId}>{rateLabel(r)}</option>)}
            </select> : roleName(line.jobRoleCode)}</td>
            <td>{(line.itemIds?.length ? line.itemIds : [line.requestItemId]).map(itemNo).join(', ')}</td>
            <td className="num"><input type="number" min={0} step={0.25} value={d?.md ?? ''} disabled={locked || saving} aria-invalid={bad || undefined} aria-label={`${line.task} 공수 MD`}
              onChange={(e) => setDrafts((all) => ({ ...all, [line.estimateLineId]: { ...all[line.estimateLineId], md: e.target.value } }))} /></td>
            <td><label className="lra-check"><input type="checkbox" checked={d?.billable ?? true} disabled={locked || saving}
              onChange={(e) => setDrafts((all) => ({ ...all, [line.estimateLineId]: { ...all[line.estimateLineId], billable: e.target.checked } }))} />{locked ? '확정' : d?.billable ? '청구' : '비청구'}</label></td>
          </tr>
        })}
        {added.map((a, i) => <tr key={`new-${i}`} className="lra-effort-new">
          <td><input aria-label={`추가 과업 ${i + 1} 이름`} placeholder="세부 과업" value={a.task} disabled={saving} onChange={(e) => patchAdded(i, { task: e.target.value })} /></td>
          <td><select aria-label={`추가 과업 ${i + 1} 직군·등급`} value={a.roleRateId} disabled={saving} onChange={(e) => patchAdded(i, { roleRateId: e.target.value })}>
            <option value="" disabled>직군·등급</option>{rates!.map((r) => <option key={r.roleRateId} value={r.roleRateId}>{rateLabel(r)}</option>)}</select></td>
          <td><select aria-label={`추가 과업 ${i + 1} 항목`} value={a.itemId} disabled={saving} onChange={(e) => patchAdded(i, { itemId: e.target.value })}>
            {items.map((it) => <option key={it.requestItemId} value={it.requestItemId}>{it.label}</option>)}</select></td>
          <td className="num"><input type="number" min={0} step={0.25} aria-label={`추가 과업 ${i + 1} 공수 MD`} value={a.md} disabled={saving} onChange={(e) => patchAdded(i, { md: e.target.value })} /></td>
          <td><label className="lra-check"><input type="checkbox" checked={a.billable} disabled={saving} onChange={(e) => patchAdded(i, { billable: e.target.checked })} />{a.billable ? '청구' : '비청구'}</label>
            <button type="button" className="lra-link" disabled={saving} onClick={() => setAdded((all) => all.filter((_, j) => j !== i))}>빼기</button></td>
        </tr>)}</tbody>
      </table></div>}
      {lines && rates && items.length > 0 && <button type="button" className="ut-button ghost sm lra-effort-add" disabled={saving}
        onClick={() => setAdded((all) => [...all, { itemId: items[0].requestItemId, task: '', roleRateId: '', md: '', billable: true }])}>과업 추가</button>}
      {addedInvalid && <p className="lra-note">추가 과업은 이름·직군·0보다 큰 공수(0.25 MD 단위)를 모두 적어야 저장돼요.</p>}
      {invalid.length > 0 && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />공수는 0 이상, 0.25 MD 단위로 적어 주세요.</p>}
      {error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{error}</p>}
    </div>
  </UtModal>
}
