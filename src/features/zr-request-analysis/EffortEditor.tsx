/* 영향 산정 공수 편집 (실서비스). 기존 영향·견적 화면의 줄별 공수·청구 처리 방식 수정을 새 화면 창으로 옮겼다.
 * 공수는 0.25 MD 단위, 저장 사유는 기존 화면과 같은 규칙으로 바뀐 내용에서 만든다. 직군·등급 변경과 줄 추가는 기존 화면에서 한다 */
import { useEffect, useState } from 'react'
import { CircleAlert } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import { getEstimateSummary, updateEstimateLine, type EstimateLineResponse } from '../agreements/api/estimateAgreement'
import { UtModal } from '../../demo/ut56/ui'

type Draft = { md: string; billable: boolean }
/** 0 이상, 0.25 MD 단위만 받는다 (기존 화면의 시간 입력과 같은 규칙) */
export const validMd = (text: string) => { const value = Number(text); return text.trim() !== '' && Number.isFinite(value) && value >= 0 && (value * 4) % 1 === 0 }
export const editReason = (mdChanged: boolean, billableChanged: boolean) => `PM ${[mdChanged && '공수', billableChanged && '청구 처리 방식'].filter(Boolean).join('·')} 일괄 수정`

export function EffortEditor({ reviewId, roleName, itemNo, onClose, onSaved, onOpenLegacy }: {
  reviewId: string; roleName: (code: string) => string; itemNo: (id: string) => string; onClose: () => void; onSaved: () => void; onOpenLegacy?: () => void
}) {
  const [lines, setLines] = useState<EstimateLineResponse[] | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    getEstimateSummary(reviewId, controller.signal).then((summary) => {
      if (controller.signal.aborted) return
      setLines(summary.lines)
      setDrafts(Object.fromEntries(summary.lines.map((line) => [line.estimateLineId, { md: String(line.estimatedMd), billable: line.billable !== false }])))
    }).catch((e) => { if (!controller.signal.aborted) setError(errorMessage(e)) })
    return () => controller.abort()
  }, [reviewId])
  const editable = (lines ?? []).filter((line) => line.estimateStatus !== 'CONFIRMED')
  const invalid = editable.filter((line) => !validMd(drafts[line.estimateLineId]?.md ?? ''))
  const changes = editable.filter((line) => { const d = drafts[line.estimateLineId]; return d && validMd(d.md) && (Number(d.md) !== line.estimatedMd || d.billable !== (line.billable !== false)) })
  const save = async () => {
    setSaving(true); setError('')
    try {
      for (const line of changes) {
        const d = drafts[line.estimateLineId]
        await updateEstimateLine(line.estimateLineId, {
          task: line.task, jobRoleId: line.jobRoleId, roleRateId: line.roleRateId, estimatedMd: Number(d.md), assumptions: line.assumptions,
          estimateEditReason: editReason(Number(d.md) !== line.estimatedMd, d.billable !== (line.billable !== false)), billable: d.billable,
        })
      }
      onSaved()
    } catch (e) { setError(`${errorMessage(e)} 저장하지 못한 줄이 있어요. 다시 열어 확인해 주세요.`) }
    finally { setSaving(false) }
  }
  return <UtModal title="공수 편집" width={760} onClose={() => { if (!saving) onClose() }}
    footer={<>
      {onOpenLegacy && <button type="button" className="lra-link lra-footer-left" disabled={saving} onClick={onOpenLegacy}>직군·등급 변경, 작업 추가 (기존 화면)</button>}
      <button type="button" className="ut-button secondary" disabled={saving} onClick={onClose}>취소</button>
      <button type="button" className="ut-button primary" disabled={saving || !changes.length || invalid.length > 0} aria-busy={saving} onClick={() => void save()}>{saving ? '저장 중' : '저장'}</button>
    </>}>
    <div className="ute-dialog">
      <p className="lra-dialog-text">공수와 청구 여부를 바꾸면 금액·일정이 다시 계산돼요. 확정된 줄은 바꿀 수 없어요.</p>
      {!lines && !error && <p className="lra-note" role="status">산정 줄을 불러오는 중이에요.</p>}
      {lines && <div className="ut-table-wrap"><table className="ut-table lra-effort-table">
        <thead><tr><th>작업</th><th>직군</th><th>항목</th><th className="num">공수 MD</th><th>청구</th></tr></thead>
        <tbody>{lines.map((line) => {
          const d = drafts[line.estimateLineId]
          const locked = line.estimateStatus === 'CONFIRMED'
          const bad = !locked && d && !validMd(d.md)
          return <tr key={line.estimateLineId}>
            <td>{line.task}</td><td>{roleName(line.jobRoleCode)}</td>
            <td>{(line.itemIds?.length ? line.itemIds : [line.requestItemId]).map(itemNo).join(', ')}</td>
            <td className="num"><input type="number" min={0} step={0.25} value={d?.md ?? ''} disabled={locked || saving} aria-invalid={bad || undefined} aria-label={`${line.task} 공수 MD`}
              onChange={(e) => setDrafts((all) => ({ ...all, [line.estimateLineId]: { ...all[line.estimateLineId], md: e.target.value } }))} /></td>
            <td><label className="lra-check"><input type="checkbox" checked={d?.billable ?? true} disabled={locked || saving}
              onChange={(e) => setDrafts((all) => ({ ...all, [line.estimateLineId]: { ...all[line.estimateLineId], billable: e.target.checked } }))} />{locked ? '확정' : d?.billable ? '청구' : '비청구'}</label></td>
          </tr>
        })}</tbody>
      </table></div>}
      {invalid.length > 0 && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />공수는 0 이상, 0.25 MD 단위로 적어 주세요.</p>}
      {error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{error}</p>}
    </div>
  </UtModal>
}
