/* 새 디자인 프로젝트 상세 (실서비스). 개요·요청은 새 디자인으로 그리고, 새 디자인에 아직 없는 기존 기능(작업·일정, 예산·정산, 멤버)은
 * 기존 탭 화면을 그대로 연다. 서버가 지원하지 않는 탭은 '준비 중'으로 두고 예시 값으로 채우지 않는다 */
import { useEffect, useState, type ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import type { Project } from '../../shared/types/domain'
import type { CompanyMembership } from '../auth/api/auth'
import { getProjectOverview, type ProjectOverviewDetail } from '../projects/api/projects'
import { listChangeRequests, type ChangeRequestListItem } from '../requests/api/changeRequests'
import { statusLabel, isOpenRequest } from '../requests/statusLabel'
import { REQUEST_KIND_LABELS, kindOf } from '../requests/requestKind'
import { ProjectWorkTab } from '../projects/ProjectWorkTab'
import { ProjectBudgetTab } from '../projects/ProjectBudgetTab'
import { ProjectMembersTab } from '../projects/ProjectMembersTab'
import { UtButton, UtSegment, UtTabs } from '../../demo/ut56/ui'
import { Metric, PageHeader, SectionHead, StateBox, Tag } from '../../demo/ut56/projects/ui'
import { countLabel, deadlineLabel, money, periodLabel, STATUS_LABEL, yearDate } from './model'

export type LiveTab = 'overview' | 'requests' | 'opportunities' | 'proposal' | 'budget' | 'docs' | 'tasks' | 'members'
export const LIVE_TABS: { id: LiveTab; label: string }[] = [
  { id: 'overview', label: '개요' }, { id: 'requests', label: '요청' }, { id: 'opportunities', label: '기회' }, { id: 'proposal', label: '제안·합의' },
  { id: 'budget', label: '예산·정산' }, { id: 'docs', label: '문서·기준선' }, { id: 'tasks', label: '작업·일정' }, { id: 'members', label: '멤버' },
]
export const parseLiveTab = (value: string | null | undefined): LiveTab => LIVE_TABS.some((tab) => tab.id === value) ? value as LiveTab : value === 'work' ? 'tasks' : 'overview'

export type ProjectDetailLiveProps = {
  project: Project
  company?: CompanyMembership
  live: boolean
  canManage: boolean
  isProjectPm: boolean
  initialTab?: string | null
  onHome: () => void
  onOpenRequest: (projectId: string, requestId: string) => void
  /** 문서·기준선 관리 화면(기존) */
  onDocs: () => void
  /** 요청 휴지통·제외 메일·직접 등록 등 기존 요청 관리 화면 */
  onManageRequests: () => void
}

type Load<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: T }
function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, deps: unknown[]) {
  const [value, setValue] = useState<Load<T>>({ state: 'loading' })
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setValue({ state: 'loading' })
    load(controller.signal).then((data) => setValue({ state: 'ready', data })).catch((error) => { if (!controller.signal.aborted) setValue({ state: 'error', message: errorMessage(error) }) })
    return () => controller.abort()
  }, [...deps, retry]) // eslint-disable-line react-hooks/exhaustive-deps
  return [value, () => setRetry((current) => current + 1)] as const
}

const unknown = '확인 못 함'
const reqTitle = (request: ChangeRequestListItem) => request.aiTitle || request.title || request.crNumber
const shortDay = (iso?: string | null) => iso ? `${+iso.slice(5, 7)}. ${+iso.slice(8, 10)}.` : '-'

export function ProjectDetailLive(props: ProjectDetailLiveProps) {
  const { project, live, initialTab, onHome } = props
  const [tab, setTab] = useState<LiveTab>(parseLiveTab(initialTab))
  const [overview, retryOverview] = useLoad((signal) => getProjectOverview(project.id, signal), [project.id])
  const [requests, retryRequests] = useLoad((signal) => listChangeRequests(project.id, signal), [project.id])
  const selectTab = (next: LiveTab) => {
    setTab(next)
    window.history.replaceState(window.history.state, '', `#/project?${new URLSearchParams({ project: project.id, tab: next })}`)
  }
  const detail = overview.state === 'ready' ? overview.data : null
  const name = detail?.projectName || project.name
  const pms = detail?.projectManagers.map((pm) => pm.memberName).join(', ')
  return <>
    <PageHeader crumbs={[{ label: '프로젝트', onClick: onHome }, { label: name }]} title={name}
      desc={detail ? `${detail.customerName} · ${pms ? `PM ${pms}` : '담당 PM 없음'} · ${detail.currentBaseline ? `현재 기준선 v${detail.currentBaseline.baselineVersionNo}` : '기준선 없음'}` : project.client} />
    <UtTabs label="프로젝트 상세" value={tab} tabs={LIVE_TABS} onChange={selectTab} />
    <div role="tabpanel" aria-label={LIVE_TABS.find((item) => item.id === tab)?.label} className="utp-live-panel">
      {tab === 'overview' && <OverviewLive overview={overview} requests={requests} onRetry={retryOverview} onTab={selectTab} onOpenRequest={(id) => props.onOpenRequest(project.id, id)} />}
      {tab === 'requests' && <RequestsLive requests={requests} onRetry={retryRequests} onOpen={(id) => props.onOpenRequest(project.id, id)} onManage={props.onManageRequests} />}
      {tab === 'opportunities' && <NotReady title="제안 기회" desc="제안 기회를 저장·조회하는 서버 기능이 아직 없어요. 요청 분석에서 AI가 짚은 후보는 요청 화면에서 확인해요." />}
      {tab === 'proposal' && <NotReady title="제안·합의" desc="프로젝트 단위로 제안·견적·합의를 모아 보는 서버 기능이 아직 없어요. 요청별 산정·견적·합의는 요청을 열어 진행해요."
        action={<UtButton size="sm" onClick={() => selectTab('requests')}>요청 목록 보기</UtButton>} />}
      {tab === 'docs' && <DocsLive overview={detail} onDocs={props.onDocs} />}
      {tab === 'budget' && <Legacy><ProjectBudgetTab projectId={project.id} live={live} canManage={props.canManage} onOverview={() => selectTab('overview')} onRequests={() => selectTab('requests')} onDocs={props.onDocs} /></Legacy>}
      {tab === 'tasks' && <WorkLive project={{ ...project, name, start: detail?.startDate || project.start, end: detail?.endDate || project.end }} live={live} canEdit={live && props.isProjectPm} />}
      {tab === 'members' && <Legacy><ProjectMembersTab projectId={project.id} live={live} company={props.company} /></Legacy>}
    </div>
  </>
}

/** 새 디자인이 아직 없는 기존 탭 화면. 기능이 빠지지 않도록 그대로 연다 */
const Legacy = ({ children }: { children: ReactNode }) => <div className="utp-legacy wv-pd-content">{children}</div>

function NotReady({ title, desc, action }: { title: string; desc: string; action?: ReactNode }) {
  return <section className="ut-section utp-section"><SectionHead title={title} />
    <div className="ut-table-wrap"><div className="ut-state restricted" role="status"><strong>준비 중이에요</strong><p>{desc}</p>{action}</div></div></section>
}

function OverviewLive({ overview, requests, onRetry, onTab, onOpenRequest }: { overview: Load<ProjectOverviewDetail>; requests: Load<ChangeRequestListItem[]>; onRetry: () => void; onTab: (tab: LiveTab) => void; onOpenRequest: (id: string) => void }) {
  if (overview.state === 'loading') return <StateBox kind="loading" title="개요를 불러오고 있어요" />
  if (overview.state === 'error') return <div className="ut-table-wrap"><StateBox kind="error" title="개요를 불러오지 못했어요" desc={`다시 불러오기 전에는 값을 0으로 보지 않아요. ${overview.message}`} action="다시 불러오기" onAction={onRetry} /></div>
  const data = overview.data
  const status = data.requestStatus, impact = data.cumulativeImpact, summary = data.summary
  const open = requests.state === 'ready' ? requests.data.filter((item) => isOpenRequest(item.progressStatus)) : []
  return <>
    <section className="ut-section utp-section">
      <SectionHead title="요청 현황" desc={`서버 집계 · ${STATUS_LABEL[data.projectStatus]} · ${periodLabel(data.startDate, data.endDate)} · ${deadlineLabel(data)}`} />
      <div className="utp-metrics">
        <Metric label="열린 요청" value={status ? `${status.openCount}건` : unknown} muted={!status} desc={status?.openChangeCount != null ? `변경 ${status.openChangeCount} · 문의·일정 ${status.openInquiryCount ?? 0}` : `전체 ${status?.totalCount ?? '-'}건`} onClick={() => onTab('requests')} />
        <Metric label="확인 필요" value={countLabel(status?.needsReview) || unknown} muted={status?.needsReview == null} desc="담당자 판단이 남은 요청" />
        <Metric label="내부 검토" value={countLabel(status?.internalReview) || unknown} muted={status?.internalReview == null} desc="산정·견적 검토 중" />
        <Metric label="고객 협의" value={countLabel(status?.customerNegotiation) || unknown} muted={status?.customerNegotiation == null} desc="고객 응답 대기" />
      </div>
    </section>
    <section className="ut-section utp-section">
      <SectionHead title="누적 변경 영향과 금액" desc="합의된 변경 기준 서버 집계 · 집계 전이거나 볼 권한이 없으면 0이 아니라 '확인 못 함'이에요" />
      <div className="utp-metrics">
        <Metric label="추가 공수" value={impact?.additionalMd != null ? `${impact.additionalMd} MD` : unknown} muted={impact?.additionalMd == null} />
        <Metric label="추가 금액" value={money(impact?.additionalAmount ?? null, data.projectCurrency) || unknown} muted={impact?.additionalAmount == null} />
        <Metric label="일정 영향" value={impact?.scheduleImpactDays != null ? `${impact.scheduleImpactDays}일` : unknown} muted={impact?.scheduleImpactDays == null} />
        <Metric label="청구 대기" value={money(summary?.pendingBillingAmount ?? null, data.projectCurrency) || unknown} muted={summary?.pendingBillingAmount == null} desc={`합의 ${money(summary?.agreedAmount ?? null, data.projectCurrency) || unknown} · 청구 ${money(summary?.billedAmount ?? null, data.projectCurrency) || unknown}`} onClick={() => onTab('budget')} />
      </div>
    </section>
    <section className="ut-section utp-section">
      <SectionHead title="최근 열린 요청" count={requests.state === 'ready' ? open.length : undefined}>
        <button type="button" className="utp-link" onClick={() => onTab('requests')}>요청 탭에서 모두 보기</button>
      </SectionHead>
      {requests.state === 'ready' ? (open.length ? <div className="ut-table-wrap"><table className="ut-table utp-table"><tbody>{open.slice(0, 5).map((request) =>
        <tr key={request.changeRequestId} className="clickable" onClick={() => onOpenRequest(request.changeRequestId)}>
          <td><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); onOpenRequest(request.changeRequestId) }}>{reqTitle(request)}</button><small>{request.crNumber} · {REQUEST_KIND_LABELS[kindOf(request.requestKind)]}</small></td>
          <td className="nowrap"><Tag tone={request.progressStatus === 'RECEIVED' ? 'warning' : 'neutral'}>{statusLabel(request.progressStatus)}</Tag></td>
          <td className="nowrap muted">{shortDay(request.receivedAt || request.createdAt)} 접수</td>
        </tr>)}</tbody></table></div>
        : <div className="ut-table-wrap"><StateBox kind="empty" title="열린 요청이 없어요" desc="끝나지 않은 요청이 0건이에요." /></div>)
        : requests.state === 'error' ? <div className="ut-table-wrap"><StateBox kind="error" title="요청을 불러오지 못했어요" desc={requests.message} /></div> : <StateBox kind="loading" title="요청을 불러오고 있어요" />}
    </section>
    <section className="ut-section utp-section">
      <SectionHead title="기준과 단가" />
      <div className="utp-metrics three">
        <Metric label="현재 기준선" value={data.currentBaseline ? `v${data.currentBaseline.baselineVersionNo}` : '없음'} muted={!data.currentBaseline} desc={data.currentBaseline ? `${yearDate(data.currentBaseline.baselineEffectiveDate)} 적용` : '문서·기준선에서 등록해요'} onClick={() => onTab('docs')} />
        <Metric label="적용 단가표" value={data.currentRateCard ? `v${data.currentRateCard.rateCardVersionNo}` : '없음'} muted={!data.currentRateCard} desc={data.rateCardIssue?.message || '단가 값은 권한이 있는 사람만 봐요'} />
        <Metric label="계약 금액" value={money(data.contractAmount, data.projectCurrency) || unknown} muted={data.contractAmount === null} desc={data.contractType === 'TIME_AND_MATERIAL' ? '실비 정산' : '정액'} />
      </div>
    </section>
  </>
}

type RequestFilter = 'open' | 'all'
function RequestsLive({ requests, onRetry, onOpen, onManage }: { requests: Load<ChangeRequestListItem[]>; onRetry: () => void; onOpen: (id: string) => void; onManage: () => void }) {
  const [filter, setFilter] = useState<RequestFilter>('open')
  const rows = requests.state === 'ready' ? requests.data.filter((item) => filter === 'all' || isOpenRequest(item.progressStatus)) : []
  return <section className="ut-section utp-section">
    <SectionHead title="요청" count={requests.state === 'ready' ? rows.length : undefined} desc="요청을 누르면 요청 분석에서 원문·AI 결과·담당자 판단을 봐요">
      <UtButton size="sm" onClick={onManage}><ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />요청 등록·휴지통·제외 메일</UtButton>
    </SectionHead>
    <UtSegment label="요청 범위" size="sm" value={filter} options={[{ id: 'open', label: '열린 요청' }, { id: 'all', label: '전체' }] as { id: RequestFilter; label: string }[]} onChange={setFilter} />
    <div className="ut-table-wrap"><div className="utp-table-scroll"><table className="ut-table utp-table">
      <thead><tr><th>요청</th><th>종류</th><th>상태</th><th>담당자 판단</th><th>산정</th><th>접수</th></tr></thead>
      {requests.state === 'ready' && <tbody>{rows.map((request) => {
        const pm = request.scopeSummary?.pm
        return <tr key={request.changeRequestId} className="clickable" onClick={() => onOpen(request.changeRequestId)}>
          <td style={{ minWidth: 240 }}><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); onOpen(request.changeRequestId) }}>{reqTitle(request)}</button><small>{request.crNumber}{request.requester ? ` · ${request.requester}` : ''}</small></td>
          <td className="nowrap">{REQUEST_KIND_LABELS[kindOf(request.requestKind)]}</td>
          <td className="nowrap"><Tag tone={request.progressStatus === 'RECEIVED' ? 'warning' : request.progressStatus === 'CLOSED' ? 'success' : 'neutral'}>{statusLabel(request.progressStatus)}</Tag>{request.needsReanalysis && <small>재분석 필요</small>}</td>
          <td className="nowrap">{pm ? <><span className="strong">미판단 {pm.unjudged}</span><small>불명확 {pm.unclear} · 항목 {request.scopeSummary!.totalItems}</small></> : <span className="muted">분석 전</span>}</td>
          <td className="nowrap">{request.estimate ? <><span className="strong">{request.estimate.totalMd} MD</span><small>{request.estimate.confirmed ? '확정' : '초안'}</small></> : <span className="muted">산정 전</span>}</td>
          <td className="nowrap muted">{shortDay(request.receivedAt || request.createdAt)}</td>
        </tr>
      })}</tbody>}
    </table></div>
      {requests.state === 'loading' && <StateBox kind="loading" title="요청을 불러오고 있어요" />}
      {requests.state === 'error' && <StateBox kind="error" title="요청을 불러오지 못했어요" desc={`다시 불러오기 전에는 요청이 없다고 보지 않아요. ${requests.message}`} action="다시 불러오기" onAction={onRetry} />}
      {requests.state === 'ready' && !rows.length && <StateBox kind="empty" title={filter === 'open' ? '열린 요청이 없어요' : '요청이 없어요'} desc={filter === 'open' ? '끝나지 않은 요청이 0건이에요. 전체에서 끝난 요청을 볼 수 있어요.' : '이 프로젝트에 등록된 요청이 없어요.'} />}
    </div>
  </section>
}

function DocsLive({ overview, onDocs }: { overview: ProjectOverviewDetail | null; onDocs: () => void }) {
  return <section className="ut-section utp-section">
    <SectionHead title="기준선과 문서" desc="문서 등록·버전·기준선 만들기·보관함은 문서·기준선 관리 화면에서 해요">
      <UtButton size="sm" onClick={onDocs}><ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />문서·기준선 관리 열기</UtButton>
    </SectionHead>
    <div className="utp-metrics">
      <Metric label="현재 기준선" value={overview?.currentBaseline ? `v${overview.currentBaseline.baselineVersionNo}` : overview ? '없음' : unknown} muted={!overview?.currentBaseline}
        desc={overview?.currentBaseline ? `${yearDate(overview.currentBaseline.baselineEffectiveDate)} 적용 · AI 분석의 계약 근거` : '기준선이 없으면 AI 범위 분석을 시작할 수 없어요'} onClick={onDocs} />
    </div>
  </section>
}

function WorkLive({ project, live, canEdit }: { project: Project; live: boolean; canEdit: boolean }) {
  const [view, setView] = useState<'schedule' | 'linked'>('schedule')
  return <>
    <UtSegment label="작업·일정 보기" size="sm" value={view} options={[{ id: 'schedule', label: '일정' }, { id: 'linked', label: '연동 업무' }] as { id: 'schedule' | 'linked'; label: string }[]} onChange={setView} />
    <Legacy><ProjectWorkTab key={`${project.id}-${view}`} project={project} live={live} canEditSchedule={canEdit} view={view} /></Legacy>
  </>
}
