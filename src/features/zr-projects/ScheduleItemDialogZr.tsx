import { useRef, useState, type FormEvent } from 'react'
import { XCircle } from 'lucide-react'
import { UtButton, UtModal } from '../../demo/ut56/ui'
import { errorMessage } from '../../shared/api/client'
import { plainError } from '../../shared/lib/plainError'
import { today } from '../../shared/lib/format'
import { createScheduleItem, deleteScheduleItem, scheduleInputError, updateScheduleItem } from '../projects/api/scheduleItems'
import type { ScheduleDialogProps } from '../projects/ScheduleItemDialog'

type Field = 'name' | 'startDate' | 'endDate'
/** 칸별 검증(08-10-20). 판정은 기존 scheduleInputError와 같고 문구만 해요체로 칸 아래에 둔다 */
function fieldError(input: { name: string; startDate: string; endDate: string }): { field: Field; message: string } | null {
  if (!input.name.trim()) return { field: 'name', message: '일정명을 입력해 주세요.' }
  if (input.name.trim().length > 100) return { field: 'name', message: '일정명은 100자까지 입력할 수 있어요.' }
  if (!input.startDate) return { field: 'startDate', message: '시작일을 입력해 주세요.' }
  if (!input.endDate) return { field: 'endDate', message: '종료일을 입력해 주세요.' }
  if (input.endDate < input.startDate) return { field: 'endDate', message: '종료일은 시작일과 같거나 뒤여야 해요.' }
  return null
}

/** 08-10-18~21 공수 일정 추가·수정·삭제 확인. 저장·삭제 API와 권한 조건은 기존 ScheduleItemDialog 그대로 */
export function ScheduleItemDialogZr({ projectId, item, onClose, onSaved }: ScheduleDialogProps) {
  const [values, setValues] = useState({ name: item?.name ?? '', startDate: item?.startDate ?? today(), endDate: item?.endDate ?? today() })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [invalid, setInvalid] = useState<{ field: Field; message: string } | null>(null)
  const [confirming, setConfirming] = useState(false)
  const sending = useRef(false)
  const title = item ? '공수 일정 수정' : '공수 일정 추가'
  const close = () => { if (!sending.current) onClose() }
  const change = (field: Field, value: string) => { setValues((current) => ({ ...current, [field]: value })); setInvalid((current) => current?.field === field || (field === 'startDate' && current?.field === 'endDate') ? null : current) }
  const run = async (work: () => Promise<unknown>) => {
    if (sending.current) return
    sending.current = true; setSaving(true); setError('')
    try { await work(); onSaved() } catch (reason) { setConfirming(false); setError(plainError(errorMessage(reason))) } finally { sending.current = false; setSaving(false) }
  }
  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    const input = { ...values, name: values.name.trim() }
    const hit = fieldError(input)
    if (hit) { setInvalid(hit); return }
    const rest = scheduleInputError(input)
    if (rest) { setError(rest); return }
    void run(() => item ? updateScheduleItem(projectId, item.scheduleItemId, input) : createScheduleItem(projectId, input))
  }
  const hint = (field: Field) => invalid?.field === field ? <span className="utp-field-error" role="alert">{invalid.message}</span> : null
  if (confirming && item) return <UtModal title={`'${item.name}' 일정을 삭제할까요?`} onClose={() => { if (!sending.current) setConfirming(false) }} width={400}
    footer={<><UtButton disabled={saving} onClick={() => setConfirming(false)}>취소</UtButton><UtButton variant="danger" disabled={saving} onClick={() => void run(() => deleteScheduleItem(projectId, item.scheduleItemId))}>{saving ? '삭제 중…' : '삭제'}</UtButton></>}>
    <p className="utp-muted">삭제하면 캘린더에서 이 일정이 사라져요.</p>
  </UtModal>
  return <UtModal title={title} onClose={close} width={560}
    footer={<>{item && <UtButton disabled={saving} onClick={() => setConfirming(true)}>일정 삭제</UtButton>}<UtButton disabled={saving} onClick={close}>취소</UtButton><UtButton variant="primary" disabled={saving} onClick={() => submit()}>{saving ? '저장 중…' : '저장'}</UtButton></>}>
    <form className="utp-modal-stack" onSubmit={submit} noValidate>
      <fieldset className="utp-fieldset" disabled={saving}>
        <label className="utp-field"><span>일정명</span><input className="utp-select-field" maxLength={100} placeholder="예: 2차 오픈 QA" aria-invalid={invalid?.field === 'name' || undefined} value={values.name} onChange={(event) => change('name', event.target.value)} />{hint('name')}</label>
        <div className="utp-pair">
          <label className="utp-field"><span>시작일</span><input className="utp-select-field" type="date" aria-invalid={invalid?.field === 'startDate' || undefined} value={values.startDate} onChange={(event) => change('startDate', event.target.value)} />{hint('startDate')}</label>
          <label className="utp-field"><span>종료일</span><input className="utp-select-field" type="date" aria-invalid={invalid?.field === 'endDate' || undefined} value={values.endDate} onChange={(event) => change('endDate', event.target.value)} />{hint('endDate')}</label>
        </div>
      </fieldset>
      {error && <p className="zr-inline-note danger" role="alert"><XCircle size={16} strokeWidth={1.5} aria-hidden="true" />{error}</p>}
      <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
    </form>
  </UtModal>
}
