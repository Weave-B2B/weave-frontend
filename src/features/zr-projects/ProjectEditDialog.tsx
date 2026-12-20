import { useRef, useState } from 'react'
import { XCircle } from 'lucide-react'
import { UtButton, UtModal } from '../../demo/ut56/ui'
import { errorMessage } from '../../shared/api/client'
import { plainError } from '../../shared/lib/plainError'
import { updateProject, type ProjectOverviewDetail, type ProjectUpdated } from '../projects/api/projects'
import { useProjectAccess } from '../projects/ProjectAccessNotice'
import { ProjectEditError, projectEditPatch, projectEditValues, type ProjectEditValues } from '../projects/projectEdit'

/** 기존 ProjectEditSettings와 같은 노출 조건: 이 프로젝트의 PM이고 읽기 전용이 아닐 때 */
export function useCanEditProject(projectId: string) {
  const access = useProjectAccess()
  return access?.projectId === projectId && access.projectRole === 'PM' && !access.readOnly
}

/** 08-13-1 프로젝트 기본 정보 수정 (총 계약 금액·통화 포함). 검증과 저장은 기존 projectEditPatch·updateProject 그대로 */
export function ProjectEditDialog({ detail, onClose, onSaved }: { detail: ProjectOverviewDetail; onClose: () => void; onSaved: (updated: ProjectUpdated) => void }) {
  const [values, setValues] = useState(() => projectEditValues(detail))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [fieldError, setFieldError] = useState<{ field: keyof ProjectEditValues; message: string } | null>(null)
  const sending = useRef(false)
  const change = (key: keyof ProjectEditValues, value: string) => { setValues((current) => ({ ...current, [key]: value })); setError(''); setFieldError((current) => current?.field === key ? null : current) }
  const hint = (key: keyof ProjectEditValues) => fieldError?.field === key ? <span className="utp-field-error" role="alert">{fieldError.message}</span> : null
  const invalid = (key: keyof ProjectEditValues) => fieldError?.field === key || undefined
  const currencyLocked = detail.projectStatus !== 'PREPARING'
  const close = () => { if (!sending.current) onClose() }
  async function submit() {
    if (sending.current) return
    setError(''); setFieldError(null)
    if (!values.projectName.trim()) { setFieldError({ field: 'projectName', message: '프로젝트명을 입력해 주세요.' }); return }
    if (!values.customerName.trim()) { setFieldError({ field: 'customerName', message: '고객사 / 수행사 이름을 입력해 주세요.' }); return }
    if (detail.contractAmount != null && !values.contractAmount.trim()) { setFieldError({ field: 'contractAmount', message: '등록된 계약 금액은 비울 수 없어요. 바꿀 금액을 입력해 주세요.' }); return }
    let changes
    try { changes = projectEditPatch(detail, values) } catch (reason) {
      if (reason instanceof ProjectEditError) setFieldError({ field: reason.field, message: reason.message }); else setError(plainError(errorMessage(reason)))
      return
    }
    try {
      if (!Object.keys(changes).length) { onClose(); return }
      sending.current = true; setSaving(true)
      const updated = await updateProject(detail.projectId, changes)
      onSaved(updated)
    } catch (reason) {
      // 08-13-2: 입력은 그대로 두고 저장 실패를 알린다. 서버가 준 이유가 있으면 함께 보여 준다.
      const detailMessage = plainError(errorMessage(reason))
      setError(`기본 정보를 저장하지 못했어요. 입력한 내용은 그대로 두었어요. 다시 저장해 주세요.${detailMessage ? ` (${detailMessage})` : ''}`)
    } finally { sending.current = false; setSaving(false) }
  }
  return <UtModal title="프로젝트 기본 정보 수정" onClose={close} width={560}
    footer={<><UtButton disabled={saving} onClick={close}>취소</UtButton><UtButton variant="primary" disabled={saving} onClick={() => void submit()}>{saving ? '저장 중…' : '저장'}</UtButton></>}>
    <form className="utp-modal-stack" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <fieldset className="utp-fieldset" disabled={saving}>
        <label className="utp-field"><span>프로젝트명</span><input className="utp-select-field" aria-invalid={invalid('projectName')} required maxLength={255} value={values.projectName} onChange={(event) => change('projectName', event.target.value)} />{hint('projectName')}</label>
        <label className="utp-field"><span>고객사 / 수행사 이름</span><input className="utp-select-field" aria-invalid={invalid('customerName')} required maxLength={255} value={values.customerName} onChange={(event) => change('customerName', event.target.value)} />{hint('customerName')}</label>
        <label className="utp-field"><span>회사의 역할</span><input className="utp-select-field" aria-invalid={invalid('companyRoleName')} maxLength={50} placeholder="예: 수행사, 운영 대행" value={values.companyRoleName} onChange={(event) => change('companyRoleName', event.target.value)} />{hint('companyRoleName')}</label>
        <label className="utp-field"><span>계약 유형</span><select className="utp-select-field" value={values.contractType} onChange={(event) => change('contractType', event.target.value)}><option value="FIXED_PRICE">도급 계약</option><option value="TIME_AND_MATERIAL">준위임 계약</option></select></label>
        <div className="utp-pair">
          <label className="utp-field"><span>시작일</span><input className="utp-select-field" aria-invalid={invalid('startDate')} type="date" value={values.startDate} required={!!detail.startDate} onChange={(event) => change('startDate', event.target.value)} />{hint('startDate')}</label>
          <label className="utp-field"><span>종료일</span><input className="utp-select-field" aria-invalid={invalid('endDate')} type="date" value={values.endDate} required={!!detail.endDate} min={values.startDate || undefined} onChange={(event) => change('endDate', event.target.value)} />{hint('endDate')}</label>
        </div>
        <div className="utp-pair">
          <label className="utp-field"><span>총 계약 금액</span><input className="utp-select-field" aria-invalid={invalid('contractAmount')} inputMode="decimal" placeholder="금액 미정" value={values.contractAmount} required={detail.contractAmount != null} onChange={(event) => change('contractAmount', event.target.value)} />{hint('contractAmount')}<small>VAT 별도. 비워 두면 금액 미정으로 남아요.</small></label>
          <label className="utp-field"><span>통화</span><input className="utp-select-field" aria-invalid={invalid('projectCurrency')} required maxLength={3} disabled={currencyLocked} value={values.projectCurrency} onChange={(event) => change('projectCurrency', event.target.value)} />{hint('projectCurrency')}{currencyLocked && <small>준비 중일 때만 바꿀 수 있어요.</small>}</label>
        </div>
      </fieldset>
      {error && <p className="zr-inline-note danger" role="alert"><XCircle size={16} strokeWidth={1.5} aria-hidden="true" />{error}</p>}
      <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
    </form>
  </UtModal>
}
