/* 업무 현황 (Figma ZR 07-1-1 · 1934:20066) — 오늘 처리할 일과 지난 결정. 범위·프로젝트·기간·정렬과 스크롤 위치는 돌아왔을 때 그대로 둔다 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, ChevronUp, RefreshCw } from 'lucide-react'
import { UT_NOW, utDateTimeLabel, utFlag, type UtRoute, type UtScreenProps } from '../contract'
import { UtBadge, UtButton, UtMetric, UtSectionHeader, UtSegment, UtSelect, UtState, UtTabs, type UtTone } from '../ui'
import { buildHomeHistory, buildHomeMetrics, buildHomeTasks, type HomePeriod, type HomeScope, type HomeTask, type HomeTaskType } from './homeData'

type HomeTab = 'today' | 'decisions'
type HomeSort = 'due' | 'recent'
type HomeView = { scope: HomeScope; projectId: string; tab: HomeTab; period: HomePeriod; sort: HomeSort; type: 'all' | HomeTaskType; waitingOpen: boolean }
const defaultView: HomeView = { scope: 'mine', projectId: '', tab: 'today', period: 'month', sort: 'due', type: 'all', waitingOpen: false }
const VIEW_KEY = 'home.view'

const typeTone: Record<HomeTaskType, UtTone> = { '검토 결정': 'neutral', '결과 확인': 'neutral', '요청 판단': 'brand', '요청 재판단': 'neutral', '제안 준비': 'neutral', '응답 대기': 'neutral', '담당 지정': 'neutral', '연동 업무 연결': 'neutral' }
const today = UT_NOW.slice(0, 10)
const dueLabel = (due: string) => `${Number(due.slice(5, 7))}. ${Number(due.slice(8, 10))}.`
const dueBadge = (due: string) => {
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000)
  return days < 0 ? { label: '지남', tone: 'danger' as const } : days === 0 ? { label: '오늘', tone: 'warning' as const } : days === 1 ? { label: '내일', tone: 'neutral' as const } : null
}
const hours = (value: number) => Number.isInteger(value) ? String(value) : value.toFixed(1)

export function UtHome({ snapshot, navigate, dispatch }: UtScreenProps) {
  const view = { ...defaultView, ...(snapshot.local[VIEW_KEY] as Partial<HomeView> | undefined) }
  const setView = (patch: Partial<HomeView>) => dispatch({ type: 'setLocal', key: VIEW_KEY, value: { ...view, ...patch } })
  const scrollRef = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(false)
  const [metricsFailed, setMetricsFailed] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const projectOptions = useMemo(() => [{ id: '', label: '전체 프로젝트' }, ...snapshot.projects.filter((project) => project.status === '진행 중' && (view.scope === 'all' || project.mine)).map((project) => ({ id: project.id, label: project.name }))], [snapshot.projects, view.scope])
  // 범위를 좁혀 고른 프로젝트가 목록에서 빠지면 전체로 되돌린다
  const projectId = projectOptions.some((option) => option.id === view.projectId) ? view.projectId : ''
  const tasks = useMemo(() => buildHomeTasks(snapshot, view.scope, projectId), [snapshot, view.scope, projectId])
  const history = useMemo(() => buildHomeHistory(snapshot, view.scope, projectId), [snapshot, view.scope, projectId])
  const metrics = useMemo(() => buildHomeMetrics(snapshot, view.scope, projectId, view.period), [snapshot, view.scope, projectId, view.period])
  const projectName = (id: string) => snapshot.projects.find((project) => project.id === id)?.name || ''

  const typeOptions = useMemo(() => [{ id: 'all' as const, label: '전체 유형' }, ...[...new Set(tasks.todo.map((task) => task.type))].map((type) => ({ id: type, label: type }))], [tasks.todo])
  const type = typeOptions.some((option) => option.id === view.type) ? view.type : 'all'
  const todo = tasks.todo.filter((task) => type === 'all' || task.type === type)
  const dated = todo.filter((task) => task.due).sort((a, b) => a.due!.localeCompare(b.due!))
  const undated = todo.filter((task) => !task.due)
  const recent = [...todo].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  // 돌아왔을 때: 나갈 때의 스크롤 위치와 열었던 행으로 초점을 되돌린다
  const restore = snapshot.returnState.home as { scrollTop?: number; focusId?: string } | undefined
  useLayoutEffect(() => {
    if (!restore) return
    if (scrollRef.current) scrollRef.current.scrollTop = restore.scrollTop || 0
    if (restore.focusId) scrollRef.current?.querySelector<HTMLElement>(`[data-open="${restore.focusId}"]`)?.focus({ preventScroll: true })
    dispatch({ type: 'clearReturn', key: 'home' })
  }, [])
  const open = (id: string, route: UtRoute) => {
    dispatch({ type: 'saveReturn', key: 'home', state: { scrollTop: scrollRef.current?.scrollTop || 0, focusId: id } })
    navigate(route)
  }

  const refresh = () => {
    if (loading) return
    setLoading(true)
    timer.current = window.setTimeout(() => { setLoading(false); setMetricsFailed(failNext.current) }, 700)
  }
  // 시험 상황을 끄면 다음 재조회를 기다리지 않고 바로 정상으로 돌린다
  const failFlag = utFlag(snapshot, 'facilitator.homeMetricsFail')
  const failNext = useRef(failFlag)
  failNext.current = failFlag
  useEffect(() => { if (!failFlag) setMetricsFailed(false) }, [failFlag])

  const row = (task: HomeTask) => <tr key={task.id} className="clickable" onClick={() => open(task.id, task.open)}>
    <td><span className="uth-task-title"><UtBadge tone={typeTone[task.type]}>{task.type}</UtBadge><span className="ut-cell-title">{task.title}</span></span>
      <span className="ut-cell-sub">{task.target} · {projectName(task.projectId)}</span></td>
    <td>{task.owner} PM</td>
    <td>{task.due ? <span className="uth-due">{dueLabel(task.due)}{dueBadge(task.due) && <UtBadge tone={dueBadge(task.due)!.tone}>{dueBadge(task.due)!.label}</UtBadge>}</span> : '기한 없음'}</td>
    <td className="uth-impact">{task.impact}</td>
    <td className="uth-open"><button type="button" className="ut-link" data-open={task.id} aria-label={`${task.target} 열기`} onClick={(event) => { event.stopPropagation(); open(task.id, task.open) }}>열기</button></td>
  </tr>
  const table = (label: string, rows: ReactNode, head = true) => <div className="ut-table-wrap"><table className="ut-table uth-table" aria-label={label}>
    <colgroup><col /><col className="uth-col-owner" /><col className="uth-col-due" /><col className="uth-col-impact" /><col className="uth-col-open" /></colgroup>
    {head && <thead><tr><th>지금 할 일과 대상</th><th>담당</th><th>기한</th><th>영향</th><th><span className="uth-sr">열기</span></th></tr></thead>}
    <tbody>{rows}</tbody></table></div>

  const unknownNote = (unknown: number, text: string) => unknown ? `${text} · ${unknown}개 프로젝트 확인 불가` : text
  const scopeLabel = view.scope === 'mine' ? '내 담당' : '허용된 전체'

  return <section className="ut-workspace uth">
    <div className="ut-scroll" ref={scrollRef}><div className="ut-page">
      <header className="ut-page-header">
        <div><h1 className="ut-page-title">업무 현황</h1>
          <p className="ut-page-desc uth-asof">{utDateTimeLabel(UT_NOW).replace(/^(\d+)월 (\d+)일/, '$1. $2.')} 기준
            <button type="button" className="ut-icon-button" aria-label="다시 불러오기" disabled={loading} onClick={refresh}><RefreshCw size={16} strokeWidth={1.5} className={loading ? 'uth-spin' : ''} /></button></p></div>
        <div className="ut-page-actions">
          <UtSegment label="범위" value={view.scope} options={[{ id: 'mine', label: '내 담당' }, { id: 'all', label: '허용된 전체' }]} onChange={(scope) => setView({ scope })} />
          <UtSelect label="프로젝트 선택" size="md" value={projectId} options={projectOptions} onChange={(next) => setView({ projectId: next })} />
        </div>
      </header>
      <UtTabs label="업무 현황 보기" value={view.tab} tabs={[{ id: 'today', label: '오늘' }, { id: 'decisions', label: '지난 결정' }]} onChange={(tab) => setView({ tab })} />

      {loading ? <UtState kind="loading" title="업무 현황을 불러오는 중이에요" />
      : view.tab === 'today' ? <>
        <div className="ut-section">
          <UtSectionHeader title="사업 상태" description={`${scopeLabel} 프로젝트 ${metrics.projectCount}개 · 10:40 갱신 · 기간은 확인 필요 프로젝트에 적용되지 않아요`}
            actions={<UtSegment size="sm" label="기간" value={view.period} options={[{ id: 'month', label: '이번 달' }, { id: 'total', label: '계약 누적' }]} onChange={(period) => setView({ period })} />} />
          {metricsFailed ? <div className="ut-table-wrap"><UtState kind="error" title="사업 상태를 불러오지 못했어요" description="처리할 일은 아래에서 계속 볼 수 있어요. 잠시 뒤 다시 시도해 주세요."
            action={<UtButton size="sm" onClick={refresh}>다시 시도</UtButton>} /></div>
          : metrics.projectCount === 0 ? <div className="ut-table-wrap"><UtState kind="empty" title="진행 중인 프로젝트가 없어요" description="범위나 프로젝트 선택을 바꿔 보세요." /></div>
          : <div className="ut-metric-row uth-metrics">
            <UtMetric label="확인 필요 프로젝트" value={metrics.needsCheck.count} unit="개" description={metrics.needsCheck.reason}
              onOpen={() => open('M-check', metrics.needsCheck.projectId ? { screen: 'projects', projectId: metrics.needsCheck.projectId, tab: 'overview', from: 'home' } : { screen: 'projects', from: 'home' })} />
            <UtMetric label="요청 대응 추가 합의" value={metrics.agreements.value} unit="건" description={unknownNote(metrics.agreements.unknown, '합의 기록 기준 · 금액은 합의 원본에서 확인')}
              onOpen={metrics.focusProjectId ? () => open('M-agree', { screen: 'projects', projectId: metrics.focusProjectId, tab: 'proposal', from: 'home' }) : undefined} />
            <UtMetric label="무상 지원 실제 부담" value={metrics.freeHours.value === null ? null : hours(metrics.freeHours.value)} unit="h"
              description={unknownNote(metrics.freeHours.unknown, `작업 기록 기준 · 결정 ${metrics.freeCount.value ?? 0}건`)}
              onOpen={metrics.focusProjectId ? () => open('M-free', { screen: 'projects', projectId: metrics.focusProjectId, tab: 'work', from: 'home' }) : undefined} />
            <div className="ut-metric uth-pair">
              <div><button type="button" className="ut-metric-label" data-open="M-unbilled" disabled={!metrics.focusProjectId} onClick={() => open('M-unbilled', { screen: 'projects', projectId: metrics.focusProjectId, tab: 'budget', from: 'home' })}>청구 전<ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" /></button>
                {metrics.unbilled.value === null ? <span className="ut-metric-unknown">확인 불가</span> : <span className="ut-metric-value"><strong>{metrics.unbilled.value}</strong><small>건</small></span>}</div>
              <div><button type="button" className="ut-metric-label" data-open="M-unpaid" disabled={!metrics.focusProjectId} onClick={() => open('M-unpaid', { screen: 'projects', projectId: metrics.focusProjectId, tab: 'budget', from: 'home' })}>미입금<ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" /></button>
                {metrics.unpaid.value === null ? <span className="ut-metric-unknown">확인 불가</span> : <span className="ut-metric-value"><strong>{metrics.unpaid.value}</strong><small>건</small></span>}</div>
              <span className="ut-metric-desc">{unknownNote(metrics.unbilled.unknown, '청구 기록 12. 20. 기준')}</span>
            </div>
          </div>}
        </div>

        <div className="ut-section">
          <UtSectionHeader title="처리할 일" count={todo.length} actions={<>
            <UtSelect label="유형" value={type} options={typeOptions} onChange={(next) => setView({ type: next })} />
            <UtSelect label="정렬" prefix="정렬" value={view.sort} options={[{ id: 'due', label: '기한 순' }, { id: 'recent', label: '최근 순' }]} onChange={(sort) => setView({ sort })} /></>} />
          {todo.length === 0 ? <div className="ut-table-wrap"><UtState kind="empty" title={tasks.todo.length ? '이 유형의 할 일이 없어요' : '지금 처리할 일이 없어요'}
            description={tasks.todo.length ? '유형 조건을 지우면 다른 할 일을 볼 수 있어요.' : '새 요청이나 확인할 결과가 생기면 여기에 보여요.'}
            action={tasks.todo.length ? <UtButton size="sm" onClick={() => setView({ type: 'all' })}>유형 조건 지우기</UtButton> : undefined} /></div>
          : table('처리할 일', view.sort === 'recent' ? recent.map(row) : <>
            {dated.map(row)}
            {undated.length > 0 && <tr className="ut-table-group"><td colSpan={5}>기한 없음 {undated.length}</td></tr>}
            {undated.map(row)}
          </>)}
        </div>

        {tasks.doing.length > 0 && <div className="ut-section">
          <UtSectionHeader title="진행 중" count={tasks.doing.length} description="시작했지만 아직 끝나지 않은 일이에요" />
          {table('진행 중', tasks.doing.map(row), false)}
        </div>}

        <div className="ut-section">
          <UtSectionHeader title="대기" count={tasks.waiting.length} description="고객이나 다른 사람의 응답을 기다리는 일이에요"
            actions={tasks.waiting.length > 0 && <UtButton variant="ghost" size="sm" aria-expanded={view.waitingOpen} onClick={() => setView({ waitingOpen: !view.waitingOpen })}>
              {view.waitingOpen ? <>접기<ChevronUp size={16} strokeWidth={1.5} /></> : <>펼치기<ChevronDown size={16} strokeWidth={1.5} /></>}</UtButton>} />
          {view.waitingOpen && tasks.waiting.length > 0 && table('대기', tasks.waiting.map(row), false)}
        </div>
      </> : <div className="ut-section">
        <UtSectionHeader title="지난 결정" count={history.length} description="요청 항목에 남긴 판단과 보류 기록이에요 · 최근 순" />
        {history.length === 0 ? <div className="ut-table-wrap"><UtState kind="empty" title="아직 남긴 결정이 없어요" description="요청 분석에서 항목을 판단하면 여기에 기록돼요." /></div>
        : <div className="ut-table-wrap"><table className="ut-table uth-table" aria-label="지난 결정">
          <colgroup><col /><col className="uth-col-owner" /><col className="uth-col-when" /><col className="uth-col-open" /></colgroup>
          <thead><tr><th>결정과 대상</th><th>기록한 사람</th><th>기록한 때</th><th><span className="uth-sr">열기</span></th></tr></thead>
          <tbody>{history.map((entry) => {
            const route: UtRoute = { screen: 'requests', projectId: entry.projectId, requestId: entry.requestId, itemId: entry.itemIds[0], from: 'home' }
            return <tr key={entry.id} className="clickable" onClick={() => open(entry.id, route)}>
              <td><span className="uth-task-title"><UtBadge tone={entry.kind === 'judge' ? 'success' : entry.kind === 'hold' ? 'warning' : 'neutral'}>{entry.kind === 'judge' ? '판단' : entry.kind === 'hold' ? '보류' : '보류 취소'}</UtBadge>
                <span className="ut-cell-title">{entry.kind === 'judge' ? entry.label : entry.note || entry.label}</span></span>
                <span className="ut-cell-sub">{entry.requestId} {entry.itemIds.join('·')} · {entry.requestTitle} · {projectName(entry.projectId)}</span></td>
              <td>{entry.actor} PM</td>
              <td>{utDateTimeLabel(entry.at)}</td>
              <td className="uth-open"><button type="button" className="ut-link" data-open={entry.id} aria-label={`${entry.requestId} 열기`} onClick={(event) => { event.stopPropagation(); open(entry.id, route) }}>열기</button></td>
            </tr>
          })}</tbody></table></div>}
      </div>}
    </div></div>
  </section>
}
