import { useRef, useState, type FormEvent } from 'react'
import { updateProject, type ProjectOverviewDetail, type ProjectUpdated } from './api/projects'
import { errorMessage } from '../../shared/api/client'
import { Modal } from '../../components/Modal'
import { Field } from '../../components/Field'
import { useProjectAccess } from './ProjectAccessNotice'
import { projectEditPatch, projectEditValues, type ProjectEditValues } from './projectEdit'
import './project-edit.css'

export function ProjectEditSettings({ detail, onSaved }: { detail: ProjectOverviewDetail; onSaved: (updated: ProjectUpdated) => void }) {
  const access = useProjectAccess()
  const [open, setOpen] = useState(false)
  if (access?.projectId !== detail.projectId || access.projectRole !== 'PM' || access.readOnly) return null
  return <><button type="button" className="wv-pd-button" onClick={() => setOpen(true)}>기본 정보 수정</button>
    {open && <ProjectEditForm detail={detail} onClose={() => setOpen(false)} onSaved={updated => { onSaved(updated); setOpen(false) }} />}</>
}

function ProjectEditForm({ detail, onClose, onSaved }: { detail: ProjectOverviewDetail; onClose: () => void; onSaved: (updated: ProjectUpdated) => void }) {
  const [values, setValues] = useState(() => projectEditValues(detail))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const sending = useRef(false)
  const change = (key: keyof ProjectEditValues, value: string) => { setValues(current => ({ ...current, [key]: value })); setError('') }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending.current) return
    setError('')
    try {
      const changes = projectEditPatch(detail, values)
      if (!Object.keys(changes).length) { onClose(); return }
      sending.current = true; setSaving(true)
      const updated = await updateProject(detail.projectId, changes)
      onSaved(updated)
    } catch (reason) { setError(errorMessage(reason)) }
    finally { sending.current = false; setSaving(false) }
  }
  return <Modal label="프로젝트 기본 정보 수정" className="wv-project-edit" onClose={() => { if (!sending.current) onClose() }}>
    <form onSubmit={event => void submit(event)}>
      <h2>프로젝트 기본 정보 수정</h2>
      <fieldset disabled={saving}>
        <Field label="프로젝트명"><input required maxLength={255} value={values.projectName} onChange={event => change('projectName', event.target.value)} /></Field>
        <Field label="고객사 / 수행사 이름"><input required maxLength={255} value={values.customerName} onChange={event => change('customerName', event.target.value)} /></Field>
        <Field label="회사의 역할"><input maxLength={50} value={values.companyRoleName} onChange={event => change('companyRoleName', event.target.value)} /></Field>
        <Field label="계약 유형"><select value={values.contractType} onChange={event => change('contractType', event.target.value)}><option value="FIXED_PRICE">도급 계약</option><option value="TIME_AND_MATERIAL">준위임 계약</option></select></Field>
        <div className="wv-project-edit-pair">
          <Field label="시작일"><input type="date" value={values.startDate} required={!!detail.startDate} onChange={event => change('startDate', event.target.value)} /></Field>
          <Field label="종료일"><input type="date" value={values.endDate} required={!!detail.endDate} min={values.startDate || undefined} onChange={event => change('endDate', event.target.value)} /></Field>
        </div>
        <div className="wv-project-edit-pair">
          <Field label="총 계약 금액"><input inputMode="decimal" value={values.contractAmount} required={detail.contractAmount != null} onChange={event => change('contractAmount', event.target.value)} placeholder="금액 미정" /></Field>
          <Field label="통화" hint={detail.projectStatus !== 'PREPARING' ? '준비 중일 때만 변경할 수 있습니다.' : undefined}><input required maxLength={3} disabled={detail.projectStatus !== 'PREPARING'} value={values.projectCurrency} onChange={event => change('projectCurrency', event.target.value)} /></Field>
        </div>
      </fieldset>
      {error && <p className="wv-project-edit-error" role="alert">{error}</p>}
      <div className="wv-project-edit-actions"><button type="button" className="wv-pd-button" disabled={saving} onClick={onClose}>취소</button><button type="submit" className="wv-pd-button primary" disabled={saving}>{saving ? '저장 중…' : '저장'}</button></div>
    </form>
  </Modal>
}
