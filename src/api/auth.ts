import { api, jsonBody } from './client'

export type AuthenticatedUser = { userId: string; name: string; email: string }
export type CompanyMembership = { companyId: string; companyName: string; memberStatus: string | null }
export type AuthResponse = {
  accessToken: string
  tokenType: 'Bearer'
  expiresInSeconds: number
  user: AuthenticatedUser
  companies: CompanyMembership[]
}

export const loginWithPassword = (email: string, password: string) =>
  api<AuthResponse>('/api/v1/auth/login', jsonBody({ email, password }))

export const registerWithPassword = (name: string, email: string, password: string) =>
  api<AuthResponse>('/api/v1/auth/register', jsonBody({ name, email, password }))

export const loginWithGoogle = (idToken: string) =>
  api<AuthResponse>('/api/v1/auth/google', jsonBody({ idToken }))

/** 서버 세션(refresh cookie)을 폐기한다. 실패해도 클라이언트 세션은 정리해야 하므로 호출부에서 처리한다. */
export const logout = () => api<void>('/api/v1/auth/logout', { method: 'POST' })
