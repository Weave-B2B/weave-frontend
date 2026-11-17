/* Figma 설계 데모 앱 — 백엔드 없이 화면과 화살표 흐름을 그대로 따라간다. 주소의 #/화면이름 으로 화면을 기억한다. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { NavContext, initialProjects, type ChangeRequest, type Project, type Screen } from './core'
import { type SocialAccount, LoginScreen, OnboardingInvitationScreen, OnboardingInviteScreen, OnboardingProfileScreen, OnboardingProjectsScreen, OnboardingScreen, OnboardingWorkspaceScreen, PasswordNewScreen, PasswordResetScreen, PasswordResetSentScreen, SignupPasswordScreen, SignupProfileScreen, SignupVerifyScreen } from './auth'
import { ProjectDetail, ProjectHome, newProject } from './projects'
import { AiAnalysis, AiDrawer, type AiStep, type DrawerMode } from './ai'
import { Settings } from './settings'
import './design.css'

const screens: { group: string; items: [Screen, string][] }[] = [
  { group: '로그인 · 회원가입', items: [['login', '로그인'], ['signup-profile', '회원가입 1 · 이름/이메일'], ['signup-verify', '회원가입 2 · 이메일 인증'], ['signup-password', '회원가입 3 · 비밀번호'], ['password-reset', '비밀번호 재설정'], ['password-reset-sent', '재설정 메일 발송'], ['password-new', '새 비밀번호 설정']] },
  { group: '온보딩', items: [['onboarding', '시작 방법 선택'], ['onboarding-workspace', '워크스페이스 생성'], ['onboarding-profile', '프로필 설정'], ['onboarding-invite', '팀원 초대'], ['onboarding-projects', '첫 프로젝트 등록'], ['onboarding-invitation', '초대 확인']] },
  { group: '프로젝트', items: [['home', '프로젝트 홈'], ['project', '프로젝트 상세'], ['ai-analysis', 'AI 분석']] },
  { group: '설정', items: [['settings-profile', '개인 설정'], ['settings-company', '시스템 설정'], ['settings-team', '팀 관리'], ['settings-permission', '권한 설정']] },
]
const allScreens = screens.flatMap((group) => group.items.map(([id]) => id)).concat(['settings-integration', 'settings-security'])
const readHash = (): Screen => {
  const raw = window.location.hash.replace(/^#\/?/, '').split('?')[0] as Screen
  return allScreens.includes(raw) ? raw : 'login'
}
const readStep = (): AiStep => {
  const query = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : ''
  const params = new URLSearchParams(query)
  const step = params.get('step')
  return (step === 'impact' || step === 'result' || step === 'analyzing') ? step : 'ready'
}
type Account = SocialAccount & { provider: 'google' | 'email'; onboarded: boolean }
const local = { get: (key: string) => { try { return localStorage.getItem(key) } catch { return null } }, set: (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* 저장 불가 시 메모리 상태만 사용 */ } } }
const readAccounts = (): Record<string, Account> => { try { const value = JSON.parse(local.get('wv-accounts') || '{}'); return value && typeof value === 'object' ? value : {} } catch { return {} } }
const store = { get: (key: string) => { try { return sessionStorage.getItem(key) } catch { return null } }, set: (key: string, value: string) => { try { sessionStorage.setItem(key, value) } catch { /* 저장 불가 시 메모리 상태만 사용 */ } } }

export default function DesignApp() {
  const [screen, setScreen] = useState<Screen>(readHash)
  const [projects, setProjects] = useState<Project[]>(initialProjects)
  const [projectId, setProjectId] = useState('p1')
  const [request, setRequest] = useState<ChangeRequest | null>(null)
  const [aiStep, setAiStep] = useState<AiStep>(readStep)
  const [drawer, setDrawer] = useState<DrawerMode | null>(null)
  // 가입한 계정(데모: 브라우저 localStorage). 이메일을 키로 Google·이메일 가입을 같은 계정으로 본다.
  const [accounts, setAccounts] = useState<Record<string, Account>>(readAccounts)
  const [user, setUser] = useState<Account | null>(() => { const email = store.get('wv-user'); return email ? readAccounts()[email] || null : null })
  const [pending, setPending] = useState<{ name: string; email: string } | null>(null)
  const [workspace, setWorkspace] = useState('픽셀웍스')
  const [indexOpen, setIndexOpen] = useState(false)
  const userName = user?.name || '김민준'

  const go = useCallback((next: Screen) => { setScreen(next); setDrawer(null); if (window.location.hash !== `#/${next}`) window.location.hash = `/${next}`; window.scrollTo(0, 0) }, [])
  useEffect(() => {
    const onHash = () => {
      setScreen(readHash())
      setAiStep(readStep())
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  useEffect(() => { document.title = `${screens.flatMap((group) => group.items).find(([id]) => id === screen)?.[1] || '설정'} | Weave 설계 데모` }, [screen])

  const saveAccounts = (next: Record<string, Account>) => { setAccounts(next); local.set('wv-accounts', JSON.stringify(next)) }
  const signIn = (account: Account) => { setUser(account); store.set('wv-user', account.email); go(account.onboarded ? 'home' : 'onboarding') }
  const register = (account: SocialAccount, provider: Account['provider']) => { const created = { ...account, provider, onboarded: false }; saveAccounts({ ...accounts, [account.email]: created }); signIn(created) }
  // 로그인: 가입된 계정이면 온보딩 여부에 따라 이동, 처음 보는 계정이면 가입을 안내
  const login = (email: string) => accounts[email] ? (signIn(accounts[email]), null) : '가입되지 않은 계정이에요. 새 계정 만들기에서 먼저 가입해 주세요.'
  const googleLogin = (account: SocialAccount) => accounts[account.email] ? (signIn(accounts[account.email]), null) : `${account.email}은 아직 가입되지 않았어요. 새 계정 만들기에서 Google로 가입해 주세요.`
  const googleSignup = (account: SocialAccount) => accounts[account.email] ? `${account.email}은 이미 가입된 계정이에요. 로그인 화면에서 로그인해 주세요.` : (register(account, 'google'), null)
  const logout = () => { setUser(null); store.set('wv-user', ''); go('login') }
  const finishOnboarding = () => {
    if (user) { const done = { ...user, onboarded: true }; saveAccounts({ ...accounts, [user.email]: done }); setUser(done) }
    go('home')
  }
  const project = projects.find((item) => item.id === projectId) || projects[0]
  const activeRequest = request || project.requests[0] || initialProjects()[0].requests[0]
  const openAnalysis = (target: ChangeRequest, step: AiStep = 'ready') => { setRequest(target); setAiStep(step); go('ai-analysis') }
  const nav = useMemo(() => ({ screen, go }), [screen, go])
  const appScreen = ['home', 'project', 'ai-analysis'].includes(screen)

  return <NavContext.Provider value={nav}><div className="wv-app">
    {screen === 'login' && <LoginScreen onLogin={login} onGoogle={googleLogin} /* 최초 로그인 → 온보딩, 재로그인 → 프로젝트 홈 */ />}
    {screen === 'signup-profile' && <SignupProfileScreen onGoogle={googleSignup} onEmail={(name, email) => accounts[email] ? '이미 가입된 이메일이에요. 로그인 화면에서 로그인해 주세요.' : (setPending({ name, email }), null)} />}
    {screen === 'signup-verify' && <SignupVerifyScreen email={pending?.email || ''} />}
    {screen === 'signup-password' && <SignupPasswordScreen onCreated={() => register(pending || { name: '김민준', email: 'username@company.com' }, 'email')} />}
    {screen === 'password-reset' && <PasswordResetScreen />}
    {screen === 'password-reset-sent' && <PasswordResetSentScreen />}
    {screen === 'password-new' && <PasswordNewScreen />}
    {screen === 'onboarding' && <OnboardingScreen />}
    {screen === 'onboarding-workspace' && <OnboardingWorkspaceScreen onWorkspace={(name) => name && setWorkspace(name)} />}
    {screen === 'onboarding-profile' && <OnboardingProfileScreen />}
    {screen === 'onboarding-invite' && <OnboardingInviteScreen />}
    {screen === 'onboarding-projects' && <OnboardingProjectsScreen onCreate={(values) => { const created = newProject(values); setProjects((current) => [created, ...current]); setProjectId(created.id); finishOnboarding() }} />}
    {screen === 'onboarding-invitation' && <OnboardingInvitationScreen onJoin={finishOnboarding} />}
    {screen === 'home' && <ProjectHome user={user} onProfile={() => go('settings-profile')} onLogout={logout} projects={projects} onOpen={(id) => { setProjectId(id); go('project') }} onCreate={(created) => setProjects((current) => [created, ...current])} />}
    {screen === 'project' && <ProjectDetail key={project.id} project={project} onChange={(next) => setProjects((current) => current.map((item) => item.id === next.id ? next : item))} onAnalyze={(target) => openAnalysis(target)} onAssistant={(target) => { setRequest(target); setDrawer('items') }} onHome={() => go('home')} />}
    {screen === 'ai-analysis' && <AiAnalysis key={`${activeRequest.id}-${aiStep}`} project={project} request={activeRequest} userName={userName.slice(1)} initialStep={aiStep} onChangeBaseline={() => go('project')} />}
    {screen.startsWith('settings-') && <Settings workspace={workspace} userName={userName} email={user?.email} provider={user?.provider} onHome={() => go('home')} />}

    {appScreen && <button type="button" className="wv-ai-fab" onClick={() => setDrawer(screen === 'ai-analysis' ? 'summary' : 'home')}>AI</button>}
    {drawer && <AiDrawer mode={drawer} userName={userName.slice(1)} onClose={() => setDrawer(null)} onAnalyze={(step) => openAnalysis(activeRequest, step)} />}

    {/* 개발용 화면 목록: Figma 화면을 바로 열어 보기 위한 도구 */}
    <div className="wv-index">
      <button type="button" className="wv-index-toggle" aria-expanded={indexOpen} onClick={() => setIndexOpen((open) => !open)}>화면 목록</button>
      {indexOpen && <nav className="wv-index-panel" aria-label="화면 목록">
        {screens.map((group) => <section key={group.group}><h2>{group.group}</h2>{group.items.map(([id, label]) => <button type="button" key={id} aria-current={screen === id ? 'page' : undefined} className={screen === id ? 'current' : ''} onClick={() => { go(id); setIndexOpen(false) }}>{label}</button>)}</section>)}
        <section><h2>AI 패널</h2>{([['home', '첫 화면'], ['items', '요청 항목'], ['summary', '요약']] as [DrawerMode, string][]).map(([mode, label]) => <button type="button" key={mode} onClick={() => { if (!appScreen) go('project'); window.setTimeout(() => setDrawer(mode)); setIndexOpen(false) }}>{label}</button>)}</section>
        <button type="button" className="wv-index-reset" onClick={() => { saveAccounts({}); setUser(null); store.set('wv-user', ''); setProjects(initialProjects()); go('login'); setIndexOpen(false) }}>가입 계정까지 처음 상태로 되돌리기</button>
      </nav>}
    </div>
  </div></NavContext.Provider>
}
