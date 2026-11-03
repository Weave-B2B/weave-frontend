/* Figma "Login & Sign up (v0.4)" — 로그인·회원가입·비밀번호 재설정·온보딩 */
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Field, Modal, useNav, type Screen } from './core'

function BrandPanel() {
  return <div className="wv-auth-brand">
    <div><h1>Brand<br />Message</h1><p>복잡한 변경을<br />함께 결정하는 공간.</p></div>
    <div className="wv-auth-brand-card">
      <span className="wv-tag">하나의 기준</span>
      <strong>문서에서 근거를 찾고,<br />결정까지 이어가세요.</strong>
      <ol><li>01. 기준 문서</li><li>02. 검토</li><li>03. 결정</li></ol>
    </div>
  </div>
}

function AuthCard({ title, description, children }: { title: string; description: ReactNode; children: ReactNode }) {
  return <main className="wv-auth-page"><section className="wv-auth-card"><BrandPanel /><div className="wv-auth-form"><h2>{title}</h2><p className="wv-auth-desc">{description}</p>{children}</div></section></main>
}

const submit = (action: () => void) => (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (event.currentTarget.reportValidity()) action() }

export type SocialAccount = { name: string; email: string }

/** Google 브랜드 가이드의 "Google로 계속하기" 버튼 형태 */
export function GoogleButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="wv-google" onClick={onClick}>
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
    {label}
  </button>
}

/** 데모용 Google 계정 선택. 실제 서비스에서는 Google OAuth 창이 열리고 백엔드가 계정을 확인한다. */
function GoogleAccountDialog({ onClose, onSelect }: { onClose: () => void; onSelect: (account: SocialAccount) => void }) {
  const [custom, setCustom] = useState(false)
  const samples: SocialAccount[] = [{ name: '김민준', email: 'minjun.kim@pixelworks.co.kr' }, { name: '이서연', email: 'seoyeon.lee@pixelworks.co.kr' }]
  return <Modal label="Google 계정 선택(데모)" onClose={onClose} className="wv-google-modal">
    <p className="wv-demo-badge">데모 · 실제 Google 인증 대신 계정을 고릅니다</p>
    <h2 className="wv-google-title">계정 선택</h2>
    <p className="wv-auth-desc wv-center-text">Weave로 이동할 Google 계정을 선택하세요</p>
    {!custom ? <ul className="wv-account-list">
      {samples.map((account) => <li key={account.email}><button type="button" onClick={() => onSelect(account)}><span className="wv-account-avatar" aria-hidden="true">{account.name.slice(0, 1)}</span><span><strong>{account.name}</strong><small>{account.email}</small></span></button></li>)}
      <li><button type="button" onClick={() => setCustom(true)}><span className="wv-account-avatar empty" aria-hidden="true">+</span><span><strong>다른 계정 사용</strong></span></button></li>
    </ul> : <form className="wv-modal-form" onSubmit={(event) => { event.preventDefault(); if (!event.currentTarget.reportValidity()) return; const data = new FormData(event.currentTarget); onSelect({ name: String(data.get('name')).trim(), email: String(data.get('email')).trim().toLowerCase() }) }}>
      <Field label="이름"><input name="name" required maxLength={50} autoComplete="name" /></Field>
      <Field label="Google 계정 이메일"><input name="email" type="email" required autoComplete="email" /></Field>
      <div className="wv-modal-actions"><button type="button" className="wv-secondary" onClick={() => setCustom(false)}>뒤로</button><button type="submit" className="wv-primary">계속</button></div>
    </form>}
  </Modal>
}

function OrDivider() { return <div className="wv-or"><span>또는</span></div> }

export function LoginScreen({ onLogin, onGoogle }: { onLogin: (email: string) => string | null; onGoogle: (account: SocialAccount) => string | null }) {
  const { go } = useNav()
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  return <AuthCard title="만나서 반가워요" description="업무용 이메일로 로그인하세요.">
    <form className="wv-auth-fields wv-tight" onSubmit={(event) => { event.preventDefault(); if (!event.currentTarget.reportValidity()) return; setError(onLogin(String(new FormData(event.currentTarget).get('email')).trim().toLowerCase()) || '') }}>
      <GoogleButton label="Google 계정으로 로그인" onClick={() => { setError(''); setPicking(true) }} />
      <OrDivider />
      <Field label="이메일"><input type="email" name="email" placeholder="username@company.com" autoComplete="username" required /></Field>
      <Field label="비밀번호"><input type="password" name="password" placeholder="••••••••••••" autoComplete="current-password" required /></Field>
      {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
      <button className="wv-primary wv-block" type="submit">로그인</button>
      <div className="wv-auth-links"><button type="button" className="wv-outline" onClick={() => go('signup-profile')}>새 계정 만들기</button><button type="button" className="wv-text" onClick={() => go('password-reset')}>비밀번호 찾기</button></div>
    </form>
    {picking && <GoogleAccountDialog onClose={() => setPicking(false)} onSelect={(account) => { setPicking(false); setError(onGoogle(account) || '') }} />}
  </AuthCard>
}

export function SignupProfileScreen({ onEmail, onGoogle }: { onEmail: (name: string, email: string) => string | null; onGoogle: (account: SocialAccount) => string | null }) {
  const { go } = useNav()
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  return <AuthCard title="함께 시작해요" description="계정을 만들고 프로젝트의 기준을 정리하세요">
    <form className="wv-auth-fields wv-tight" onSubmit={(event) => { event.preventDefault(); if (!event.currentTarget.reportValidity()) return; const data = new FormData(event.currentTarget); const message = onEmail(String(data.get('name')).trim(), String(data.get('email')).trim().toLowerCase()); if (message) setError(message); else go('signup-verify') }}>
      <GoogleButton label="Google 계정으로 가입하기" onClick={() => { setError(''); setPicking(true) }} />
      <OrDivider />
      <Field label="이름"><input name="name" placeholder="사용자 이름" autoComplete="name" required maxLength={50} /></Field>
      <Field label="이메일"><input type="email" name="email" placeholder="username@company.com" autoComplete="email" required /></Field>
      {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
      <button className="wv-primary wv-block" type="submit">이메일 인증하기</button>
      <button type="button" className="wv-text wv-center" onClick={() => go('login')}>로그인으로 돌아가기</button>
    </form>
    {picking && <GoogleAccountDialog onClose={() => setPicking(false)} onSelect={(account) => { setPicking(false); setError(onGoogle(account) || '') }} />}
  </AuthCard>
}

export function SignupVerifyScreen({ email }: { email: string }) {
  const { go } = useNav()
  const [code, setCode] = useState(['', '', '', '', '', ''])
  const [notice, setNotice] = useState('')
  const refs = useRef<(HTMLInputElement | null)[]>([])
  const setDigit = (index: number, value: string) => {
    const digits = value.replace(/\D/g, '')
    if (digits.length > 1) { // 붙여넣기: 6자리를 한 번에 채운다
      const next = [...code]; digits.slice(0, 6 - index).split('').forEach((digit, offset) => { next[index + offset] = digit }); setCode(next)
      refs.current[Math.min(index + digits.length, 5)]?.focus(); return
    }
    setCode((current) => current.map((item, position) => position === index ? digits : item))
    if (digits && index < 5) refs.current[index + 1]?.focus()
  }
  return <AuthCard title="이메일을 확인해 주세요" description={`${email || 'username@company.com'}으로 보낸 인증번호를 입력하세요.`}>
    <form className="wv-auth-fields" onSubmit={(event) => { event.preventDefault(); if (code.join('').length === 6) go('signup-password'); else setNotice('인증번호 6자리를 모두 입력해 주세요.') }}>
      <fieldset className="wv-code"><legend className="wv-field-label">인증번호 6자리</legend><div>{code.map((digit, index) => <input key={index} ref={(node) => { refs.current[index] = node }} aria-label={`인증번호 ${index + 1}번째 자리`} inputMode="numeric" autoComplete={index === 0 ? 'one-time-code' : 'off'} value={digit} onChange={(event) => setDigit(index, event.target.value)} onKeyDown={(event) => { if (event.key === 'Backspace' && !digit && index > 0) refs.current[index - 1]?.focus() }} />)}</div></fieldset>
      <p className="wv-notice" role="status">{notice}</p>
      <button className="wv-primary wv-block wv-push" type="submit">인증 완료</button>
      <button type="button" className="wv-text wv-center" onClick={() => setNotice('인증 메일을 다시 보냈어요.')}>인증 메일 다시 보내기</button>
    </form>
  </AuthCard>
}

const passwordRule = (value: string) => value.length >= 12 && /[A-Za-z]/.test(value) && /\d/.test(value) && /[^A-Za-z0-9]/.test(value)

export function SignupPasswordScreen({ onCreated }: { onCreated: () => void }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [terms, setTerms] = useState(false)
  const mismatch = confirm.length > 0 && password !== confirm
  return <AuthCard title="정보를 입력해 주세요." description="계정을 만든 후 워크스페이스에 참여할 수 있어요.">
    <form className="wv-auth-fields" onSubmit={(event) => { event.preventDefault(); if (passwordRule(password) && !mismatch && confirm && terms) onCreated() }}>
      <Field label="비밀번호" hint="최소 12자 / 영문·숫자 / 특수문자 포함"><input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required aria-invalid={password.length > 0 && !passwordRule(password)} /></Field>
      <Field label="비밀번호 확인" error={mismatch ? '비밀번호가 일치하지 않습니다.' : undefined}><input type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} required aria-invalid={mismatch} /></Field>
      <div className="wv-checks"><label><input type="checkbox" checked={terms} onChange={(event) => setTerms(event.target.checked)} required />[필수] 이용약관 및 개인정보 수집·이용에 동의</label><label><input type="checkbox" />[선택] 마케팅 정보 수신 동의</label></div>
      <button className="wv-primary wv-block" type="submit" disabled={!passwordRule(password) || mismatch || !confirm || !terms}>동의하고 계정 만들기</button>
    </form>
  </AuthCard>
}

export function PasswordResetScreen() {
  const { go } = useNav()
  return <AuthCard title="비밀번호 재설정" description="가입한 이메일로 재설정 링크를 보내드려요.">
    <form className="wv-auth-fields" onSubmit={submit(() => go('password-reset-sent'))}>
      <Field label="이메일"><input type="email" placeholder="pm@company.com" autoComplete="email" required /></Field>
      <button className="wv-primary wv-block wv-push" type="submit">재설정 링크 보내기</button>
      <button type="button" className="wv-text wv-center" onClick={() => go('login')}>로그인으로 돌아가기</button>
    </form>
  </AuthCard>
}

export function PasswordResetSentScreen() {
  const { go } = useNav()
  return <AuthCard title="메일을 보냈어요" description="받은 메일에서 비밀번호 재설정을 이어가세요.">
    <div className="wv-auth-fields">
      <div className="wv-info-box"><strong>메일이 도착하지 않았나요?</strong><span>스팸함을 확인하거나 아래에서 다시 보내기를 눌러주세요.</span></div>
      {/* Figma 주석: 실제 서비스에서는 메일의 일회용 링크로 새 비밀번호 화면에 진입. 데모에서는 버튼으로 다음 화면을 보여준다. */}
      <button className="wv-primary wv-block wv-push" type="button" onClick={() => go('password-new')}>재설정 링크 다시 보내기</button>
    </div>
  </AuthCard>
}

export function PasswordNewScreen() {
  const { go } = useNav()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const mismatch = confirm.length > 0 && password !== confirm
  return <AuthCard title="새 비밀번호 설정" description="계정에 사용할 새 비밀번호를 입력하세요.">
    <form className="wv-auth-fields" onSubmit={(event) => { event.preventDefault(); if (passwordRule(password) && password === confirm) go('login') }}>
      <Field label="새 비밀번호" hint="최소 12자 / 영문·숫자 / 특수문자 포함"><input type="password" autoComplete="new-password" placeholder="••••••••••••" value={password} onChange={(event) => setPassword(event.target.value)} required /></Field>
      <Field label="새 비밀번호 확인" error={mismatch ? '비밀번호가 일치하지 않습니다.' : undefined}><input type="password" autoComplete="new-password" placeholder="••••••••••••" value={confirm} onChange={(event) => setConfirm(event.target.value)} required /></Field>
      <button className="wv-primary wv-block wv-push" type="submit" disabled={!passwordRule(password) || password !== confirm}>비밀번호 변경 후 로그인</button>
    </form>
  </AuthCard>
}

/* ───────── 온보딩 ───────── */
const steps = ['워크스페이스 생성', '프로필 설정', '팀원 초대', '프로젝트 생성']

function OnboardCard({ title, description, step, aside, children }: { title: string; description: string; step?: number; aside?: ReactNode; children: ReactNode }) {
  return <main className="wv-auth-page"><section className="wv-auth-card wv-onboard-card">
    <div className="wv-onboard-intro"><div><h1>{title}</h1><p>{description}</p></div>
      {(step !== undefined || aside) && <div className="wv-onboard-foot">{aside}{step !== undefined && <ol className="wv-steps">{steps.map((label, index) => <li key={label} className={index === step ? 'current' : ''} aria-current={index === step ? 'step' : undefined}>{label}</li>)}</ol>}</div>}
    </div>
    <div className="wv-auth-form">{children}</div>
  </section></main>
}

function OnboardActions({ onSkip, label = '다음' }: { onSkip?: () => void; label?: string }) {
  return <div className="wv-onboard-actions">{onSkip && <button type="button" className="wv-text" onClick={onSkip}>건너뛰기</button>}<button type="submit" className="wv-primary">{label}</button></div>
}

export function OnboardingScreen() {
  const { go } = useNav()
  return <main className="wv-auth-page"><section className="wv-auth-card wv-choice-card">
    <div className="wv-choice-head"><h1>어떻게 시작하시겠어요?</h1><p>새로운 작업 공간을 만들거나, 팀에서 보낸 초대를 통해 시작할 수 있어요.</p></div>
    <div className="wv-choice-grid">
      <div><strong>새 워크스페이스</strong><p>회사 정보를 등록하고 프로젝트를 관리할 작업 공간을 만들어 보세요.</p><button className="wv-primary wv-block" onClick={() => go('onboarding-workspace')}>워크스페이스 생성</button></div>
      <div><strong>초대받고 시작</strong><p>팀에서 보낸 초대를 확인하고 기존 워크스페이스에 참여하세요.</p><button className="wv-secondary wv-block" onClick={() => go('onboarding-invitation')}>초대 확인하기</button></div>
    </div>
  </section></main>
}

/* Figma 주석: 수행사/발주사는 접근 권한이 아니라 사용 목적이며, 관계는 프로젝트마다 달라질 수 있다. 이메일 도메인만으로 관리자 권한을 주지 않는다. */
export function OnboardingWorkspaceScreen({ onWorkspace }: { onWorkspace: (name: string) => void }) {
  const { go } = useNav()
  return <OnboardCard title="워크스페이스 생성" description="본인이 속한 회사명과 사용 목적을 알려주세요." step={0}>
    <form className="wv-auth-fields wv-fill" onSubmit={(event) => { event.preventDefault(); if (!event.currentTarget.reportValidity()) return; onWorkspace(String(new FormData(event.currentTarget).get('workspace')).trim()); go('onboarding-profile') }}>
      <Field label="워크스페이스 이름"><input name="workspace" placeholder="픽셀웍스" required maxLength={50} /></Field>
      <Field label="주로 어떤 업무에 사용하시나요?"><select name="purpose" defaultValue="고객사 프로젝트 관리"><option>고객사 프로젝트 관리</option><option>발주 프로젝트 관리</option><option>사내 프로젝트 관리</option></select></Field>
      <OnboardActions onSkip={() => go('onboarding-profile')} />
    </form>
  </OnboardCard>
}

/* Figma 주석: 이 화면은 삭제될 수 있다. 생성자에게 소유자 권한을 주는 것은 서버 규칙이며, 여기서 고른 직무/직책으로 승인 권한을 판단하지 않는다. */
export function OnboardingProfileScreen() {
  const { go } = useNav()
  return <OnboardCard title="어떤 업무를 담당하시나요?" description="직무와 직책은 맞춤 안내를 위한 정보에요." step={1}>
    <form className="wv-auth-fields wv-fill" onSubmit={(event) => { event.preventDefault(); go('onboarding-invite') }}>
      <Field label="주요 업무"><select defaultValue="기획 및 제작"><option>기획 및 제작</option><option>개발</option><option>디자인</option><option>영업</option><option>경영 지원</option></select></Field>
      <Field label="직무"><select defaultValue="프로젝트 매니저 (PM)"><option>프로젝트 매니저 (PM)</option><option>프로덕트 오너 (PO)</option><option>개발자</option><option>디자이너</option><option>기타</option></select></Field>
      <OnboardActions onSkip={() => go('onboarding-invite')} />
    </form>
  </OnboardCard>
}

/* Figma 주석: MVP는 PM이 고객 승인 결과를 수동 기록하고, 발주사 계정을 직접 초대하는 기능은 확장 단계. */
export function OnboardingInviteScreen() {
  const { go } = useNav()
  const [rows, setRows] = useState([{ email: '', role: '관리자' }])
  return <OnboardCard title="팀원을 초대해 보세요." description="함께 프로젝트를 관리할 팀원을 이메일로 초대할 수 있어요." step={2}
    aside={<div className="wv-onboard-aside"><strong>고객사 담당자도 초대할 수 있나요?</strong><span>고객사 담당자는 필요한 프로젝트에만 접근하도록 별도로 초대할 수 있어요.</span></div>}>
    <form className="wv-auth-fields wv-fill" onSubmit={(event) => { event.preventDefault(); if (event.currentTarget.reportValidity()) go('onboarding-projects') }}>
      <div className="wv-invite-head"><h2>초대할 팀원</h2><p className="wv-auth-desc">팀원은 나중에도 초대할 수 있어요.</p></div>
      <div className="wv-invite-rows">{rows.map((row, index) => <div className="wv-invite-row" key={index}>
        <Field label={index === 0 ? '이메일 주소' : ''}><input type="email" aria-label={`초대할 팀원 ${index + 1} 이메일`} placeholder="username@company.com" value={row.email} onChange={(event) => setRows((current) => current.map((item, position) => position === index ? { ...item, email: event.target.value } : item))} /></Field>
        <Field label={index === 0 ? '워크스페이스 권한' : ''}><select aria-label={`초대할 팀원 ${index + 1} 권한`} value={row.role} onChange={(event) => setRows((current) => current.map((item, position) => position === index ? { ...item, role: event.target.value } : item))}><option>관리자</option><option>구성원</option></select></Field>
      </div>)}</div>
      <button type="button" className="wv-text wv-right" onClick={() => setRows((current) => [...current, { email: '', role: '구성원' }])}>초대할 팀원 추가</button>
      <OnboardActions onSkip={() => go('onboarding-projects')} />
    </form>
  </OnboardCard>
}

/* Figma 주석: 고객사 이름 등록만으로 외부 고객에게 접근 권한이 생기지 않는다. 완료 후 계약서 업로드·유효 기준선 지정·변경 요청 등록으로 이동. */
export function OnboardingProjectsScreen({ onCreate }: { onCreate: (project: { name: string; client: string; role: string }) => void }) {
  const [role, setRole] = useState<'수행사' | '발주사'>('수행사')
  return <OnboardCard title="첫 프로젝트를 등록해 보세요" description="프로젝트를 등록하고 계약 문서와 변경 요청을 한 곳에서 관리해 보세요." step={3}>
    <form className="wv-auth-fields wv-fill" onSubmit={(event) => { event.preventDefault(); if (!event.currentTarget.reportValidity()) return; const data = new FormData(event.currentTarget); onCreate({ name: String(data.get('name')).trim(), client: String(data.get('client')).trim(), role }) }}>
      <Field label="프로젝트명"><input name="name" placeholder="모노마켓 커머스 구축" required maxLength={100} /></Field>
      <fieldset className="wv-segment"><legend className="wv-field-label">회사의 역할</legend><div>{(['수행사', '발주사'] as const).map((value) => <button type="button" key={value} aria-pressed={role === value} className={role === value ? 'selected' : ''} onClick={() => setRole(value)}>{value}</button>)}</div></fieldset>
      <Field label="고객사 / 수행사 이름"><input name="client" placeholder="모노마켓" required maxLength={100} /></Field>
      <button className="wv-primary wv-block wv-push" type="submit">프로젝트 생성</button>
    </form>
  </OnboardCard>
}

export function OnboardingInvitationScreen({ onJoin }: { onJoin: () => void }) {
  return <OnboardCard title="초대 내용을 확인해 주세요" description="초대 정보를 확인한 후 참여할 수 있어요">
    <div className="wv-auth-fields wv-fill">
      <Field label="초대 유형"><select defaultValue="팀원으로 참여"><option>팀원으로 참여</option></select></Field>
      <div className="wv-invite-card"><strong>픽셀웍스 워크스페이스 초대</strong><p>픽셀웍스 워크스페이스의 팀원으로 참여하세요.<br />초대받은 프로젝트에서 공유된 자료를 확인할 수 있어요.</p><span>Workspace Member · 일반 구성원</span></div>
      <button className="wv-primary wv-block wv-push" type="button" onClick={onJoin}>팀 워크스페이스 참여하기</button>
    </div>
  </OnboardCard>
}

export const authScreens: Screen[] = ['login', 'signup-profile', 'signup-verify', 'signup-password', 'password-reset', 'password-reset-sent', 'password-new']
