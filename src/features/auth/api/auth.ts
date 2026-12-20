/* 인증 API (G-04~G-07 + 이메일 인증·비밀번호 재설정)
 * access token은 메모리에만 두고, refresh token은 서버가 HttpOnly 쿠키(weave_refresh)로 관리한다.
 * 새로고침하면 메모리의 access token이 사라지므로 restoreSession()이 refresh 쿠키로 다시 받아 온다. */
import { ApiError, api, jsonBody, setApiSession, setRefreshHandler } from '../../../shared/api/client'

export type UserInfo = { userId: string; name: string; email: string }
export type ProjectMembership = { projectId: string; projectRole: string }
export type CompanyMembership = {
  companyId: string; companyName: string; companyMemberId: string; memberName: string; memberEmail: string
  memberRole: string; memberStatus: string; canApprove: boolean | null; projects: ProjectMembership[]
}
/** 로그인·가입 응답 (Google·이메일 공통) */
export type LoginResponse = { accessToken: string; tokenType: string; expiresInSeconds: number; user: UserInfo; companies: CompanyMembership[] }
type AccessTokenResponse = { accessToken: string; tokenType: string; expiresInSeconds: number }
export type MyProfile = { user: UserInfo; companies: CompanyMembership[] }
type EmailVerificationConfirmed = { verificationToken: string; expiresInSeconds: number }

let accessToken: string | null = null
let companyId: string | null = null
let currentUserId: string | null = null
const apply = () => setApiSession(accessToken, companyId)

const SELECTED_COMPANY_PREFIX = 'wv-selected-company:'
export function getSavedCompanyId(userId: string | null | undefined): string | null {
  if (!userId) return null
  try { return localStorage.getItem(`${SELECTED_COMPANY_PREFIX}${userId}`) || null } catch { return null }
}
export function setSavedCompanyId(userId: string | null | undefined, id: string | null) {
  if (!userId) return
  try {
    const key = `${SELECTED_COMPANY_PREFIX}${userId}`
    if (id) localStorage.setItem(key, id)
    else localStorage.removeItem(key)
  } catch { /* 저장 불가 환경에서는 메모리 상태만 유지 */ }
}

export const activeCompaniesOf = (companies: CompanyMembership[]) =>
  companies.filter((item) => item.memberStatus?.toUpperCase() === 'ACTIVE')

export const activeCompanyOf = (companies: CompanyMembership[]) => activeCompaniesOf(companies)[0] || null

export function resolveActiveCompany(companies: CompanyMembership[], preferredCompanyId?: string | null): CompanyMembership | null {
  const active = activeCompaniesOf(companies)
  if (preferredCompanyId) {
    const matched = active.find((item) => item.companyId === preferredCompanyId)
    if (matched) return matched
  }
  return active[0] || null
}

/** 로그인 응답을 받으면 토큰과 요청에 쓸 회사(X-Company-Id)를 저장한다 */
function startSession(response: LoginResponse) {
  accessToken = response.accessToken
  currentUserId = response.user?.userId || null
  const resolved = resolveActiveCompany(response.companies, getSavedCompanyId(currentUserId))
  companyId = resolved?.companyId || null
  setSavedCompanyId(currentUserId, companyId)
  apply()
  return response
}

/** refresh 쿠키는 쓸 때마다 새것으로 바뀌므로, 동시에 두 번 보내지 않도록 진행 중인 요청을 공유한다 */
let refreshing: Promise<string | null> | null = null
export function refreshAccessToken(): Promise<string | null> {
  refreshing ??= api<AccessTokenResponse>('/api/v1/auth/refresh', { method: 'POST' })
    .then((response) => { accessToken = response.accessToken; apply(); return accessToken })
    .catch((error) => { if (error instanceof ApiError && (error.status === 401 || error.status === 403)) { accessToken = null; apply(); return null } throw error })
    .finally(() => { refreshing = null })
  return refreshing
}
setRefreshHandler(refreshAccessToken)

/* ── 로그인 ── */
export const loginWithGoogle = async (idToken: string) => startSession(await api<LoginResponse>('/api/v1/auth/google', jsonBody({ idToken })))
export const loginWithPassword = async (email: string, password: string) => startSession(await api<LoginResponse>('/api/v1/auth/login', jsonBody({ email, password })))
export const getMe = () => api<MyProfile>('/api/v1/users/me')

/** 새로고침 후 세션 복구: refresh 쿠키가 있으면 새 access token을 받고 내 정보를 불러온다. 없으면 null */
let restoring: Promise<MyProfile | null> | null = null
export function restoreSession(): Promise<MyProfile | null> {
  restoring ??= (async () => {
    const token = await refreshAccessToken()
    if (!token) return null
    const me = await getMe()
    currentUserId = me.user?.userId || null
    const resolved = resolveActiveCompany(me.companies, getSavedCompanyId(currentUserId))
    companyId = resolved?.companyId || null
    setSavedCompanyId(currentUserId, companyId)
    apply()
    return me
  })().finally(() => { restoring = null })
  return restoring
}

export async function logout() {
  try { await api<void>('/api/v1/auth/logout', { method: 'POST' }) } finally { accessToken = null; companyId = null; currentUserId = null; apply() }
}

/* ── 이메일 가입: 인증번호 발송 → 인증번호 확인(verificationToken 발급) → 비밀번호와 함께 가입 ── */
export const requestEmailVerification = (name: string, email: string) =>
  api<void>('/api/v1/auth/email-verifications', jsonBody({ name, email }))
export const confirmEmailVerification = (email: string, code: string) =>
  api<EmailVerificationConfirmed>('/api/v1/auth/email-verifications/confirm', jsonBody({ email, code }))
export const registerWithPassword = async (values: { name: string; email: string; password: string; verificationToken: string }) =>
  startSession(await api<LoginResponse>('/api/v1/auth/register', jsonBody(values)))

/* ── 비밀번호 재설정: 메일의 일회용 링크(#/password-new?token=...)로 새 비밀번호 설정 ── */
export const requestPasswordReset = (email: string) => api<void>('/api/v1/auth/password-resets', jsonBody({ email }))
export const confirmPasswordReset = (token: string, newPassword: string) =>
  api<void>('/api/v1/auth/password-resets/confirm', jsonBody({ token, newPassword }))

/* ── 온보딩: 워크스페이스 생성 · 팀원 초대 · 초대 수락 ── 응답의 회사가 이후 요청의 X-Company-Id가 된다 */
export type Invitation = {
  companyMemberId: string; companyId: string; companyName: string; memberName: string; memberEmail: string
  memberRole: string; canApprove: boolean | null; invitedAt: string
}
export type InviteRole = 'ADMIN' | 'MEMBER'

/** 요청에 쓸 회사(X-Company-Id)를 바꾼다 */
export function selectCompany(id: string | null) {
  companyId = id
  if (currentUserId) setSavedCompanyId(currentUserId, id)
  apply()
}

/** 새 워크스페이스 생성 (만든 사람 = OWNER) */
export async function createWorkspace(companyName: string, usagePurpose: string) {
  const membership = await api<CompanyMembership>('/api/v1/companies', jsonBody({ companyName, usagePurpose }))
  selectCompany(membership.companyId)
  return membership
}
/** 팀원 초대: 초대 기록 저장과 안내 메일 발송. 초대받은 사람이 같은 이메일로 가입·로그인하면 초대 확인 화면에서 수락한다 */
export const inviteMember = (company: string, memberEmail: string, memberRole: InviteRole) =>
  api<unknown>(`/api/v1/companies/${encodeURIComponent(company)}/members`, jsonBody({
    memberName: memberEmail.split('@')[0], memberEmail, memberRole, ...(memberRole === 'ADMIN' ? { canApprove: true } : {}),
  }))
/** 회사 구성원 목록 (활성·초대 대기 포함). OWNER·ADMIN 등 관리 권한이 있어야 한다 */
export type CompanyMember = {
  companyMemberId: string; companyId: string; companyName: string; userId: string | null; memberName: string; memberEmail: string
  memberRole: string; memberStatus: string; canApprove: boolean | null; createdAt: string
}
export const listMembers = (company: string, signal?: AbortSignal) =>
  api<CompanyMember[]>(`/api/v1/companies/${encodeURIComponent(company)}/members`, { signal })
/** 내 이메일로 온 초대 목록 */
export const listInvitations = () => api<Invitation[]>('/api/v1/users/me/invitations')
/** 초대 수락 → 그 회사의 구성원(ACTIVE)이 된다 */
export async function acceptInvitation(companyMemberId: string) {
  const membership = await api<CompanyMembership>(`/api/v1/users/me/invitations/${encodeURIComponent(companyMemberId)}/accept`, { method: 'POST' })
  selectCompany(membership.companyId)
  return membership
}

/* ── Google Identity Services ── 공식 버튼에서 받은 ID Token을 /auth/google로 보낸다 */
type GoogleId = {
  initialize: (options: { client_id: string; callback: (response: { credential?: string }) => void; ux_mode?: 'popup' }) => void
  renderButton: (element: HTMLElement, options: Record<string, unknown>) => void
  disableAutoSelect: () => void
}
declare global { interface Window { google?: { accounts: { id: GoogleId } } } }

export const googleClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim()
let gisLoading: Promise<GoogleId> | null = null
let credentialHandler: ((idToken: string) => void) | null = null

/** GIS 스크립트를 한 번만 불러와 초기화한다. 버튼을 누르면 지금 등록된 handler로 ID Token이 전달된다 */
export function loadGoogleIdentity(): Promise<GoogleId> {
  if (!googleClientId) {
    // 설정 이름 같은 개발 안내는 개발 환경 콘솔에만 남기고 화면에는 운영 문구만 보인다
    if (import.meta.env.DEV) console.warn('Google client id is not configured (see .env.local)')
    return Promise.reject(new Error('Google 확인을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.'))
  }
  gisLoading ??= new Promise<GoogleId>((resolve, reject) => {
    const ready = () => {
      const id = window.google?.accounts?.id
      if (!id) { gisLoading = null; reject(new Error('Google 로그인 스크립트를 불러오지 못했습니다.')); return }
      id.initialize({ client_id: googleClientId, ux_mode: 'popup', callback: (response) => { if (response.credential) credentialHandler?.(response.credential) } })
      resolve(id)
    }
    if (window.google?.accounts?.id) { ready(); return }
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = ready
    script.onerror = () => { gisLoading = null; reject(new Error('Google 로그인 스크립트를 불러오지 못했습니다. 네트워크를 확인해 주세요.')) }
    document.head.appendChild(script)
  })
  return gisLoading
}
export function setGoogleCredentialHandler(handler: ((idToken: string) => void) | null) { credentialHandler = handler }
export function disableGoogleAutoSelect() { window.google?.accounts?.id?.disableAutoSelect() }


/** 실제 계정의 로그인 제공자와 비밀번호 변경 가능 여부. 브라우저의 provider 기록을 신뢰하지 않는다. */
export type PasswordSettings = { provider: 'PASSWORD' | 'GOOGLE' | 'EXTERNAL'; passwordChangeAllowed: boolean }
export const getPasswordSettings = (signal?: AbortSignal) => api<PasswordSettings>('/api/v1/users/me/password', { signal })
export async function changeAccountPassword(values: { currentPassword: string; newPassword: string; newPasswordConfirmation: string }) {
  await api<void>('/api/v1/users/me/password', jsonBody(values))
  // 서버가 모든 세션을 폐기하고 refresh cookie도 만료시킨 뒤에만 메모리를 비운다.
  accessToken = null
  companyId = null
  currentUserId = null
  apply()
}

/** 로그인 세션·현재 비밀번호와 Google ID Token을 함께 검증한다. 토큰·비밀번호는 저장하지 않는다. */
export type GoogleAccountLinkStatus = { linked: boolean; passwordLoginAvailable: boolean }
export const getGoogleAccountLinkStatus = (signal?: AbortSignal) => api<GoogleAccountLinkStatus>('/api/v1/auth/google/link', { signal })
export const linkGoogleAccount = (idToken: string, currentPassword: string) =>
  api<void>('/api/v1/auth/google/link', jsonBody({ idToken, currentPassword }))


export type DepartureProof = { currentPassword?: string; idToken?: string; confirmation: 'LEAVE_COMPANY' | 'TRANSFER_OWNERSHIP' | 'WITHDRAW_ACCOUNT' }
export type DepartureMembership = { companyId: string; companyName: string; companyMemberId: string; memberRole: string; lastOwner: boolean; canLeave: boolean; transferTargets: { companyMemberId: string; memberName: string }[] }
export type DepartureOptions = { passwordRequired: boolean; googleReauthenticationAvailable: boolean; canWithdraw: boolean; memberships: DepartureMembership[] }
export const getDepartureOptions = (signal?: AbortSignal) => api<DepartureOptions>('/api/v1/users/me/departure-options', { signal })
async function refreshMemberships() {
  const profile = await getMe()
  currentUserId = profile.user?.userId || currentUserId
  const resolved = resolveActiveCompany(profile.companies, companyId)
  selectCompany(resolved?.companyId || null)
  return profile
}
export async function leaveCompany(id: string, proof: DepartureProof) {
  await api<void>(`/api/v1/companies/${encodeURIComponent(id)}/leave`, jsonBody(proof))
  return refreshMemberships()
}
export async function transferCompanyOwnership(id: string, targetCompanyMemberId: string, proof: DepartureProof) {
  await api<void>(`/api/v1/companies/${encodeURIComponent(id)}/ownership-transfer`, jsonBody({ targetCompanyMemberId, proof }))
  return refreshMemberships()
}
export async function withdrawAccount(proof: DepartureProof) {
  await api<void>('/api/v1/users/me/withdraw', jsonBody(proof))
  const withdrawnUserId = currentUserId
  accessToken = null; companyId = null; currentUserId = null; apply()
  setSavedCompanyId(withdrawnUserId, null)
}
