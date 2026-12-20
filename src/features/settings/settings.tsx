import { AccountDepartureSettings } from '../auth/components/AccountDepartureSettings'
import type { MyProfile } from '../auth/api/auth'
import { GoogleAccountLink } from '../auth/components/GoogleAccountLink'
/* Figma "Login & Sign up (v0.4)" setting-* — 설정(개인·시스템·팀 관리·권한) */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ApiError, errorMessage } from '../../shared/api/client'
import { inviteMember, listMembers, type CompanyMember } from '../auth/api/auth'
import { Field } from '../../components/Field'
import { AppFrame } from '../../layouts/AppLayout'
import { AppGnb } from '../../layouts/ProjectLayout'
import { flagOn } from '../../shared/lib/featureFlags'
import { Modal } from '../../components/Modal'
import { useNav, type Screen } from '../../shared/navigation'
import { useCompanyEmailVerification } from './CompanyEmailVerification'
import { AccountPasswordSettings, usePasswordSettings } from '../auth/components/AccountPasswordSettings'
import { RateCardSettings } from '../billing/RateCardSettings'
import { AccountLogoutButton } from '../auth/components/AccountLogoutButton'
import { IntegrationSettings } from './IntegrationSettings'
import { getRoleActions, getRolePermissions, updateRolePermissions, type RoleSetting } from './api/rolePermissions'
import { projectRoleName } from '../projects/api/projectMembers'
import { SettingsLive } from './SettingsLive'

const tabs: [Screen, string][] = [['settings-profile', '개인 설정'], ['settings-company', '시스템 설정'], ['settings-team', '팀 관리'], ['settings-permission', '권한 설정'], ['settings-integration', '외부 연동'], ['settings-rate-cards', '단가·산정'], ['settings-security', '보안']]

/** company: 로그인한 사용자의 현재 회사. 없으면(로그인 전 화면 목록) 데모 데이터를 보여 준다 */
export function Settings({ workspace, userName, email, company, project, onHome, onPasswordChanged, onLogout, onMembershipChanged }: { project?: { id: string; name: string }; workspace: string; userName: string; email?: string; provider?: 'google' | 'email'; company?: { companyId: string; memberRole: string } | null; onHome: () => void; onPasswordChanged?: () => void; onLogout?: () => Promise<void>; onMembershipChanged?: (profile: MyProfile) => void }) {
  const { screen, go } = useNav()
  const shell = flagOn('shell')
  // 새 디자인(스위치 shell): ZR 10 설정. 기능·API는 아래 기존 구성 요소를 그대로 쓴다
  if (shell) return <SettingsLive workspace={workspace} userName={userName} email={email} company={company} project={project} onHome={onHome} onPasswordChanged={onPasswordChanged} onLogout={onLogout} onMembershipChanged={onMembershipChanged} />
  // 새 디자인(스위치 shell): 다른 화면과 같은 상단 바를 두고, 로그아웃은 상단 계정 메뉴에도 있다
  return <AppFrame sidebar={{ active: '설정' }}><div className={shell ? 'wv-pd utp-live-frame zr-settings-frame' : undefined} style={shell ? undefined : { display: 'contents' }}>{shell && <AppGnb onBack={onHome} />}<main className="wv-page wv-settings">
    <div className="cv-settings-heading"><h1 className="wv-settings-title">설정</h1>{email && onLogout && <AccountLogoutButton onLogout={onLogout} />}</div>
    <div className="wv-settings-grid">
      <aside className="wv-settings-side">
        <section><small>프로필</small><div className="wv-profile"><span className="wv-avatar-lg" aria-hidden="true" />{userName}</div></section>
        <section><small>회사 정보</small><span className="wv-logo-box" aria-hidden="true" /><span>{workspace}</span></section>
      </aside>
      <div>
        <nav className="wv-settings-tabs" role="tablist">{tabs.map(([id, label]) => <button type="button" role="tab" aria-selected={screen === id} key={id} className={screen === id ? 'active' : ''} onClick={() => go(id)}>{label}</button>)}</nav>
        <section className="wv-card wv-settings-card">
          {screen === 'settings-rate-cards' && <RateCardSettings key={`${company?.companyId ?? "none"}:${project?.id ?? "none"}`} project={project} canEdit={canManage(company?.memberRole)} onChooseProject={onHome} />}
          {screen === 'settings-profile' && <><ProfileTab userName={userName} email={email} onPasswordChanged={() => { onPasswordChanged?.(); go('login') }} />{email && <AccountDepartureSettings mode="account" onMembershipChanged={profile => onMembershipChanged?.(profile)} onWithdrawn={() => { onPasswordChanged?.(); go('login') }} />}</>}
          {screen === 'settings-company' && <><CompanyTab workspace={workspace} />{email && company && <AccountDepartureSettings mode="company" companyId={company.companyId} onMembershipChanged={profile => onMembershipChanged?.(profile)} onWithdrawn={() => onPasswordChanged?.()} />}</>}
          {screen === 'settings-team' && <TeamTab userName={userName} company={company} />}
          {screen === 'settings-permission' && <PermissionTab company={company} />}
          {screen === 'settings-integration' && <IntegrationSettings companyId={company?.companyId} memberRole={company?.memberRole} />}
          {screen === 'settings-security' && <p className="wv-empty">{flagOn('shell') ? '보안 설정은 준비 중이에요.' : 'Figma에 아직 설계되지 않은 탭이에요.'}</p>}
        </section>
      </div>
    </div>
  </main></div></AppFrame>
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="wv-setting-row"><span className="wv-setting-label">{label}</span><div className="wv-setting-value">{children}</div></div>
}

function Upload({ label }: { label: string }) {
  const [name, setName] = useState('')
  return <label className="wv-upload"><span className="wv-upload-box" aria-hidden="true" /><small>{name || '파일을 이곳으로 드래그하거나 클릭하여 업로드하세요.'}</small><input type="file" accept="image/*" aria-label={label} onChange={(event) => setName(event.target.files?.[0]?.name || '')} /></label>
}

function ProfileTab({ userName, email, onPasswordChanged }: { userName: string; email?: string; onPasswordChanged: () => void }) {
  const verification = useCompanyEmailVerification()
  const passwordSettings = usePasswordSettings(Boolean(email))
  return <>
    <h2>기본 정보</h2>
    <Row label="사진"><Upload label="프로필 사진" /></Row>
    <Row label="이름"><input aria-label="성" defaultValue={userName.slice(0, 1)} className="sm" /><input aria-label="이름" defaultValue={userName.slice(1)} className="sm" /></Row>
    <Row label="사용자 계정"><input aria-label="사용자 계정" defaultValue={email || 'username@comany.com'} className="md" readOnly />{verification?.status && <><span className={`cv-company-state ${verification.status.verified ? 'is-verified' : 'is-unverified'}`}>{verification.status.verified ? '회사 이메일 인증 완료' : '회사 이메일 미인증'}</span><button type="button" className="cv-company-manage" onClick={verification.open}>회사 인증 관리</button></>}{passwordSettings.settings?.provider === 'GOOGLE' && <span className="wv-provider">Google 계정으로 로그인</span>}</Row>
    <Row label="비밀번호"><AccountPasswordSettings state={passwordSettings} onChanged={onPasswordChanged} /></Row>
    {passwordSettings.settings?.passwordChangeAllowed && <Row label="Google 로그인"><GoogleAccountLink /></Row>}
    <Row label="직무 / 직책 / 상세"><select aria-label="직무" defaultValue="기획 및 제작" className="sm"><option>기획 및 제작</option><option>개발</option><option>디자인</option></select><select aria-label="직책" defaultValue="리드" className="sm"><option>리드</option><option>매니저</option><option>멤버</option></select><input aria-label="상세 직무" defaultValue="PM (프로젝트 매니저)" className="sm" /></Row>
    <h2 className="wv-gap-top">추가 정보</h2>
    <Row label="연락처"><input aria-label="연락처" placeholder="02-0000-0000" className="sm" /></Row>
    <Row label="전화번호"><input aria-label="전화번호" placeholder="010-0000-0000" className="sm" /></Row>
  </>
}

function CompanyTab({ workspace }: { workspace: string }) {
  return <>
    <h2>기본 정보</h2>
    <Row label="로고"><Upload label="회사 로고" /></Row>
    <Row label="회사명"><input aria-label="회사명" defaultValue={workspace} className="sm" /></Row>
    <Row label="주소"><span className="wv-address"><input aria-label="도로명 / 지번" placeholder="도로명 / 지번" className="md" /><input aria-label="우편번호" placeholder="우편번호" className="sm" /><input aria-label="상세 주소" placeholder="상세 주소" className="md" /></span></Row>
    <Row label="대표 전화번호"><input aria-label="대표 전화번호" placeholder="02-0000-0000" className="sm" /></Row>
    <Row label="대표 이메일"><input aria-label="대표 이메일" type="email" placeholder="contact@company.com" className="sm" /></Row>
    <Row label="사업자등록번호"><input aria-label="사업자등록번호" placeholder="000-00-00000" className="sm" /></Row>
  </>
}

export const roleNames: Record<string, string> = { OWNER: '소유자', ADMIN: '관리자', COMPANY_ADMIN: '관리자', PM: '프로젝트 매니저', APPROVER: '승인자', MEMBER: '구성원' }
export const statusNames: Record<string, string> = { ACTIVE: '활성', INVITED: '초대 대기', INACTIVE: '비활성', SUSPENDED: '정지' }
export const canManage = (role?: string) => ['OWNER', 'ADMIN', 'COMPANY_ADMIN'].includes((role || '').toUpperCase())

function TeamTab({ userName, company }: { userName: string; company?: { companyId: string; memberRole: string } | null }) {
  const [tab, setTab] = useState<'사용자' | '팀'>('사용자')
  const [members, setMembers] = useState<CompanyMember[] | null>(null)
  const [error, setError] = useState('')
  const [inviting, setInviting] = useState(false)
  const load = useCallback(() => {
    if (!company) return
    listMembers(company.companyId).then((items) => { setMembers(items); setError('') })
      .catch((reason) => { setMembers([]); setError(reason instanceof ApiError ? reason.message : errorMessage(reason)) })
  }, [company])
  useEffect(load, [load])
  // 로그인 전(화면 목록으로 설계 확인)에는 데모 데이터
  const demoActive = [[userName, 'username@company.com', '전체', '관리자'], ['사용자2', 'username2@company.com', '실무자', '사용자'], ['사용자3', 'username3@company.com', '영업', '사용자']]
  const demoWaiting = [['사용자4', 'username4@company.com', '실무자', '사용자'], ['사용자5', 'username5@company.com', '실무자', '사용자'], ['사용자6', 'username6@company.com', 'HR', '사용자']]
  const toRows = (items: CompanyMember[]) => items.map((member) => [member.memberName, member.memberEmail, roleNames[member.memberRole.toUpperCase()] || member.memberRole, statusNames[member.memberStatus.toUpperCase()] || member.memberStatus])
  const active = company ? toRows((members || []).filter((member) => member.memberStatus.toUpperCase() === 'ACTIVE')) : demoActive
  const waiting = company ? toRows((members || []).filter((member) => member.memberStatus.toUpperCase() === 'INVITED')) : demoWaiting
  const table = (title: string, rows: string[][]) => <><h3>{title}</h3>{rows.length ? <table className="wv-table wv-team-table"><thead><tr><th>사용자</th><th>이메일</th><th>권한</th><th>상태</th></tr></thead><tbody>{rows.map(([name, email, role, state]) => <tr key={email}><td><span className="wv-user"><span className="wv-avatar-ring" aria-hidden="true" />{name}</span></td><td>{email}</td><td>{role}</td><td className={state === '관리자' || role === '소유자' ? 'wv-red' : ''}>{state}</td></tr>)}</tbody></table> : <p className="wv-empty">{members === null && company ? '불러오는 중이에요…' : '해당하는 사용자가 없어요.'}</p>}</>
  return <>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <h2>사용자 그룹</h2>
      {company && canManage(company.memberRole) && <button type="button" className="wv-outline" onClick={() => setInviting(true)}>팀원 초대</button>}
    </div>
    <div className="wv-underline-tabs" role="tablist">{(['사용자', '팀'] as const).map((value) => <button type="button" role="tab" aria-selected={tab === value} key={value} className={tab === value ? 'active' : ''} onClick={() => setTab(value)}>{value}</button>)}</div>
    {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
    {tab === '사용자' ? <>{table('활성화된 사용자', active)}{table('대기 중인 사용자', waiting)}</> : <p className="wv-empty">등록된 팀이 없습니다.</p>}
    {inviting && company && <InviteDialog companyId={company.companyId} onClose={() => setInviting(false)} onInvited={() => { setInviting(false); load() }} />}
  </>
}

/** 팀원 초대: 초대 기록 저장과 안내 메일 발송. 초대받은 사람이 같은 이메일로 가입·로그인한 뒤 초대 확인 화면에서 수락한다 */
export function InviteDialog({ companyId, onClose, onInvited }: { companyId: string; onClose: () => void; onInvited: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <Modal label="팀원 초대" onClose={onClose} className="wv-doc-modal">
    <form className="wv-modal-form" onSubmit={(event) => {
      event.preventDefault()
      if (!event.currentTarget.reportValidity() || busy) return
      const data = new FormData(event.currentTarget)
      setBusy(true); setError('')
      inviteMember(companyId, String(data.get('email')).trim().toLowerCase(), data.get('role') === '관리자' ? 'ADMIN' : 'MEMBER')
        .then(onInvited)
        .catch((reason) => setError(reason instanceof ApiError ? reason.message : errorMessage(reason)))
        .finally(() => setBusy(false))
    }}>
      <h2>팀원 초대</h2>
      <p className="wv-auth-desc">입력한 이메일로 초대 안내를 보냅니다. 같은 이메일로 가입·로그인한 뒤 초대를 수락할 수 있어요.</p>
      <Field label="이메일 주소"><input type="email" name="email" placeholder="username@company.com" required autoComplete="off" /></Field>
      <Field label="워크스페이스 권한"><select name="role" defaultValue="구성원"><option>구성원</option><option>관리자</option></select></Field>
      {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
      <div className="wv-modal-actions"><button type="button" className="wv-secondary" onClick={onClose}>취소</button><button type="submit" className="wv-primary" disabled={busy}>초대하기</button></div>
    </form>
  </Modal>
}

export const COMPANY_ROLES = ['OWNER', 'ADMIN', 'PM', 'APPROVER', 'MEMBER']

/** 모듈별 작업 권한 (백엔드 RolePermissionService 작업 코드) */
export const ACTION_GROUPS: [string, [string, string][]][] = [
  ['팀 관리', [['COMPANY_MEMBER_READ', '구성원 조회'], ['COMPANY_MEMBER_INVITE', '구성원 초대'], ['COMPANY_MEMBER_UPDATE', '구성원 수정'], ['AUDIT_READ', '감사 기록 조회'], ['ROLE_PERMISSION_READ', '권한 조회']]],
  ['프로젝트', [['PROJECT_READ', '프로젝트 조회'], ['PROJECT_MEMBER_READ', '프로젝트 멤버 조회'], ['PROJECT_MEMBER_ADD', '프로젝트 멤버 추가'], ['PROJECT_MEMBER_REMOVE', '프로젝트 멤버 제외']]],
  ['변경 요청', [['CHANGE_REQUEST_READ', '변경 요청 조회'], ['CHANGE_REQUEST_CREATE', '변경 요청 등록'], ['AI_ANALYSIS_READ', 'AI 분석 조회'], ['AI_ANALYSIS_RETRY', 'AI 분석 재시도']]],
  ['승인', [['APPROVAL_READ', '승인 조회'], ['APPROVAL_DECIDE', '승인 결정']]],
]

function PermissionTab({ company }: { company?: { companyId: string; memberRole: string } | null }) {
  const [actionsOf, setActionsOf] = useState<string | null>(null)
  return <>
    <h2>회사 권한</h2>
    <p className="wv-permission-note">권한 설정을 통해 다양한 유형의 사용자가 보고 수행할 수 있는 작업을 정의할 수 있습니다. 각 사용자는 반드시 하나의 권한 세트에 배정되어야 합니다.</p>
    <table className="wv-table wv-permission-table"><thead><tr><th>권한명</th><th /><th /></tr></thead>
      <tbody>{COMPANY_ROLES.map((role) => <tr key={role}><td>{roleNames[role]}</td><td><button type="button" className="wv-link-muted" onClick={() => setActionsOf(role)}>모듈 및 작업 권한 설정</button></td><td><button type="button" className="wv-link-muted">캘린더 및 작업 권한 설정</button></td></tr>)}</tbody>
    </table>
    {company && <CostReadPermission companyId={company.companyId} canEdit={canManage(company.memberRole)} />}
    {actionsOf && <RoleActionsModal role={actionsOf} onClose={() => setActionsOf(null)} />}
  </>
}

/** 역할의 모듈별 작업 권한 (조회 전용 초안: 변경 저장은 후속) */
function RoleActionsModal({ role, onClose }: { role: string; onClose: () => void }) {
  const [granted, setGranted] = useState<Set<string> | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    getRoleActions(role, controller.signal).then(result => setGranted(new Set(result.permissions)))
      .catch(cause => { if (!controller.signal.aborted) setError(errorMessage(cause)) })
    return () => controller.abort()
  }, [role])
  const known = new Set(ACTION_GROUPS.flatMap(([, actions]) => actions.map(([code]) => code)))
  const others = granted ? [...granted].filter(code => !known.has(code)).map((code): [string, string] => [code, code]) : []
  const groups = others.length ? [...ACTION_GROUPS, ['기타', others] as [string, [string, string][]]] : ACTION_GROUPS
  return <Modal label={`${roleNames[role] ?? role} 모듈 및 작업 권한`} onClose={onClose} className="wv-doc-modal">
    <h2>{roleNames[role] ?? role} · 모듈 및 작업 권한</h2>
    {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
    {granted && groups.map(([module, actions]) => <table key={module} className="wv-table wv-permission-table wv-permission-actions">
      <thead><tr><th>{module}</th><th /></tr></thead>
      <tbody>{actions.map(([code, label]) => { const on = granted.has(code); return <tr key={code}><td>{label}</td><td><button type="button" role="switch" aria-checked={on} aria-label={label} className={`wv-switch${on ? ' on' : ''}`} disabled><i /></button></td></tr> })}</tbody>
    </table>)}
    <div className="wv-modal-actions"><button type="button" className="wv-secondary" onClick={onClose}>닫기</button></div>
  </Modal>
}

/** 요청 수신함 원가 열람 권한: 회사 관리자는 항상 허용, 프로젝트 역할별로 켜고 끈다 (수신함 카드 원가 등) */
export function CostReadPermission({ companyId, canEdit }: { companyId: string; canEdit: boolean }) {
  const [roles, setRoles] = useState<RoleSetting[] | null>(null)
  const [saving, setSaving] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    getRolePermissions(companyId, 'cost-read', controller.signal).then(result => setRoles(result.roles))
      .catch(cause => { if (!controller.signal.aborted) setError(errorMessage(cause)) })
    return () => controller.abort()
  }, [companyId])
  const toggle = async (target: RoleSetting) => {
    setSaving(target.role); setError('')
    try { setRoles((await updateRolePermissions(companyId, 'cost-read', [{ role: target.role, allowed: !target.allowed }])).roles) }
    catch (cause) { setError(errorMessage(cause)) }
    finally { setSaving(null) }
  }
  const row = (key: string, label: string, on: boolean, disabled: boolean, onClick?: () => void) =>
    <tr key={key}><td>{label}</td><td><button type="button" role="switch" aria-checked={on} aria-label={`${label} 요청 수신함 원가 열람`} className={`wv-switch${on ? ' on' : ''}`} disabled={disabled} onClick={onClick}><i /></button></td></tr>
  return <>
    <h2 className="wv-permission-section">프로젝트 권한</h2>
    {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
    {roles && <table className="wv-table wv-permission-table"><thead><tr><th>역할</th><th>요청 수신함 원가 열람</th></tr></thead>
      <tbody>
        {row('ADMIN', '회사 관리자', true, true)}
        {roles.map(role => row(role.role, projectRoleName(role.role), role.allowed, !canEdit || saving !== null, () => { void toggle(role) }))}
      </tbody>
    </table>}
  </>
}
