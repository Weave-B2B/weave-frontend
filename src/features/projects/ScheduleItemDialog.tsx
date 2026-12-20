import { useRef, useState, type FormEvent } from 'react'
import { Modal } from '../../components/Modal'
import { Field } from '../../components/Field'
import { errorMessage } from '../../shared/api/client'
import { today } from '../../shared/lib/format'
import { createScheduleItem, deleteScheduleItem, scheduleInputError, updateScheduleItem, type ScheduleItem } from './api/scheduleItems'

/** 공수 일정 등록·수정 (프로젝트 PM). item이 없으면 새로 등록한다 */
export type ScheduleDialogProps = {projectId: string; item: ScheduleItem | null; onClose: () => void; onSaved: () => void}
export function ScheduleItemDialog({projectId, item, onClose, onSaved}: ScheduleDialogProps) {
  const [values, setValues] = useState({name: item?.name ?? '', startDate: item?.startDate ?? today(), endDate: item?.endDate ?? today()})
  const [saving, setSaving] = useState(false), [error, setError] = useState('')
  const sending = useRef(false)
  const title = item ? '공수 일정 수정' : '공수 일정 추가'
  const run = async (work: () => Promise<unknown>) => {
    if (sending.current) return
    sending.current = true; setSaving(true); setError('')
    try { await work(); onSaved() } catch (reason) { setError(errorMessage(reason)) } finally { sending.current = false; setSaving(false) }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const input = {...values, name: values.name.trim()}, invalid = scheduleInputError(input)
    if (invalid) { setError(invalid); return }
    void run(() => item ? updateScheduleItem(projectId, item.scheduleItemId, input) : createScheduleItem(projectId, input))
  }
  const remove = () => { if (item && window.confirm(`'${item.name}' 일정을 삭제할까요?`)) void run(() => deleteScheduleItem(projectId, item.scheduleItemId)) }
  return <Modal label={title} className="wv-project-edit" onClose={() => { if (!sending.current) onClose() }}>
    <form onSubmit={submit}>
      <h2>{title}</h2>
      <fieldset disabled={saving}>
        <Field label="일정명"><input required maxLength={100} value={values.name} onChange={event => setValues(v => ({...v, name: event.target.value}))} /></Field>
        <div className="wv-project-edit-pair">
          <Field label="시작일"><input type="date" required value={values.startDate} onChange={event => setValues(v => ({...v, startDate: event.target.value}))} /></Field>
          <Field label="종료일"><input type="date" required min={values.startDate || undefined} value={values.endDate} onChange={event => setValues(v => ({...v, endDate: event.target.value}))} /></Field>
        </div>
      </fieldset>
      {error && <p className="wv-project-edit-error" role="alert">{error}</p>}
      <div className="wv-project-edit-actions">
        {item && <button type="button" className="wv-pd-button" disabled={saving} onClick={remove}>삭제</button>}
        <button type="button" className="wv-pd-button" disabled={saving} onClick={onClose}>취소</button>
        <button type="submit" className="wv-pd-button primary" disabled={saving}>{saving ? '저장 중…' : '저장'}</button>
      </div>
    </form>
  </Modal>
}
