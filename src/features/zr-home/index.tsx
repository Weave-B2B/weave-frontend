/* 업무 현황 (실서비스, 새 디자인) — 전환 스위치 home 이 켜졌을 때만 App이 연다.
 * 기존 API만 쓴다: 프로젝트 목록의 검토 현황(attention)과 프로젝트별 요청 목록. 열 때 쓰기 요청은 하지 않는다.
 * 청구 전·미입금은 프로젝트별 정산·청구 조회 API를 모아 센다.
 * 서버에 없는 값(추가 합의, 무상 지원 부담, 지난 결정 모아 보기)은 '확인 불가'·'준비 중'으로 구분해 보여 준다 */
import { useContext, useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { ZrPage } from '../../layouts/ZrPage'
import { AiActivityContext } from '../ai-workspace/aiActivity'
import { getProjectList, type ProjectListResponse, type ProjectScope } from '../projects/api/projects'
import { listChangeRequests, type ChangeRequestListItem } from '../requests/api/changeRequests'
import { errorMessage } from '../../shared/api/client'
import { UtBadge, UtButton, UtMetric, UtSectionHeader, UtSegment, UtSelect, UtState, UtTabs, type UtTone } from '../../demo/ut56/ui'
import { buildLiveTasks, type LiveTask, type LiveTaskType } from './homeLive'
import { liveBillingSource, liveStage, type BillingLoad } from '../zr-billing/source'

const typeTone: Record<LiveTaskType, UtTone> = { '요청 판단': 'brand', '요청 재판단': 'warning', '신규 요청': 'neutral' }
const dateLabel = (value: string) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? '-' : `${date.getMonth() + 1}. ${date.getDate()}.` }
const timeLabel = (date: Date) => `${date.getMonth() + 1}. ${date.getDate()}. ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`

export function ZrHome({ onOpenRequest, onProjects, onNeedsReview, onBilling }: {
  onOpenRequest: (projectId: string, requestId: string) => void
  onProjects: () => void
  /** 확인 필요 프로젝트만 보기 (프로젝트 목록) */
  onNeedsReview?: () => void
  /** 청구 화면 (스위치 billing). 없으면 카드는 열리지 않는다 */
  onBilling?: () => void
}) {
  const { projects } = useContext(AiActivityContext)
  const projectKey = projects.map((project) => project.id).join(',')
  const [scope, setScope] = useState<ProjectScope>('MINE')
  const [tab, setTab] = useState<'today' | 'decisions'>('today')
  const [projectId, setProjectId] = useState('')
  const [type, setType] = useState<'all' | LiveTaskType>('all')
  const [retry, setRetry] = useState(0)
  const [list, setList] = useState<ProjectListResponse | null | undefined>(undefined)
  const [listError, setListError] = useState('')
  /** undefined: 불러오는 중, null: 실패 */
  const [requests, setRequests] = useState<ChangeRequestListItem[] | null | undefined>(undefined)
  const [loadedAt, setLoadedAt] = useState<Date | null>(null)

  useEffect(() => {
    const controller = new AbortController(); setList(undefined); setListError('')
    getProjectList({ scope, tab: 'IN_PROGRESS' }, controller.signal)
      .then((value) => { if (!controller.signal.aborted) { setList(value); setLoadedAt(new Date()) } })
      .catch((reason) => { if (!controller.signal.aborted) { setList(null); setListError(errorMessage(reason)) } })
    return () => controller.abort()
  }, [scope, retry])
  useEffect(() => {
    const controller = new AbortController(); setRequests(undefined)
    Promise.all(projects.map((project) => listChangeRequests(project.id, controller.signal)))
      .then((lists) => { if (!controller.signal.aborted) setRequests(lists.flat()) })
      .catch(() => { if (!controller.signal.aborted) setRequests(null) })
    return () => controller.abort()
  }, [projectKey, retry])

  /** 청구 전·미입금: 프로젝트별 정산 회차·청구서 API(읽기 전용)를 모아 센다. undefined: 불러오는 중, null: 전부 실패 */
  const [billing, setBilling] = useState<BillingLoad | null | undefined>(undefined)
  useEffect(() => {
    const controller = new AbortController(); setBilling(undefined)
    const ids = projects.map((project) => project.id)
    liveBillingSource.load(ids, controller.signal)
      .then((value) => { if (!controller.signal.aborted) setBilling(ids.length && value.failures.length === ids.length ? null : value) })
      .catch(() => { if (!controller.signal.aborted) setBilling(null) })
    return () => controller.abort()
  }, [projectKey, retry])
  const billingCounts = billing ? billing.records.reduce((sum, record) => {
    const stage = liveStage(record)
    return stage === 'unpaid' ? { ...sum, unpaid: sum.unpaid + 1 } : stage === 'paid' ? sum : { ...sum, before: sum.before + 1 }
  }, { before: 0, unpaid: 0 }) : null
  const billingDesc = billing === undefined ? '정산 회차와 청구서를 불러오는 중'
    : billing === null ? '청구 기록을 불러오지 못했거나 볼 권한이 없어요'
    : `볼 수 있는 프로젝트의 정산 회차 기준${billing.failures.length ? ` · ${billing.failures.length}개 프로젝트는 확인 못 함` : ''}`

  const loading = list === undefined || requests === undefined
  const attention = list?.attention
  const tasks = useMemo(() => buildLiveTasks(requests || [], attention, projectId), [requests, attention, projectId])
  const todo = type === 'all' ? tasks.todo : tasks.todo.filter((task) => task.type === type)
  const projectName = (id: string) => projects.find((project) => project.id === id)?.name || ''
  const projectOptions = [{ id: '', label: '전체 프로젝트' }, ...projects.map((project) => ({ id: project.id, label: project.name }))]
  const typeOptions: { id: 'all' | LiveTaskType; label: string }[] = [{ id: 'all', label: '전체 유형' }, { id: '요청 판단', label: '요청 판단' }, { id: '요청 재판단', label: '요청 재판단' }, { id: '신규 요청', label: '신규 요청' }]
  const scopeLabel = scope === 'MINE' ? '내 담당' : '허용된 전체'

  const row = (task: LiveTask) => <tr key={task.id} className="clickable" onClick={() => onOpenRequest(task.projectId, task.requestId)}>
    <td><span className="uth-task-title"><UtBadge tone={typeTone[task.type]}>{task.type}</UtBadge><span className="ut-cell-title">{task.title}</span></span>
      <span className="ut-cell-sub">{task.target} · {projectName(task.projectId)}</span></td>
    <td>{dateLabel(task.at)}</td>
    <td className="uth-impact">{task.detail}</td>
    <td className="uth-open"><button type="button" className="ut-link" aria-label={`${task.target} 열기`} onClick={(event) => { event.stopPropagation(); onOpenRequest(task.projectId, task.requestId) }}>열기</button></td>
  </tr>
  const table = (label: string, rows: LiveTask[], head = true) => <div className="ut-table-wrap"><table className="ut-table uth-table" aria-label={label}>
    <colgroup><col /><col className="uth-col-due" /><col className="uth-col-impact" /><col className="uth-col-open" /></colgroup>
    {head && <thead><tr><th>지금 할 일과 대상</th><th>접수</th><th>상태</th><th><span className="uth-sr">열기</span></th></tr></thead>}
    <tbody>{rows.map(row)}</tbody></table></div>

  return <ZrPage active="업무 현황" onBack={() => window.history.back()} className="uth">
    <header className="ut-page-header">
      <div><h1 className="ut-page-title">업무 현황</h1>
        <p className="ut-page-desc uth-asof">{loadedAt ? `${timeLabel(loadedAt)} 기준` : '불러오는 중'}
          <button type="button" className="ut-icon-button" aria-label="다시 불러오기" disabled={loading} onClick={() => setRetry((value) => value + 1)}><RefreshCw size={16} strokeWidth={1.5} className={loading ? 'uth-spin' : ''} /></button></p></div>
      <div className="ut-page-actions">
        <UtSegment label="범위" value={scope} options={[{ id: 'MINE', label: '내 담당' }, { id: 'ALL', label: '허용된 전체' }]} onChange={setScope} />
        <UtSelect label="프로젝트 선택" size="md" value={projectId} options={projectOptions} onChange={setProjectId} />
      </div>
    </header>
    <UtTabs label="업무 현황 보기" value={tab} tabs={[{ id: 'today', label: '오늘' }, { id: 'decisions', label: '지난 결정' }]} onChange={setTab} />

    {tab === 'decisions' ? <div className="ut-section">
      <UtSectionHeader title="지난 결정" description="요청 항목에 남긴 판단과 보류 기록" />
      <div className="ut-table-wrap"><UtState kind="restricted" title="지난 결정을 모아 보는 기능은 준비 중이에요"
        description="여러 요청의 판단 기록을 한곳에 모으는 서버 기능이 아직 없어요. 지금은 각 요청 화면의 판단 이력에서 확인할 수 있어요."
        action={<UtButton size="sm" onClick={onProjects}>프로젝트에서 요청 찾기</UtButton>} /></div>
    </div> : loading ? <UtState kind="loading" title="업무 현황을 불러오는 중이에요" /> : <>
      <div className="ut-section">
        <UtSectionHeader title="사업 상태" description={list ? `${scopeLabel} 진행 중 프로젝트 ${list.tabCounts.inProgress}개` : undefined} />
        {list === null ? <div className="ut-table-wrap"><UtState kind="error" title="사업 상태를 불러오지 못했어요" description={`처리할 일은 아래에서 계속 볼 수 있어요. ${listError}`}
          action={<UtButton size="sm" onClick={() => setRetry((value) => value + 1)}>다시 시도</UtButton>} /></div>
        : <div className="ut-metric-row uth-metrics">
          <UtMetric label="확인 필요 프로젝트" value={attention?.available && attention.needsReviewProjects != null ? attention.needsReviewProjects : null} unit="개" description="고객 요청이 들어온 프로젝트" onOpen={onNeedsReview || onProjects} />
          <UtMetric label="요청 대응 추가 합의" value={null} description="회사 전체 합계는 서버 기능 준비 중 · 프로젝트별 금액은 프로젝트 개요에서 봐요" onOpen={onProjects} />
          <UtMetric label="무상 지원 실제 부담" value={null} description="작업 기록 집계 서버 기능 준비 중" />
          <UtMetric label="청구 전 · 미입금" value={billingCounts ? `${billingCounts.before} · ${billingCounts.unpaid}` : null} unit={billingCounts ? '건' : undefined} description={billingDesc} onOpen={onBilling} />
        </div>}
      </div>

      <div className="ut-section" id="home-todo">
        <UtSectionHeader title="처리할 일" count={requests === null ? undefined : todo.length}
          actions={<UtSelect label="유형" value={type} options={typeOptions} onChange={setType} />} />
        {requests === null ? <div className="ut-table-wrap"><UtState kind="error" title="처리할 일을 불러오지 못했어요" description="요청 목록을 읽지 못했어요. 잠시 뒤 다시 시도해 주세요."
          action={<UtButton size="sm" onClick={() => setRetry((value) => value + 1)}>다시 시도</UtButton>} /></div>
        : todo.length === 0 ? <div className="ut-table-wrap"><UtState kind="empty" title={tasks.todo.length ? '이 유형의 할 일이 없어요' : '지금 처리할 일이 없어요'}
          description={tasks.todo.length ? '유형 조건을 지우면 다른 할 일을 볼 수 있어요.' : '새 요청이 들어오거나 판단할 항목이 생기면 여기에 보여요.'}
          action={tasks.todo.length ? <UtButton size="sm" onClick={() => setType('all')}>유형 조건 지우기</UtButton> : undefined} /></div>
        : table('처리할 일', todo)}
      </div>

      {tasks.doing.length > 0 && <div className="ut-section">
        <UtSectionHeader title="진행 중" count={tasks.doing.length} description="AI 분석이 진행 중이거나 대기 중인 요청이에요" />
        {table('진행 중', tasks.doing, false)}
      </div>}
    </>}
  </ZrPage>
}
