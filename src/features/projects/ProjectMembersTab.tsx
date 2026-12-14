import { useEffect, useRef, useState, type FormEvent } from 'react'
import { listMembers, type CompanyMember, type CompanyMembership } from '../auth/api/auth'
import { errorMessage } from '../../shared/api/client'
import { addProjectMember, listProjectMembers, projectRoleName, type ProjectMember, type ProjectMemberRole } from './api/projectMembers'
import { useProjectAccess } from './ProjectAccessNotice'

export function ProjectMembersTab({ projectId, live, company }: { projectId: string; live: boolean; company?: CompanyMembership }) {
  const access = useProjectAccess()
  const [members, setMembers] = useState<ProjectMember[]>([])
  const [candidates, setCandidates] = useState<CompanyMember[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [candidateError, setCandidateError] = useState('')
  const [notice, setNotice] = useState('')
  const [retry, setRetry] = useState(0)
  const [target, setTarget] = useState('')
  const [role, setRole] = useState<ProjectMemberRole>('MEMBER')
  const [saving, setSaving] = useState(false)
  const sending = useRef(false)
  const ownRole = members.find(member => member.companyMemberId === company?.companyMemberId)?.projectRole
  const canManage = live && !!company && !access?.readOnly && (
    ['OWNER', 'ADMIN', 'COMPANY_ADMIN'].includes(company.memberRole) || ['PM', 'PROJECT_MANAGER'].includes(ownRole || ''))
  useEffect(() => {
    let alive = true
    const controller = new AbortController()
    setLoading(true); setError('')
    if (!live) { setLoading(false); return }
    listProjectMembers(projectId, controller.signal).then(value => { if (alive) setMembers(value) })
      .catch(reason => { if (alive) setError(errorMessage(reason)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false; controller.abort() }
  }, [projectId, live, retry])
  useEffect(() => {
    let alive = true
    setCandidates([]); setCandidateError(''); setTarget('')
    if (!canManage || !company) return
    listMembers(company.companyId).then(value => { if (alive) setCandidates(value.filter(member => member.memberStatus === 'ACTIVE')) })
      .catch(reason => { if (alive) setCandidateError(errorMessage(reason)) })
    return () => { alive = false }
  }, [canManage, company?.companyId, retry])
  const available = candidates.filter(candidate => !members.some(member => member.companyMemberId === candidate.companyMemberId))
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending.current || !target || !canManage) return
    sending.current = true; setSaving(true); setError(''); setNotice('')
    try {
      const added = await addProjectMember(projectId, target, role)
      setMembers(current => [...current.filter(member => member.projectMemberId !== added.projectMemberId), added])
      setTarget(''); setRole('MEMBER'); setNotice(`${added.memberName}님을 프로젝트에 추가했습니다.`)
    } catch (reason) { setError(errorMessage(reason)) }
    finally { sending.current = false; setSaving(false) }
  }
  return <section className="wv-project-members" aria-label="프로젝트 멤버">
    <h2>프로젝트 멤버</h2>
    <p>이 프로젝트에 배정된 구성원입니다. 워크스페이스 가입과 프로젝트 참여 권한은 별도로 관리합니다.</p>
    {loading && <p role="status">멤버를 불러오는 중…</p>}
    {error && <div role="alert">{error} <button type="button" onClick={() => setRetry(value => value + 1)}>다시 조회</button></div>}
    {notice && <p role="status">{notice}</p>}
    {!live && <p>로그인 후 실제 프로젝트에서 멤버를 확인할 수 있습니다.</p>}
    {live && !loading && !error && <table><thead><tr><th scope="col">이름</th><th scope="col">이메일</th><th scope="col">프로젝트 권한</th></tr></thead>
      <tbody>{members.map(member => <tr key={member.projectMemberId}><td>{member.memberName}</td><td>{member.memberEmail}</td><td>{projectRoleName(member.projectRole)}</td></tr>)}</tbody></table>}
    {canManage && !loading && <form onSubmit={event => void submit(event)}>
      <h3>멤버 추가</h3><p>같은 워크스페이스의 활성 구성원만 추가할 수 있습니다.</p>
      {candidateError && <p role="alert">{candidateError} <button type="button" onClick={() => setRetry(value => value + 1)}>다시 조회</button></p>}
      <div className="wv-project-members-fields"><label>구성원<select required value={target} disabled={saving || !!candidateError} onChange={event => setTarget(event.target.value)}><option value="">구성원 선택</option>{available.map(member => <option key={member.companyMemberId} value={member.companyMemberId}>{member.memberName} · {member.memberEmail}</option>)}</select></label>
      <label>프로젝트 권한<select value={role} disabled={saving} onChange={event => setRole(event.target.value as ProjectMemberRole)}><option value="MEMBER">구성원</option><option value="VIEWER">읽기 전용</option><option value="PM">프로젝트 관리자</option></select></label>
      <button type="submit" className="wv-pd-button" disabled={saving || !target || !!candidateError}>{saving ? '추가 중…' : '프로젝트에 추가'}</button></div>
      {!candidateError && available.length === 0 && <p>추가할 구성원이 없습니다. 먼저 워크스페이스 초대를 수락해야 합니다.</p>}
    </form>}
    {live && !loading && !error && !canManage && <p>멤버 추가는 회사 소유자·관리자 또는 이 프로젝트의 관리자가 할 수 있습니다.</p>}
  </section>
}
