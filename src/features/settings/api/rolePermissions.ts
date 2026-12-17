import { api } from '../../../shared/api/client'

/** 프로젝트 역할별 노출 권한. 회사 관리자(OWNER·ADMIN)는 설정과 무관하게 항상 허용 */
export type RoleSetting = { role: string; allowed: boolean }
export type RolePermissionSettings = { permission: string; roles: RoleSetting[] }

const path = (companyId: string, permission: string) =>
  `/api/v1/companies/${encodeURIComponent(companyId)}/role-permissions/${encodeURIComponent(permission)}`

export const getRolePermissions = (companyId: string, permission: string, signal?: AbortSignal) =>
  api<RolePermissionSettings>(path(companyId, permission), { signal })

export const updateRolePermissions = (companyId: string, permission: string, roles: RoleSetting[]) =>
  api<RolePermissionSettings>(path(companyId, permission), { method: 'PUT', body: JSON.stringify({ roles }) })

/** 회사 역할별 작업 권한 (백엔드 초기 정책, 조회 전용) */
export type RoleActions = { role: string; permissions: string[]; policyProvisional: boolean }

export const getRoleActions = (role: string, signal?: AbortSignal) =>
  api<RoleActions>(`/api/v1/roles/${encodeURIComponent(role)}/permissions`, { signal })
