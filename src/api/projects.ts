/* 프로젝트 (A파트) — 설계 앱(DesignApp)의 프로젝트 홈·생성용. 로그인 JWT + X-Company-Id로 호출한다.
 * AI 분석 화면(Live*)은 api/workflow.ts를 따로 쓴다. */
import { api, allPages, jsonBody } from './client'

export type ProjectStatus = 'PREPARING' | 'IN_PROGRESS' | 'COMPLETED'
export type ProjectListItem = {
  projectId: string; projectName: string; customerName: string; companyRoleName: string | null; pmName: string | null
  contractAmount: number | null; projectCurrency: string; startDate: string | null; endDate: string | null
  expectedDelayDays: number | null; changeRequestCount: number; needsReviewCount: number | null
  cumulativeImpact: { additionalMd: number | null; additionalAmount: number | null; scheduleImpactDays: number | null } | null
  projectStatus: ProjectStatus; myProjectRole: string | null
}

/** 회사의 전체 프로젝트 (내 프로젝트 여부는 myProjectRole로 구분). 목록 화면이 필터를 직접 하므로 모든 페이지를 받는다 */
export const listProjects = () => allPages<ProjectListItem>('/api/v1/projects?scope=ALL')

/** 프로젝트 생성. 담당 PM을 비우면 만든 사람이 PM이 된다 (OWNER·관리자·PM만 생성 가능) */
export const createProject = (values: {
  projectName: string; customerName: string; companyRoleName?: string; startDate?: string; endDate?: string
  contractAmount?: number; pmCompanyMemberId?: string
}) => api<{ projectId: string; projectStatus: ProjectStatus }>('/api/v1/projects', jsonBody({
  projectName: values.projectName, customerName: values.customerName, companyRoleName: values.companyRoleName || null,
  startDate: values.startDate || null, endDate: values.endDate || null, contractAmount: values.contractAmount ?? null,
  pmCompanyMemberId: values.pmCompanyMemberId || null,
}))

/** 프로젝트 홈 상단 요약 카드. 다른 파트 기능이 아직 연결되지 않은 값은 null (0과 구분) */
export type ProjectSummary = {
  needsReview: { count: number | null; aiReviewCount: number | null; approvalCount: number | null }
  inProgress: { count: number | null; projectCount: number | null }
  negotiating: { count: number | null; awaitingReplyCount: number | null }
  unbilled: { currency: string; amount: number | null; billableCount: number | null }[]
}
/** mine=true면 내가 구성원인 프로젝트만 집계 (scope=MINE). 기본은 회사 전체 */
export const getProjectSummary = (mine: boolean) => api<ProjectSummary>(`/api/v1/projects/summary?scope=${mine ? 'MINE' : 'ALL'}`)

