/* ZR 10 설정 (실서비스, 새 디자인) — 스위치 shell 이 켜졌을 때 Settings 가 이 화면을 연다.
 * 저장·조회는 기존 구성 요소와 API를 그대로 쓴다: 비밀번호 변경, Google 로그인 연결, 회사 이메일 인증,
 * 회원 탈퇴·회사 나가기·소유권 이전, 팀원 초대, 역할 권한 조회, 원가 열람 권한, 외부 연동, 단가표.
 * 저장할 서버 기능이 없는 칸(이름·연락처·회사 정보·사진)은 입력을 막고 그 사실을 적는다. 저장한 것처럼 보이지 않게 한다 */
import { Info, XCircle } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ZrPage } from '../../layouts/ZrPage'
import { useNav, type Screen } from '../../shared/navigation'
import { ApiError, errorMessage } from '../../shared/api/client'
import { inviteMember, listMembers, type CompanyMember, type MyProfile } from '../auth/api/auth'
import { UtBadge, UtButton, UtModal, UtTabs, UtState, type UtTone } from '../../demo/ut56/ui'
import { PageHeader } from '../../demo/ut56/projects/ui'
import { useCompanyEmailVerification } from './CompanyEmailVerification'
import { AccountPasswordSettings, usePasswordSettings } from '../auth/components/AccountPasswordSettings'
import { GoogleAccountLink } from '../auth/components/GoogleAccountLink'
import { DepartureLive } from './DepartureLive'
import { IntegrationSettings } from './IntegrationSettings'
import { RateCardSettings } from '../billing/RateCardSettings'
import { getRoleActions, getRolePermissions, updateRolePermissions, type RoleSetting } from './api/rolePermissions'
import { projectRoleName } from '../projects/api/projectMembers'
import { ACTION_GROUPS, COMPANY_ROLES, canManage, roleNames, statusNames } from './settings'

type Company = { companyId: string; memberRole: string } | null | undefined
type Props = {
  project?: { id: string; name: string }; workspace: string; userName: string; email?: string; company?: Company
  onHome: () => void; onPasswordChanged?: () => void; onLogout?: () => Promise<void>; onMembershipChanged?: (profile: MyProfile) => void
}

const TABS: { id: Screen; label: string }[] = [
  { id: 'settings-profile', label: '개인 설정' }, { id: 'settings-company', label: '시스템 설정' }, { id: 'settings-team', label: '팀 관리' },
  { id: 'settings-permission', label: '권한 설정' }, { id: 'settings-integration', label: '외부 연동' }, { id: 'settings-rate-cards', label: '단가·산정' },
  { id: 'settings-security', label: '보안' },
]

export function SettingsLive({ workspace, userName, email, company, project, onHome, onPasswordChanged, onLogout, onMembershipChanged }: Props) {
  const { screen, go } = useNav()
  const active = TABS.some((tab) => tab.id === screen) ? screen : 'settings-profile'
  const toLogin = () => { onPasswordChanged?.(); go('login') }
  return <ZrPage active="설정" onBack={onHome} className="zs">
    <PageHeader title="설정" />
    <div className="zs-grid">
      <aside className="zs-side" aria-label="계정 요약">
        <div className="zs-side-card"><small>프로필</small><strong>{userName || '이름 미등록'}</strong></div>
        <div className="zs-side-card"><small>회사 정보</small><strong>{workspace || '회사 정보 미등록'}</strong></div>
      </aside>
      <div className="zs-main">
        <UtTabs label="설정" value={active} tabs={TABS} onChange={(id) => go(id)} />
        <section className="zs-card" aria-label={TABS.find((tab) => tab.id === active)?.label}>
          {active === 'settings-profile' && <ProfileTab userName={userName} email={email} company={company} onLogout={onLogout}
            onPasswordChanged={toLogin} onMembershipChanged={onMembershipChanged} />}
          {active === 'settings-company' && <CompanyTab workspace={workspace} email={email} company={company} onMembershipChanged={onMembershipChanged} onWithdrawn={() => onPasswordChanged?.()} />}
          {active === 'settings-team' && <TeamTab company={company} />}
          {active === 'settings-permission' && <PermissionTab company={company} />}
          {active === 'settings-integration' && <div className="zs-legacy"><IntegrationSettings zr companyId={company?.companyId} memberRole={company?.memberRole} /></div>}
          {active === 'settings-rate-cards' && <div className="zs-legacy"><RateCardSettings key={`${company?.companyId ?? 'none'}:${project?.id ?? 'none'}`} project={project} canEdit={canManage(company?.memberRole)} onChooseProject={onHome} zr /></div>}
          {active === 'settings-security' && <><h2 className="zs-h2">보안</h2>
            <UtState kind="restricted" title="준비 중이에요" description="로그인 기록·세션 관리 같은 보안 설정을 저장하는 서버 기능이 아직 없어요. 비밀번호 변경과 Google 로그인 연결은 개인 설정에서 할 수 있어요." /></>}
        </section>
      </div>
    </div>
  </ZrPage>
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="zs-row"><span className="zs-label">{label}</span><div className="zs-value">{children}</div></div>
}
/** 저장 서버 기능이 없는 칸: 입력을 막고 이유를 붙인다 */
function Locked({ label, value, placeholder }: { label: string; value?: string; placeholder?: string }) {
  return <label className="zs-field"><span>{label}</span><input disabled value={value ?? ''} placeholder={placeholder || label} aria-describedby="zs-unsaved" /></label>
}
const Unsaved = ({ children }: { children: ReactNode }) => <p className="zs-note" id="zs-unsaved">{children}</p>

function ProfileTab({ userName, email, company, onLogout, onPasswordChanged, onMembershipChanged }: { userName: string; email?: string; company: Company; onLogout?: () => Promise<void>; onPasswordChanged: () => void; onMembershipChanged?: (profile: MyProfile) => void }) {
  const verification = useCompanyEmailVerification()
  const password = usePasswordSettings(Boolean(email))
  const [switching, setSwitching] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const [emailChange, setEmailChange] = useState(false)
  const logout = async () => {
    if (!onLogout || leaving) return
    setLeaving(true); setLogoutError('')
    try { await onLogout() } catch (reason) { setLogoutError(errorMessage(reason)) } finally { setLeaving(false) }
  }
  const role = company ? roleNames[company.memberRole.toUpperCase()] || company.memberRole : null
  return <>
    <h2 className="zs-h2">기본 정보</h2>
    <Row label="사진"><span className="zs-muted">등록된 사진이 없어요 · 사진 저장은 준비 중이에요</span></Row>
    <Locked label="이름" value={userName} />
    <Row label="사용자 계정">
      <span>{email || '로그인 정보 없음'}{verification?.status && ` · ${verification.status.verified ? '회사 이메일 인증 완료' : '회사 이메일 미인증'}`}</span>
    </Row>
    <div className="zs-actions">
      {verification?.status && <UtButton size="sm" onClick={verification.open}>회사 인증 관리</UtButton>}
      {email && <UtButton size="sm" onClick={() => setEmailChange(true)}>이메일 변경</UtButton>}
      {!password.error && <div className="zs-inline"><AccountPasswordSettings state={password} onChanged={onPasswordChanged} /></div>}
      {password.settings?.passwordChangeAllowed && <div className="zs-inline"><GoogleAccountLink /></div>}
    </div>
    {/* 10-5-17: 로그인 방식 확인 실패는 버튼 줄 아래 Inline Danger + 다시 확인 */}
    {password.error && <p className="zr-inline-note danger" role="alert"><XCircle size={16} strokeWidth={1.5} aria-hidden="true" />로그인 방식을 확인하지 못했어요.<button type="button" className="utp-text-button" onClick={password.reload}>다시 확인</button></p>}
    {emailChange && <UtModal title="로그인 이메일 변경" onClose={() => setEmailChange(false)} width={480}
      footer={<><UtButton onClick={() => setEmailChange(false)}>취소</UtButton><UtButton variant="primary" disabled title="로그인 이메일을 바꾸는 서버 기능이 아직 없어요">인증번호 보내기</UtButton></>}>
      {/* 10-5-22: 서버 API가 없어 화면만 두고 보내기·저장은 하지 않는다 */}
      <div className="utp-modal-stack">
        <p className="utp-muted">새 이메일로 인증번호를 보내요. 인증을 마쳐야 바뀌어요.</p>
        <label className="utp-field"><span>현재 로그인 이메일</span><input className="utp-select-field" value={email} disabled /></label>
        <label className="utp-field"><span>새 이메일</span><input className="utp-select-field" type="email" placeholder="name@company.com" /></label>
        <label className="utp-field"><span>현재 비밀번호</span><input className="utp-select-field" type="password" autoComplete="off" /><small>본인 확인용이에요.</small></label>
        <p className="zr-inline-note info"><Info size={16} strokeWidth={1.5} aria-hidden="true" />로그인 이메일 변경은 아직 지원하지 않아요. 진행해도 이메일은 바뀌지 않아요.</p>
      </div>
    </UtModal>}
    <Row label="회사 권한">{role || '소속 회사 없음'}</Row>
    <h2 className="zs-h2">추가 정보</h2>
    <Locked label="연락처" />
    <Locked label="전화번호" />
    <Unsaved>이름·연락처·전화번호를 저장하는 서버 기능이 아직 없어 바꿀 수 없어요. 직무·직책도 아직 기록되지 않아요.</Unsaved>
    <h2 className="zs-h2">계정 관리</h2>
    <div className="zs-actions">
      <UtButton size="sm" onClick={() => setSwitching(true)} disabled={!onLogout}>다른 계정으로 로그인</UtButton>
      <UtButton size="sm" onClick={() => void logout()} disabled={!onLogout || leaving}>{leaving ? '로그아웃 중…' : '로그아웃'}</UtButton>
      {email && <DepartureLive mode="account" onMembershipChanged={(profile) => onMembershipChanged?.(profile)} onWithdrawn={onPasswordChanged} />}
    </div>
    {logoutError && <p className="zs-error" role="alert">{logoutError}</p>}
    {switching && <UtModal title="계정 전환" onClose={() => setSwitching(false)}
      footer={<><UtButton variant="ghost" onClick={() => setSwitching(false)}>취소</UtButton><UtButton variant="primary" disabled={leaving} onClick={() => void logout()}>다른 계정으로 로그인</UtButton></>}>
      <p className="zs-muted">이 기기에서 로그인한 계정은 하나예요. 다른 계정으로 들어가려면 로그아웃한 뒤 로그인 화면에서 다시 로그인해요.</p>
      <ul className="zs-accounts"><li><strong>{email || userName}</strong><span>지금 쓰는 계정</span></li></ul>
    </UtModal>}
  </>
}

function CompanyTab({ workspace, email, company, onMembershipChanged, onWithdrawn }: { workspace: string; email?: string; company: Company; onMembershipChanged?: (profile: MyProfile) => void; onWithdrawn: () => void }) {
  return <>
    <h2 className="zs-h2">기본 정보</h2>
    <Row label="로고"><span className="zs-muted">등록된 로고가 없어요 · 로고 저장은 준비 중이에요</span></Row>
    <Locked label="회사명" value={workspace} />
    <Locked label="주소" />
    <Locked label="대표 전화번호" />
    <Locked label="대표 이메일" />
    <Locked label="사업자등록번호" />
    <Unsaved>회사 정보를 저장하는 서버 기능이 아직 없어 바꿀 수 없어요. 회사명은 워크스페이스를 만들 때 정한 이름이에요.</Unsaved>
    <div className="zs-actions"><UtButton variant="primary" disabled title="회사 정보 저장 서버 기능이 아직 없어요">저장</UtButton></div>
    <h2 className="zs-h2">회사 멤버십 관리</h2>
    <p className="zs-desc">이 회사와 소속 프로젝트의 접근 권한만 해제돼요. 계정과 다른 회사의 권한은 그대로예요.</p>
    {email && company
      ? <div className="zs-actions"><DepartureLive mode="company" companyId={company.companyId} onMembershipChanged={(profile) => onMembershipChanged?.(profile)} onWithdrawn={onWithdrawn} /></div>
      : <p className="zs-muted">소속 회사가 있을 때 회사 나가기와 소유권 이전을 할 수 있어요.</p>}
  </>
}

const STATUS_TONE: Record<string, UtTone> = { ACTIVE: 'success', INVITED: 'neutral', INACTIVE: 'neutral', SUSPENDED: 'danger' }

function TeamTab({ company }: { company: Company }) {
  const [members, setMembers] = useState<CompanyMember[] | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [inviting, setInviting] = useState(false)
  const [notice, setNotice] = useState('')
  const load = useCallback(() => {
    if (!company) { setMembers(null); return }
    const controller = new AbortController()
    setMembers(undefined); setError('')
    listMembers(company.companyId, controller.signal).then(setMembers)
      .catch((reason) => { if (!controller.signal.aborted) { setMembers(null); setError(reason instanceof ApiError ? reason.message : errorMessage(reason)) } })
    return () => controller.abort()
  }, [company])
  useEffect(load, [load])
  const order = (member: CompanyMember) => ['ACTIVE', 'INVITED', 'INACTIVE', 'SUSPENDED'].indexOf(member.memberStatus.toUpperCase())
  const rows = [...(members || [])].sort((a, b) => order(a) - order(b))
  return <>
    <h2 className="zs-h2">사용자</h2>
    <p className="zs-desc">회사 구성원과 권한, 상태를 확인해요.</p>
    {company && canManage(company.memberRole) && <div className="zs-actions"><UtButton variant="primary" size="sm" onClick={() => setInviting(true)}>팀원 초대</UtButton></div>}
    {notice && <p className="zs-notice" role="status">{notice}</p>}
    <div className="ut-table-wrap">
      {!company ? <UtState kind="empty" title="소속 회사가 없어요" description="회사에 들어가면 구성원을 볼 수 있어요." />
        : members === undefined ? <UtState kind="loading" title="구성원을 불러오고 있어요" />
        : members === null ? <UtState kind="error" title="구성원을 불러오지 못했어요" description={error} action={<UtButton size="sm" onClick={load}>다시 시도</UtButton>} />
        : !rows.length ? <UtState kind="empty" title="구성원이 없어요" />
        : <table className="ut-table zs-table"><thead><tr><th>사용자</th><th>이메일</th><th>권한</th><th>상태</th></tr></thead>
          <tbody>{rows.map((member) => { const status = member.memberStatus.toUpperCase(); return <tr key={member.companyMemberId || member.memberEmail}>
            <td>{member.memberName}</td><td>{member.memberEmail}</td><td>{roleNames[member.memberRole.toUpperCase()] || member.memberRole}</td>
            <td><UtBadge tone={STATUS_TONE[status] || 'neutral'}>{statusNames[status] || member.memberStatus}</UtBadge></td>
          </tr> })}</tbody></table>}
    </div>
    {inviting && company && <InviteModal companyId={company.companyId} onClose={() => setInviting(false)}
      onInvited={(to) => { setInviting(false); setNotice(`${to}에 초대를 보냈어요. 같은 이메일로 가입·로그인한 뒤 수락하면 활성으로 바뀌어요.`); load() }} />}
  </>
}

/** 팀원 초대: 기존 초대 API. 저장과 안내 메일 발송은 서버가 한다 */
function InviteModal({ companyId, onClose, onInvited }: { companyId: string; onClose: () => void; onInvited: (email: string) => void }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'MEMBER' | 'ADMIN'>('MEMBER')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  const submit = () => {
    if (!valid || busy) return
    const to = email.trim().toLowerCase()
    setBusy(true); setError('')
    inviteMember(companyId, to, role).then(() => onInvited(to))
      .catch((reason) => setError(reason instanceof ApiError ? reason.message : errorMessage(reason)))
      .finally(() => setBusy(false))
  }
  return <UtModal title="팀원 초대" onClose={onClose}
    footer={<><UtButton variant="ghost" onClick={onClose}>취소</UtButton><UtButton variant="primary" disabled={!valid || busy} onClick={submit}>{busy ? '보내는 중…' : '초대하기'}</UtButton></>}>
    <p className="zs-muted">입력한 이메일로 초대 안내를 보내요. 같은 이메일로 가입하거나 로그인한 뒤 초대를 수락할 수 있어요.</p>
    <label className="zs-field"><span>이메일 주소</span><input type="email" autoComplete="off" placeholder="username@company.com" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
    <label className="zs-field"><span>워크스페이스 권한</span><select className="utp-select-field" value={role} onChange={(event) => setRole(event.target.value as 'MEMBER' | 'ADMIN')}><option value="MEMBER">구성원</option><option value="ADMIN">관리자</option></select></label>
    {error && <p className="zs-error" role="alert">{error}</p>}
  </UtModal>
}

function PermissionTab({ company }: { company: Company }) {
  const [viewing, setViewing] = useState<string | null>(null)
  return <>
    <h2 className="zs-h2">회사 권한</h2>
    <p className="zs-desc">권한 세트마다 볼 수 있는 모듈과 할 수 있는 작업이 정해져 있어요. 구성원은 권한 세트 하나에 배정돼요.</p>
    <div className="ut-table-wrap"><table className="ut-table zs-table"><thead><tr><th>권한 세트</th><th style={{ width: 200 }}>캘린더 및 작업 권한</th><th style={{ width: 200 }}><span className="zs-sr">행동</span></th></tr></thead>
      <tbody>{COMPANY_ROLES.map((role) => <tr key={role}><td>{roleNames[role] || role}</td><td><UtBadge>준비 중</UtBadge></td>
        <td><UtButton size="sm" variant="ghost" onClick={() => setViewing(role)}>모듈 및 작업 권한 보기</UtButton></td></tr>)}</tbody></table></div>
    <h2 className="zs-h2 zs-gap">프로젝트 권한</h2>
    <p className="zs-desc">요청 수신함 카드에서 원가를 볼 수 있는 프로젝트 역할을 정해요. 회사 관리자는 항상 볼 수 있어요.</p>
    {company ? <CostRead companyId={company.companyId} canEdit={canManage(company.memberRole)} />
      : <p className="zs-muted">소속 회사가 있을 때 역할별 원가 열람을 켜고 끌 수 있어요.</p>}
    {viewing && <RoleActionsModal role={viewing} onClose={() => setViewing(null)} />}
  </>
}

/** 10-5-8 모듈 및 작업 권한 창: 조회 전용 (권한 변경 API 없음) */
function RoleActionsModal({ role, onClose }: { role: string; onClose: () => void }) {
  const [granted, setGranted] = useState<Set<string> | null | undefined>(undefined)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    getRoleActions(role, controller.signal).then((result) => setGranted(new Set(result.permissions)))
      .catch((reason) => { if (!controller.signal.aborted) { setGranted(null); setError(errorMessage(reason)) } })
    return () => controller.abort()
  }, [role])
  const known = new Set(ACTION_GROUPS.flatMap(([, actions]) => actions.map(([code]) => code)))
  const others = granted ? [...granted].filter((code) => !known.has(code)).map((code): [string, string] => [code, code]) : []
  const groups = others.length ? [...ACTION_GROUPS, ['기타', others] as [string, [string, string][]]] : ACTION_GROUPS
  return <UtModal title={`${roleNames[role] || role} · 모듈 및 작업 권한`} onClose={onClose} width={560} footer={<UtButton onClick={onClose}>닫기</UtButton>}>
    <div className="utp-modal-stack zs-role-actions">
      <p className="utp-muted">이 권한 세트가 할 수 있는 작업이에요. 권한 변경은 아직 지원하지 않아 볼 수만 있어요.</p>
      {granted === undefined ? <UtState kind="loading" title="권한을 불러오고 있어요" />
        : granted === null ? <UtState kind="error" title="권한을 불러오지 못했어요" description={error} />
        : groups.map(([module, actions]) => <div key={module} className="ut-table-wrap"><table className="ut-table zs-table"><thead><tr><th>{module}</th><th style={{ width: 80, textAlign: 'right' }}>허용</th></tr></thead>
          <tbody>{actions.map(([code, label]) => { const on = granted.has(code); return <tr key={code}><td>{label}</td>
            <td style={{ textAlign: 'right' }}><Switch on={on} label={`${label} 허용`} disabled /></td></tr> })}</tbody></table></div>)}
    </div>
  </UtModal>
}

function Switch({ on, label, disabled, onClick }: { on: boolean; label: string; disabled?: boolean; onClick?: () => void }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`zs-switch${on ? ' on' : ''}`} disabled={disabled} onClick={onClick}><i /></button>
}

/** 요청 수신함 원가 열람: 기존 cost-read 역할 권한 API. 회사 관리자는 항상 켬·잠금 */
function CostRead({ companyId, canEdit }: { companyId: string; canEdit: boolean }) {
  const [roles, setRoles] = useState<RoleSetting[] | null | undefined>(undefined)
  const [saving, setSaving] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setRoles(undefined); setError('')
    getRolePermissions(companyId, 'cost-read', controller.signal).then((result) => setRoles(result.roles))
      .catch((reason) => { if (!controller.signal.aborted) { setRoles(null); setError(errorMessage(reason)) } })
    return () => controller.abort()
  }, [companyId, retry])
  const toggle = async (target: RoleSetting) => {
    setSaving(target.role); setError('')
    try { setRoles((await updateRolePermissions(companyId, 'cost-read', [{ role: target.role, allowed: !target.allowed }])).roles) }
    catch (reason) { setError(errorMessage(reason)) }
    finally { setSaving(null) }
  }
  return <>
    {error && roles && <p className="zs-error" role="alert">{error}</p>}
    <div className="ut-table-wrap">
      {roles === undefined ? <UtState kind="loading" title="역할 권한을 불러오고 있어요" />
        : roles === null ? <UtState kind="error" title="역할 권한을 불러오지 못했어요" description={error} action={<UtButton size="sm" onClick={() => setRetry((value) => value + 1)}>다시 시도</UtButton>} />
        : <table className="ut-table zs-table"><thead><tr><th>역할</th><th style={{ width: 200, textAlign: 'right' }}>요청 수신함 원가 열람</th></tr></thead>
          <tbody>
            <tr><td>회사 관리자</td><td style={{ textAlign: 'right' }}><Switch on label="회사 관리자 요청 수신함 원가 열람 (항상 켬)" disabled /></td></tr>
            {roles.map((role) => <tr key={role.role}><td>{projectRoleName(role.role)}</td>
              <td style={{ textAlign: 'right' }}><Switch on={role.allowed} label={`${projectRoleName(role.role)} 요청 수신함 원가 열람`} disabled={!canEdit || saving !== null} onClick={() => void toggle(role)} /></td></tr>)}
          </tbody></table>}
    </div>
    {!canEdit && <p className="zs-note">원가 열람 설정은 회사 소유자·관리자만 바꿀 수 있어요.</p>}
  </>
}
