/* 요청 항목 편집 (실서비스). 기존 요청 상세의 항목 수정·추가·삭제를 새 화면 창으로 옮겼다. 저장에는 변경 사유가 필요하다 */
import { useState } from 'react'
import { CircleAlert, Plus, Trash2 } from 'lucide-react'
import { ApiError, errorMessage } from '../../shared/api/client'
import { changeKinds, isFunction, itemTypes, newItem, saveEditedItems, toEdit, type EditItem } from '../ai-workspace/itemEdit'
import type { ReviewDto } from '../ai-workspace/api/workflow'
import { Drawer } from './Drawer'

export function ItemEditor({ projectId, requestId, review, sourceId, onClose, onSaved }: {
  projectId: string; requestId: string; review: ReviewDto; sourceId: string | null; onClose: () => void; onSaved: () => void
}) {
  const [items, setItems] = useState<EditItem[]>(() => review.items.map(toEdit))
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const update = (index: number, patch: Partial<EditItem>) => setItems((list) => list.map((item, i) => i === index ? { ...item, ...patch } : item))
  const empty = items.some((item) => !item.content.trim())
  const save = async () => {
    setSaving(true); setError('')
    try { await saveEditedItems(projectId, requestId, review, review.itemRevision, reason, items); onSaved() }
    catch (e) { setError(e instanceof ApiError && e.status === 409 ? '다른 곳에서 먼저 항목을 바꿨어요. 창을 닫고 다시 열어 주세요.' : errorMessage(e)) }
    finally { setSaving(false) }
  }
  return <Drawer title="요청 항목 편집" description="항목 추가·수정·분류 · 저장 전까지 바뀌지 않아요" busy={saving} onClose={onClose}
    footer={<>
      <button type="button" className="ut-button secondary" disabled={saving} onClick={onClose}>취소</button>
      <button type="button" className="ut-button primary" disabled={saving || empty || !reason.trim()} aria-busy={saving} onClick={() => void save()}>{saving ? '저장 중' : '저장'}</button>
    </>}>
    <div className="ute-dialog">
      <p className="lra-dialog-text">항목을 바꾸면 범위 판단과 영향 산정은 다시 해야 해요. 지난 판단 이력은 그대로 남아요.</p>
      <ol className="lra-edit-list">
        {items.map((item, index) => <li key={item.id || `new-${index}`}>
          <span className="lra-edit-no">R{index + 1}</span>
          <textarea rows={2} value={item.content} disabled={saving} aria-label={`R${index + 1} 내용`} placeholder="항목 내용" onChange={(e) => update(index, { content: e.target.value })} />
          <div className="lra-edit-kind">
            <select aria-label={`R${index + 1} 유형`} value={item.kind.trim().toLowerCase() in itemTypes ? item.kind.trim().toLowerCase() : item.kind} disabled={saving} onChange={(e) => update(index, { kind: e.target.value })}>
              {!(item.kind.trim().toLowerCase() in itemTypes) && <option value={item.kind} hidden>{item.kind.trim().toLowerCase() === 'question' ? '확인 문의' : item.kind}</option>}
              {Object.entries(itemTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            {isFunction(item.kind) && <select aria-label={`R${index + 1} 세부 유형`} value={item.changeKind || ''} disabled={saving} onChange={(e) => update(index, { changeKind: e.target.value || null })}>
              <option value="">미분류</option>
              {Object.entries(changeKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>}
          </div>
          <button type="button" className="ut-icon-button" aria-label={`R${index + 1} 삭제`} disabled={saving} onClick={() => setItems((list) => list.filter((_, i) => i !== index))}><Trash2 size={18} strokeWidth={1.5} /></button>
        </li>)}
      </ol>
      <button type="button" className="ut-button ghost sm lra-edit-add" disabled={saving} onClick={() => setItems((list) => [...list, newItem(sourceId)])}><Plus size={16} strokeWidth={1.5} />항목 추가</button>
      <label className="ute-field">
        <span>변경 사유 (필수)</span>
        <input value={reason} disabled={saving} placeholder="예: 고객이 통화로 범위를 좁혔어요" onChange={(e) => setReason(e.target.value)} />
      </label>
      {error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{error} 고친 내용은 그대로 있어요.</p>}
    </div>
  </Drawer>
}
