/* Weave 웹 앱 — 로그인(JWT) 후 모든 화면이 백엔드와 연동된다. 주소의 #/화면이름 으로 화면을 기억한다.
 * 로그인 전 왼쪽 아래 '화면 목록'으로 여는 화면은 Figma 확인용 데모 데이터를 보여 준다.
 * AI 분석: #/ai-analysis?project=<프로젝트 ID>&request=<변경 요청 ID>[&view=impact] (새로고침해도 같은 요청을 연다) */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, errorMessage, saveFile } from '../shared/api/client'
import { type CompanyMembership, type Invitation, type LoginResponse, type MyProfile, acceptInvitation, activeCompanyOf, confirmEmailVerification, createWorkspace, inviteMember, listInvitations, listMembers, confirmPasswordReset, disableGoogleAutoSelect, loginWithGoogle, loginWithPassword, logout as apiLogout, registerWithPassword, requestEmailVerification, requestPasswordReset, restoreSession } from '../features/auth/api/auth'
import { createProject, exportProjects, listProjects, type ProjectListItem, type ProjectListQuery } from '../features/projects/api/projects'
import { NavContext, type Screen } from '../shared/navigation'
import { initialProjects } from '../demo/demoProjects'
import { type ChangeRequest, type Project } from '../shared/types/domain'
import { LoginScreen, OnboardingInvitationScreen, OnboardingInviteScreen, OnboardingProfileScreen, OnboardingProjectsScreen, OnboardingScreen, OnboardingWorkspaceScreen, PasswordNewScreen, PasswordResetScreen, PasswordResetSentScreen, SignupPasswordScreen, SignupProfileScreen, SignupVerifyScreen } from '../features/auth/pages/auth'
import { ProjectDetail, ProjectHome, RequestCreateModal } from '../features/projects/projects'
import { ProjectListScreen } from '../features/projects/projectList'
import { parsePrimaryTab, type PrimaryTab } from './projectShell'
import { AiAnalysis, AiDrawer, type AiStep, type DrawerMode } from '../demo/legacyAi'
import { LiveRequestDetail } from '../features/ai-workspace/LiveRequestScreens'
import { LiveImpactProposalScreen } from '../features/ai-workspace/LiveImpactProposalScreen'
import { FinalImpactEstimateScreen } from '../features/ai-workspace/FinalImpactEstimateScreen'
import { AiTaskJudgmentScreen, type AiTaskSubview } from '../features/ai-workspace/ai-task/AiTaskJudgmentScreen'
import { listChangeRequests } from '../features/requests/api/changeRequests'
import { Settings } from '../features/settings/settings'
import { WorkspaceRequests } from '../features/requests/workspaceRequests'
import { BaselineDocsScreen } from '../features/documents/BaselineDocsScreen'
import { SidebarContext } from './appSidebar'
import { AiActivityContext } from '../features/ai-workspace/aiActivity'
import '../shared/styles/design.css'
import { CompanyEmailVerification } from '../features/settings/CompanyEmailVerification'
import { ProjectAccessNotice } from '../features/projects/ProjectAccessNotice'

/** 화면 목록. 세 번째 값이 있으면 프로젝트 상세의 그 탭으로 연다 */
const screens: { group: string; items: [Screen, string, PrimaryTab?][] }[] = [
  { group: '로그인 · 회원가입', items: [['login', '로그인'], ['signup-profile', '회원가입 1 · 이름/이메일'], ['signup-verify', '회원가입 2 · 이메일 인증'], ['signup-password', '회원가입 3 · 비밀번호'], ['password-reset', '비밀번호 재설정'], ['password-reset-sent', '재설정 메일 발송'], ['password-new', '새 비밀번호 설정']] },
  { group: '온보딩', items: [['onboarding', '시작 방법 선택'], ['onboarding-workspace', '워크스페이스 생성'], ['onboarding-profile', '프로필 설정'], ['onboarding-invite', '팀원 초대'], ['onboarding-projects', '첫 프로젝트 등록'], ['onboarding-invitation', '초대 확인']] },
  { group: '프로젝트', items: [['home', '프로젝트 홈'], ['project', '프로젝트 상세 · 개요', 'overview'], ['project', '프로젝트 상세 · 변경 요청', 'requests'], ['baseline-docs', '프로젝트 상세 · 문서']] },
  { group: 'AI 분석', items: [['requests', '변경 요청 (통합 수신함)'], ['ai-task-judgment', 'AI 작업 및 판단'], ['impact-estimate', '영향·견적'], ['ai-analysis', 'AI 분석 (이전 화면)']] },
  { group: '설정', items: [['settings-profile', '개인 설정'], ['settings-company', '시스템 설정'], ['settings-team', '팀 관리'], ['settings-permission', '권한 설정'], ['settings-rate-cards', '단가·산정']] },
]
const allScreens = screens.flatMap((group) => group.items.map(([id]) => id)).concat(['settings-integration', 'settings-security'])
const readHash = (): Screen => {
  const raw = window.location.hash.replace(/^#\/?/, '').split('?')[0] as Screen
  return allScreens.includes(raw) ? raw : 'login'
}
const readQuery = () => new URLSearchParams(window.location.hash.split('?')[1] || '')
/** 실제 AI 분석 대상 (로그인 상태). 주소에 없으면 null */
type AnalysisTarget = { projectId: string; requestId: string; impact: boolean }
const readTarget = (): AnalysisTarget | null => {
  const current = readHash()
  if (current !== 'ai-analysis' && current !== 'impact-estimate' && current !== 'ai-task-judgment') return null
  const params = readQuery()
  const projectId = params.get('project'), requestId = params.get('request')
  return projectId && requestId ? { projectId, requestId, impact: params.get('view') === 'impact' } : null
}
const readAiSubview = (): AiTaskSubview => {
  const raw = readQuery().get('subview')
  return raw === 'orchestration' || raw === 'runs' || raw === 'logs' || raw === 'chat' ? raw : 'workspace'
}
const readStep = (): AiStep => {
  const step = readQuery().get('step')
  return (step === 'impact' || step === 'result' || step === 'analyzing') ? step : 'ready'
}
/** 비밀번호 재설정 메일의 링크(#/password-new?token=...)에서 토큰을 읽는다 */
const readResetToken = () => new URLSearchParams(window.location.hash.split('?')[1] || '').get('token') || ''
type Provider = 'google' | 'email'
type User = { name: string; email: string; provider: Provider }
/** 로그인 방법은 서버 응답에 없어서 화면 표시용으로만 브라우저에 기억한다 (비밀값 아님) */
const providerStore = {
  get: (): Provider => { try { return localStorage.getItem('wv-login-provider') === 'email' ? 'email' : 'google' } catch { return 'google' } },
  set: (value: Provider) => { try { localStorage.setItem('wv-login-provider', value) } catch { /* 저장 불가 시 기본값 사용 */ } },
}
/** 백엔드 프로젝트 목록 항목 → 화면 모델. 기준 문서·변경 요청은 상세 화면에서 불러온다 */
const toProject = (item: ProjectListItem): Project => {
  const impact = item.cumulativeImpact
  return {
    id: item.projectId, name: item.projectName, client: item.customerName, role: item.companyRoleName || '', manager: item.pmName || '',
    start: item.startDate || '', end: item.endDate || '', amount: Number(item.contractAmount || 0),
    delay: item.expectedDelayDays ? `+${item.expectedDelayDays}일` : undefined,
    impactMd: `+${Number(impact?.additionalMd || 0)}MD`, impactAmount: Number(impact?.additionalAmount || 0).toLocaleString('ko-KR'),
    status: item.projectStatus === 'COMPLETED' ? '완료' : item.projectStatus === 'CANCELLED' ? '취소' : item.projectStatus === 'PREPARING' ? '준비 중' : '진행 중', mine: item.myProjectRole !== null,
    baselineNo: item.currentBaseline?.baselineVersionNo ?? 0, docs: [], requests: [],
    stats: { requestCount: item.changeRequestCount, openRequestCount: item.openChangeRequestCount, currentBaselineVersionNo: item.currentBaseline?.baselineVersionNo ?? (item.currentBaseline === null ? null : undefined), needsReview: item.needsReviewCount, additionalMd: impact?.additionalMd ?? null,
      additionalAmount: impact?.additionalAmount ?? null, scheduleDays: impact?.scheduleImpactDays ?? null },
  }
}
/** 로그인 없이 볼 수 있는 화면. 나머지는 새로고침 시 로그인 상태를 확인한다 */
const publicScreens: Screen[] = ['login', 'signup-profile', 'signup-verify', 'signup-password', 'password-reset', 'password-reset-sent', 'password-new']
const redirectsWithoutSession = (screen: Screen) => !publicScreens.includes(screen) && screen !== 'impact-estimate' && screen !== 'ai-task-judgment' && screen !== 'baseline-docs'

export default function DesignApp() {
  const [screen, setScreen] = useState<Screen>(readHash)
  const [projects, setProjects] = useState<Project[]>(initialProjects)
  const [projectId, setProjectId] = useState('p1')
  // 서버 프로젝트 목록을 받은 회사 ID. 받기 전에는 데모 목록(p1…)이 남아 있어 실제 API에 쓰면 안 된다
  const [projectsFor, setProjectsFor] = useState<string | null>(null)
  // 같은 화면 안에서 주소의 project 등 쿼리만 바뀌어도 다시 그리게 한다
  const [, setHashTick] = useState(0)
  const [request, setRequest] = useState<ChangeRequest | null>(null)
  // 통합 수신함에서 고른 요청 → 프로젝트 상세에서 원문 검토로 바로 연다
  const [openRequestId, setOpenRequestId] = useState<string | undefined>()
  /** 원문 검토를 통합 수신함에서 열었는지 (목록으로·뒤로가 통합 수신함으로 돌아간다) */
  const [openFromInbox, setOpenFromInbox] = useState(false)
  /** 프로젝트 상세로 새로 들어올 때마다 올린다: 같은 프로젝트여도 화면을 새로 열어 원문 검토·Drawer 상태를 비운다 */
  const [projectVisit, setProjectVisit] = useState(0)
  const [aiStep, setAiStep] = useState<AiStep>(readStep)
  const [aiSubview, setAiSubview] = useState<AiTaskSubview>(readAiSubview)
  const [target, setTarget] = useState<AnalysisTarget | null>(readTarget)
  const impactSelection = useRef<{ companyId: string; target: AnalysisTarget } | null>(null)
  const [drawer, setDrawer] = useState<DrawerMode | null>(null)
  // 로그인 사용자: access token은 api/auth 모듈 메모리에, refresh token은 HttpOnly 쿠키에. 여기에는 화면에 쓸 정보만 둔다
  const [user, setUser] = useState<User | null>(null)
  const [restoring, setRestoring] = useState(true)
  // 서버에 닿지 못해 로그인 상태를 확인하지 못함 — 이때 예시(데모) 화면을 보여 주면 실제 데이터가 사라진 것처럼 보인다 (QA G-1)
  const [serverDown, setServerDown] = useState(false)
  // 이메일 가입 진행 중 정보. 인증 토큰은 화면에 그릴 필요가 없어 ref로 둔다
  const [pending, setPending] = useState<{ name: string; email: string } | null>(null)
  const verificationToken = useRef('')
  const [resetEmail, setResetEmail] = useState('')
  // 소속 회사(워크스페이스). 로그인 응답·워크스페이스 생성·초대 수락으로 채운다
  const [companies, setCompanies] = useState<CompanyMembership[]>([])
  const company = activeCompanyOf(companies)
  const [indexOpen, setIndexOpen] = useState(false)
  const indexRef = useRef<HTMLDivElement>(null)
  // 화면 목록 밖을 누르면 접는다
  useEffect(() => {
    if (!indexOpen) return
    const close = (event: PointerEvent) => { if (!indexRef.current?.contains(event.target as Node)) setIndexOpen(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [indexOpen])
  const [pickingError, setPickingError] = useState('')
  // 로그인 전 '화면 목록'으로 설계 화면을 볼 때는 데모 이름을 보여 준다
  const workspace = company?.companyName || (user ? '' : '픽셀웍스')
  const userName = company?.memberName || user?.name || '김민준'

  const go = useCallback((next: Screen) => { setScreen(next); setDrawer(null); if (window.location.hash !== `#/${next}`) window.location.hash = `/${next}`; window.scrollTo(0, 0) }, [])
  useEffect(() => {
    const onHash = () => {
      setScreen(readHash())
      setAiStep(readStep())
      setAiSubview(readAiSubview())
      setTarget(readTarget())
      setHashTick((n) => n + 1)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  useEffect(() => { document.title = `${screens.flatMap((group) => group.items).find(([id]) => id === screen)?.[1] || '설정'} | Weave` }, [screen])

  /** 로그인 완료: 소속 회사가 없으면 온보딩, 있으면 프로젝트 홈 */
  const enter = useCallback((profile: MyProfile | LoginResponse, provider: Provider, target?: Screen) => {
    providerStore.set(provider)
    setUser({ name: profile.user.name, email: profile.user.email, provider })
    setCompanies(profile.companies)
    const next = target || (activeCompanyOf(profile.companies) ? 'home' : 'onboarding')
    // 이미 그 화면이면 주소를 다시 쓰지 않는다 (#/ai-analysis?step=…, #/password-new?token=… 의 값 유지)
    if (next !== readHash()) go(next)
  }, [go])

  // 새로고침: refresh 쿠키로 로그인 상태를 복구한다. 로그인 전 화면은 그대로 두고, 그 밖의 화면은 로그인이 없으면 로그인 화면으로
  useEffect(() => {
    let alive = true
    restoreSession().then((me) => {
      if (!alive) return
      const current = readHash()
      // 로그인 상태로 로그인·가입 화면을 열면 홈으로. 단, 재설정 메일 링크로 연 새 비밀번호 화면은 그대로 둔다
      if (me) enter(me, providerStore.get(), publicScreens.includes(current) && current !== 'password-new' ? undefined : current)
      else if (redirectsWithoutSession(current)) go('login')
    }).catch(() => { if (alive) setServerDown(true) })
      .finally(() => { if (alive) setRestoring(false) })
    return () => { alive = false }
  }, [enter, go])

  /** 서버가 거절한 요청(4xx)은 서버 문구를 그대로 보여 주고, 연결 오류 등은 화면 공통 처리로 넘긴다 */
  const attempt = async (action: () => Promise<unknown>) => {
    try { await action(); return null }
    catch (error) { if (error instanceof ApiError && error.status >= 400 && error.status < 500) return error.message; throw error }
  }
  // Google 로그인·가입은 같은 API: 처음 보는 계정이면 서버가 가입까지 처리한다
  const googleAuth = (idToken: string) => attempt(async () => enter(await loginWithGoogle(idToken), 'google'))
  const login = (email: string, password: string) => attempt(async () => enter(await loginWithPassword(email, password), 'email'))
  // 이메일 가입: ① 인증번호 발송 → ② 인증번호 확인(가입용 토큰 발급) → ③ 비밀번호와 함께 가입
  const startSignup = (name: string, email: string) => attempt(async () => { await requestEmailVerification(name, email); setPending({ name, email }); verificationToken.current = '' })
  // 새로고침 등으로 가입 정보가 없으면 처음 단계부터 다시
  const restartSignup = Promise.resolve('가입 정보가 없어요. 회원가입 첫 화면에서 이름과 이메일부터 다시 입력해 주세요.')
  const resendCode = () => pending ? attempt(() => requestEmailVerification(pending.name, pending.email)) : restartSignup
  const verifyCode = (code: string) => pending ? attempt(async () => { verificationToken.current = (await confirmEmailVerification(pending.email, code)).verificationToken }) : restartSignup
  const register = (password: string) => {
    if (!pending || !verificationToken.current) { go('signup-profile'); return Promise.resolve('이메일 인증부터 다시 진행해 주세요.') }
    return attempt(async () => { enter(await registerWithPassword({ ...pending, password, verificationToken: verificationToken.current }), 'email'); setPending(null); verificationToken.current = '' })
  }
  // 비밀번호 재설정: 메일의 링크로 들어오면 주소의 token으로 새 비밀번호를 저장한다
  const sendReset = (email: string) => attempt(async () => { await requestPasswordReset(email); setResetEmail(email) })
  const resendReset = () => resetEmail ? attempt(() => requestPasswordReset(resetEmail)) : Promise.resolve('이메일을 다시 입력해 주세요.')
  const resetPassword = (password: string) => {
    const token = readResetToken()
    return token ? attempt(() => confirmPasswordReset(token, password)) : Promise.resolve('재설정 링크가 올바르지 않아요. 메일의 링크로 다시 들어오거나 재설정 메일을 다시 받아 주세요.')
  }
  const logout = async () => {
    try { await apiLogout() } catch { /* 서버 세션이 이미 없어도 화면은 로그아웃 */ }
    disableGoogleAutoSelect()
    impactSelection.current = null
    setUser(null); setCompanies([]); go('login')
  }
  // 온보딩: 워크스페이스를 만들거나 초대를 수락하면 서버에 소속이 생겨, 다음 로그인부터 바로 프로젝트 홈으로 간다
  const joinCompany = (membership: CompanyMembership) =>
    setCompanies((current) => [membership, ...current.filter((item) => item.companyId !== membership.companyId)])
  const createWorkspaceStep = (name: string, purpose: string) => attempt(async () => joinCompany(await createWorkspace(name, purpose)))
  const inviteStep = async (rows: { email: string; role: string }[]) => {
    if (!company) return '먼저 워크스페이스를 만들어야 팀원을 초대할 수 있어요. 건너뛰고 나중에 초대해도 돼요.'
    const results = await Promise.allSettled(rows.map((row) => inviteMember(company.companyId, row.email.trim().toLowerCase(), row.role === '관리자' ? 'ADMIN' : 'MEMBER')))
    const failed = results.flatMap((result, index) => result.status === 'rejected' ? [`${rows[index].email}: ${result.reason instanceof ApiError ? result.reason.message : '초대하지 못했어요.'}`] : [])
    return failed.length ? `초대하지 못한 팀원이 있어요. ${failed.join(' / ')}` : null
  }
  const loadInvitations = useCallback(() => listInvitations(), [])

  // 프로젝트: 회사가 정해지면 서버 목록을 불러온다. 로그인 전(화면 목록으로 설계 확인)에는 데모 데이터
  const companyId = company?.companyId
  useEffect(() => {
    if (companyId && target && (screen === 'ai-analysis' || screen === 'impact-estimate' || screen === 'ai-task-judgment')) {
      impactSelection.current = { companyId, target }
    }
  }, [companyId, screen, target])
  const reloadProjects = useCallback(async () => {
    if (!companyId) return
    setProjects((await listProjects()).map(toProject))
    setProjectsFor(companyId)
  }, [companyId])
  /* 목록 CSV 내보내기 — 화면 조건 그대로 받아 브라우저 다운로드로 저장한다 */
  const downloadProjects = useCallback(async (query: Omit<ProjectListQuery, 'page' | 'size'>) => {
    const { blob, filename } = await exportProjects(query)
    saveFile(blob, filename || `프로젝트목록_${new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }).replace(/-/g, '')}.csv`)
  }, [])
  useEffect(() => {
    setProjectsFor(null)
    if (companyId) void reloadProjects().catch(() => { setProjects([]); setProjectsFor(companyId) })
    else setProjects(user ? [] : initialProjects())
  }, [companyId, reloadProjects, user])
  // 새 프로젝트의 담당 PM 후보: 회사의 활성 구성원 (목록 권한이 없으면 나만)
  const [managers, setManagers] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    if (!company) { setManagers([]); return }
    const me = { id: company.companyMemberId, name: company.memberName }
    listMembers(company.companyId)
      .then((members) => setManagers([me, ...members.filter((member) => member.memberStatus.toUpperCase() === 'ACTIVE' && member.companyMemberId !== me.id).map((member) => ({ id: member.companyMemberId, name: member.memberName }))]))
      .catch(() => setManagers([me]))
  }, [company])
  const createProjectForFlow = async (values: { name: string; client: string; role?: string; start?: string; end?: string; amount?: number; contractType?: 'FIXED_PRICE' | 'TIME_AND_MATERIAL'; projectDescription?: string }, pmCompanyMemberId?: string) => {
    if (!companyId) return '먼저 워크스페이스를 만들어 주세요.'
    try {
      const created = await createProject({ projectName: values.name, customerName: values.client, companyRoleName: values.role, startDate: values.start, endDate: values.end, contractAmount: values.amount, pmCompanyMemberId, contractType: values.contractType, projectDescription: values.projectDescription })
      // POST succeeded: a failed list refresh must never offer a second creation as a retry.
      let listRefreshFailed = false
      try { await reloadProjects() } catch { listRefreshFailed = true }
      return { projectId: created.projectId, listRefreshFailed }
    } catch (error) { return errorMessage(error) }
  }
  const addProject = async (...args: Parameters<typeof createProjectForFlow>) => { const result = await createProjectForFlow(...args); return typeof result === 'string' ? result : null }
  const joinInvitation = (invitation: Invitation) => attempt(async () => { joinCompany(await acceptInvitation(invitation.companyMemberId)); go('home') })
  const finishOnboarding = () => go('home')
  // 프로젝트가 0개일 수 있다 (워크스페이스가 없거나 막 만든 경우). 상세·AI 화면이 비어 있는 값을 읽지 않도록 데모 프로젝트로 대신한다
  const project = projects.find((item) => item.id === projectId) || projects[0] || initialProjects()[0]
  const activeRequest = request || project.requests[0] || initialProjects()[0].requests[0]
  /** 실제 AI 분석 화면: 프로젝트·요청 ID를 주소에 넣어 새로고침해도 같은 요청을 연다 */
  const goAnalysis = (next: AnalysisTarget) => {
    if (companyId) impactSelection.current = { companyId, target: next }
    setDrawer(null); setTarget(next); setScreen('ai-analysis')
    window.location.hash = `/ai-analysis?project=${encodeURIComponent(next.projectId)}&request=${encodeURIComponent(next.requestId)}${next.impact ? '&view=impact' : ''}`
    window.scrollTo(0, 0)
  }
  const openFinalImpact = () => {
    const saved = impactSelection.current
    const selected = user && companyId
      ? readTarget() || (saved?.companyId === companyId && saved.target.projectId === projectId ? saved.target : null)
      : null
    if (!selected) { go('impact-estimate'); return }
    setDrawer(null); setTarget(selected); setScreen('impact-estimate')
    window.location.hash = `/impact-estimate?project=${encodeURIComponent(selected.projectId)}&request=${encodeURIComponent(selected.requestId)}`
    window.scrollTo(0, 0)
  }
  const goAiTaskJudgment = (nextProjectId: string, nextRequestId: string, subview: AiTaskSubview = 'workspace') => {
    const next: AnalysisTarget = { projectId: nextProjectId, requestId: nextRequestId, impact: false }
    if (companyId) impactSelection.current = { companyId, target: next }
    setPickingError('')
    setDrawer(null); setTarget(next); setAiSubview(subview); setScreen('ai-task-judgment')
    window.location.hash = `/ai-task-judgment?project=${encodeURIComponent(nextProjectId)}&request=${encodeURIComponent(nextRequestId)}${subview !== 'workspace' ? `&subview=${encodeURIComponent(subview)}` : ''}`
    window.scrollTo(0, 0)
  }
  const openAiTaskJudgment = () => {
    setPickingError('')
    const saved = impactSelection.current
    const selected = user && companyId
      ? readTarget() || (saved?.companyId === companyId ? saved.target : null)
      : null
    if (!selected) { go('ai-task-judgment'); return }
    goAiTaskJudgment(selected.projectId, selected.requestId, 'workspace')
  }
  const pickProjectForAiTask = async (chosenProjectId: string) => {
    setPickingError('')
    try {
      const crs = await listChangeRequests(chosenProjectId)
      if (!crs.length) {
        setPickingError('선택한 프로젝트에 등록된 변경 요청이 없습니다. 프로젝트 상세에서 먼저 변경 요청을 등록해 주세요.')
        return
      }
      setProjectId(chosenProjectId)
      goAiTaskJudgment(chosenProjectId, crs[0].changeRequestId, 'workspace')
    } catch {
      setPickingError('변경 요청 목록을 불러오지 못했습니다. 프로젝트 상세에서 다시 확인해 주세요.')
    }
  }
  const openAnalysis = (target: ChangeRequest, step: AiStep = 'ready') => {
    setRequest(target)
    // 실제 연동: [AI 상세 검토]는 AI 작업 및 판단(최종 디자인)으로. 로그인 전 데모는 예전 AI 분석 화면
    if (companyId && target.id && projects.some((item) => item.id === project.id)) { goAiTaskJudgment(project.id, target.id); return }
    setAiStep(step); go('ai-analysis')
  }
  const backToProject = (id: string) => { setProjectId(id); go('project') }
  const nav = useMemo(() => ({ screen, go }), [screen, go])
  const appScreen = ['home', 'project', 'ai-analysis'].includes(screen)
  // 공통 사이드바: 작업 공간·역할과 화면 간 이동 (모든 화면이 같은 값을 쓴다)
  const sidebar = useMemo(() => ({
    workspace: workspace || `${company?.memberName || userName}님의 작업 공간`,
    role: company && ['OWNER', 'ADMIN'].includes(company.memberRole) ? '관리자' : '멤버',
    onProjects: () => go('home'), onRequests: () => go('requests'), onSettings: () => go('settings-profile'),
  }), [workspace, company, userName, go])

  // GNB [AI 작업]: 실제 연동 프로젝트의 실행 현황 → 고른 요청의 AI 작업 및 판단으로
  const liveProjects = companyId ? projects : []
  /** GNB [빠른 생성] 팝업: projectId 없으면 팝업에서 프로젝트를 고른다 */
  const [quickCreate, setQuickCreate] = useState<{ projectId?: string } | null>(null)
  const aiActivity = useMemo(() => ({
    projects: liveProjects.map((item) => ({ id: item.id, name: item.name })),
    open: (nextProjectId: string, nextRequestId: string, subview: AiTaskSubview) => { setProjectId(nextProjectId); goAiTaskJudgment(nextProjectId, nextRequestId, subview) },
    // GNB [AI]·[검색]: 보고 있는 요청 → 마지막으로 연 요청(같은 프로젝트) → 프로젝트의 첫 요청 → AI 작업 선택 화면
    openAi: (subview: 'chat' | 'runs', at?: { projectId?: string; requestId?: string }) => {
      if (!companyId) { go('ai-task-judgment'); return }
      if (at?.projectId && at.requestId) { setProjectId(at.projectId); goAiTaskJudgment(at.projectId, at.requestId, subview); return }
      const saved = readTarget() || (impactSelection.current?.companyId === companyId ? impactSelection.current.target : null)
      if (saved && (!at?.projectId || saved.projectId === at.projectId)) { setProjectId(saved.projectId); goAiTaskJudgment(saved.projectId, saved.requestId, subview); return }
      if (!at?.projectId) { go('ai-task-judgment'); return }
      const pid = at.projectId
      listChangeRequests(pid)
        .then((crs) => { if (crs.length) { setProjectId(pid); goAiTaskJudgment(pid, crs[0].changeRequestId, subview) } else go('ai-task-judgment') })
        .catch(() => go('ai-task-judgment'))
    },
    quickCreate: (nextProjectId?: string) => setQuickCreate({ projectId: nextProjectId }),
  }), [liveProjects, companyId])

  return <NavContext.Provider value={nav}><SidebarContext.Provider value={sidebar}><AiActivityContext.Provider value={aiActivity}><div className="wv-app">
    <CompanyEmailVerification companyId={!restoring && user ? (companyId ?? null) : null} userName={userName} workspace={workspace} onLogout={logout}>
    <ProjectAccessNotice inline={screen === 'project'} projectId={!restoring && user && company && ['project','baseline-docs','ai-analysis','ai-task-judgment','impact-estimate'].includes(screen) ? (screen === 'project' ? project.id : readQuery().get('project') || target?.projectId || null) : null}>
    {serverDown && !user && !publicScreens.includes(screen) ? <main className="wv-auth-page"><h1>서버에 연결하지 못했어요</h1>
      <p className="wv-notice" role="alert">지금 서버에 닿지 않아 로그인 상태와 데이터를 불러오지 못했어요. 데이터는 그대로 있어요. 잠시 뒤 다시 시도해 주세요.</p>
      <button type="button" className="wv-primary" onClick={() => window.location.reload()}>다시 시도</button></main>
    : restoring && !publicScreens.includes(screen) ? <main className="wv-auth-page"><p className="wv-notice" role="status">로그인 상태를 확인하고 있어요…</p></main> : <>
    {screen === 'login' && <LoginScreen onLogin={login} onGoogle={googleAuth} /* 소속 회사 없음 → 온보딩, 있음 → 프로젝트 홈 */ />}
    {screen === 'signup-profile' && <SignupProfileScreen onGoogle={googleAuth} onEmail={startSignup} />}
    {screen === 'signup-verify' && <SignupVerifyScreen email={pending?.email || ''} onVerify={verifyCode} onResend={resendCode} />}
    {screen === 'signup-password' && <SignupPasswordScreen onCreated={register} />}
    {screen === 'password-reset' && <PasswordResetScreen onRequest={sendReset} />}
    {screen === 'password-reset-sent' && <PasswordResetSentScreen onResend={resendReset} />}
    {screen === 'password-new' && <PasswordNewScreen onReset={resetPassword} />}
    {screen === 'onboarding' && <OnboardingScreen />}
    {screen === 'onboarding-workspace' && <OnboardingWorkspaceScreen onWorkspace={createWorkspaceStep} />}
    {screen === 'onboarding-profile' && <OnboardingProfileScreen />}
    {screen === 'onboarding-invite' && <OnboardingInviteScreen onInvite={inviteStep} />}
    {screen === 'onboarding-projects' && <OnboardingProjectsScreen onCreate={async (values) => { const message = await addProject(values); if (!message) finishOnboarding(); return message }} />}
    {screen === 'onboarding-invitation' && <OnboardingInvitationScreen load={loadInvitations} onJoin={joinInvitation} />}
    {screen === 'home' && (user
      /* 로그인: Figma "프로젝트" 목록 — 요약 4개·조건 패널·6열 표. 모든 값은 서버 결과를 쓴다 */
      ? <ProjectListScreen onRequests={() => go('requests')} managers={managers}
          onOpen={(id) => { setProjectId(id); setOpenRequestId(undefined); setOpenFromInbox(false); setProjectVisit((value) => value + 1); go('project') }}
          onCreate={(values, pm) => user ? createProjectForFlow(values, pm) : Promise.resolve(null)}
          onOpenRequest={(id, requestId) => { setProjectId(id); setOpenRequestId(requestId); setOpenFromInbox(true); setProjectVisit(value => value + 1); go('project') }}
          onOpenWorkspace={(id, requestId) => { setProjectId(id); goAiTaskJudgment(id, requestId, 'workspace') }} />
      /* 로그인 전(화면 목록 미리보기)은 예시 데이터로 그린 기존 화면 */
      : <ProjectHome user={user} onProfile={() => go('settings-profile')} onLogout={() => void logout()} projects={projects} onOpen={(id) => { setProjectId(id); setOpenRequestId(undefined); setOpenFromInbox(false); setProjectVisit((value) => value + 1); go('project') }} managers={managers} onCreate={(created) => setProjects((current) => [created, ...current])} onDownload={downloadProjects} />)}
    {screen === 'project' && <ProjectDetail key={`${project.id}:${projectVisit}`} project={project}
      // 요청 완전 삭제는 프로젝트 PM 또는 회사 관리자 (BE UPDATE 권한). 로그인 전 미리보기는 모두 허용
      canManage={!companyId || !!company && (['OWNER', 'ADMIN'].includes(company.memberRole)
        || company.projects?.find((item) => item.projectId === project.id)?.projectRole === 'PM')} live={!!companyId && projects.some((item) => item.id === project.id)} initialTab={parsePrimaryTab(readQuery().get('tab'))} onChange={(next) => setProjects((current) => current.map((item) => item.id === next.id ? next : item))} onAnalyze={(target) => openAnalysis(target)} onAssistant={(target) => { setRequest(target); setDrawer('items') }} onHome={() => go('home')}
      onInbox={() => go('requests')} openRequestId={openRequestId} openFromInbox={openFromInbox} onRequestOpened={() => setOpenRequestId(undefined)}
      onDocs={() => { window.location.hash = `/baseline-docs?project=${encodeURIComponent(project.id)}` }} />}
    {screen === 'requests' && <WorkspaceRequests projects={projects} live={!!companyId} onHome={() => go('home')}
      onOpen={(id, requestId) => { setProjectId(id); setOpenRequestId(requestId); setOpenFromInbox(true); setProjectVisit((value) => value + 1); go('project') }}
      onProject={(id) => { setProjectId(id); setOpenRequestId(undefined); setOpenFromInbox(false); setProjectVisit((value) => value + 1); setScreen('project'); window.location.hash = '/project?tab=requests'; window.scrollTo(0, 0) }} />}
    {screen === 'ai-analysis' && (!user ? <AiAnalysis key={`${activeRequest.id}-${aiStep}`} project={project} request={activeRequest} userName={userName.slice(1)} initialStep={aiStep} onChangeBaseline={() => go('project')} />
      : !target ? <main className="wv-page"><p className="wv-empty">분석할 변경 요청을 고르지 않았어요. 프로젝트 상세의 요청 목록에서 'AI 분석 화면에서 보기'를 눌러 주세요.</p><button type="button" className="wv-text" onClick={() => go('home')}>프로젝트 홈으로 →</button></main>
      : target.impact ? <LiveImpactProposalScreen key={`${target.requestId}-impact`} projectId={target.projectId} requestId={target.requestId}
          requestTitle={(request?.id === target.requestId && request.title) || projects.find((item) => item.id === target.projectId)?.name || ''} onBack={() => goAnalysis({ ...target, impact: false })} />
      : <LiveRequestDetail key={target.requestId} projectId={target.projectId} requestId={target.requestId} projectName={projects.find((item) => item.id === target.projectId)?.name || ''}
          onBack={() => backToProject(target.projectId)} onOpenImpact={() => goAnalysis({ ...target, impact: true })} />)}
    {screen === 'impact-estimate' && (user && company && target ? <FinalImpactEstimateScreen
      key={`${company.companyId}:${target.projectId}:${target.requestId}`} projectId={target.projectId} requestId={target.requestId}
      memberName={company.memberName} companyRole={company.memberRole}
      projectRole={company.projects?.find((item) => item.projectId === target.projectId)?.projectRole ?? null}
      canApprove={company.canApprove === true}
      onHome={() => go('home')} onSettings={() => go('settings-profile')} onBack={() => backToProject(target.projectId)}
      onRequestInbox={() => { setOpenRequestId(undefined); backToProject(target.projectId) }}
      onRequestWorkspace={() => goAiTaskJudgment(target.projectId, target.requestId)}
      onRequestReview={() => { setOpenRequestId(target.requestId); setOpenFromInbox(false); backToProject(target.projectId) }}
      onDocuments={() => {
        setProjectId(target.projectId); setDrawer(null); setScreen('baseline-docs')
        window.location.hash = `/baseline-docs?project=${encodeURIComponent(target.projectId)}`
        window.scrollTo(0, 0)
      }}
      onRequestAnalysis={() => goAnalysis({ ...target, impact: false })} />
      : <main className="wv-page"><h1>영향·견적</h1><p className="wv-empty">{user
        ? "프로젝트와 변경 요청을 먼저 선택해 주세요. 프로젝트 상세의 요청 목록에서 'AI 분석 화면에서 보기'를 누른 뒤 화면 목록에서 다시 들어오세요."
        : '영향·견적을 보려면 로그인한 후 프로젝트와 변경 요청을 선택해 주세요.'}</p>
        <button type="button" className="wv-text" onClick={() => go(user ? 'home' : 'login')}>{user ? '프로젝트 홈으로' : '로그인하기'} →</button></main>)}
    {screen === 'ai-task-judgment' && (user && company && target ? <AiTaskJudgmentScreen
      key={`${company.companyId}:${target.projectId}:${target.requestId}`}
      projectId={target.projectId}
      requestId={target.requestId}
      initialSubview={aiSubview}
      memberName={company.memberName}
      companyName={company.companyName}
      companyRole={company.memberRole}
      projectRole={company.projects?.find((item) => item.projectId === target.projectId)?.projectRole ?? null}
      canApprove={company.canApprove === true}
      onHome={() => go('home')}
      onSettings={() => go('settings-profile')}
      onBack={() => backToProject(target.projectId)}
      onSelectRequest={(nextPid, nextRid, nextSub) => goAiTaskJudgment(nextPid, nextRid, nextSub)}
      onOpenImpactEstimate={(nextPid, nextRid) => {
        const next: AnalysisTarget = { projectId: nextPid, requestId: nextRid, impact: false }
        impactSelection.current = { companyId: company.companyId, target: next }
        setDrawer(null); setTarget(next); setScreen('impact-estimate')
        window.location.hash = `/impact-estimate?project=${encodeURIComponent(nextPid)}&request=${encodeURIComponent(nextRid)}`
        window.scrollTo(0, 0)
      }} />
      : <main className="wv-page"><h1>AI 작업 및 판단</h1><p className="wv-empty">{user
        ? "프로젝트와 변경 요청을 먼저 선택해 주세요. 아래 프로젝트 목록에서 바로 열거나 프로젝트 상세의 요청 목록에서 선택한 뒤 진입할 수 있습니다."
        : 'AI 작업 및 판단을 보려면 로그인한 후 프로젝트와 변경 요청을 선택해 주세요.'}</p>
        {pickingError && <p className="wv-notice" role="alert">{pickingError}</p>}
        {user && company && projects.length > 0 && <div className="wv-head-actions" style={{ flexWrap: 'wrap', marginBottom: 16 }}>
          {projects.map((item) => <button type="button" key={item.id} className="wv-chip-button" onClick={() => void pickProjectForAiTask(item.id)}>{item.name} ({item.client}) 열기</button>)}
        </div>}
        <button type="button" className="wv-text" onClick={() => go(user ? 'home' : 'login')}>{user ? '프로젝트 홈으로' : '로그인하기'} →</button></main>)}
    {screen === 'baseline-docs' && (() => {
      // 문서·기준선 최종 디자인: #/baseline-docs?project=<ID>. 주소에 없으면 마지막으로 연 프로젝트
      const wanted = readQuery().get('project')
      // 로그인했으면 서버 목록을 받은 뒤에만 그린다 (데모 ID로 API를 부르지 않게)
      if (companyId && projectsFor !== companyId) return <main className="wv-page"><p className="wv-empty">프로젝트를 불러오는 중…</p></main>
      // 주소의 프로젝트에 접근할 수 없으면 다른 프로젝트로 바꾸지 않고 알린다
      if (companyId && wanted && !projects.some((item) => item.id === wanted)) return <main className="wv-page"><h1>문서·기준선</h1>
        <p className="wv-empty">이 프로젝트를 열 수 없어요. 프로젝트가 없거나 참여 권한이 없어요.</p>
        {projects.length > 0 && <div className="wv-head-actions" style={{ flexWrap: 'wrap', marginBottom: 16 }}>{projects.map((item) => <button type="button" key={item.id} className="wv-chip-button"
          onClick={() => { setProjectId(item.id); window.location.hash = `/baseline-docs?project=${encodeURIComponent(item.id)}` }}>{item.name} 열기</button>)}</div>}
        <button type="button" className="wv-text" onClick={() => go('home')}>프로젝트 홈으로 →</button></main>
      const selected = projects.find((item) => item.id === wanted) || project
      const live = !!companyId && projects.some((item) => item.id === selected.id)
      return <BaselineDocsScreen key={`${companyId || 'demo'}:${selected.id}`} live={live}
        project={{ id: selected.id, name: selected.name, client: selected.client, start: selected.start, end: selected.end, status: selected.status }}
        projectOptions={live ? projects.map((item) => ({ id: item.id, name: item.name })) : []}
        onSwitch={(id) => { setProjectId(id); window.location.hash = `/baseline-docs?project=${encodeURIComponent(id)}` }}
        memberName={company?.memberName || userName} roleLabel={company && ['OWNER', 'ADMIN'].includes(company.memberRole) ? '관리자' : '멤버'}
        // 판단 근거 지정은 프로젝트 PM 또는 회사 관리자 (BE #125). 로그인 전 미리보기는 모두 허용
        // 읽기 전용(VIEWER)이면 회사 관리자여도 판단·변경하지 않는다 (#49)
        canJudge={!live || !!company && company.projects?.find((item) => item.projectId === selected.id)?.projectRole !== 'VIEWER'
          && (['OWNER', 'ADMIN', 'COMPANY_ADMIN'].includes(company.memberRole)
          || company.projects?.find((item) => item.projectId === selected.id)?.projectRole === 'PM')}
        // 문서 등록·새 버전·삭제·복원은 서버가 프로젝트 PM에게만 허용한다 (관리자 예외 없음)
        canManageDocs={!live || company?.projects?.find((item) => item.projectId === selected.id)?.projectRole === 'PM'}
        onHome={() => go('home')} onSettings={() => go('settings-profile')} onProject={() => backToProject(selected.id)} onRequests={() => backToProject(selected.id)}
        /* #42: 「개요」 탭 — 프로젝트 상세를 개요로 열고 주소에 탭을 남긴다 */
        onOverview={() => { setProjectId(selected.id); setScreen('project'); window.location.hash = `/project?tab=overview`; window.scrollTo(0, 0) }} />
    })()}
    {screen.startsWith('settings-') && <Settings workspace={workspace} userName={userName} email={user?.email} provider={user?.provider} company={company} project={user && company ? projects.find(item => item.id === projectId) : undefined} onHome={() => go('home')} onLogout={logout} onPasswordChanged={() => { disableGoogleAutoSelect(); impactSelection.current = null; setUser(null); setCompanies([]); go('login') }} />}
    </>}

    </ProjectAccessNotice>
    </CompanyEmailVerification>

    {/* 오른쪽 아래 AI 도우미는 아직 데모라 로그인 전 화면 목록 미리보기에서만 보여 준다. 실제 분석은 AI 분석 화면에서 한다 */}
    {appScreen && !user && <button type="button" className="wv-ai-fab" onClick={() => setDrawer(screen === 'ai-analysis' ? 'summary' : 'home')}>AI</button>}
    {drawer && <AiDrawer mode={drawer} userName={userName.slice(1)} onClose={() => setDrawer(null)} onAnalyze={(step) => openAnalysis(activeRequest, step)} />}

    {/* GNB [빠른 생성]: 등록 후 AI 분석이면 AI 작업 화면, 아니면 그 프로젝트의 요청 목록으로 */}
    {quickCreate && <RequestCreateModal
      projectId={companyId && quickCreate.projectId && liveProjects.some((item) => item.id === quickCreate.projectId) ? quickCreate.projectId : undefined}
      projectOptions={companyId ? liveProjects.map((item) => ({ id: item.id, name: item.name })) : undefined}
      onClose={() => setQuickCreate(null)}
      onSave={(created, analyze, savedProjectId) => {
        setQuickCreate(null)
        if (!savedProjectId) return
        setProjectId(savedProjectId)
        if (analyze && created.id) { goAiTaskJudgment(savedProjectId, created.id, 'workspace'); return }
        setOpenRequestId(undefined); setOpenFromInbox(false); setProjectVisit((value) => value + 1); setDrawer(null)
        setScreen('project'); window.location.hash = '/project?tab=requests'; window.scrollTo(0, 0)
      }} />}

    {/* 개발용 화면 목록: Figma 화면을 바로 열어 보기 위한 도구 */}
    <div className="wv-index" ref={indexRef}>
      <button type="button" className="wv-index-toggle" aria-expanded={indexOpen} onClick={() => setIndexOpen((open) => !open)}>화면 목록</button>
      {indexOpen && <nav className="wv-index-panel" aria-label="화면 목록">
        {screens.map((group) => <section key={group.group}><h2>{group.group}</h2>{group.items.map(([id, label, tab]) => {
          const current = screen === id && (!tab || (parsePrimaryTab(readQuery().get('tab')) || 'overview') === tab)
          return <button type="button" key={label} aria-current={current ? 'page' : undefined} className={current ? 'current' : ''} onClick={() => {
            if (id === 'impact-estimate') openFinalImpact()
            else if (id === 'ai-task-judgment') openAiTaskJudgment()
            else if (id === 'project') {
              // 프로젝트 상세는 고른 탭으로 새로 연다 (이전에 연 원문 검토는 비운다)
              setOpenRequestId(undefined); setOpenFromInbox(false); setProjectVisit((value) => value + 1)
              setDrawer(null); setScreen('project'); window.location.hash = `/project?tab=${tab || 'overview'}`; window.scrollTo(0, 0)
            } else go(id)
            setIndexOpen(false)
          }}>{label}</button>
        })}</section>)}
        <section><h2>AI 패널</h2>{([['home', '첫 화면'], ['items', '요청 항목'], ['summary', '요약']] as [DrawerMode, string][]).map(([mode, label]) => <button type="button" key={mode} onClick={() => { if (!appScreen) go('project'); window.setTimeout(() => setDrawer(mode)); setIndexOpen(false) }}>{label}</button>)}</section>
        <section><h2>AI 개발자 화면</h2>{([['신규 요청', '#/analysis'], ['문서 기준', '#/projects'], ['변경 요청', '#/requests']] as const).map(([label, hash]) => <button type="button" key={label} onClick={() => {
          setIndexOpen(false)
          const activeProjectId = companyId && projects.some((item) => item.id === project.id) ? project.id : (companyId && projects[0]?.id ? projects[0].id : '')
          const query = activeProjectId ? `?projectId=${encodeURIComponent(activeProjectId)}` : ''
          window.location.assign(`http://localhost:8000/prototype/${query}${hash}`)
        }}>{label}</button>)}</section>
        <button type="button" className="wv-index-reset" onClick={() => { setIndexOpen(false); setProjects(initialProjects()); void logout() }}>로그아웃하고 처음으로</button>
      </nav>}
    </div>
  </div></AiActivityContext.Provider></SidebarContext.Provider></NavContext.Provider>
}
