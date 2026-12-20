import { selectProject, projectUrl } from '../features/projects/projectSelection'
import { hasInvitationEntry } from '../features/auth/invitationEntry'
/* Weave 웹 앱 — 로그인(JWT) 후 모든 화면이 백엔드와 연동된다. 주소의 #/화면이름 으로 화면을 기억한다.
 * 로그인 전 왼쪽 아래 '화면 목록'으로 여는 화면은 Figma 확인용 데모 데이터를 보여 준다.
 * AI 분석: #/ai-analysis?project=<프로젝트 ID>&request=<변경 요청 ID>[&view=impact] (새로고침해도 같은 요청을 연다) */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ApiError, errorMessage, saveFile, setSessionExpiredHandler } from '../shared/api/client'
import { today } from '../shared/lib/format'
import { type CompanyMembership, type Invitation, type LoginResponse, type MyProfile, acceptInvitation, activeCompaniesOf, getMe, confirmEmailVerification, createWorkspace, getSavedCompanyId, inviteMember, listInvitations, listMembers, confirmPasswordReset, disableGoogleAutoSelect, loginWithGoogle, loginWithPassword, logout as apiLogout, registerWithPassword, requestEmailVerification, requestPasswordReset, resolveActiveCompany, restoreSession, selectCompany } from '../features/auth'
import { createProject, exportProjects, listProjects, type ProjectListItem, type ProjectListQuery } from '../features/projects'
import { type Screen } from '../shared/navigation'
import { initialProjects } from '../demo/demoProjects'
import { type ChangeRequest, type Project } from '../shared/types/domain'
import { LoginScreen, OnboardingInvitationScreen, OnboardingInviteScreen, OnboardingProfileScreen, OnboardingProjectsScreen, OnboardingScreen, OnboardingWorkspaceScreen, PasswordNewScreen, PasswordResetScreen, PasswordResetSentScreen, SignupPasswordScreen, SignupProfileScreen, SignupVerifyScreen } from '../features/auth'
import { ProjectDetail, ProjectHome } from '../features/projects'
import { ProjectListScreen, ProjectTop } from '../features/projects'
import { parsePrimaryTab, type PrimaryTab } from '../layouts/ProjectLayout'
import { AiAnalysis, AiDrawer, type AiStep, type DrawerMode } from '../demo/legacyAi'
import { LiveRequestDetail } from '../features/ai-workspace'
import { LiveImpactProposalScreen } from '../features/ai-workspace'
import { FinalImpactEstimateScreen } from '../features/ai-workspace'
import { AiTaskJudgmentScreen, ReplyMailScreen, type AiTaskSubview } from '../features/ai-workspace'
import { getNewChangeRequestCounts, listChangeRequests, markChangeRequestViewed } from '../features/requests'
import { Settings } from '../features/settings'
import { RequestCreateModal, WorkspaceRequests } from '../features/requests'
import { BaselineDocsScreen } from '../features/documents'
import { Providers } from './providers/Providers'
import { CompanyEmailVerification } from '../features/settings'
import { ProjectAccessNotice } from '../features/projects'
import { readHash, readHashOf, readQuery, readTarget, readAiSubview, readReplyDraftKind, readImpactEstimateTab, readImpactGuide, readStep, readResetToken, type AnalysisTarget } from './routes'
import { ScreenCatalog, screens } from '../demo/ScreenCatalog'
import { UtApp } from '../demo/ut56/UtApp'
import { AppFrame } from '../layouts/AppLayout'
import { NotFound } from './NotFound'
import { ErrorScreen, ScreenBoundary } from './ErrorScreen'
import { SearchResults } from '../features/zr-search/SearchResults'
import { AiRunsPage } from '../features/zr-ai-runs/AiRunsPage'

/** 로그인 만료(E4) 때 보던 화면 주소 (같은 탭 sessionStorage) */
const RETURN_KEY = 'zr.returnHash.v1'
import type { SidebarMenu } from '../components/Sidebar'
import { isUtHash } from '../demo/ut56/route'
import { flagOn, syncFlagsFromHash } from '../shared/lib/featureFlags'
import { refreshAnalytics, track } from '../shared/lib/analytics'
import { ZrRequestDetail, ZrRequestList } from '../features/zr-request-analysis'
import { ZrProjectDetail, ZrProjectList } from '../features/zr-projects'
import { ZrHome } from '../features/zr-home'
import { ZrBilling } from '../features/zr-billing'
import { ZrOpportunities } from '../features/zr-opportunities'
import { ZrAgreements } from '../features/zr-agreements'

type Provider = 'google' | 'email'
type User = { name: string; email: string; provider: Provider }
/** 로그인 방법은 서버 응답에 없어서 화면 표시용으로만 브라우저에 기억한다 (비밀값 아님) */
const providerStore = {
  get: (): Provider => { try { return localStorage.getItem('wv-login-provider') === 'email' ? 'email' : 'google' } catch { return 'google' } },
  set: (value: Provider) => { try { localStorage.setItem('wv-login-provider', value) } catch { /* 저장 불가 시 기본값 사용 */ } },
}
/** 백엔드 프로젝트 목록 항목 → 화면 모델. 기준 문서·변경 요청은 상세 화면에서 불러온다 */
/** 새 디자인 공통 틀: 스위치 shell 을 켠 브라우저에서만 html 에 표시를 붙인다 (shared/styles/zr-shell.css) */
const applyShellClass = () => { document.documentElement.classList.toggle('zr-on', flagOn('shell')); document.documentElement.classList.toggle('zr-auth', flagOn('auth')) }

const toProject = (item: ProjectListItem): Project => {
  const impact = item.cumulativeImpact
  return {
    id: item.projectId, name: item.projectName, client: item.customerName, role: item.companyRoleName || '', manager: item.pmName || '',
    start: item.startDate || '', end: item.endDate || '', amount: Number(item.contractAmount || 0),
    delay: item.expectedDelayDays ? `+${item.expectedDelayDays}일` : undefined,
    impactMd: `+${Number(impact?.additionalMd || 0)}MD`, impactAmount: Number(impact?.additionalAmount || 0).toLocaleString('ko-KR'),
    status: item.projectStatus === 'COMPLETED' ? '완료' : item.projectStatus === 'CANCELLED' ? '취소' : item.projectStatus === 'PREPARING' ? '준비 중' : '진행 중', mine: item.myProjectRole !== null,
    baselineNo: item.currentBaseline?.baselineVersionNo ?? 0, docs: [], requests: [], favorite: item.favorite === true,
    stats: { requestCount: item.changeRequestCount, openRequestCount: item.openChangeRequestCount, currentBaselineVersionNo: item.currentBaseline?.baselineVersionNo ?? (item.currentBaseline === null ? null : undefined), needsReview: item.needsReviewCount, additionalMd: impact?.additionalMd ?? null,
      additionalAmount: impact?.additionalAmount ?? null, scheduleDays: impact?.scheduleImpactDays ?? null },
  }
}
/** 로그인 없이 볼 수 있는 화면. 나머지는 새로고침 시 로그인 상태를 확인한다 */
const publicScreens: Screen[] = ['login', 'signup-profile', 'signup-verify', 'signup-password', 'password-reset', 'password-reset-sent', 'password-new']
const redirectsWithoutSession = (screen: Screen) => !publicScreens.includes(screen) && screen !== 'not-found' && screen !== 'impact-estimate' && screen !== 'ai-task-judgment' && screen !== 'reply-mail' && screen !== 'baseline-docs'

/** #/ut/… 는 로그인·백엔드와 분리된 UT 데모다. 그 밖의 주소는 기존 앱이 그대로 처리한다 */
export default function App() {
  const [ut, setUt] = useState(() => { syncFlagsFromHash(); refreshAnalytics(); applyShellClass(); return isUtHash(window.location.hash) })
  const [, setFlagVersion] = useState(0)
  useEffect(() => {
    const sync = () => { if (syncFlagsFromHash()) { refreshAnalytics(); applyShellClass(); setFlagVersion((value) => value + 1) } setUt(isUtHash(window.location.hash)) }
    window.addEventListener('hashchange', sync)
    window.addEventListener('popstate', sync)
    return () => { window.removeEventListener('hashchange', sync); window.removeEventListener('popstate', sync) }
  }, [])
  return ut ? <UtApp /> : <MainApp />
}

function MainApp() {
  /** 스위치가 켜진 상태에서 기존 요청 상세로 보기로 한 요청 (그 요청에 한해 기존 화면을 그린다) */
  const [legacyRequestId, setLegacyRequestId] = useState<string | null>(null)
  /** 요청 분석 목록: 기존 통합 수신함으로 보기 (유형 필터·여러 건 삭제). 사이드바로 다시 들어오면 새 목록 */
  const [legacyRequestList, setLegacyRequestList] = useState(false)
  const [screen, setScreen] = useState<Screen>(readHash)
  const [projects, setProjects] = useState<Project[]>(initialProjects)
  const [projectId, setProjectId] = useState('p1')
  // 서버 프로젝트 목록을 받은 회사 ID. 받기 전에는 데모 목록(p1…)이 남아 있어 실제 API에 쓰면 안 된다
  const [projectsFor, setProjectsFor] = useState<string | null>(null)
  const [projectsError, setProjectsError] = useState('')
  // 같은 화면 안에서 주소의 project 등 쿼리만 바뀌어도 다시 그리게 한다
  const [hashTick, setHashTick] = useState(0)
  const [request, setRequest] = useState<ChangeRequest | null>(null)
  // 통합 수신함에서 고른 요청 → 프로젝트 상세에서 원문 검토로 바로 연다
  /** 원문 검토를 통합 수신함에서 열었는지 (목록으로·뒤로가 통합 수신함으로 돌아간다) */
  const [openFirstReview, setOpenFirstReview] = useState(false)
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
  /** 로그인 만료 (E4): 로그인 상태에서 토큰 재발급이 거절되면 켠다. 돌아올 화면 주소는 sessionStorage 에 둔다 */
  const [sessionExpired, setSessionExpired] = useState(false)
  // 이메일 가입 진행 중 정보. 인증 토큰은 화면에 그릴 필요가 없어 ref로 둔다
  const [pending, setPending] = useState<{ name: string; email: string } | null>(null)
  const verificationToken = useRef('')
  const [resetEmail, setResetEmail] = useState('')
  // 소속 회사(워크스페이스). 로그인 응답·워크스페이스 생성·초대 수락으로 채운다
  const [companies, setCompanies] = useState<CompanyMembership[]>([])
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null)
  const activeCompanies = useMemo(() => activeCompaniesOf(companies), [companies])
  const company = useMemo(() => resolveActiveCompany(companies, selectedCompanyId), [companies, selectedCompanyId])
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
  // 로그인 없이 주소를 바꾸거나 로그아웃 뒤 뒤로 가기로 로그인 필요한 화면에 오면 로그인 화면으로 (예시 데이터 화면을 띄우지 않는다)
  useEffect(() => { if (!restoring && !user && !serverDown && redirectsWithoutSession(screen)) go('login') }, [restoring, user, serverDown, screen, go])
  // 사용 분석: 화면 이름만 보낸다 (주소의 프로젝트·요청 ID·토큰은 보내지 않는다)
  useEffect(() => { track('screen_viewed', { screen }) }, [screen])
  // 기존 화면으로 바꿔 본 요청은 요청 화면 묶음을 벗어나면 다시 새 화면으로 연다
  useEffect(() => { if (!['ai-analysis', 'impact-estimate', 'ai-task-judgment', 'reply-mail'].includes(screen)) setLegacyRequestId(null) }, [screen])
  // 문서 제목: 새 디자인이 켜진 화면은 새 메뉴 이름을 쓴다 (화면 목록의 '이전 화면'·'개요' 이름이 남지 않게)
  useEffect(() => {
    const catalog = screens.flatMap((group) => group.items).find(([id]) => id === screen)?.[1]
    const zrName = (screen === 'ai-analysis' || screen === 'requests') && flagOn('requestAnalysis') ? '요청 분석'
      : screen === 'project' && flagOn('projects') ? '프로젝트'
      : screen === 'home' && flagOn('home') && user ? (readQuery().get('view') === 'projects' ? '프로젝트' : '업무 현황')
      : null
    document.title = `${zrName || catalog || (screen === 'billing' ? '청구' : screen === 'opportunities' ? '제안 기회' : screen === 'agreements' ? '제안·합의' : screen === 'not-found' ? '주소를 찾을 수 없어요' : screen === 'search' ? '검색 결과' : screen === 'ai-runs' ? 'AI 실행 기록' : '설정')} | Ziper`
  }, [screen, hashTick, user])

  /** 로그인 완료: 소속 회사가 없으면 온보딩, 있으면 프로젝트 홈 */
  const enter = useCallback((profile: MyProfile | LoginResponse, provider: Provider, target?: Screen) => {
    providerStore.set(provider)
    setUser({ name: profile.user.name, email: profile.user.email, provider })
    setCompanies(profile.companies)
    const savedId = getSavedCompanyId(profile.user?.userId)
    const resolved = resolveActiveCompany(profile.companies, savedId)
    const nextCompanyId = resolved?.companyId || null
    setSelectedCompanyId((prev) => {
      if (prev && prev !== nextCompanyId) {
        setProjectId('')
        setProjects([])
        setProjectsFor(null)
        setProjectsError('')
        setRequest(null)
        setOpenFirstReview(false)
        setTarget(null)
        impactSelection.current = null
        setDrawer(null)
        setQuickCreate(null)
        setPickingError('')
        setManagers([])
        setProjectVisit((value) => value + 1)
      }
      return nextCompanyId
    })
    selectCompany(nextCompanyId)
    const fromInvitation = hasInvitationEntry(window.location.search)
    const next = fromInvitation ? 'onboarding-invitation' : target || (resolved ? 'home' : 'onboarding')
    // 로그인 만료(E4) 뒤 다시 로그인하면 보던 화면으로 돌아간다 (같은 탭에서 저장한 주소만)
    let back: string | null = null
    try { back = window.sessionStorage.getItem(RETURN_KEY); window.sessionStorage.removeItem(RETURN_KEY) } catch { back = null }
    if (back && resolved && !fromInvitation && !target && back.startsWith('#/') && !publicScreens.includes(readHashOf(back))) { window.location.hash = back.slice(1); return }
    if (fromInvitation) {
      const url = new URL(window.location.href)
      url.searchParams.delete('invitation')
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
    }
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
  const googleAuth = (idToken: string) => attempt(async () => { enter(await loginWithGoogle(idToken), 'google'); track('login_completed', { method: 'google' }) })
  const login = (email: string, password: string) => attempt(async () => { enter(await loginWithPassword(email, password), 'email'); track('login_completed', { method: 'email' }) })
  // 이메일 가입: ① 인증번호 발송 → ② 인증번호 확인(가입용 토큰 발급) → ③ 비밀번호와 함께 가입
  const startSignup = (name: string, email: string) => attempt(async () => { await requestEmailVerification(name, email); setPending({ name, email }); verificationToken.current = '' })
  // 새로고침 등으로 가입 정보가 없으면 처음 단계부터 다시
  const restartSignup = Promise.resolve('가입 정보가 없어요. 회원가입 첫 화면에서 이름과 이메일부터 다시 입력해 주세요.')
  const resendCode = () => pending ? attempt(() => requestEmailVerification(pending.name, pending.email)) : restartSignup
  const verifyCode = (code: string) => pending ? attempt(async () => { verificationToken.current = (await confirmEmailVerification(pending.email, code)).verificationToken }) : restartSignup
  const register = (password: string) => {
    if (!pending || !verificationToken.current) { go('signup-profile'); return Promise.resolve('이메일 인증부터 다시 진행해 주세요.') }
    return attempt(async () => { enter(await registerWithPassword({ ...pending, password, verificationToken: verificationToken.current }), 'email'); track('signup_completed', { method: 'email' }); setPending(null); verificationToken.current = '' })
  }
  // 비밀번호 재설정: 메일의 링크로 들어오면 주소의 token으로 새 비밀번호를 저장한다
  const sendReset = (email: string) => attempt(async () => { await requestPasswordReset(email); setResetEmail(email) })
  const resendReset = () => resetEmail ? attempt(() => requestPasswordReset(resetEmail)) : Promise.resolve('이메일을 다시 입력해 주세요.')
  const resetPassword = (password: string) => {
    const token = readResetToken()
    return token ? attempt(() => confirmPasswordReset(token, password)) : Promise.resolve('재설정 링크가 올바르지 않아요. 메일의 링크로 다시 들어오거나 재설정 메일을 다시 받아 주세요.')
  }
  const resetWorkspaceState = useCallback(() => {
    setProjectId('')
    setProjects([])
    setProjectsFor(null)
    setProjectsError('')
    setRequest(null)
    setOpenFirstReview(false)
    setTarget(null)
    impactSelection.current = null
    setDrawer(null)
    setQuickCreate(null)
    setPickingError('')
    setManagers([])
    setProjectVisit((value) => value + 1)
  }, [])
  useEffect(() => {
    if (!user) return
    setSessionExpiredHandler(() => {
      try { window.sessionStorage.setItem(RETURN_KEY, window.location.hash) } catch { /* 저장소를 못 써도 만료 안내는 띄운다 */ }
      setSessionExpired(true)
    })
    return () => setSessionExpiredHandler(null)
  }, [user])
  /** E4 '다시 로그인': 남은 화면 상태를 비우고 로그인 화면으로. 로그인하면 저장해 둔 주소로 돌아간다 */
  const relogin = () => {
    disableGoogleAutoSelect()
    resetWorkspaceState()
    setSelectedCompanyId(null)
    setUser(null); setCompanies([]); setSessionExpired(false); go('login')
  }
  const logout = async () => {
    try { await apiLogout() } catch { /* 서버 세션이 이미 없어도 화면은 로그아웃 */ }
    track('logout_completed')
    disableGoogleAutoSelect()
    resetWorkspaceState()
    setSelectedCompanyId(null)
    setUser(null); setCompanies([]); go('login')
  }
  // 온보딩: 워크스페이스를 만들거나 초대를 수락하면 서버에 소속이 생겨, 다음 로그인부터 바로 프로젝트 홈으로 간다
  const joinCompany = (membership: CompanyMembership) =>
    setCompanies((current) => [membership, ...current.filter((item) => item.companyId !== membership.companyId)])
  const createWorkspaceStep = (name: string, purpose: string) => attempt(async () => {
    const membership = await createWorkspace(name, purpose)
    joinCompany(membership)
    resetWorkspaceState()
    setSelectedCompanyId(membership.companyId)
    selectCompany(membership.companyId)
  })
  const inviteStep = async (rows: { email: string; role: string }[]) => {
    if (!company) return '먼저 워크스페이스를 만들어야 팀원을 초대할 수 있어요. 건너뛰고 나중에 초대해도 돼요.'
    const results = await Promise.allSettled(rows.map((row) => inviteMember(company.companyId, row.email.trim().toLowerCase(), row.role === '관리자' ? 'ADMIN' : 'MEMBER')))
    const failed = results.flatMap((result, index) => result.status === 'rejected' ? [`${rows[index].email}: ${result.reason instanceof ApiError ? result.reason.message : '초대하지 못했어요.'}`] : [])
    return failed.length ? `초대하지 못한 팀원이 있어요. ${failed.join(' / ')}` : null
  }
  const loadInvitations = useCallback(() => listInvitations(), [])

  // 프로젝트: 회사가 정해지면 서버 목록을 불러온다. 로그인 전(화면 목록으로 설계 확인)에는 데모 데이터
  const companyId = company?.companyId
  const companyIdRef = useRef<string | undefined>(companyId)
  companyIdRef.current = companyId
  useEffect(() => {
    if (!user) return
    const resolvedId = company?.companyId || null
    if (resolvedId !== selectedCompanyId) {
      setSelectedCompanyId(resolvedId)
      selectCompany(resolvedId)
    }
  }, [user, company, selectedCompanyId])
  // 사이드바 "변경 요청" 신규 수: 로그인 후 화면을 옮길 때·창으로 돌아올 때·1분마다 다시 센다
  const [newRequestCount, setNewRequestCount] = useState(0)
  // 프로젝트 목록 화면의 프로젝트 이름 옆 빨간 숫자 (같은 응답에 함께 온다)
  const [newRequestByProject, setNewRequestByProject] = useState<Record<string, number>>({})
  /** 프로젝트별 신규 중 문의·일정 수 (#147) */
  const [newInquiryByProject, setNewInquiryByProject] = useState<Record<string, number>>({})
  const newRequestSeq = useRef(0)
  const newRequestControllerRef = useRef<AbortController | null>(null)
  const refreshNewRequests = useCallback(() => {
    newRequestControllerRef.current?.abort()
    if (!companyId) { setNewRequestCount(0); setNewRequestByProject({}); setNewInquiryByProject({}); return }
    const requestedCompanyId = companyId
    const seq = ++newRequestSeq.current
    const controller = new AbortController()
    newRequestControllerRef.current = controller
    getNewChangeRequestCounts(controller.signal)
      .then(({ count, byProject, inquiryByProject }) => {
        if (controller.signal.aborted || companyIdRef.current !== requestedCompanyId || newRequestSeq.current !== seq) return
        setNewRequestCount(count)
        setNewRequestByProject(byProject)
        setNewInquiryByProject(inquiryByProject)
      })
      .catch(() => undefined)
  }, [companyId])
  useEffect(() => { refreshNewRequests() }, [refreshNewRequests, screen])
  useEffect(() => () => { newRequestControllerRef.current?.abort() }, [])
  // AI 작업 및 판단에서 요청을 열었다: 신규 알림(NEW·사이드바 숫자)에서 뺀다 (주소로 바로 들어온 경우 포함)
  const viewedProjectId = screen === 'ai-task-judgment' ? target?.projectId : undefined
  const viewedRequestId = screen === 'ai-task-judgment' ? target?.requestId : undefined
  useEffect(() => {
    if (!companyId || !viewedProjectId || !viewedRequestId) return
    markChangeRequestViewed(viewedProjectId, viewedRequestId).then(() => { track('request_viewed', { source: 'ai_task_judgment' }); refreshNewRequests() }).catch(() => undefined)
  }, [companyId, viewedProjectId, viewedRequestId, refreshNewRequests])
  useEffect(() => {
    if (!companyId) return
    const timer = window.setInterval(refreshNewRequests, 60_000)
    window.addEventListener('focus', refreshNewRequests)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refreshNewRequests) }
  }, [companyId, refreshNewRequests])
  useEffect(() => {
    if (companyId && target && (screen === 'ai-analysis' || screen === 'impact-estimate' || screen === 'ai-task-judgment' || screen === 'reply-mail')) {
      impactSelection.current = { companyId, target }
    }
  }, [companyId, screen, target])
  const projectsControllerRef = useRef<AbortController | null>(null)
  const reloadProjects = useCallback(async (signal?: AbortSignal) => {
    if (!companyId) return
    const requestedCompanyId = companyId
    setProjectsError('')
    const items = await listProjects(signal)
    if (signal?.aborted || companyIdRef.current !== requestedCompanyId) return
    setProjects(items.map(toProject))
    setProjectsFor(requestedCompanyId)
  }, [companyId])
  /* 목록 CSV 내보내기 — 화면 조건 그대로 받아 브라우저 다운로드로 저장한다 */
  const downloadProjects = useCallback(async (query: Omit<ProjectListQuery, 'page' | 'size'>) => {
    const { blob, filename } = await exportProjects(query)
    saveFile(blob, filename || `프로젝트목록_${today().replace(/-/g, '')}.csv`)
  }, [])
  useEffect(() => {
    projectsControllerRef.current?.abort()
    setProjectsFor(null)
    if (!companyId) {
      setProjects(user ? [] : initialProjects())
      return
    }
    const controller = new AbortController()
    projectsControllerRef.current = controller
    void reloadProjects(controller.signal).catch(error => {
      if (controller.signal.aborted || companyIdRef.current !== companyId) return
      setProjectsError(errorMessage(error)); setProjects([]); setProjectsFor(companyId)
    })
    return () => controller.abort()
  }, [companyId, reloadProjects, user])
  // 새 프로젝트의 담당 PM 후보: 회사의 활성 구성원 (목록 권한이 없으면 나만)
  const [managers, setManagers] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    if (!company) { setManagers([]); return }
    const controller = new AbortController()
    const requestedCompanyId = company.companyId
    const me = { id: company.companyMemberId, name: company.memberName }
    listMembers(company.companyId, controller.signal)
      .then((members) => {
        if (controller.signal.aborted || companyIdRef.current !== requestedCompanyId) return
        setManagers([me, ...members.filter((member) => member.memberStatus.toUpperCase() === 'ACTIVE' && member.companyMemberId !== me.id).map((member) => ({ id: member.companyMemberId, name: member.memberName }))])
      })
      .catch(() => {
        if (!controller.signal.aborted && companyIdRef.current === requestedCompanyId) setManagers([me])
      })
    return () => controller.abort()
  }, [company])
  const createProjectForFlow = async (values: { name: string; client: string; role?: string; start?: string; end?: string; amount?: number; contractType?: 'FIXED_PRICE' | 'TIME_AND_MATERIAL'; projectDescription?: string }, pmCompanyMemberId?: string) => {
    if (!companyId) return '먼저 워크스페이스를 만들어 주세요.'
    try {
      const created = await createProject({ projectName: values.name, customerName: values.client, companyRoleName: values.role, startDate: values.start, endDate: values.end, contractAmount: values.amount, pmCompanyMemberId, contractType: values.contractType, projectDescription: values.projectDescription })
      track('project_created')
      // Refresh server memberships so PM-only document/analysis actions work immediately after creation.
      // A read failure must never turn an already saved project into a second creation attempt.
      try {
        const profile = await getMe()
        if (companyIdRef.current === companyId) setCompanies(profile.companies)
      } catch { /* Actual project access is still checked by each API. Refresh/login can reload the profile. */ }
      // POST succeeded: a failed list refresh must never offer a second creation as a retry.
      let listRefreshFailed = false
      try { await reloadProjects() } catch { listRefreshFailed = true }
      return { projectId: created.projectId, listRefreshFailed }
    } catch (error) { return errorMessage(error) }
  }
  const addProject = async (...args: Parameters<typeof createProjectForFlow>) => { const result = await createProjectForFlow(...args); return typeof result === 'string' ? result : null }
  const joinInvitation = (invitation: Invitation) => attempt(async () => {
    const membership = await acceptInvitation(invitation.companyMemberId)
    joinCompany(membership)
    resetWorkspaceState()
    setNewRequestCount(0)
    setSelectedCompanyId(membership.companyId)
    selectCompany(membership.companyId)
    go('home')
  })
  const switchWorkspace = useCallback((nextCompanyId: string) => {
    if (!activeCompanies.some((item) => item.companyId === nextCompanyId)) return
    if (nextCompanyId === company?.companyId) return
    selectCompany(nextCompanyId)
    setSelectedCompanyId(nextCompanyId)
    resetWorkspaceState()
    setNewRequestCount(0)
    go('home')
  }, [activeCompanies, company?.companyId, resetWorkspaceState, go])
  const finishOnboarding = () => go('home')
  // 실제 연동 프로젝트. 로그인했어도 서버 목록을 받기 전에는 데모 목록(p1…)이 남아 있으므로 비워 둔다 (데모 ID로 API를 부르지 않게)
  const projectsReady = !companyId || projectsFor === companyId
  const liveProjects = companyId && projectsReady ? projects : []
  // 실제 프로젝트가 없으면 상세 진입을 막는다. 아래 기본값은 로그인 전 디자인 미리보기와 비활성 화면의 안전한 참조용이다.
  const selectedProject = selectProject(liveProjects, readQuery().get('project'), projectId)
  const project = (companyId ? selectedProject : selectProject(projects, readQuery().get('project'), projectId)) || initialProjects()[0]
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
  const goReplyMail = (nextProjectId: string, nextRequestId: string, draftKind?: string) => {
    const next: AnalysisTarget = { projectId: nextProjectId, requestId: nextRequestId, impact: false }
    if (companyId) impactSelection.current = { companyId, target: next }
    setDrawer(null); setTarget(next); setScreen('reply-mail')
    window.location.hash = `/reply-mail?project=${encodeURIComponent(nextProjectId)}&request=${encodeURIComponent(nextRequestId)}${draftKind ? `&draft=${encodeURIComponent(draftKind)}` : ''}`
    window.scrollTo(0, 0)
  }
  const openReplyMail = () => {
    const saved = impactSelection.current
    const selected = user && companyId
      ? readTarget() || (saved?.companyId === companyId ? saved.target : null)
      : null
    if (!selected) { go('reply-mail'); return }
    goReplyMail(selected.projectId, selected.requestId)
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
    const requestedCompanyId = companyId
    setPickingError('')
    try {
      const crs = await listChangeRequests(chosenProjectId)
      if (companyIdRef.current !== requestedCompanyId) return
      if (!crs.length) {
        setPickingError('선택한 프로젝트에 등록된 변경 요청이 없습니다. 프로젝트 상세에서 먼저 변경 요청을 등록해 주세요.')
        return
      }
      setProjectId(chosenProjectId)
      goAiTaskJudgment(chosenProjectId, crs[0].changeRequestId, 'workspace')
    } catch {
      if (companyIdRef.current !== requestedCompanyId) return
      setPickingError('변경 요청 목록을 불러오지 못했습니다. 프로젝트 상세에서 다시 확인해 주세요.')
    }
  }
  /** 실제 요청 열기: 새 요청 분석 스위치가 켜진 브라우저는 새 화면(#/ai-analysis), 아니면 AI 작업 및 판단으로 */
  const openLiveRequest = (nextProjectId: string, nextRequestId: string) => flagOn('requestAnalysis')
    ? goAnalysis({ projectId: nextProjectId, requestId: nextRequestId, impact: false })
    : goAiTaskJudgment(nextProjectId, nextRequestId)
  const openAnalysis = (target: ChangeRequest, step: AiStep = 'ready', inProjectId = project.id) => {
    setRequest(target)
    // 실제 연동: [AI 상세 검토]는 AI 작업 및 판단(최종 디자인)으로. 로그인 전 데모는 예전 AI 분석 화면
    if (companyId && target.id && liveProjects.some((item) => item.id === inProjectId)) { openLiveRequest(inProjectId, target.id); return }
    setAiStep(step); go('ai-analysis')
  }
  /** 통합 수신함에서 요청을 누르면 원문 검토를 거치지 않고 바로 AI 작업 및 판단으로 */
  const openFromWorkspace = (nextProjectId: string, requestId: string) => {
    setProjectId(nextProjectId)
    if (companyId && liveProjects.some((item) => item.id === nextProjectId)) { openLiveRequest(nextProjectId, requestId); return }
    const target = projects.find((item) => item.id === nextProjectId)?.requests.find((item) => item.id === requestId)
    if (target) openAnalysis(target, 'ready', nextProjectId)
  }
  /** 화면 목록 > AI 패널 '요청 원문 검토 (이전 화면)': 연결 흐름에서 빠진 원문 검토를 첫 요청으로 연다 */
  const openLegacyReview = () => {
    setOpenFirstReview(true); setProjectVisit((value) => value + 1)
    setDrawer(null); setScreen('project'); window.location.hash = projectUrl(project.id); window.scrollTo(0, 0)
  }
  const backToProject = (id: string) => { setProjectId(id); setScreen('project'); setDrawer(null); window.location.hash = projectUrl(id); window.scrollTo(0, 0) }
  const nav = useMemo(() => ({ screen, go }), [screen, go])
  const appScreen = ['home', 'project', 'ai-analysis'].includes(screen)
  const openProject = useCallback((id: string) => { setProjectId(id); setOpenFirstReview(false); setProjectVisit((value) => value + 1); setScreen('project'); setDrawer(null); window.location.hash = projectUrl(id); window.scrollTo(0, 0) }, [])
  // 사이드바 즐겨찾기: 로그인 후에는 서버 목록의 내 즐겨찾기 (로그인 전 미리보기는 화면이 넘긴 값)
  const favoriteProjects = useMemo(() => !companyId ? undefined : !projectsReady ? [] : projects.filter((item) => item.favorite).map((item) => ({ id: item.id, name: item.name })), [companyId, projectsReady, projects])
  // 새 디자인 업무 현황 (스위치 home): #/home 은 업무 현황, 프로젝트 목록은 #/home?view=projects
  const zrHome = flagOn('home') && !!user && !!companyId
  const zrBilling = flagOn('billing') && !!user && !!companyId
  const zrOpportunities = flagOn('opportunities') && !!user && !!companyId
  const zrRequestList = flagOn('shell') && flagOn('requestAnalysis') && !!user && !!companyId && !legacyRequestList
  const zrAgreements = flagOn('shell') && flagOn('agreements') && !!user && !!companyId
  /** 새 디자인 셸에서는 아직 전환하지 않은 메뉴도 목적지(준비 안내·기존 경로)를 갖는다 */
  const shellMenus = flagOn('shell') && !!user
  const framed = (active: SidebarMenu, page: ReactNode) => shellMenus ? <AppFrame sidebar={{ active }}>{page}</AppFrame> : page
  const openProjectList = useCallback(() => { setScreen('home'); window.location.hash = '/home?view=projects'; window.scrollTo(0, 0) }, [])
  const sidebarWorkspaces = useMemo(() => user
    ? activeCompanies.map((item) => ({
      id: item.companyId,
      name: item.companyName,
      role: item.memberRole.toUpperCase() === 'OWNER' ? '소유자' : ['ADMIN', 'COMPANY_ADMIN'].includes(item.memberRole.toUpperCase()) ? '관리자' : '구성원',
    }))
    : undefined, [user, activeCompanies])
  // 공통 사이드바: 작업 공간·역할과 화면 간 이동 (모든 화면이 같은 값을 쓴다)
  const sidebar = useMemo(() => ({
    workspace: workspace || `${company?.memberName || userName}님의 작업 공간`,
    role: company?.memberRole.toUpperCase() === 'OWNER' ? '소유자' : company && ['ADMIN', 'COMPANY_ADMIN'].includes(company.memberRole.toUpperCase()) ? '관리자' : '구성원',
    workspaces: sidebarWorkspaces,
    selectedWorkspaceId: company?.companyId || null,
    onSelectWorkspace: user ? switchWorkspace : undefined,
    onLogout: user ? () => void logout() : undefined, userName: user?.name, userEmail: user?.email,
    onAgreements: zrAgreements || shellMenus ? () => { setScreen('agreements'); window.location.hash = '/agreements' } : undefined,
    onOpportunities: zrOpportunities || shellMenus ? () => { setScreen('opportunities'); window.location.hash = '/opportunities' } : undefined,
    onInvoice: zrBilling || shellMenus ? () => { setScreen('billing'); window.location.hash = '/billing' } : undefined,
    onHome: zrHome ? () => { setScreen('home'); window.location.hash = '/home' } : undefined,
    onProjects: zrHome ? openProjectList : () => go('home'), onRequests: () => { setLegacyRequestList(false); go('requests') }, onSettings: () => go('settings-profile'),
    favorites: favoriteProjects, onOpenFavorite: openProject, newRequestCount: companyId ? newRequestCount : undefined,
  }), [workspace, company, userName, sidebarWorkspaces, user, switchWorkspace, go, zrHome, zrBilling, zrOpportunities, zrAgreements, shellMenus, openProjectList, favoriteProjects, openProject, companyId, newRequestCount])

  // GNB [AI 작업]: 실제 연동 프로젝트(liveProjects)의 실행 현황 → 고른 요청의 AI 작업 및 판단으로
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
      const requestedCompanyId = companyId
      listChangeRequests(pid)
        .then((crs) => {
          if (companyIdRef.current !== requestedCompanyId) return
          if (crs.length) { setProjectId(pid); goAiTaskJudgment(pid, crs[0].changeRequestId, subview) } else go('ai-task-judgment')
        })
        .catch(() => { if (companyIdRef.current === requestedCompanyId) go('ai-task-judgment') })
    },
    quickCreate: (nextProjectId?: string) => setQuickCreate({ projectId: nextProjectId }),
    // GNB [알림]: 신규 변경 요청 → 통합 수신함
    notifications: companyId && newRequestCount > 0
      ? [{ id: 'new-change-requests', message: `신규 변경 요청이 ${newRequestCount}건 있습니다.`, onOpen: () => go('requests') }]
      : [],
  }), [liveProjects, companyId, newRequestCount, go])
  // 화면 목록(ScreenCatalog) 버튼 동작
  const openFromCatalog = (id: Screen, tab?: PrimaryTab) => {
    if (id === 'impact-estimate') openFinalImpact()
    else if (id === 'ai-task-judgment') openAiTaskJudgment()
    else if (id === 'reply-mail') openReplyMail()
    else if (id === 'project') {
      // 프로젝트 상세는 고른 탭으로 새로 연다 (이전에 연 원문 검토는 비운다)
      setOpenFirstReview(false); setProjectVisit((value) => value + 1)
      setDrawer(null); setScreen('project'); window.location.hash = `/project?tab=${tab || 'overview'}`; window.scrollTo(0, 0)
    } else go(id)
  }
  const openCatalogPanel = (mode: DrawerMode) => { if (!appScreen) go('project'); window.setTimeout(() => setDrawer(mode)) }
  const openDevScreen = (hash: string) => {
    const activeProjectId = liveProjects.some((item) => item.id === project.id) ? project.id : (liveProjects[0]?.id || '')
    const query = activeProjectId ? `?projectId=${encodeURIComponent(activeProjectId)}` : ''
    window.location.assign(`http://localhost:8000/prototype/${query}${hash}`)
  }
  const resetFromCatalog = () => { setProjects(initialProjects()); void logout() }

  const zrProjectDetail = flagOn('projects') && !!companyId && readQuery().get('legacy') !== '1'
  const targetProjectValid = !user || !companyId || (projectsReady && !!target && liveProjects.some((item) => item.id === target.projectId))
  const accessProjectId = !restoring && user && company && ['project','baseline-docs','ai-analysis','ai-task-judgment','impact-estimate','reply-mail'].includes(screen)
    ? (screen === 'project' ? selectedProject?.id || null : (targetProjectValid ? (readQuery().get('project') || target?.projectId || null) : null))
    : null

  return <Providers nav={nav} sidebar={sidebar} aiActivity={aiActivity}><div className="wv-app">
    <CompanyEmailVerification companyId={!restoring && user ? (companyId ?? null) : null} userName={userName} workspace={workspace} onLogout={logout}>
    <ProjectAccessNotice key={companyId || 'anon'} inline={screen === 'project'} projectId={accessProjectId}>
    <ScreenBoundary resetKey={`${screen}:${hashTick}`} shell={flagOn('shell')} signedIn={!!user}>
    {sessionExpired && user ? <ErrorScreen kind="expired" shell={flagOn('shell')} signedIn onAction={relogin} />
    : serverDown && !user && !publicScreens.includes(screen) && flagOn('shell') ? <ErrorScreen kind="server" shell={false} signedIn={false} onAction={() => window.location.reload()} />
    : serverDown && !user && !publicScreens.includes(screen) ? <main className="wv-auth-page"><h1>서버에 연결하지 못했어요</h1>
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
      ? zrHome && readQuery().get('view') !== 'projects' ? <ZrHome key={`zr-home:${companyId}`} onProjects={openProjectList}
          onBilling={zrBilling ? () => { setScreen('billing'); window.location.hash = '/billing?from=home' } : undefined}
          onOpenRequest={(nextProjectId, nextRequestId) => { setProjectId(nextProjectId); openLiveRequest(nextProjectId, nextRequestId) }} />
      : flagOn('projects') ? <ZrProjectList key={`zr:${companyId || 'anon'}`} managers={managers} newRequestCounts={newRequestByProject}
          onFavoriteChange={(id, favorite) => setProjects((current) => current.map((item) => item.id === id ? { ...item, favorite } : item))}
          onOpen={openProject} onCreate={(values, pm) => createProjectForFlow(values, pm)} />
      : <ProjectListScreen key={companyId || 'anon'} managers={managers} newRequestCounts={newRequestByProject} newInquiryCounts={newInquiryByProject}
          onFavoriteChange={(id, favorite) => setProjects((current) => current.map((item) => item.id === id ? { ...item, favorite } : item))}
          onOpen={openProject}
          onCreate={(values, pm) => user ? createProjectForFlow(values, pm) : Promise.resolve(null)}
          onOpenWorkspace={(id, requestId) => { setProjectId(id); openLiveRequest(id, requestId) }} />
      /* 로그인 전(화면 목록 미리보기)은 예시 데이터로 그린 기존 화면 */
      : <ProjectHome user={user} onProfile={() => go('settings-profile')} onLogout={() => void logout()} projects={projects} onOpen={openProject} managers={managers} onCreate={(created) => setProjects((current) => [created, ...current])} onDownload={downloadProjects} />)}
    {screen === 'project' && !projectsReady && <main className="wv-page"><p className="wv-empty">프로젝트를 불러오는 중…</p></main>}
    {screen === 'project' && projectsReady && companyId && !selectedProject && (flagOn('shell') && user
      ? (projectsError ? <ErrorScreen kind="server" shell signedIn active="프로젝트" detail={projectsError} onAction={() => void reloadProjects().then(() => setProjectsError('')).catch(error => setProjectsError(errorMessage(error)))} />
        : <ErrorScreen kind="forbidden" shell signedIn active="프로젝트" onAction={openProjectList} />)
      : <main className="wv-page"><h1>프로젝트를 열 수 없습니다</h1><p className="wv-empty" role="alert">{projectsError || '프로젝트가 없거나 조회 권한이 없습니다. 프로젝트 홈에서 다시 선택해 주세요.'}</p><button className="wv-text" onClick={() => void reloadProjects().catch(error => setProjectsError(errorMessage(error)))}>다시 시도</button><button className="wv-text" onClick={() => go('home')}>프로젝트 홈으로</button></main>)}
    {/* 새 디자인 프로젝트 상세 (스위치 projects). legacy=1 이면 스위치와 상관없이 기존 상세를 연다 (새 화면에 없는 요청 휴지통·제외 메일·직접 등록) */}
    {screen === 'project' && projectsReady && !!companyId && !!selectedProject && zrProjectDetail && <ZrProjectDetail project={project} company={company || undefined}
      canManage={!!company && (['OWNER', 'ADMIN'].includes(company.memberRole) || company.projects?.find((item) => item.projectId === project.id)?.projectRole === 'PM')}
      isProjectPm={company?.projects?.find((item) => item.projectId === project.id)?.projectRole === 'PM'} live={liveProjects.some((item) => item.id === project.id)}
      initialTab={readQuery().get('tab')} onHome={() => go('home')} onOpenRequest={(nextProjectId, nextRequestId) => { setProjectId(nextProjectId); openLiveRequest(nextProjectId, nextRequestId) }}
      onDocs={() => { window.location.hash = `/baseline-docs?project=${encodeURIComponent(project.id)}` }} />}
    {screen === 'project' && projectsReady && (!companyId || !!selectedProject) && !zrProjectDetail && <ProjectDetail key={`${project.id}:${projectVisit}`} project={project} company={company || undefined}
      // 요청 완전 삭제는 프로젝트 PM 또는 회사 관리자 (BE UPDATE 권한). 로그인 전 미리보기는 모두 허용
      canManage={!companyId || !!company && (['OWNER', 'ADMIN'].includes(company.memberRole)
        || company.projects?.find((item) => item.projectId === project.id)?.projectRole === 'PM')}
      // 작업 일정 직접 등록·수정은 이 프로젝트의 PM만 (BE 권한과 같음)
      isProjectPm={company?.projects?.find((item) => item.projectId === project.id)?.projectRole === 'PM'} live={liveProjects.some((item) => item.id === project.id)} initialTab={parsePrimaryTab(readQuery().get('tab'))} onChange={(next) => setProjects((current) => current.map((item) => item.id === next.id ? next : item))} onAnalyze={(target) => openAnalysis(target)} onAssistant={(target) => { setRequest(target); setDrawer('items') }} onHome={() => go('home')}
      onInbox={() => go('requests')} openFirstReview={openFirstReview} onRequestOpened={() => setOpenFirstReview(false)}
      onDocs={() => { window.location.hash = `/baseline-docs?project=${encodeURIComponent(project.id)}` }} />}
    {/* 새 디자인 청구 (스위치 billing). 조회만 하고, 발행·입금 기록은 기존 프로젝트 예산·정산 화면으로 보낸다 */}
    {/* 새 디자인 제안·합의 전체 목록 (스위치 shell). 전용 API가 없어 기존 프로젝트·요청·견적 API를 모아 읽는다 */}
    {screen === 'agreements' && (zrAgreements ? <ZrAgreements onBack={() => go('home')} onOpenRequest={(nextProjectId, nextRequestId) => { setProjectId(nextProjectId); openLiveRequest(nextProjectId, nextRequestId) }} />
      : framed('제안 합의', <main className="wv-page"><h1>제안·합의</h1><p className="wv-empty">제안·합의 목록은 아직 새 화면으로 전환하지 않았어요. 각 변경 요청의 견적·합의에서 볼 수 있어요.</p><button type="button" className="wv-text" onClick={() => go(user ? 'home' : 'login')}>{user ? '프로젝트 홈으로' : '로그인하기'} →</button></main>))}
    {/* 잘못된 주소: 로그인 화면으로 바꾸지 않고 안내한 뒤 업무 현황(로그인 전이면 로그인)으로 보낸다 */}
    {screen === 'ai-runs' && (user && flagOn('shell') ? <AiRunsPage meName={user.name} onBack={() => go('home')}
      onOpenRequest={(nextProjectId, nextRequestId) => { setProjectId(nextProjectId); openLiveRequest(nextProjectId, nextRequestId) }}
      onOpenLogs={(nextProjectId, nextRequestId) => { setProjectId(nextProjectId); goAiTaskJudgment(nextProjectId, nextRequestId, 'logs') }} />
      : <NotFound signedIn={!!user} shell={flagOn('shell')} onHome={() => go(user ? 'home' : 'login')} />)}
    {screen === 'search' && (user && flagOn('shell') ? <SearchResults onBack={() => go('home')} onSearch={() => document.querySelector<HTMLButtonElement>('[data-search-trigger]')?.click()} />
      : <NotFound signedIn={!!user} shell={flagOn('shell')} onHome={() => go(user ? 'home' : 'login')} />)}
    {screen === 'not-found' && <NotFound signedIn={!!user} shell={flagOn('shell')} onHome={() => go(user ? 'home' : 'login')} />}
    {/* 새 디자인 제안 기회 (스위치 opportunities). 서버 기능이 없어 연결 준비 중 상태만 보여 준다 */}
    {screen === 'opportunities' && (zrOpportunities ? <ZrOpportunities onBack={() => go('home')} />
      : framed('제안 기회', <main className="wv-page"><h1>제안 기회</h1><p className="wv-empty">제안 기회는 서버 기능이 아직 없어 준비 중이에요. 저장된 기회가 0건이라는 뜻은 아니에요.</p><button type="button" className="wv-text" onClick={() => go('home')}>프로젝트 홈으로</button></main>))}
    {screen === 'billing' && (zrBilling
      ? <ZrBilling ready={projectsReady && !!user} projects={liveProjects.map((item) => ({ id: item.id, name: item.name, customer: item.client }))} onHome={() => go('home')}
          onOpenProject={(id, tab) => { window.location.hash = `/project?project=${encodeURIComponent(id)}&tab=${tab}` }} />
      : framed('청구', <main className="wv-page"><h1>청구</h1><p className="wv-empty">청구 목록은 아직 새 화면으로 전환하지 않았어요. 프로젝트 상세의 예산·정산에서 볼 수 있어요.</p><button type="button" className="wv-text" onClick={() => go('home')}>프로젝트 홈으로</button></main>))}
    {screen === 'requests' && zrRequestList && <ZrRequestList onOpenRequest={openFromWorkspace} onUseLegacy={() => setLegacyRequestList(true)} onHome={() => go('home')} />}
    {screen === 'requests' && !zrRequestList && <WorkspaceRequests key={companyId || 'anon'} projects={projects} live={!!companyId} newRequestCounts={newRequestByProject} newInquiryCounts={newInquiryByProject} onHome={() => go('home')}
      onOpen={openFromWorkspace} />}
    {screen === 'ai-analysis' && (!user ? <AiAnalysis key={`${activeRequest.id}-${aiStep}`} project={project} request={activeRequest} userName={userName.slice(1)} initialStep={aiStep} onChangeBaseline={() => go('project')} />
      : !target ? <main className="wv-page"><p className="wv-empty">분석할 변경 요청을 고르지 않았어요. 프로젝트 상세의 요청 목록에서 'AI 분석 화면에서 보기'를 눌러 주세요.</p><button type="button" className="wv-text" onClick={() => go('home')}>프로젝트 홈으로 →</button></main>
      : !projectsReady ? <main className="wv-page"><p className="wv-empty">프로젝트를 불러오는 중…</p></main>
      : !targetProjectValid && flagOn('shell') ? <ErrorScreen kind="forbidden" shell signedIn active="변경 요청" onAction={openProjectList} />
      : !targetProjectValid ? <main className="wv-page"><h1>프로젝트를 열 수 없습니다</h1><p className="wv-empty" role="alert">현재 워크스페이스에 없는 프로젝트이거나 조회 권한이 없습니다.</p><button type="button" className="wv-text" onClick={() => go('home')}>프로젝트 홈으로 →</button></main>
      : target.impact ? <LiveImpactProposalScreen key={`${companyId || 'anon'}:${target.requestId}-impact`} projectId={target.projectId} requestId={target.requestId}
          requestTitle={(request?.id === target.requestId && request.title) || projects.find((item) => item.id === target.projectId)?.name || ''} onBack={() => goAnalysis({ ...target, impact: false })} />
      : flagOn('requestAnalysis') && legacyRequestId !== target.requestId ? <ZrRequestDetail key={`zr:${companyId || 'anon'}:${target.requestId}`} projectId={target.projectId} requestId={target.requestId} projectName={projects.find((item) => item.id === target.projectId)?.name || ''}
          onBack={() => backToProject(target.projectId)} onOpenImpact={() => goAnalysis({ ...target, impact: true })} onOpenWorkspace={() => goAiTaskJudgment(target.projectId, target.requestId)}
          onUseLegacy={() => setLegacyRequestId(target.requestId)} onSettings={() => go('settings-profile')} canApprove={company?.canApprove === true}
          onOpenRequest={(nextProjectId, nextRequestId) => { setProjectId(nextProjectId); openLiveRequest(nextProjectId, nextRequestId) }} />
      : <LiveRequestDetail key={`${companyId || 'anon'}:${target.requestId}`} projectId={target.projectId} requestId={target.requestId} projectName={projects.find((item) => item.id === target.projectId)?.name || ''}
          onBack={() => backToProject(target.projectId)} onOpenImpact={() => goAnalysis({ ...target, impact: true })} />)}
    {screen === 'impact-estimate' && (user && company && target
      ? (!projectsReady ? <main className="wv-page"><p className="wv-empty">프로젝트를 불러오는 중…</p></main>
        : !targetProjectValid && flagOn('shell') ? <ErrorScreen kind="forbidden" shell signedIn active="변경 요청" onAction={openProjectList} />
        : !targetProjectValid ? <main className="wv-page"><h1>영향·견적</h1><p className="wv-empty" role="alert">현재 워크스페이스에 없는 프로젝트이거나 조회 권한이 없습니다.</p><button type="button" className="wv-text" onClick={() => go('home')}>프로젝트 홈으로 →</button></main>
        : <FinalImpactEstimateScreen
      key={`${company.companyId}:${target.projectId}:${target.requestId}:${readImpactEstimateTab()}:${readImpactGuide() ?? ''}`} projectId={target.projectId} requestId={target.requestId}
      initialView={readImpactEstimateTab()}
      initialGuide={readImpactGuide()}
      memberName={company.memberName} companyRole={company.memberRole}
      projectRole={company.projects?.find((item) => item.projectId === target.projectId)?.projectRole ?? null}
      canApprove={company.canApprove === true}
      onHome={() => go('home')} onSettings={() => go('settings-profile')} onBack={() => backToProject(target.projectId)}
      onRequestInbox={() => backToProject(target.projectId)}
      onRequestWorkspace={() => goAiTaskJudgment(target.projectId, target.requestId)}
      onRequestReview={() => goAiTaskJudgment(target.projectId, target.requestId)}
      onOpenReplyMail={() => goReplyMail(target.projectId, target.requestId, 'email')}
      onDocuments={() => {
        setProjectId(target.projectId); setDrawer(null); setScreen('baseline-docs')
        window.location.hash = `/baseline-docs?project=${encodeURIComponent(target.projectId)}`
        window.scrollTo(0, 0)
      }} />)
      : <main className="wv-page"><h1>영향·견적</h1><p className="wv-empty">{user
        ? "프로젝트와 변경 요청을 먼저 선택해 주세요. 프로젝트 상세의 요청 목록에서 'AI 분석 화면에서 보기'를 누른 뒤 화면 목록에서 다시 들어오세요."
        : '영향·견적을 보려면 로그인한 후 프로젝트와 변경 요청을 선택해 주세요.'}</p>
        <button type="button" className="wv-text" onClick={() => go(user ? 'home' : 'login')}>{user ? '프로젝트 홈으로' : '로그인하기'} →</button></main>)}
    {screen === 'ai-task-judgment' && (user && company && target
      ? (!projectsReady ? <main className="wv-page"><p className="wv-empty">프로젝트를 불러오는 중…</p></main>
        : !targetProjectValid ? <main className="wv-page"><h1>AI 작업 및 판단</h1><p className="wv-empty" role="alert">현재 워크스페이스에 없는 프로젝트이거나 조회 권한이 없습니다.</p><button type="button" className="wv-text" onClick={() => go('home')}>프로젝트 홈으로 →</button></main>
        : <AiTaskJudgmentScreen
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
      onOpenRateCardSettings={() => { setProjectId(target.projectId); go('settings-rate-cards') }}
      onBack={() => backToProject(target.projectId)}
      onSelectRequest={(nextPid, nextRid, nextSub) => goAiTaskJudgment(nextPid, nextRid, nextSub)}
      onOpenImpactEstimate={(nextPid, nextRid) => {
        const next: AnalysisTarget = { projectId: nextPid, requestId: nextRid, impact: false }
        impactSelection.current = { companyId: company.companyId, target: next }
        setDrawer(null); setTarget(next); setScreen('impact-estimate')
        window.location.hash = `/impact-estimate?project=${encodeURIComponent(nextPid)}&request=${encodeURIComponent(nextRid)}`
        window.scrollTo(0, 0)
      }}
      onOpenReplyMail={goReplyMail} />)
      : <main className="wv-page"><h1>AI 작업 및 판단</h1><p className="wv-empty">{user
        ? "프로젝트와 변경 요청을 먼저 선택해 주세요. 아래 프로젝트 목록에서 바로 열거나 프로젝트 상세의 요청 목록에서 선택한 뒤 진입할 수 있습니다."
        : 'AI 작업 및 판단을 보려면 로그인한 후 프로젝트와 변경 요청을 선택해 주세요.'}</p>
        {pickingError && <p className="wv-notice" role="alert">{pickingError}</p>}
        {user && company && projects.length > 0 && <div className="wv-head-actions" style={{ flexWrap: 'wrap', marginBottom: 16 }}>
          {projects.map((item) => <button type="button" key={item.id} className="wv-chip-button" onClick={() => void pickProjectForAiTask(item.id)}>{item.name} ({item.client}) 열기</button>)}
        </div>}
        <button type="button" className="wv-text" onClick={() => go(user ? 'home' : 'login')}>{user ? '프로젝트 홈으로' : '로그인하기'} →</button></main>)}
    {screen === 'reply-mail' && (user && company && target
      ? (!projectsReady ? <main className="wv-page"><p className="wv-empty">프로젝트를 불러오는 중…</p></main>
        : !targetProjectValid ? <main className="wv-page"><h1>고객 회신 메일</h1><p className="wv-empty" role="alert">현재 워크스페이스에 없는 프로젝트이거나 조회 권한이 없습니다.</p><button type="button" className="wv-text" onClick={() => go('home')}>프로젝트 홈으로 →</button></main>
        : <ReplyMailScreen
      key={`${company.companyId}:${target.projectId}:${target.requestId}`}
      projectId={target.projectId}
      requestId={target.requestId}
      initialDraftKind={readReplyDraftKind()}
      onBackToAnalysis={(nextPid, nextRid) => goAiTaskJudgment(nextPid, nextRid, 'workspace')}
      onOpenProposal={(nextPid, nextRid) => {
        const next = { projectId: nextPid, requestId: nextRid, impact: true }
        setDrawer(null); setTarget(next); setScreen('impact-estimate')
        window.location.hash = `/impact-estimate?project=${encodeURIComponent(nextPid)}&request=${encodeURIComponent(nextRid)}&tab=proposal&guide=approve`
        window.scrollTo(0, 0)
      }}
      onBackToProject={() => backToProject(target.projectId)} />)
      : <main className="wv-page"><h1>고객 회신 메일</h1><p className="wv-empty">{user
        ? '회신할 프로젝트와 변경 요청을 먼저 선택해 주세요. AI 작업 및 판단 화면에서 진입할 수 있습니다.'
        : '고객 회신 메일을 작성하려면 로그인한 후 프로젝트와 변경 요청을 선택해 주세요.'}</p>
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
        top={(sub) => <ProjectTop project={selected} live={live} tab="docs" onHome={() => go('home')} {...sub}
          /* 개요·변경 요청 탭: 프로젝트 상세를 그 탭으로 열고 주소에 탭을 남긴다 (#42) */
          onTab={(tab) => { if (tab === 'docs') return; setProjectId(selected.id); setScreen('project'); window.location.hash = `/project?tab=${tab}`; window.scrollTo(0, 0) }} />}
        memberName={company?.memberName || userName} roleLabel={company && ['OWNER', 'ADMIN'].includes(company.memberRole) ? '관리자' : '멤버'}
        // 판단 근거 지정은 프로젝트 PM 또는 회사 관리자 (BE #125). 로그인 전 미리보기는 모두 허용
        // 읽기 전용(VIEWER)이면 회사 관리자여도 판단·변경하지 않는다 (#49)
        canJudge={!live || !!company && company.projects?.find((item) => item.projectId === selected.id)?.projectRole !== 'VIEWER'
          && (['OWNER', 'ADMIN', 'COMPANY_ADMIN'].includes(company.memberRole)
          || company.projects?.find((item) => item.projectId === selected.id)?.projectRole === 'PM')}
        // 문서 등록·새 버전·삭제·복원은 서버가 프로젝트 PM에게만 허용한다 (관리자 예외 없음)
        canManageDocs={!live || company?.projects?.find((item) => item.projectId === selected.id)?.projectRole === 'PM'}
        onProject={() => backToProject(selected.id)} />
    })()}
    {screen.startsWith('settings-') && <Settings key={companyId || 'anon'} workspace={workspace} userName={userName} email={user?.email} provider={user?.provider} company={company} project={user && company ? liveProjects.find(item => item.id === projectId) : undefined} onHome={() => go('home')} onLogout={logout} onMembershipChanged={profile => enter(profile, user?.provider || 'email')} onPasswordChanged={() => { disableGoogleAutoSelect(); resetWorkspaceState(); setSelectedCompanyId(null); setUser(null); setCompanies([]); go('login') }} />}
    </>}

    </ScreenBoundary>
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
        if (analyze && created.id) { openLiveRequest(savedProjectId, created.id); return }
        setOpenFirstReview(false); setProjectVisit((value) => value + 1); setDrawer(null)
        setScreen('project'); window.location.hash = `${projectUrl(savedProjectId)}&tab=requests`; window.scrollTo(0, 0)
      }} />}

    {/* 개발용 화면 목록: Figma 화면을 바로 열어 보기 위한 도구. 배포본에서는 스위치를 켠 브라우저에만 보인다 */}
    {import.meta.env.DEV && <ScreenCatalog containerRef={indexRef} open={indexOpen} setOpen={setIndexOpen} screen={screen} currentTab={parsePrimaryTab(readQuery().get('tab'))}
      onScreen={openFromCatalog} onPanel={openCatalogPanel} onLegacyReview={openLegacyReview} onDevScreen={openDevScreen} onReset={resetFromCatalog} />}
  </div></Providers>
}
