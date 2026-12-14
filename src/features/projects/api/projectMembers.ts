import { api, jsonBody } from '../../../shared/api/client'

export type ProjectMemberRole = 'PM' | 'MEMBER' | 'VIEWER'
export type ProjectMember = {
  projectMemberId: string; projectId: string; companyMemberId: string; userId: string | null
  memberName: string; memberEmail: string; companyMemberRole: string; memberStatus: string; projectRole: string
}
const path = (projectId: string) => `/api/v1/projects/${encodeURIComponent(projectId)}/members`
export const listProjectMembers = (projectId: string, signal?: AbortSignal) => api<ProjectMember[]>(path(projectId), { signal })
export const addProjectMember = (projectId: string, companyMemberId: string, projectRole: ProjectMemberRole) =>
  api<ProjectMember>(path(projectId), jsonBody({ companyMemberId, projectRole }))
export const projectRoleName = (role: string) => ({ PM: '프로젝트 관리자', PROJECT_MANAGER: '프로젝트 관리자', MEMBER: '구성원', DEVELOPER: '개발자', APPROVER: '승인자', VIEWER: '읽기 전용' })[role] || role
