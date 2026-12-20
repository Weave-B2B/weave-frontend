/* 08-11 멤버 탭 (새 디자인) — 기존 멤버 탭과 같은 API·권한 규칙.
 * 조회: 프로젝트 멤버 목록. 추가: 같은 회사의 활성 구성원만, 회사 소유자·관리자 또는 이 프로젝트의 관리자만 (읽기 전용 접근 제외) */
import { useEffect, useRef, useState } from 'react'
import { listMembers, type CompanyMember, type CompanyMembership } from '../auth/api/auth'
import { userMessage } from '../../shared/api/client'
import { addProjectMember, listProjectMembers, projectRoleName, type ProjectMember, type ProjectMemberRole } from '../projects/api/projectMembers'
import { useProjectAccess } from '../projects/ProjectAccessNotice'
import { UtButton, UtModal, UtToast } from '../../demo/ut56/ui'
import { SectionHead, StateBox } from '../../demo/ut56/projects/ui'

const ROLE_OPTIONS: { id: ProjectMemberRole; label: string; desc: string }[] = [
  { id: 'VIEWER', label: '읽기 전용', desc: '보기만 해요' },
  { id: 'MEMBER', label: '구성원', desc: '요청·문서를 함께 다뤄요' },
  { id: 'PM', label: '프로젝트 관리자', desc: '멤버 추가·기본 정보 수정·문서 관리까지 해요' },
]

export function MembersLive({ projectId, live, company }: { projectId: string; live: boolean; company?: CompanyMembership }) {
  const access = useProjectAccess()
  const [members, setMembers] = useState<ProjectMember[] | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    setMembers(undefined); setError('')
    if (!live) { setMembers([]); return }
    listProjectMembers(projectId, controller.signal).then((value) => { if (!controller.signal.aborted) setMembers(value) })
      .catch((reason) => { if (!controller.signal.aborted) { setMembers(null); setError(userMessage(reason)) } })
    return () => controller.abort()
  }, [projectId, live, retry])
  // 추가 완료 안내는 Toast로 잠깐 보여 준다
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), 4000); return () => window.clearTimeout(timer) }, [notice])
  const ownRole = members?.find((member) => member.companyMemberId === company?.companyMemberId)?.projectRole
  const canManage = live && !!company && !access?.readOnly && (
    ['OWNER', 'ADMIN', 'COMPANY_ADMIN'].includes(company.memberRole) || ['PM', 'PROJECT_MANAGER'].includes(ownRole || ''))
  return <section className="ut-section utp-section" aria-label="프로젝트 멤버">
    <SectionHead title="프로젝트 멤버" count={members ? members.length : undefined} desc="이 프로젝트에 배정된 구성원이에요. 워크스페이스 가입과 프로젝트 참여 권한은 따로 관리해요">
      {members && <UtButton variant="primary" disabled={!canManage} title={canManage ? undefined : '멤버 추가는 회사 소유자·관리자 또는 이 프로젝트의 관리자가 할 수 있어요'} onClick={() => setAdding(true)}>멤버 추가</UtButton>}
    </SectionHead>
    {notice && <UtToast onClose={() => setNotice('')}>{notice}</UtToast>}
    <div className="ut-table-wrap">
      {!live ? <StateBox kind="empty" title="로그인 후 실제 프로젝트에서 멤버를 볼 수 있어요" />
        : members === undefined ? <StateBox kind="loading" title="멤버를 불러오고 있어요" />
        : members === null ? <StateBox kind="error" title="멤버를 불러오지 못했어요" desc={`다시 불러오기 전에는 멤버가 없다고 보지 않아요. ${error}`} action="다시 불러오기" onAction={() => setRetry((value) => value + 1)} />
        : !members.length ? <StateBox kind="empty" title="배정된 멤버가 없어요" />
        : <table className="ut-table utp-table"><thead><tr><th>이름</th><th>이메일</th><th>프로젝트 권한</th></tr></thead>
          <tbody>{members.map((member) => <tr key={member.projectMemberId}><td>{member.memberName}</td><td>{member.memberEmail}</td><td>{projectRoleName(member.projectRole)}</td></tr>)}</tbody></table>}
    </div>
    {members && !canManage && live && <p className="utp-muted">멤버 추가는 회사 소유자·관리자 또는 이 프로젝트의 관리자가 할 수 있어요.</p>}
    {adding && company && members && <AddMemberModal projectId={projectId} companyId={company.companyId} members={members} onClose={() => setAdding(false)}
      onAdded={(added) => { setAdding(false); setMembers((current) => [...(current || []).filter((member) => member.projectMemberId !== added.projectMemberId), added]); setNotice(`${added.memberName}님을 프로젝트에 추가했어요.`) }} />}
  </section>
}

function AddMemberModal({ projectId, companyId, members, onClose, onAdded }: { projectId: string; companyId: string; members: ProjectMember[]; onClose: () => void; onAdded: (member: ProjectMember) => void }) {
  const [candidates, setCandidates] = useState<CompanyMember[] | null | undefined>(undefined)
  const [candidateError, setCandidateError] = useState('')
  const [retry, setRetry] = useState(0)
  const [target, setTarget] = useState('')
  const [role, setRole] = useState<ProjectMemberRole>('VIEWER')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const sending = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    setCandidates(undefined); setCandidateError('')
    listMembers(companyId, controller.signal).then((value) => { if (!controller.signal.aborted) setCandidates(value.filter((member) => member.memberStatus === 'ACTIVE')) })
      .catch((reason) => { if (!controller.signal.aborted) { setCandidates(null); setCandidateError(userMessage(reason)) } })
    return () => controller.abort()
  }, [companyId, retry])
  const available = (candidates || []).filter((candidate) => !members.some((member) => member.companyMemberId === candidate.companyMemberId))
  const submit = async () => {
    if (sending.current || !target) return
    sending.current = true; setSaving(true); setError('')
    try { onAdded(await addProjectMember(projectId, target, role)) }
    catch (reason) { setError(userMessage(reason)) }
    finally { sending.current = false; setSaving(false) }
  }
  return <UtModal title="멤버 추가" onClose={onClose} width={400}
    footer={<><UtButton onClick={onClose}>취소</UtButton><UtButton variant="primary" disabled={saving || !target || !candidates} onClick={() => void submit()}>{saving ? '추가 중…' : '프로젝트에 추가'}</UtButton></>}>
    <div className="utp-modal-stack">
    <p className="utp-muted">같은 워크스페이스의 활성 구성원만 추가할 수 있어요.</p>
    <label className="utp-field"><span>구성원</span>
      <select className="utp-select-field" value={target} disabled={saving || !candidates} onChange={(event) => setTarget(event.target.value)}>
        <option value="">{candidates === undefined ? '구성원을 불러오는 중' : '구성원 선택'}</option>
        {available.map((member) => <option key={member.companyMemberId} value={member.companyMemberId}>{member.memberName} · {member.memberEmail}</option>)}
      </select></label>
    {candidates === null && <p className="utp-field-error" role="alert">구성원을 불러오지 못했어요. {candidateError} <button type="button" className="utp-link" onClick={() => setRetry((value) => value + 1)}>다시 불러오기</button></p>}
    {candidates && !available.length && <p className="utp-muted">추가할 구성원이 없어요. 먼저 워크스페이스 초대를 수락해야 해요.</p>}
    <fieldset className="utp-radio-group"><legend>프로젝트 권한</legend>
      {ROLE_OPTIONS.map((option) => <label key={option.id}><input type="radio" name="project-role" checked={role === option.id} disabled={saving} onChange={() => setRole(option.id)} /><span><strong>{option.label}</strong><small>{option.desc}</small></span></label>)}
    </fieldset>
    <p className="utp-muted">멤버 추가는 회사 소유자·관리자 또는 이 프로젝트의 관리자가 할 수 있어요.</p>
    {error && <p className="utp-field-error" role="alert">{error}</p>}
    </div>
  </UtModal>
}
