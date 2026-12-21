/* 새 디자인 프로젝트 상세 (실서비스). 개요·요청은 새 디자인으로 그리고, 새 디자인에 아직 없는 기존 기능(작업·일정, 예산·정산, 멤버)은
 * 기존 탭 화면을 그대로 연다. 서버가 지원하지 않는 탭은 '준비 중'으로 두고 예시 값으로 채우지 않는다 */
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import { ProjectAgreements } from '../zr-agreements/ProjectAgreements'
import { errorMessage } from '../../shared/api/client'
import type { Project } from '../../shared/types/domain'
import type { CompanyMembership } from '../auth/api/auth'
import { getProjectOverview, recordProjectView, type ProjectOverviewDetail } from '../projects/api/projects'
import { listChangeRequests, type ChangeRequestListItem } from '../requests/api/changeRequests'
import { statusLabel, isOpenRequest } from '../requests/statusLabel'
import { REQUEST_KIND_LABELS, kindOf } from '../requests/requestKind'
import { MembersLive } from './MembersLive'
import { UtButton, UtModal, UtSelect, UtTabs } from '../../demo/ut56/ui'
import { Metric, PageHeader, SectionHead, StateBox, Tag } from '../../demo/ut56/projects/ui'
import { DocsLive } from './DocsLive'
import { ProjectEditDialog, useCanEditProject } from './ProjectEditDialog'
import { useProjectAccess } from '../projects/ProjectAccessNotice'
import { ProjectStatusSettings } from '../projects/ProjectStatusSettings'
import { moveRequestsToTrash } from './RequestManage'
import { RequestBins } from '../zr-request-analysis/RequestBins'
import { RequestCreateModal } from '../requests/RequestCreateModal'
import { BudgetLive, WorkLive } from './ExecutionLive'
import { AiActivityContext, AiActivityPanel } from '../ai-workspace/aiActivity'
import { buildLiveTasks } from '../zr-home/homeLive'
import { hashWithView } from '../documents/baselineDocsModel'
import { liveBillingSource, liveStage } from '../zr-billing/source'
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

const RUN_LABELS: Record<string, string> = { QUEUED: '대기 중', RUNNING: '진행 중', COMPLETED: '완료', FAILED: '실패', CANCELLED: '취소', WAITING_INPUT: '확인 질문 대기', WAITING_PM_REVIEW: '담당자 확인 필요', HELD: '담당자 확인 필요' }
/** 기존 개요와 같은 문구. 문의·일정 요청은 판단 확정이 없어 담당자 대기를 요청 상세와 같은 '담당자 확인 필요'로 보인다 */
const runLabel = (item: ChangeRequestListItem) => {
  const status = item.analysisRunStatus || ''
  if (kindOf(item.requestKind) === 'INQUIRY' && (status === 'HELD' || status === 'WAITING_PM_REVIEW')) return '담당자 확인 필요'
  return RUN_LABELS[status] || status
}

/** 문서·기준선 탭의 작업 공간(문서함 등)을 연다. DocsLive 가 popstate 로 따라온다 */
const openDocsView = (view: string) => { window.history.pushState(window.history.state, '', hashWithView(view)); window.dispatchEvent(new PopStateEvent('popstate')) }

export function ProjectDetailLive(props: ProjectDetailLiveProps) {
  const { project, live, initialTab, onHome } = props
  const [tab, setTab] = useState<LiveTab>(parseLiveTab(initialTab))
  // 뒤로가기·주소 이동으로 tab만 바뀌면 같은 화면에서 탭을 따라간다
  useEffect(() => {
    const sync = () => {
      const params = new URLSearchParams(window.location.hash.split('?')[1] || '')
      if (window.location.hash.startsWith('#/project') && params.get('project') === project.id) setTab(parseLiveTab(params.get('tab')))
    }
    window.addEventListener('hashchange', sync); window.addEventListener('popstate', sync)
    return () => { window.removeEventListener('hashchange', sync); window.removeEventListener('popstate', sync) }
  }, [project.id])
  // 최근 본 순 정렬의 근거 (기존 상세와 같이 열 때마다 기록한다)
  useEffect(() => { if (live) void recordProjectView(project.id).catch(() => undefined) }, [project.id, live])
  const [overview, retryOverview] = useLoad((signal) => getProjectOverview(project.id, signal), [project.id])
  const [requests, retryRequests] = useLoad((signal) => listChangeRequests(project.id, signal), [project.id])
  const selectTab = (next: LiveTab) => {
    setTab(next)
    window.history.replaceState(window.history.state, '', `#/project?${new URLSearchParams({ project: project.id, tab: next })}`)
  }
  const detail = overview.state === 'ready' ? overview.data : null
  const company = props.company
  const projectRole = company?.projects?.find((item) => item.projectId === project.id)?.projectRole
  // 기존 문서·기준선 화면과 같은 권한 규칙: 판단 근거는 PM 또는 회사 관리자(읽기 전용 제외), 문서 등록·삭제는 PM만
  const docsManage = { project: { id: project.id, name: detail?.projectName || project.name, client: detail?.customerName || project.client, start: project.start, end: project.end, status: project.status },
    live, memberName: company?.memberName || '', roleLabel: company && ['OWNER', 'ADMIN'].includes(company.memberRole) ? '관리자' : '멤버',
    canJudge: !live || (!!company && projectRole !== 'VIEWER' && (['OWNER', 'ADMIN', 'COMPANY_ADMIN'].includes(company.memberRole) || projectRole === 'PM')),
    canManageDocs: !live || projectRole === 'PM' }
  const name = detail?.projectName || project.name
  const canEditBasics = useCanEditProject(project.id)
  const [editing, setEditing] = useState(false)
  const access = useProjectAccess()
  // 기존 예산·정산과 같은 조건: 관리 권한 + 이 프로젝트 접근 정보 + 읽기 전용 아님
  const canPlan = live && props.canManage && access?.projectId === project.id && !access.readOnly
  const [planRequest, setPlanRequest] = useState(0)
  const [planRows, setPlanRows] = useState(0)
  const editBasics = canEditBasics && detail ? () => setEditing(true) : undefined
  const pms = detail?.projectManagers?.map((pm) => pm.memberName).join(', ')
  return <>
    <PageHeader crumbs={[{ label: '프로젝트', onClick: onHome }, { label: name, onClick: tab === 'overview' ? undefined : () => selectTab('overview') }, ...(tab === 'overview' ? [] : [{ label: LIVE_TABS.find((item) => item.id === tab)?.label || '' }])]} title={name}
      desc={detail ? `${detail.customerName} · ${pms ? `PM ${pms}` : '담당 PM 없음'} · ${detail.currentBaseline ? `현재 기준선 v${detail.currentBaseline.baselineVersionNo}` : '기준선 없음'}` : project.client}
      action={tab === 'budget' ? (canPlan ? <UtButton onClick={() => setPlanRequest((value) => value + 1)}>{planRows > 0 ? '정산 일정 수정' : '정산 일정 등록'}</UtButton> : undefined)
        : tab === 'docs' ? <><UtButton onClick={() => openDocsView('archive')}>문서함</UtButton><UtButton variant="primary" onClick={() => openDocsView('archive')}>문서 등록</UtButton></>
        : tab === 'tasks' ? <UtButton onClick={() => { window.location.hash = '/settings-integration' }}>연동 설정</UtButton>
        : tab === 'overview' && editBasics ? <UtButton onClick={editBasics}>기본 정보 수정</UtButton> : undefined} />
    {editing && detail && <ProjectEditDialog detail={detail} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); retryOverview() }} />}
    <UtTabs label="프로젝트 상세" value={tab} tabs={LIVE_TABS} onChange={selectTab} />
    <div role="tabpanel" aria-label={LIVE_TABS.find((item) => item.id === tab)?.label} className="utp-live-panel">
      {tab === 'overview' && <OverviewLive overview={overview} requests={requests} onRetry={retryOverview} onSaved={retryOverview} onTab={selectTab} onOpenRequest={(id) => props.onOpenRequest(project.id, id)} projectId={project.id} />}
      {tab === 'requests' && <RequestsLive projectId={project.id} projectName={project.name} canManage={props.canManage} requests={requests} onRetry={retryRequests} onOpen={(id) => props.onOpenRequest(project.id, id)} />}
      {tab === 'opportunities' && <NotReady title="제안 기회" desc="제안 기회를 저장·조회하는 서버 기능이 아직 없어요. 요청 분석에서 AI가 짚은 후보는 요청 화면에서 확인해요." />}
      {tab === 'proposal' && <ProjectAgreements projectId={project.id} onOpenRequest={(id) => props.onOpenRequest(project.id, id)} onDocs={() => selectTab('docs')} />}
      {tab === 'docs' && <DocsLive projectId={project.id} canManage={props.canManage} manage={docsManage} />}
      {tab === 'budget' && <BudgetLive projectId={project.id} detail={detail} detailError={overview.state === 'error' ? overview.message : undefined} start={detail?.startDate || null} live={live} canManage={props.canManage} onTab={selectTab} onDocs={props.onDocs} onEditBasics={editBasics} planRequest={planRequest} canPlan={canPlan} onPlanRows={setPlanRows} onBilling={(id, billingTab) => { window.location.hash = `/billing?${new URLSearchParams({ tab: billingTab, item: id, from: 'project' })}` }} />}
      {tab === 'tasks' && <WorkLive project={{ ...project, name, start: detail?.startDate || project.start, end: detail?.endDate || project.end }} start={detail?.startDate || null} live={live} canEditSchedule={live && props.isProjectPm} />}
      {tab === 'members' && <MembersLive projectId={project.id} live={live} company={props.company} />}
    </div>
  </>
}


function NotReady({ title, desc, action }: { title: string; desc: string; action?: ReactNode }) {
  return <section className="ut-section utp-section"><SectionHead title={title} />
    <div className="ut-table-wrap"><div className="ut-state restricted" role="status"><strong>준비 중이에요</strong><p>{desc}</p>{action}</div></div></section>
}

function OverviewLive({ overview, requests, onRetry, onSaved, onTab, onOpenRequest, projectId }: { overview: Load<ProjectOverviewDetail>; requests: Load<ChangeRequestListItem[]>; onRetry: () => void; onSaved: () => void; onTab: (tab: LiveTab) => void; onOpenRequest: (id: string) => void; projectId: string }) {
  /* 기존 개요의 'AI 작업' 카드: 요청별 최신 실행 상태와 AI 작업 현황(실행 이력) 패널 */
  const activity = useContext(AiActivityContext)
  const [activityOpen, setActivityOpen] = useState(false)
  /* 08-1 사업 상태 '청구 전 · 미입금': 정산 회차·청구서 조회(읽기)로 센다. undefined 불러오는 중, null 실패·권한 없음 */
  const [billing, setBilling] = useState<{ before: number; unpaid: number } | null | undefined>(undefined)
  useEffect(() => {
    const controller = new AbortController(); setBilling(undefined)
    liveBillingSource.load([projectId], controller.signal).then((value) => {
      if (controller.signal.aborted) return
      if (value.failures.length) { setBilling(null); return }
      setBilling(value.records.reduce((sum, record) => { const stage = liveStage(record); return stage === 'unpaid' ? { ...sum, unpaid: sum.unpaid + 1 } : stage === 'paid' ? sum : { ...sum, before: sum.before + 1 } }, { before: 0, unpaid: 0 }))
    }).catch(() => { if (!controller.signal.aborted) setBilling(null) })
    return () => controller.abort()
  }, [projectId])
  if (overview.state === 'loading') return <StateBox kind="loading" title="개요를 불러오고 있어요" />
  if (overview.state === 'error') return <div className="ut-table-wrap"><StateBox kind="error" title="개요를 불러오지 못했어요" desc={`다시 불러오기 전에는 값을 0으로 보지 않아요. ${overview.message}`} action="다시 불러오기" onAction={onRetry} /></div>
  const data = overview.data
  const status = data.requestStatus, impact = data.cumulativeImpact, summary = data.summary
  const aiRuns = requests.state === 'ready' ? requests.data.filter((item) => item.analysisRunStatus != null) : []
  const todo = requests.state === 'ready' ? buildLiveTasks(requests.data, undefined, '').todo : []
  return <>
    <section className="ut-section utp-section" aria-label="사업 상태">
      <SectionHead title="사업 상태" desc={`이 프로젝트 · ${periodLabel(data.startDate, data.endDate)} · 서버 집계`} />
      <div className="utp-metrics">
        <Metric label="프로젝트 상태" value={STATUS_LABEL[data.projectStatus]} desc={deadlineLabel(data)} />
        <Metric label="요청 대응 추가 합의" value={money(summary?.agreedAmount ?? null, data.projectCurrency) || unknown} muted={summary?.agreedAmount == null} desc="합의된 변경 금액 · 서버 집계" onClick={() => onTab('budget')} />
        <Metric label="무상 지원 실제 부담" value={unknown} muted desc="작업 기록 집계 서버 기능 준비 중" />
        <Metric label="청구 전 · 미입금" value={billing ? `${billing.before} · ${billing.unpaid}건` : unknown} muted={!billing}
          desc={billing === undefined ? '정산 회차와 청구서를 불러오는 중' : billing === null ? '청구 기록을 불러오지 못했거나 볼 권한이 없어요' : '정산 회차·청구서 기준'} onClick={() => onTab('budget')} />
      </div>
    </section>
    <section className="ut-section utp-section" aria-label="처리할 일">
      <SectionHead title="처리할 일" count={requests.state === 'ready' ? todo.length : undefined}>
        <button type="button" className="utp-link" onClick={() => onTab('requests')}>요청 탭에서 모두 보기</button>
      </SectionHead>
      {requests.state === 'ready' ? (todo.length ? <div className="ut-table-wrap"><table className="ut-table utp-table">
        <thead><tr><th>지금 할 일과 대상</th><th>접수</th><th>영향</th><th aria-label="열기" /></tr></thead>
        <tbody>{todo.slice(0, 5).map((task) =>
        <tr key={task.id} className="clickable" onClick={() => onOpenRequest(task.requestId)}>
          <td><span className="utp-row"><Tag tone={task.type === '요청 재판단' ? 'warning' : task.type === '요청 판단' ? 'brand' : 'neutral'}>{task.type}</Tag>
            <button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); onOpenRequest(task.requestId) }}>{task.title}</button></span><small>{task.target}</small></td>
          <td className="nowrap">{shortDay(task.at)}</td>
          <td className="muted">{task.detail}</td>
          <td className="nowrap"><UtButton size="sm" variant="ghost" onClick={(event) => { event.stopPropagation(); onOpenRequest(task.requestId) }}>열기</UtButton></td>
        </tr>)}</tbody></table></div>
        : <div className="ut-table-wrap"><StateBox kind="empty" title="지금 처리할 일이 없어요" desc="새 요청이 들어오거나 판단할 항목이 생기면 여기에 보여요." /></div>)
        : requests.state === 'error' ? <div className="ut-table-wrap"><StateBox kind="error" title="처리할 일을 불러오지 못했어요" desc={requests.message} /></div> : <StateBox kind="loading" title="처리할 일을 불러오고 있어요" />}
    </section>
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
      <SectionHead title="누적 변경 영향과 금액" desc="확정 요청 기준 추가 공수·금액·일정 집계는 서버 연결 준비 중이라 '확인 못 함'으로 보여요 · 합의된 금액은 위 '요청 대응 추가 합의'에서 봐요" />
      <div className="utp-metrics">
        <Metric label="추가 공수" value={impact?.additionalMd != null ? `${impact.additionalMd} MD` : unknown} muted={impact?.additionalMd == null} />
        <Metric label="추가 금액" value={money(impact?.additionalAmount ?? null, data.projectCurrency) || unknown} muted={impact?.additionalAmount == null} />
        <Metric label="일정 영향" value={impact?.scheduleImpactDays != null ? `${impact.scheduleImpactDays}일` : unknown} muted={impact?.scheduleImpactDays == null} />
        <Metric label="청구 대기" value={money(summary?.pendingBillingAmount ?? null, data.projectCurrency) || unknown} muted={summary?.pendingBillingAmount == null} desc={`합의 ${money(summary?.agreedAmount ?? null, data.projectCurrency) || unknown} · 청구 ${money(summary?.billedAmount ?? null, data.projectCurrency) || unknown}`} onClick={() => onTab('budget')} />
      </div>
    </section>
    <section className="ut-section utp-section" aria-label="AI 작업">
      <SectionHead title="AI 작업" count={requests.state === 'ready' ? aiRuns.length : undefined} desc="요청별 최신 실행 상태예요 · 전체 실행 이력은 AI 작업 현황에서 봐요">
        <UtButton size="sm" onClick={() => setActivityOpen(true)}>AI 작업 현황</UtButton>
      </SectionHead>
      {requests.state === 'ready' ? (aiRuns.length ? <div className="ut-table-wrap"><table className="ut-table utp-table"><tbody>{aiRuns.slice(0, 5).map((request) =>
        <tr key={request.changeRequestId}>
          <td><strong>{reqTitle(request)}</strong><small>{request.crNumber}</small></td>
          <td className="nowrap"><Tag tone={request.analysisRunStatus === 'FAILED' ? 'danger' : request.analysisRunStatus === 'COMPLETED' ? 'neutral' : 'warning'}>{runLabel(request)}</Tag></td>
          <td className="nowrap"><UtButton size="sm" onClick={() => activity.open(data.projectId, request.changeRequestId, 'runs')}>실행 보기</UtButton></td>
        </tr>)}</tbody></table></div>
        : <div className="ut-table-wrap"><StateBox kind="empty" title="AI 실행 기록이 있는 요청이 없어요" desc="요청에서 AI 분석을 시작하면 여기에 최신 상태가 보여요." /></div>)
        : requests.state === 'error' ? <div className="ut-table-wrap"><StateBox kind="error" title="AI 작업 상태를 불러오지 못했어요" desc={requests.message} /></div> : <StateBox kind="loading" title="AI 작업 상태를 불러오고 있어요" />}
      {activityOpen && <AiActivityPanel projectId={data.projectId} onClose={() => setActivityOpen(false)} />}
    </section>
    <section className="ut-section utp-section" aria-label="프로젝트 정보">
      <SectionHead title="프로젝트 정보" desc="기본 정보 수정(페이지 머리 오른쪽)과 상태 변경은 이 프로젝트의 PM만 할 수 있어요" />
      <div className="utp-info-grid">
        <dl className="utp-dl">
          <dt>고객</dt><dd>{data.customerName}{data.companyRoleName ? ` · ${data.companyRoleName}` : ''}</dd>
          <dt>계약 기간</dt><dd>{periodLabel(data.startDate, data.endDate)}</dd>
          <dt>계약 방식</dt><dd>{data.contractType === 'TIME_AND_MATERIAL' ? '실비 정산' : '정액'}</dd>
          <dt>담당 PM</dt><dd>{data.projectManagers.map((pm) => pm.memberName).join(', ') || '없음'}</dd>
          {data.projectDescription && <><dt>설명</dt><dd>{data.projectDescription}</dd></>}
        </dl>
        <div className="utp-legacy-inline"><ProjectStatusSettings key={`${data.projectId}:${data.projectStatus}`} projectId={data.projectId} status={data.projectStatus} onSaved={onSaved} /></div>
      </div>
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

type RequestFilter = string
/** 08-2-8 휴지통으로 옮기기 확인. 기본 초점은 취소 */
function MoveConfirm({ count, onCancel, onConfirm }: { count: number; onCancel: () => void; onConfirm: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => { document.querySelector<HTMLButtonElement>('.utp-move-cancel')?.focus() }, [])
  return <UtModal title={`요청 ${count}건을 휴지통으로 옮길까요?`} onClose={onCancel} width={560}
    footer={<><button ref={cancel} type="button" className="ut-button secondary utp-move-cancel" onClick={onCancel}>취소</button><UtButton variant="danger" onClick={onConfirm}>휴지통으로 옮기기</UtButton></>}>
    <div className="utp-modal-stack">
      <p className="utp-muted">요청, 항목, 판단 기록은 지우지 않아요. 휴지통에서 언제든 복원할 수 있어요.</p>
      <div className="lra-notice info" role="note"><Info size={20} strokeWidth={1.5} aria-hidden="true" /><div><strong>제안·합의에 쓰인 요청은 옮기지 않아요</strong><p>해당 요청은 요청 목록에 그대로 남아요.</p></div></div>
    </div>
  </UtModal>
}
function RequestsLive({ projectId, projectName, canManage, requests, onRetry, onOpen }: { projectId: string; projectName: string; canManage: boolean; requests: Load<ChangeRequestListItem[]>; onRetry: () => void; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<RequestFilter>('open')
  const [order, setOrder] = useState<'newest' | 'oldest'>('newest')
  const [bin, setBin] = useState<'trash' | 'dismissed' | null>(null)
  const [checked, setChecked] = useState<string[]>([])
  const [creating, setCreating] = useState(false)
  const [moving, setMoving] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null)
  const [confirming, setConfirming] = useState(false)
  const at = (item: ChangeRequestListItem) => item.receivedAt || item.createdAt || ''
  const rows = requests.state === 'ready' ? requests.data
    .filter((item) => filter === 'all' || (filter === 'open' ? isOpenRequest(item.progressStatus) : item.progressStatus === filter))
    .sort((a, b) => order === 'newest' ? at(b).localeCompare(at(a)) : at(a).localeCompare(at(b))) : []
  const statuses = requests.state === 'ready' ? [...new Set(requests.data.map((item) => item.progressStatus))] : []
  const toggle = (id: string) => setChecked(checked.includes(id) ? checked.filter((item) => item !== id) : [...checked, id])
  const allChecked = rows.length > 0 && rows.every((row) => checked.includes(row.changeRequestId))
  const toTrash = async () => {
    const targets = checked.filter((id) => rows.some((row) => row.changeRequestId === id))
    if (!targets.length || moving) return
    setConfirming(false); setMoving(true)
    const done = await moveRequestsToTrash(projectId, targets)
    setMoving(false); setChecked([])
    // 08-2-9·10: 건수는 서버가 성공으로 돌려준 id 기준
    setNotice(done.length === targets.length ? { tone: 'success', text: `요청 ${done.length}건을 휴지통으로 옮겼어요. 휴지통에서 복원할 수 있어요.` }
      : { tone: 'warning', text: `요청 ${done.length}건을 휴지통으로 옮겼어요. ${targets.length - done.length}건은 옮기지 못했어요. 제안·합의에 쓰인 요청은 옮길 수 없어요.` })
    onRetry()
  }
  return <section className="ut-section utp-section">
    <SectionHead title="요청" count={requests.state === 'ready' ? rows.length : undefined} desc="요청을 누르면 요청 분석에서 원문·AI 결과·담당자 판단을 봐요">
      <UtButton size="sm" onClick={() => setBin('dismissed')}>제외된 메일</UtButton>
      <UtButton size="sm" onClick={() => setBin('trash')}>휴지통</UtButton>
      <UtButton size="sm" onClick={() => setCreating(true)}>요청 등록</UtButton>
    </SectionHead>
    {notice && <p className={`zr-inline-note ${notice.tone} utp-request-notice`} role="status">{notice.tone === 'success' ? <CheckCircle2 size={16} strokeWidth={1.5} aria-hidden="true" /> : <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />}{notice.text}</p>}
    <div className="utp-row">
      <UtSelect label="상태" prefix="상태" value={filter} align="left" options={[{ id: 'open', label: '열린 요청' }, { id: 'all', label: '전체' }, ...statuses.map((id) => ({ id, label: statusLabel(id) }))]} onChange={(next) => { setFilter(next); setChecked([]) }} />
      <UtSelect label="정렬" prefix="정렬" value={order} align="left" options={[{ id: 'newest', label: '받은 순 (최근)' }, { id: 'oldest', label: '받은 순 (오래된)' }] as { id: 'newest' | 'oldest'; label: string }[]} onChange={setOrder} />
      <span className="utp-grow" />
      {checked.length > 0 && <><span className="utp-muted">{checked.length}건 선택</span>
        <UtButton size="sm" variant="danger" disabled={moving} onClick={() => setConfirming(true)}>{moving ? '옮기는 중' : '휴지통으로 옮기기'}</UtButton></>}
    </div>
    <div className="ut-table-wrap"><div className="utp-table-scroll"><table className="ut-table utp-table">
      <thead><tr><th className="utp-check"><input type="checkbox" aria-label="보이는 요청 모두 선택" ref={(el) => { if (el) el.indeterminate = !allChecked && rows.some((row) => checked.includes(row.changeRequestId)) }} checked={allChecked} onChange={() => setChecked(allChecked ? [] : rows.map((row) => row.changeRequestId))} /></th><th>요청</th><th>상태</th><th>항목</th><th>받은 때</th></tr></thead>
      {requests.state === 'ready' && <tbody>{rows.map((request) => {
        const pm = request.scopeSummary?.pm
        return <tr key={request.changeRequestId} className={`clickable${checked.includes(request.changeRequestId) ? ' is-selected' : ''}`} onClick={() => onOpen(request.changeRequestId)}>
          <td className="utp-check" onClick={(event) => event.stopPropagation()}><input type="checkbox" aria-label={`${reqTitle(request)} 선택`} checked={checked.includes(request.changeRequestId)} onChange={() => toggle(request.changeRequestId)} /></td>
          <td style={{ minWidth: 240 }}><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); onOpen(request.changeRequestId) }}>{reqTitle(request)}</button><small>{request.crNumber} · {REQUEST_KIND_LABELS[kindOf(request.requestKind)]}{request.requester ? ` · ${request.requester}` : ''}{request.isNew ? ' · 새 요청' : ''}</small></td>
          <td className="nowrap"><Tag tone={request.progressStatus === 'RECEIVED' ? 'warning' : request.progressStatus === 'CLOSED' ? 'success' : 'neutral'}>{statusLabel(request.progressStatus)}</Tag>{request.needsReanalysis && <small>재분석 필요</small>}</td>
          <td className="nowrap">{pm ? <><span className="strong">항목 {request.scopeSummary!.totalItems}</span><small>미판단 {pm.unjudged} · 불명확 {pm.unclear}</small></> : <span className="muted">분석 전</span>}
            <small>{request.estimate ? `산정 ${request.estimate.totalMd} MD · ${request.estimate.confirmed ? '확정' : '초안'}` : '산정 전'}</small></td>
          <td className="nowrap muted">{shortDay(request.receivedAt || request.createdAt)}</td>
        </tr>
      })}</tbody>}
    </table></div>
      {requests.state === 'loading' && <StateBox kind="loading" title="요청을 불러오고 있어요" />}
      {requests.state === 'error' && <StateBox kind="error" title="요청을 불러오지 못했어요" desc={`다시 불러오기 전에는 요청이 없다고 보지 않아요. ${requests.message}`} action="다시 불러오기" onAction={onRetry} />}
      {requests.state === 'ready' && !rows.length && <StateBox kind="empty" title={filter === 'open' ? '열린 요청이 없어요' : '요청이 없어요'} desc={filter === 'open' ? '끝나지 않은 요청이 0건이에요. 전체에서 끝난 요청을 볼 수 있어요.' : '이 프로젝트에 등록된 요청이 없어요.'} />}
    </div>
    {confirming && <MoveConfirm count={checked.length} onCancel={() => setConfirming(false)} onConfirm={() => void toTrash()} />}
    {bin && <RequestBins projectId={projectId} projectName={projectName} bin={bin} canPurge={canManage} onSwitch={setBin} onClose={() => setBin(null)} onChanged={onRetry} />}
    {creating && <RequestCreateModal projectId={projectId} onClose={() => setCreating(false)} onSave={(request, analyze) => {
      setCreating(false); onRetry()
      if (analyze && request.id) onOpen(request.id); else setNotice({ tone: 'success', text: '변경 요청을 등록했어요.' })
    }} />}
  </section>
}
