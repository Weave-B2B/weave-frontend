import { useState } from 'react'
import { updateProjectStatus, type ProjectStatus } from './api/projects'
import { errorMessage } from '../../shared/api/client'
import { useProjectAccess } from './ProjectAccessNotice'

const labels: Record<ProjectStatus, string> = {
  PREPARING: '준비 중', IN_PROGRESS: '진행 중', COMPLETED: '완료', CANCELLED: '취소',
}

/** 서버에서 확인한 프로젝트 PM에게만 표시한다. 회사 역할로 프로젝트 권한을 대신하지 않는다. */
export function ProjectStatusSettings({ projectId, status, onSaved }: {
  projectId: string; status: ProjectStatus; onSaved: (status: ProjectStatus) => void
}) {
  const access = useProjectAccess()
  const [selected, setSelected] = useState(status)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  if (!access || access.projectId !== projectId || access.projectRole !== 'PM' || access.readOnly) return null

  async function save() {
    if (saving || selected === status) return
    setSaving(true); setMessage(''); setFailed(false)
    try {
      const saved = await updateProjectStatus(projectId, selected)
      onSaved(saved.projectStatus)
      setMessage(`프로젝트 상태를 ${labels[saved.projectStatus]}(으)로 변경했습니다.`)
    } catch (reason) {
      setFailed(true); setMessage(errorMessage(reason))
    } finally { setSaving(false) }
  }

  return <div className="wv-project-status-settings">
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 16 }}>
      <label htmlFor="project-status">프로젝트 상태</label>
      <select id="project-status" value={selected} disabled={saving} onChange={event => { setSelected(event.target.value as ProjectStatus); setMessage('') }}>
        {(Object.keys(labels) as ProjectStatus[]).map(value => <option key={value} value={value}>{labels[value]}</option>)}
      </select>
      <button type="button" className="wv-pd-button" disabled={saving || selected === status} onClick={() => void save()}>{saving ? '저장 중…' : '상태 변경'}</button>
    </div>
    {message && <p role={failed ? 'alert' : 'status'}>{message}</p>}
  </div>
}
