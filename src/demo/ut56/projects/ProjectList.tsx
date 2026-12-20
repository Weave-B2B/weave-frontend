import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Filter, Info, RotateCcw, Search, Star, X } from 'lucide-react'
import { UtButton, UtSegment, UtToast } from '../ui'
import { activeFilterCount, daysLeft, emptyFilter, filterProjects, homeFilter, hours, LIST_SORTS, periodLabel, type ListFilter, type ProjectView } from './model'
import { useProjects, type ListView } from './state'
import { PageHeader, SortMenu, StateBox, Tag } from './ui'
import { usePopover } from './ui'
import { projectSource } from './source'

type FilterKey = 'statuses' | 'clients' | 'managers'

function FilterMenu({ filter, groups, onChange }: { filter: ListFilter; groups: { key: FilterKey; label: string; values: string[] }[]; onChange: (filter: ListFilter) => void }) {
  const { open, setOpen, ref } = usePopover()
  const count = activeFilterCount(filter)
  const toggle = (key: FilterKey, value: string) =>
    onChange({ ...filter, [key]: filter[key].includes(value) ? filter[key].filter((item) => item !== value) : [...filter[key], value] })
  return <div className="utp-popover-wrap" ref={ref}>
    <UtButton aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Filter size={16} strokeWidth={1.5} aria-hidden="true" />필터{count > 0 && <span className="utp-count">{count}</span>}
    </UtButton>
    {open && <div className="utp-popover" role="dialog" aria-label="필터">{groups.map((group) =>
      <fieldset key={group.key}><legend>{group.label}</legend>{group.values.map((value) =>
        <label key={value}><input type="checkbox" checked={filter[group.key].includes(value)} onChange={() => toggle(group.key, value)} />{value}</label>)}</fieldset>)}
    </div>}
  </div>
}

const unknown = <span className="muted">확인 못 함</span>

function SortTh({ order, children }: { order?: 'ascending' | 'descending'; children: string }) {
  const Icon = order === 'descending' ? ChevronDown : ChevronUp
  return <th aria-sort={order}><span className="utp-sort-th">{children}{order && <Icon size={14} strokeWidth={1.5} aria-hidden="true" />}</span></th>
}

function BasicCells({ project }: { project: ProjectView }) {
  const left = daysLeft(project.end)
  return <>
    <td className="nowrap">{project.myActions ? <><span className="strong">{project.myActions.count}건</span><small>{project.myActions.note}</small></> : unknown}</td>
    <td className="nowrap">{project.pipeline ? <><span className={project.pipeline.label.startsWith('기회') ? 'strong' : 'muted'}>{project.pipeline.label}</span><small>{project.pipeline.note}</small></> : unknown}</td>
    <td className="nowrap">{project.pm} PM</td>
    <td className="nowrap"><span className="strong">{project.status === '완료' ? '종료' : left >= 0 ? `${left}일 남음` : `${-left}일 지남`}</span><small>{periodLabel(project.start, project.end)}</small></td>
  </>
}

function RevenueCells({ project, onActual }: { project: ProjectView; onActual: () => void }) {
  return <>
    <td className="nowrap">{project.actualHours === null ? <><span className="strong">기록 없음</span><small>{project.actualNote || '투입 미등록 · 0h 아님'}</small></>
      : <><button type="button" className="utp-underline" disabled={project.limited} onClick={(event) => { event.stopPropagation(); onActual() }}>{hours(project.actualHours)}</button><small>{project.actualNote}</small></>}</td>
    <td className="nowrap">{project.plannedHours === null ? <><span className="strong">계획 미확인</span><small>{project.planNote || '기준 공수 없음'}</small></> : <><span className="strong">{hours(project.plannedHours)}</span><small>{project.planNote}</small></>}</td>
    <td style={{ minWidth: 180 }}>{project.ratio !== null
      ? <><div className="utp-ratio-head"><span className="strong">{project.ratio}%</span>{project.compareAsOf && <span>{project.compareAsOf}</span>}</div>
        <div className="utp-progress" role="progressbar" aria-valuenow={project.ratio} aria-valuemin={0} aria-valuemax={100} aria-label="계획 대비"><i style={{ width: `${Math.min(100, project.ratio)}%` }} /></div></>
      : <><span className="strong">{project.noCompare ? '비교 안 함' : '비교할 수 없음'}</span><small>{project.compareNote || '실제나 계획이 없어요'}</small></>}</td>
  </>
}

export function ProjectList() {
  const { memory, update, go, back, route, projects, setFavorite } = useProjects()
  const { view, filter, sort, focusId, beforeHome } = memory.list
  const [query, setQuery] = useState(filter.query)
  const [undo, setUndo] = useState<{ id: string; was: boolean } | null>(null)
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({})
  const setList = (patch: Partial<typeof memory.list>) => update((current) => ({ ...current, list: { ...current.list, ...patch } }))
  const setFilter = (next: ListFilter) => setList({ filter: next })
  useEffect(() => {
    if (query === filter.query) return
    const timer = setTimeout(() => setFilter({ ...filter, query }), 150)
    return () => clearTimeout(timer)
  })
  useEffect(() => {
    if (route.from === 'home' && !beforeHome) { setQuery(''); setList({ view: 'revenue', filter: homeFilter, beforeHome: { view, filter } }) }
    else if (route.from !== 'home' && beforeHome) { setQuery(beforeHome.filter.query); setList({ ...beforeHome, beforeHome: undefined }) }
  }, [route.from]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (focusId) rowRefs.current[focusId]?.focus() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!undo) return; const timer = setTimeout(() => setUndo(null), 6000); return () => clearTimeout(timer) }, [undo])

  const groups: { key: FilterKey; label: string; values: string[] }[] = [
    { key: 'statuses', label: '상태', values: [...new Set(projects.map((project) => project.displayStatus))] },
    { key: 'clients', label: '고객', values: [...new Set(projects.map((project) => project.customer))] },
    { key: 'managers', label: '담당', values: [...new Set(projects.map((project) => project.pm))] },
  ]
  const rows = filterProjects(projects, filter, sort)
  const chips = groups.flatMap((group) => filter[group.key].map((value) => ({ key: group.key, label: group.label, value })))
  const hasCondition = chips.length > 0 || filter.mine || filter.query.trim() !== ''
  const reset = () => { setQuery(''); setFilter(emptyFilter) }
  const open = (project: ProjectView, revenue = false) => {
    update((current) => ({ ...current, list: { ...current.list, focusId: project.id }, detail: { ...current.detail, origin: revenue ? 'list-revenue' : undefined, workView: 'recent', focusId: undefined } }))
    go({ projectId: project.id, tab: revenue ? 'work' : 'overview', from: 'projects' })
  }
  const toggleFavorite = (project: ProjectView) => {
    setFavorite(project.id, !project.favorite)
    setUndo({ id: project.id, was: project.favorite })
  }

  return <>
    <PageHeader title="프로젝트" desc={`${hasCondition ? `${rows.length}개 (볼 수 있는 ${projects.length}개 중)` : `볼 수 있는 프로젝트 ${projects.length}개`} · 기준 ${projectSource.aggregatedAt()}`} />
    {route.from === 'home' && <div className="utp-origin" role="status"><Info size={16} strokeWidth={1.5} aria-hidden="true" /><strong>업무 현황에서 열었어요</strong>
      <button type="button" className="utp-link" onClick={back}>오늘로 돌아가기</button></div>}
    <section className="utp-section">
      <div className="utp-row utp-toolbar">
        <div className="utp-row"><UtSegment label="보기" value={view} options={[{ id: 'basic', label: '기본' }, { id: 'revenue', label: '수익·투입' }] as { id: ListView; label: string }[]} onChange={(next) => setList({ view: next })} />
        <label className="utp-switch"><input type="checkbox" role="switch" checked={filter.mine} onChange={(event) => setFilter({ ...filter, mine: event.target.checked })} />내 담당</label></div>
        <div className="utp-row"><label className="utp-search"><Search size={16} strokeWidth={1.5} aria-hidden="true" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="고객·프로젝트 검색" aria-label="고객·프로젝트 검색" />
          {query && <button type="button" aria-label="검색어 지우기" onClick={() => { setQuery(''); setFilter({ ...filter, query: '' }) }}><X size={14} strokeWidth={1.5} /></button>}
        </label>
        <FilterMenu filter={filter} groups={groups} onChange={setFilter} /></div>
        <span className="utp-grow" />
        <SortMenu value={sort} options={LIST_SORTS} onChange={(next) => setList({ sort: next })} />
      </div>
      {hasCondition && <div className="utp-row">
        {chips.map((chip) => <span key={`${chip.key}-${chip.value}`} className="utp-chip">{chip.label}: {chip.value}
          <button type="button" aria-label={`${chip.label} ${chip.value} 해제`} onClick={() => setFilter({ ...filter, [chip.key]: filter[chip.key].filter((value) => value !== chip.value) })}><X size={14} strokeWidth={1.5} /></button></span>)}
        <span className="utp-grow" />
        <button type="button" className="utp-text-button" onClick={reset}><RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />필터 초기화</button>
      </div>}
      <div className="ut-table-wrap utp-list-table"><div className="utp-table-scroll">
        <table className="ut-table utp-table">
          <thead><tr>
            <th style={{ width: 52 }}><span className="wv-sr-only">즐겨찾기</span></th><SortTh order={sort === 'name' ? 'ascending' : sort === 'name-desc' ? 'descending' : undefined}>프로젝트</SortTh><th>상태</th>
            {view === 'basic' ? <><th>내 조치</th><th>요청·기회</th><th>담당자</th><SortTh order={sort === 'deadline' ? 'ascending' : undefined}>계약 기간</SortTh></> : <><th>실제 투입</th><th>계획 공수</th><th>계획 대비</th></>}
          </tr></thead>
          <tbody>
            {rows.map((project) => <tr key={project.id} ref={(node) => { rowRefs.current[project.id] = node }} tabIndex={-1} className={`clickable${focusId === project.id ? ' selected' : ''}`} onClick={() => open(project)}>
              <td><button type="button" className="utp-star" aria-pressed={project.favorite} aria-label={project.favorite ? `${project.name} 즐겨찾기 해제` : `${project.name} 즐겨찾기`}
                onClick={(event) => { event.stopPropagation(); toggleFavorite(project) }}><Star size={18} strokeWidth={1.5} fill={project.favorite ? 'currentColor' : 'none'} /></button></td>
              <td style={{ minWidth: 200, width: '32%' }}><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); open(project) }}>{project.name}</button><small>{project.customer}</small></td>
              <td className="nowrap" style={{ minWidth: 150 }}><Tag tone={project.attention ? 'warning' : project.status === '완료' ? 'success' : 'neutral'}>{project.displayStatus}</Tag>{project.statusNote && <small>{project.statusNote}</small>}{project.limited && <small>상세 볼 권한 없음</small>}</td>
              {view === 'basic' ? <BasicCells project={project} /> : <RevenueCells project={project} onActual={() => open(project, true)} />}
            </tr>)}
          </tbody>
        </table>
        {rows.length === 0 && <StateBox kind="empty" title="조건에 맞는 프로젝트가 없어요" desc="검색어나 필터를 바꾸거나 필터를 초기화해 보세요." action="필터 초기화" onAction={reset} />}
      </div></div>
      {view === 'revenue' && <p className="utp-table-foot">실제 투입은 계약 시작일부터 기준 범위 전체의 합이에요 · 정기결제 플랫폼 운영·고도화는 12. 3. 이후 기록이 갱신되지 않았어요</p>}
    </section>
    {undo && <UtToast onClose={() => setUndo(null)}>{undo.was ? '즐겨찾기를 해제했어요' : '즐겨찾기에 추가했어요'}
      <button type="button" className="utp-toast-action" onClick={() => { setFavorite(undo.id, undo.was); setUndo(null) }}>되돌리기</button></UtToast>}
  </>
}
