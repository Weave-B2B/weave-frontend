/* 프로젝트 안 화면의 공통 상단: GNB·경로·프로젝트 머리말(요약 카드)·1단 탭. 프로젝트 상세(개요·변경 요청)와 문서 화면이 함께 쓴다 */
import { useEffect, useState } from 'react'
import { CircleAlert, Inbox, Files, Calendar } from 'lucide-react'
import type { Project } from '../../shared/types/domain'
import { AppGnb, ProjectHeader, ProjectLnb, ProjectTabs, primaryTabLabel, type PrimaryTab } from '../../layouts/ProjectLayout'
import { getProjectOverview, type ProjectOverviewDetail } from './api/projects'
import { projectSchedule } from './projectSchedule'

const statusText = { PREPARING: '준비 중', IN_PROGRESS: '진행 중', COMPLETED: '완료', CANCELLED: '취소' } as const

/** 머리말에 쓰는 프로젝트 상세. detail을 넘기지 않으면(undefined) 연동 프로젝트일 때 직접 불러온다 */
export function useProjectOverviewDetail(projectId: string, live: boolean, given?: ProjectOverviewDetail | null) {
  const [loaded, setLoaded] = useState<ProjectOverviewDetail | null>(null)
  const own = given === undefined
  useEffect(() => {
    if (!own || !live) return
    const controller = new AbortController()
    getProjectOverview(projectId, controller.signal).then((value) => { if (!controller.signal.aborted) setLoaded(value) }).catch(() => {})
    return () => controller.abort()
  }, [own, live, projectId])
  return own ? loaded : given
}

/** 열린 요청 수. 서버가 나눠 주면 변경 요청과 문의·일정을 따로 (#147) */
function openRequestText(status: ProjectOverviewDetail['requestStatus'] | undefined, fallback: number | undefined) {
  if (status?.openChangeCount != null) return status.openInquiryCount ? `${status.openChangeCount}건 · 문의·일정 ${status.openInquiryCount}건` : `${status.openChangeCount}건`
  if (status?.openCount !== undefined) return `${status.openCount}건`
  return fallback === undefined ? '-' : `${fallback}건`
}

export function ProjectTop<S extends string>({ project, live, detail, tab, onTab, onHome, requestCount, attentionRequestCount, sub, subTabs = [], onSub }: {
  project: Project; live: boolean
  /** 프로젝트 상세가 이미 불러온 값. 없으면 이 부품이 불러온다 */ detail?: ProjectOverviewDetail | null
  tab: PrimaryTab; onTab: (tab: PrimaryTab) => void; onHome: () => void
  /** 미리보기(데모)에서 열린 변경 요청 수 */ requestCount?: number
  /** 개요에서 확인한 요청 기준 건수. 항목별 작업 수와 구분한다. */ attentionRequestCount?: number | null
  sub?: S; subTabs?: { id: S; label: string }[]; onSub?: (sub: S) => void
}) {
  const header = useProjectOverviewDetail(project.id, live, detail)
  const start = header ? header.startDate || '' : project.start
  const end = header ? header.endDate || '' : project.end
  const due = projectSchedule(start, end).remaining
  const baseline = header ? header.currentBaseline?.baselineVersionNo ?? null : project.stats?.currentBaselineVersionNo
  const metrics = [
    { label: '열린 변경 요청', value: live ? openRequestText(header?.requestStatus, project.stats?.openRequestCount) : `${requestCount ?? project.requests.length}건`, icon: Inbox },
    { label: '지금 처리할 일', value: attentionRequestCount == null ? '-' : `요청 ${attentionRequestCount}건`, icon: CircleAlert },
    { label: '현재 기준선', value: live ? (baseline === undefined ? '-' : baseline === null ? '없음' : `V${baseline}`) : project.baselineNo ? `V${project.baselineNo}` : '없음', icon: Files },
    { label: '마감까지', value: due === null ? '-' : due < 0 ? `${-due}일 지남` : `${due}일`, icon: Calendar },
  ]
  const contract = header?.contractType === 'TIME_AND_MATERIAL' ? '준위임 계약' : header?.contractType === 'FIXED_PRICE' ? '도급 계약' : primaryTabLabel(tab)
  return <div className="wv-pd-top">
    <AppGnb onBack={onHome} projectId={project.id} />
    <ProjectLnb path={[header?.customerName || project.client, contract]} onMembers={() => onTab('members')} />
    <ProjectHeader name={header?.projectName || project.name} status={header ? statusText[header.projectStatus] : project.status} start={start} end={end} metrics={metrics} />
    <div className="wv-pd-gap" />
    <ProjectTabs tab={tab} onTab={onTab} sub={sub as S} subTabs={subTabs} onSub={onSub || (() => {})} />
  </div>
}
