/* 프로젝트 (A파트) — 설계 앱(App)의 프로젝트 홈·생성용. 로그인 JWT + X-Company-Id로 호출한다.
 * AI 분석 화면(Live*)은 api/workflow.ts를 따로 쓴다. */
import { api, allPages, apiDownload, jsonBody } from '../../../shared/api/client'

export type ProjectStatus = 'PREPARING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
export type ProjectListItem = {
  projectId: string; projectName: string; customerName: string; companyRoleName: string | null; pmName: string | null
  contractAmount: number | null; projectCurrency: string; startDate: string | null; endDate: string | null
  expectedDelayDays: number | null; changeRequestCount: number; needsReviewCount: number | null
  cumulativeImpact: { additionalMd: number | null; additionalAmount: number | null; scheduleImpactDays: number | null } | null
  projectStatus: ProjectStatus; myProjectRole: string | null
  contractType?: 'FIXED_PRICE' | 'TIME_AND_MATERIAL'
  favorite?: boolean
  lastViewedAt?: string | null
  openChangeRequestCount?: number
  currentBaseline?: { baselineId:string;baselineVersionNo:number;baselineEffectiveDate:string } | null
}

/** 회사의 전체 프로젝트 (내 프로젝트 여부는 myProjectRole로 구분). 목록 화면이 필터를 직접 하므로 모든 페이지를 받는다 */
export const listProjects = (signal?: AbortSignal) => allPages<ProjectListItem>('/api/v1/projects?scope=ALL', signal)

/** 조회 범위 — ALL: 회사 전체, MINE: 내가 프로젝트 멤버인 프로젝트 */
export type ProjectScope = 'ALL' | 'MINE'
/** 목록 탭 — IN_PROGRESS: 준비 중·진행 중, COMPLETED: 완료, ALL: 취소 포함 전체 */
export type ProjectListTab = 'IN_PROGRESS' | 'COMPLETED' | 'ALL' | 'NEEDS_REVIEW' | 'FAVORITES'
export type ProjectListSort = 'RECENTLY_VIEWED' | 'DEADLINE_ASC'
export type ProjectContractType = 'FIXED_PRICE' | 'TIME_AND_MATERIAL'
export type ProjectHomeRequest = { projectId: string; changeRequestId: string; title: string; assignedToMe: boolean; needsReview: boolean; needsReanalysis: boolean }
export type ProjectHomeAttention = { available: boolean; needsReviewProjects: number | null; assignedReviewRequests: number | null; reanalysisRequests: number | null; requests: ProjectHomeRequest[] }
/** A-02 목록 응답 — 탭별 건수와 페이지. 검색·필터와 무관한 전체 건수는 여기서 받는다 */
export type ProjectListResponse = {
  tabCounts: { inProgress: number; completed: number; all: number; needsReview?: number; favorites?: number }
  attention?: ProjectHomeAttention
  content: ProjectListItem[]
  page: number; size: number; totalElements: number; totalPages: number
}
/** 홈 화면 조회 조건. 조건은 서버가 적용하고 화면은 결과만 그린다 */
export type ProjectListQuery = {
  scope?: ProjectScope
  tab?: ProjectListTab
  contractType?: ProjectContractType
  sort?: ProjectListSort
  /** 고객사 (정확히 일치) */
  customerName?: string
  /** 기간 (yyyy-MM). 그 달과 프로젝트 기간이 겹치면 포함 */
  period?: string
  /** 프로젝트명·고객사 검색 (대소문자 무시) */
  keyword?: string
  page?: number
  size?: number
}
const queryOf = (values: ProjectListQuery) => {
  const params = new URLSearchParams()
  Object.entries(values).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== '') params.set(key, String(value)) })
  const text = params.toString()
  return text ? `?${text}` : ''
}
/** A-02 프로젝트 목록 — 탭·고객사·기간·검색을 서버에 넘겨 한 페이지씩 받는다 */
export const getProjectList = (values: ProjectListQuery = {}, signal?: AbortSignal) =>
  api<ProjectListResponse>(`/api/v1/projects${queryOf(values)}`, { signal })
/** 고객사 필터 목록 — 조회 범위 안 프로젝트의 고객사 (이름순) */
export type CustomerListResponse = { customers: { customerName: string; projectCount: number }[] }
export const getCustomers = (scope: ProjectScope = 'ALL', signal?: AbortSignal) =>
  api<CustomerListResponse>(`/api/v1/projects/customers${queryOf({ scope })}`, { signal })
/** A-05 목록 CSV 내보내기 — 목록과 같은 조건(페이지 제외)으로 전체를 받는다 */
export const exportProjects = (values: Omit<ProjectListQuery, 'page' | 'size'> = {}) =>
  apiDownload(`/api/v1/projects/export${queryOf({ ...values })}`)

export type RateCardIssue = { code: string; message: string }
export type ProjectDetailData = {
  projectId: string; projectName: string; customerName: string; contractType: string | null
  contractAmount: number | null; projectCurrency: string
  startDate?: string | null; endDate?: string | null
  projectDescription?: string | null
  currentBaseline: { baselineVersionNo: number } | null
  currentRateCard: { rateCardVersionId: string; rateCardVersionNo: number } | null
  rateCardIssue?: RateCardIssue | null
  summary: { agreedAmount: number | null; billedAmount: number | null; pendingBillingAmount: number | null } | null
}
export type RoleRateGrade = 'UNSPECIFIED' | 'JUNIOR' | 'MID' | 'SENIOR'
export type EstimateRoleRate = { roleRateId: string; jobRoleId: string; jobRoleCode: string; jobRoleName: string; grade?: RoleRateGrade; internalRate?: number | null; sellingRate?: number | null }
export type EstimateRateCard = { rateCardVersionId: string; rateCardVersionNo: number; hoursPerMd: number | null
  roleRates: EstimateRoleRate[]; rateEffectiveDate?: string; rateCurrency?: string; createdAt?: string
}
/** A-06 프로젝트 상세 전체 응답 — 개요 탭이 쓴다. 다른 파트 집계가 아직 연결되지 않은 값은 null (0과 구분) */
export type ProjectOverviewDetail = {
  projectId: string; projectName: string; customerName: string; companyRoleName: string | null
  /** 담당 PM (프로젝트 멤버 중 PM) */ projectManagers: { companyMemberId: string; memberName: string }[]
  contractAmount: number | null; contractType: 'FIXED_PRICE' | 'TIME_AND_MATERIAL'; projectStatus: ProjectStatus; startDate: string | null; endDate: string | null
  projectCurrency: string; createdAt: string; projectDescription?: string | null
  currentBaseline: { baselineId: string; baselineVersionNo: number; baselineEffectiveDate: string } | null
  currentRateCard: { rateCardVersionId: string; rateCardVersionNo: number } | null
  rateCardIssue?: RateCardIssue | null
  /** 누적 변경 영향 (추가 공수·추가 비용·일정 영향) */
  cumulativeImpact: { additionalMd: number | null; additionalAmount: number | null; scheduleImpactDays: number | null } | null
  /** 요청 현황 — 상태별 건수는 B·E 연결 전에는 null */
  requestStatus: { needsReview: number | null; internalReview: number | null; customerNegotiation: number | null; openCount: number; totalCount: number
    /** openCount를 변경 요청·문의·일정으로 나눈 수 (#147). 구 서버면 없다 */ openChangeCount?: number | null; openInquiryCount?: number | null } | null
  summary: { changeRequestCount: number; agreedAmount: number | null; billedAmount: number | null; pendingBillingAmount: number | null } | null
}
export type RateCardSummary = { rateCardVersionId: string; rateCardVersionNo: number; rateEffectiveDate: string; rateCurrency: string; roleCount: number; isCurrent: boolean; createdAt: string }
const projectPath = (id: string) => `/api/v1/projects/${encodeURIComponent(id)}`
export const getProjectDetail = (id: string, signal?: AbortSignal) => api<ProjectDetailData>(projectPath(id), { signal })
/** A-06 프로젝트 상세 전체 — 개요 탭 전용 (기존 화면의 getProjectDetail 계약은 그대로 둔다) */
export const getProjectOverview = (id: string, signal?: AbortSignal) => api<ProjectOverviewDetail>(projectPath(id), { signal })
export const listRateCards = (id: string, signal?: AbortSignal) =>
  allPages<RateCardSummary>(`${projectPath(id)}/rate-cards`, signal)
export const getEstimateRateCard = (id: string, versionId: string, signal?: AbortSignal) =>
  api<EstimateRateCard>(`${projectPath(id)}/rate-cards/${encodeURIComponent(versionId)}`, { signal })

/** 프로젝트 생성. 담당 PM을 비우면 만든 사람이 PM이 된다 (OWNER·관리자·PM만 생성 가능) */
export const createProject = (values: {
  projectName: string; customerName: string; companyRoleName?: string; startDate?: string; endDate?: string
  contractAmount?: number; pmCompanyMemberId?: string; contractType?: 'FIXED_PRICE' | 'TIME_AND_MATERIAL'; projectDescription?: string
}) => api<{ projectId: string; projectStatus: ProjectStatus }>('/api/v1/projects', jsonBody({
  projectName: values.projectName, customerName: values.customerName, companyRoleName: values.companyRoleName || null,
  startDate: values.startDate || null, endDate: values.endDate || null, contractAmount: values.contractAmount ?? null,
  pmCompanyMemberId: values.pmCompanyMemberId || null,
  contractType: values.contractType || 'FIXED_PRICE', projectDescription: values.projectDescription?.trim() || null,
}))

/** 프로젝트 홈 상단 요약 카드. 다른 파트 기능이 아직 연결되지 않은 값은 null (0과 구분) */
export type ProjectSummary = {
  needsReview: { count: number | null; aiReviewCount: number | null; approvalCount: number | null }
  inProgress: { count: number | null; projectCount: number | null }
  negotiating: { count: number | null; awaitingReplyCount: number | null }
  unbilled: { currency: string; amount: number | null; billableCount: number | null }[]
}
/** mine=true면 내가 구성원인 프로젝트만 집계 (scope=MINE). 기본은 회사 전체 */
export const getProjectSummary = (mine: boolean, signal?: AbortSignal) => api<ProjectSummary>(`/api/v1/projects/summary?scope=${mine ? 'MINE' : 'ALL'}`, { signal })


/** 개인 즐겨찾기는 프로젝트 내용 수정 권한과 별도로 저장한다. */
export const setProjectFavorite = (id: string, favorite: boolean) =>
  api<void>(`${projectPath(id)}/favorite`, { method: favorite ? 'PUT' : 'DELETE' })
/** 실제 프로젝트 상세 열람 시각을 서버에 저장한다. */
export const recordProjectView = (id: string) => api<void>(`${projectPath(id)}/views`, { method: 'POST' })

/** 프로젝트 상태는 해당 프로젝트 PM이 변경한다. 나머지 기본 정보는 수정하지 않는다. */
export const updateProjectStatus = (id: string, projectStatus: ProjectStatus) =>
  api<{ projectId: string; projectStatus: ProjectStatus }>(projectPath(id), { method: 'PATCH', body: JSON.stringify({ projectStatus }) })

/** A-07: 생략한 필드는 유지한다. 금액은 소수 정밀도 보존을 위해 십진 문자열로 보낸다. */
export type ProjectUpdateInput = {
  projectName?: string; customerName?: string; companyRoleName?: string
  contractAmount?: string; contractType?: 'FIXED_PRICE' | 'TIME_AND_MATERIAL'
  startDate?: string; endDate?: string; projectCurrency?: string
}
export type ProjectUpdated = Pick<ProjectOverviewDetail, 'projectId' | 'projectName' | 'customerName' | 'companyRoleName' | 'contractAmount' | 'contractType' | 'startDate' | 'endDate' | 'projectCurrency' | 'projectStatus'>
export const updateProject = (id: string, changes: ProjectUpdateInput) =>
  api<ProjectUpdated>(projectPath(id), { method: 'PATCH', body: JSON.stringify(changes) })
