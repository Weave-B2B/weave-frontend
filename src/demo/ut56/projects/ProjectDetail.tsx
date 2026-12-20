import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { utItemCountLabel, utPendingItems, utReceivedLabel, utRequestStatus, UT_REQUEST_STATUS_LABEL, type UtProjectTab, type UtRequestStatus } from '../contract'
import { UtSegment, UtTabs } from '../ui'
import { buildHomeTasks, type HomeTask } from '../home/homeData'
import { filterRequests, parseTab, PROJECT_TABS, projectRequests, REQUEST_FILTERS, requestFilterLabel, shortDate, sumHours, type RequestFilter } from './model'
import { useProjects } from './state'
import { executionTodo } from './execution'
import { AgreementsTab, BudgetTab, DocumentsTab, ItemPage, OpportunitiesTab, useItemNav } from './DetailTabs'
import { WorkTab } from './WorkTab'
import { Metric, PageHeader, SectionHead, SortMenu, StateBox, Tag, type Tone } from './ui'

const statusTone: Record<UtRequestStatus, Tone> = { 'needs-me': 'warning', analyzing: 'brand', waiting: 'neutral', done: 'success' }

export function ProjectDetail() {
  const { route, go, back, projects, memory, update } = useProjects()
  const project = projects.find((item) => item.id === route.projectId)
  const tab = parseTab(route.tab)
  const toList = () => go({})
  if (!project) return <>
    <PageHeader crumbs={[{ label: '프로젝트', onClick: toList }, { label: '찾을 수 없음' }]} title="프로젝트를 찾을 수 없어요" />
    <StateBox kind="empty" title="주소의 프로젝트가 없거나 볼 수 없는 프로젝트예요" desc="프로젝트 목록에서 다시 골라 주세요." action="프로젝트 목록으로" onAction={toList} />
  </>
  if (project.limited) return <>
    <PageHeader crumbs={[{ label: '프로젝트', onClick: toList }, { label: project.name }]} title={project.name} desc={`${project.customer} · 담당 ${project.pm} PM`} />
    <StateBox kind="locked" title="이 프로젝트의 상세를 볼 권한이 없어요" desc="목록의 이름·상태·기간만 볼 수 있어요. 수치는 0이 아니라 확인할 수 없는 값이에요. 담당 PM에게 참여를 요청해 주세요." action="프로젝트 목록으로" onAction={toList} />
  </>
  if (route.itemId && tab !== 'overview' && tab !== 'requests') return <ItemPage project={project} tab={tab} itemId={route.itemId} />

  const fromRevenue = memory.detail.origin === 'list-revenue' && tab === 'work'
  const selectTab = (next: UtProjectTab) => {
    if (memory.detail.origin) update((current) => ({ ...current, detail: { ...current.detail, origin: undefined } }))
    go({ projectId: project.id, tab: next, from: route.from }, { replace: true })
  }
  return <>
    <PageHeader crumbs={[{ label: '프로젝트', onClick: toList }, { label: project.name }]} title={project.name}
      desc={fromRevenue ? `프로젝트 목록 수익·투입 보기의 실제 투입 ${project.actualHours ?? '기록 없음'}${project.actualHours !== null ? 'h' : ''}에서 열었어요` : `${project.customer} · 담당 ${project.pm} PM · 현재 기준 프로젝트 기준선 ${project.baseline}`}
      action={fromRevenue ? <button type="button" className="utp-link" onClick={toList}>목록으로 돌아가기</button>
        : route.from === 'billing' ? <button type="button" className="utp-link" onClick={back}>청구로 돌아가기</button> : undefined} />
    <UtTabs label="프로젝트 상세" value={tab} tabs={PROJECT_TABS} onChange={selectTab} />
    <div role="tabpanel" aria-label={PROJECT_TABS.find((item) => item.id === tab)?.label}>
      {tab === 'overview' && <OverviewTab />}
      {tab === 'requests' && <RequestsTab />}
      {tab === 'opportunities' && <OpportunitiesTab />}
      {tab === 'proposal' && <AgreementsTab />}
      {tab === 'budget' && <BudgetTab />}
      {tab === 'docs' && <DocumentsTab />}
      {tab === 'work' && <WorkTab />}
    </div>
  </>
}

/** 업무 현황 할 일에 이 화면의 실행 항목 할 일을 더한 줄 */
type Todo = Omit<HomeTask, 'type'> & { type: string }

function OverviewTab() {
  const { route, go, openRequest, requests, update, projects, snapshot, records, execution } = useProjects()
  const { openItem } = useItemNav()
  const project = projects.find((item) => item.id === route.projectId)!
  const [range, setRange] = useState<'month' | 'total'>('month')
  const [kind, setKind] = useState<string>('전체')
  const mine = projectRequests(requests, project.id)
  // 업무 현황과 같은 원본: 요청 판단이 반영되면 여기서도 바로 줄어든다
  const tasks = buildHomeTasks(snapshot, 'all', project.id)
  const execTodo = executionTodo(project.id, execution)
  const allTodos: Todo[] = [...tasks.todo, ...tasks.doing]
  if (execTodo && !allTodos.some((todo) => todo.id === execTodo.id)) allTodos.unshift(execTodo)
  const todos = allTodos.filter((todo) => kind === '전체' || todo.type === kind)
  const dated = todos.filter((todo) => todo.due), undated = todos.filter((todo) => !todo.due)
  const needsCheck = mine.filter((request) => utRequestStatus(request) === 'needs-me')
  const openTodo = (todo: Todo) => {
    if (todo.open.screen === 'requests' && todo.open.requestId) openRequest(todo.open.requestId, todo.open.itemId)
    else if (todo.open.screen === 'projects' && todo.open.tab && todo.open.itemId) openItem(todo.open.tab as UtProjectTab, todo.open.itemId)
    else if (todo.open.screen === 'projects' && todo.open.tab) go({ projectId: project.id, tab: todo.open.tab, from: route.from })
  }
  const toWork = (scope: 'base' | 'free') => {
    update((memory) => ({ ...memory, detail: { ...memory.detail, workView: scope === 'base' ? 'recent' : 'all', workScope: scope, workPage: 1, focusId: undefined } }))
    go({ projectId: project.id, tab: 'work', from: route.from })
  }
  const billing = records.billing
  if (!records.detailed || !billing) return <OverviewLite needsCheck={needsCheck.length} total={mine.length} />
  const free = records.work.filter((row) => row.scope === 'free' && (range === 'total' || row.date >= '2026-12-01'))
  const row = (todo: Todo) => <tr key={todo.id} className="clickable" onClick={() => openTodo(todo)}>
    <td><Tag>{todo.type}</Tag> <span className="strong">{todo.title}</span><small>{todo.target}</small></td>
    <td className="nowrap">{todo.owner} PM</td>
    <td className="nowrap">{todo.due ? <>{shortDate(todo.due)} {todo.due < '2026-12-21' ? <Tag tone="danger">기한 지남</Tag> : todo.due === '2026-12-21' ? <Tag tone="warning">오늘</Tag> : null}</> : '기한 없음'}</td>
    <td>{todo.impact}</td>
    <td className="num"><button type="button" className="utp-link" onClick={(event) => { event.stopPropagation(); openTodo(todo) }}>열기</button></td>
  </tr>

  return <>
    <section className="ut-section utp-section">
      <SectionHead title="사업 상태" desc={`이 프로젝트 · ${range === 'month' ? '이번 달 12. 1.부터 12. 11.까지' : '계약 누적 26. 7. 1.부터'} · ${records.syncedAt.slice(-5)} 갱신`}>
        <UtSegment size="sm" label="기간" value={range} options={[{ id: 'month', label: '이번 달' }, { id: 'total', label: '계약 누적' }]} onChange={setRange} />
      </SectionHead>
      <div className="utp-metrics">
        <Metric label="프로젝트 상태" value="확인 필요" desc="기준 범위의 투입 기록이 12. 3. 이후 갱신되지 않았어요" onClick={() => toWork('base')} />
        <Metric label="요청 대응 추가 합의" value={1} unit="건" desc="합의 기록 기준 · 금액은 합의 원본에서 확인" onClick={() => go({ projectId: project.id, tab: 'proposal', from: route.from })} />
        <Metric label="무상 지원 실제 부담" value={sumHours(free, 'free')} unit="h" desc={`작업 기록 기준 · 결정 ${free.length}건`} onClick={() => toWork('free')} />
        <Metric label="청구 전 · 미입금" desc={`청구 기록 ${billing.asOf} 기준`} onClick={() => go({ projectId: project.id, tab: 'budget', from: route.from })}>
          <span className="utp-metric-pair">
            <span className="ut-metric-value"><strong>{billing.pending}</strong><small>건</small></span>
            <span className="ut-metric-value"><strong>{billing.unpaid}</strong><small>건</small></span>
          </span>
        </Metric>
      </div>
    </section>
    <section className="ut-section utp-section">
      <SectionHead title="처리할 일" count={todos.length}>
        <button type="button" className="utp-link" onClick={() => go({ screen: 'home', from: 'project-overview', projectId: project.id })}>업무 현황에서 전체 보기</button>
        <SortMenu icon={false} value={kind} options={[{ id: '전체', label: '유형: 전체' }, ...[...new Set(allTodos.map((todo) => todo.type))].map((value) => ({ id: value, label: `유형: ${value}` }))]} onChange={setKind} />
      </SectionHead>
      <div className="ut-table-wrap"><div className="utp-table-scroll"><table className="ut-table utp-table">
        <thead><tr><th>지금 할 일과 대상</th><th>담당</th><th>기한</th><th>영향</th><th><span className="wv-sr-only">열기</span></th></tr></thead>
        <tbody>
          {dated.map(row)}
          {undated.length > 0 && <tr className="ut-table-group"><td colSpan={5}>기한 없음 {undated.length}</td></tr>}
          {undated.map(row)}
        </tbody>
      </table></div>
        {todos.length === 0 && <StateBox kind="empty" title="지금 처리할 일이 없어요" desc={kind === '전체' ? '판단이 남은 요청과 검토할 후보가 모두 처리됐어요.' : '이 유형의 할 일이 없어요.'} />}
      </div>
      <p className="utp-table-foot">{allTodos.length}건 중 {todos.length}건{tasks.waiting.length ? ` · 응답 대기 ${tasks.waiting.length}건은 업무 현황에서 봐요` : ''} · 기한 지남, 임박, 최신 순</p>
    </section>
    <section className="ut-section utp-section">
      <SectionHead title="내 확인이 필요한 요청" count={needsCheck.length} desc={`요청 ${mine.length}건 중 · 요청 수와 판단 남은 항목 수는 따로 세요`}>
        <button type="button" className="utp-link" onClick={() => go({ projectId: project.id, tab: 'requests', from: route.from })}>요청 탭에서 모두 보기</button>
      </SectionHead>
      <div className="ut-table-wrap">
        {needsCheck.length ? <table className="ut-table utp-table"><tbody>
          {needsCheck.map((request) => <tr key={request.id} className="clickable" onClick={() => openRequest(request.id)}>
            <td><span className="strong">{request.title}</span><small>{request.id}</small></td>
            <td className="nowrap">판단 남은 항목 {utPendingItems(request).length}개<small>전체 {utItemCountLabel(request)}</small></td>
            <td className="nowrap">{utReceivedLabel(request.receivedAt)}</td>
          </tr>)}
        </tbody></table> : <StateBox kind="empty" title="내 확인이 필요한 요청이 없어요" />}
      </div>
    </section>
  </>
}

function OverviewLite({ needsCheck, total }: { needsCheck: number; total: number }) {
  const { route, go, projects, records } = useProjects()
  const project = projects.find((item) => item.id === route.projectId)!
  return <section className="ut-section utp-section">
    <SectionHead title="사업 상태" desc={`이 프로젝트 · 계약 누적 · 기준 ${records.syncedAt}`} />
    <div className="utp-metrics three">
      <Metric label="실제 투입" value={project.actualHours ?? '기록 없음'} muted={project.actualHours === null} unit="h" desc={project.actualNote} onClick={() => go({ projectId: project.id, tab: 'work', from: route.from })} />
      <Metric label="계획 공수" value={project.plannedHours ?? '미확인'} muted={project.plannedHours === null} unit="h" desc={project.planNote} />
      <Metric label="받은 요청" value={total} unit="건" desc={`내 확인 필요 ${needsCheck}건`} onClick={() => go({ projectId: project.id, tab: 'requests', from: route.from })} />
    </div>
  </section>
}

function RequestsTab() {
  const { route, memory, update, openRequest, requests, faults, retry, retrying } = useProjects()
  const { requestFilter, requestQuery, focusId } = memory.detail
  const set = (patch: Partial<typeof memory.detail>) => update((current) => ({ ...current, detail: { ...current.detail, ...patch } }))
  const all = useMemo(() => projectRequests(requests, route.projectId!), [requests, route.projectId])
  const rows = filterRequests(all, requestFilter, requestQuery)
  const filtered = requestFilter !== 'all' || requestQuery.trim() !== ''
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({})
  useEffect(() => { if (focusId) rowRefs.current[focusId]?.focus({ preventScroll: true }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const clear = () => set({ requestFilter: 'all', requestQuery: '' })

  if (faults.includes('requests-denied')) return <section className="ut-section utp-section">
    <SectionHead title="이 프로젝트 요청" />
    <div className="ut-table-wrap"><StateBox kind="locked" title="이 프로젝트의 요청을 볼 권한이 없어요" desc="요청 제목·원문·건수를 보여 주지 않아요. 다른 탭은 그대로 볼 수 있어요." /></div>
  </section>
  const failed = faults.includes('requests')
  return <section className="ut-section utp-section">
    <SectionHead title="이 프로젝트 요청" count={failed ? undefined : all.length}
      desc={failed ? '요청 수를 확인하지 못했어요 · 0건이 아니에요' : filtered ? `요청 ${all.length}건 중 ${rows.length}건 · 받은 순 · 상태와 항목 수는 요청 분석과 같아요` : '받은 요청 전체 · 받은 순 · 상태와 항목 수는 요청 분석과 같아요'} />
    {!failed && <div className="utp-row">
      <UtSegment size="sm" label="상태" value={requestFilter} options={REQUEST_FILTERS.map((filter) => ({ id: filter, label: `${requestFilterLabel(filter)} ${filterRequests(all, filter, '').length}` }))}
        onChange={(next: RequestFilter) => set({ requestFilter: next, focusId: undefined })} />
      <span className="utp-grow" />
      <label className="utp-search"><Search size={16} strokeWidth={1.5} aria-hidden="true" />
        <input value={requestQuery} onChange={(event) => set({ requestQuery: event.target.value })} placeholder="요청 번호·제목 검색" aria-label="요청 번호·제목 검색" />
        {requestQuery && <button type="button" aria-label="검색어 지우기" onClick={() => set({ requestQuery: '' })}><X size={14} strokeWidth={1.5} /></button>}
      </label>
    </div>}
    {!failed && filtered && <div className="utp-row">
      {requestFilter !== 'all' && <span className="utp-chip">상태: {requestFilterLabel(requestFilter)}<button type="button" aria-label="상태 필터 해제" onClick={() => set({ requestFilter: 'all' })}><X size={14} strokeWidth={1.5} /></button></span>}
      {requestQuery.trim() && <span className="utp-chip">검색: {requestQuery}<button type="button" aria-label="검색어 해제" onClick={() => set({ requestQuery: '' })}><X size={14} strokeWidth={1.5} /></button></span>}
      <span className="utp-grow" />
      <button type="button" className="utp-text-button" onClick={clear}>필터 해제</button>
    </div>}
    <div className="ut-table-wrap">
      {failed ? <StateBox kind="error" title="요청 목록을 불러오지 못했어요" desc="요청 수와 상태는 0건이 아니라 확인할 수 없는 상태예요. 다시 불러와 주세요." action={retrying === 'requests' ? '불러오는 중…' : '다시 불러오기'} onAction={() => retry('requests')} />
        : <><div className="utp-table-scroll"><table className="ut-table utp-table">
          <thead><tr><th>요청</th><th>상태</th><th className="num">항목</th><th>받은 때</th></tr></thead>
          <tbody>{rows.map((request) => {
            const status = utRequestStatus(request)
            const pending = utPendingItems(request).length
            return <tr key={request.id} ref={(node) => { rowRefs.current[request.id] = node }} tabIndex={-1}
              className={`clickable${focusId === request.id ? ' selected' : ''}`} onClick={() => openRequest(request.id)}>
              <td><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); openRequest(request.id) }}>{request.title}</button><small>{request.id}{request.unread ? ' · 읽지 않음' : ''}</small></td>
              <td className="nowrap"><Tag tone={statusTone[status]}>{UT_REQUEST_STATUS_LABEL[status]}</Tag>{pending > 0 && <small>판단 남은 항목 {pending}개</small>}</td>
              <td className="num">{utItemCountLabel(request)}</td>
              <td className="nowrap">{utReceivedLabel(request.receivedAt)}</td>
            </tr>
          })}</tbody>
        </table></div>
          {rows.length === 0 && <StateBox kind="empty" title={all.length ? '조건에 맞는 요청이 없어요' : '아직 받은 요청이 없어요'} desc={all.length ? '실제로 0건이에요. 필터를 해제하면 전체 요청이 보여요.' : undefined}
            action={all.length ? '필터 해제' : undefined} onAction={clear} />}
        </>}
    </div>
  </section>
}
