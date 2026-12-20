/* 새 디자인 프로젝트 목록 (실서비스). 조건은 서버(A-02)가 적용하고 화면은 결과만 그린다 */
import { useEffect, useRef, useState } from 'react'
import { Download, Filter, Plus, RotateCcw, Search, Star, X } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import type { ProjectContractType, ProjectListItem, ProjectListResponse } from '../projects/api/projects'
import type { ProjectCreationResult } from '../projects/ProjectCreationFlow'
import { CreateProjectModal } from '../projects/projects'
import { UtButton, UtSegment, UtToast } from '../../demo/ut56/ui'
import { PageHeader, Pager, SortMenu, StateBox, Tag, usePopover } from '../../demo/ut56/projects/ui'
import { initialListQuery, LIST_PAGE_SIZE, liveProjectSource, type LiveListQuery } from './source'
import { countLabel, deadlineLabel, money, needsAttention, periodLabel, SORT_OPTIONS, STATUS_LABEL, TAB_OPTIONS } from './model'

const MEMORY_KEY = 'zr.projects.list'
type View = 'basic' | 'impact'
type Memory = { query: LiveListQuery; view: View; focusId?: string }
const readMemory = (): Memory => {
  try { const saved = JSON.parse(sessionStorage.getItem(MEMORY_KEY) || 'null') as Memory | null; if (saved?.query) return { ...saved, query: { ...initialListQuery, ...saved.query } } } catch { /* 저장 값이 없거나 깨졌으면 처음 조건 */ }
  return { query: initialListQuery, view: 'basic' }
}
type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: ProjectListResponse; at: Date }

function FilterMenu({ query, customers, onChange }: { query: LiveListQuery; customers: string[] | null; onChange: (patch: Partial<LiveListQuery>) => void }) {
  const { open, setOpen, ref } = usePopover()
  const count = (query.tab !== initialListQuery.tab ? 1 : 0) + (query.customer ? 1 : 0)
  return <div className="utp-popover-wrap" ref={ref}>
    <UtButton aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Filter size={16} strokeWidth={1.5} aria-hidden="true" />필터{count > 0 && <span className="utp-count">{count}</span>}
    </UtButton>
    {open && <div className="utp-popover" role="dialog" aria-label="필터">
      <fieldset><legend>상태</legend>{TAB_OPTIONS.map((option) =>
        <label key={option.id}><input type="radio" name="zrp-tab" checked={query.tab === option.id} onChange={() => onChange({ tab: option.id })} />{option.label}</label>)}</fieldset>
      <fieldset><legend>고객</legend>
        <label><input type="radio" name="zrp-customer" checked={!query.customer} onChange={() => onChange({ customer: '' })} />전체</label>
        {customers === null ? <p className="utp-note">고객 목록을 불러오지 못했어요</p> : customers.map((name) =>
          <label key={name}><input type="radio" name="zrp-customer" checked={query.customer === name} onChange={() => onChange({ customer: name })} />{name}</label>)}
      </fieldset>
    </div>}
  </div>
}

const unknown = <span className="muted">확인 못 함</span>

export type ProjectListLiveProps = {
  onOpen: (projectId: string) => void
  onCreate: (values: { name: string; client: string; role?: string; start?: string; end?: string; amount?: number; contractType?: ProjectContractType; projectDescription?: string }, pmCompanyMemberId?: string) => Promise<ProjectCreationResult>
  /** 즐겨찾기 저장 성공 (사이드바 반영용) */
  onFavoriteChange?: (projectId: string, favorite: boolean) => void
  managers?: { id: string; name: string }[]
  /** 프로젝트별 신규 변경 요청 수 */
  newRequestCounts?: Record<string, number>
}

export function ProjectListLive({ onOpen, onCreate, onFavoriteChange, managers, newRequestCounts = {} }: ProjectListLiveProps) {
  const [creating, setCreating] = useState(false)
  const [memory, setMemory] = useState(readMemory)
  const { query, view, focusId } = memory
  const [keyword, setKeyword] = useState(query.keyword)
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [reload, setReload] = useState(0)
  const [customers, setCustomers] = useState<string[] | null>([])
  const [notice, setNotice] = useState('')
  const [exporting, setExporting] = useState(false)
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({})
  const remember = (patch: Partial<Memory>) => setMemory((current) => {
    const next = { ...current, ...patch }
    try { sessionStorage.setItem(MEMORY_KEY, JSON.stringify(next)) } catch { /* 저장 못 해도 목록은 그대로 쓴다 */ }
    return next
  })
  const setQuery = (patch: Partial<LiveListQuery>) => remember({ query: { ...query, page: 0, ...patch } })

  useEffect(() => {
    if (keyword === query.keyword) return
    const timer = setTimeout(() => setQuery({ keyword }), 300)
    return () => clearTimeout(timer)
  })
  useEffect(() => {
    const controller = new AbortController()
    setLoad({ state: 'loading' })
    liveProjectSource.list(query, controller.signal)
      .then((data) => setLoad({ state: 'ready', data, at: new Date() }))
      .catch((error) => { if (!controller.signal.aborted) setLoad({ state: 'error', message: errorMessage(error) }) })
    return () => controller.abort()
  }, [query, reload])
  useEffect(() => {
    const controller = new AbortController()
    liveProjectSource.customers(query.mine, controller.signal).then((list) => setCustomers(list.map((item) => item.customerName))).catch(() => { if (!controller.signal.aborted) setCustomers(null) })
    return () => controller.abort()
  }, [query.mine])
  useEffect(() => { if (load.state === 'ready' && focusId) rowRefs.current[focusId]?.focus({ preventScroll: true }) }, [load.state]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = load.state === 'ready' ? load.data.content : []
  const filtered = query.tab !== initialListQuery.tab || !!query.customer || !!query.keyword.trim() || query.mine
  const reset = () => { setKeyword(''); remember({ query: initialListQuery }) }
  const open = (project: ProjectListItem) => { remember({ focusId: project.projectId }); onOpen(project.projectId) }
  const toggleFavorite = async (project: ProjectListItem) => {
    if (load.state !== 'ready') return
    const next = !project.favorite
    const patch = (favorite: boolean) => setLoad((current) => current.state === 'ready'
      ? { ...current, data: { ...current.data, content: current.data.content.map((item) => item.projectId === project.projectId ? { ...item, favorite } : item) } } : current)
    patch(next)
    try { await liveProjectSource.setFavorite(project.projectId, next); onFavoriteChange?.(project.projectId, next) } catch (error) { patch(!next); setNotice(`즐겨찾기를 바꾸지 못했어요. ${errorMessage(error)}`) }
  }
  /** A-05: 목록과 같은 조건(쪽 제외)으로 서버가 만든 CSV를 받는다 */
  const exportCsv = async () => {
    setExporting(true)
    try {
      const { blob, filename } = await liveProjectSource.exportCsv(query)
      const url = URL.createObjectURL(blob), link = document.createElement('a')
      link.href = url; link.download = filename || 'projects.csv'; link.click(); URL.revokeObjectURL(url)
    } catch (error) { setNotice(`CSV를 내보내지 못했어요. ${errorMessage(error)}`) } finally { setExporting(false) }
  }
  const total = load.state === 'ready' ? load.data.tabCounts.all : null
  const time = load.state === 'ready' ? load.at.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false }) : ''
  const chips = [
    ...(query.tab !== initialListQuery.tab ? [{ label: `상태: ${TAB_OPTIONS.find((item) => item.id === query.tab)?.label}`, clear: () => setQuery({ tab: initialListQuery.tab }) }] : []),
    ...(query.customer ? [{ label: `고객: ${query.customer}`, clear: () => setQuery({ customer: '' }) }] : []),
  ]

  if (creating) return <CreateProjectModal managers={managers} customers={customers || []} onClose={() => { setCreating(false); setReload((value) => value + 1) }}
    onCreate={(project, pm) => onCreate({ name: project.name, client: project.client, start: project.start, end: project.end, contractType: project.contractType, projectDescription: project.projectDescription }, pm)} />
  return <>
    <PageHeader title="프로젝트" desc={load.state === 'ready'
      ? `${filtered ? `${load.data.totalElements}개 (볼 수 있는 ${total}개 중)` : `볼 수 있는 프로젝트 ${total}개`} · ${time} 조회`
      : load.state === 'error' ? '프로젝트 목록 조회 실패' : '불러오는 중'}
      action={<><UtButton disabled={exporting} onClick={() => void exportCsv()}><Download size={16} strokeWidth={1.5} aria-hidden="true" />{exporting ? '내보내는 중…' : 'CSV 내보내기'}</UtButton>
        <UtButton variant="primary" onClick={() => setCreating(true)}><Plus size={16} strokeWidth={1.5} aria-hidden="true" />새 프로젝트</UtButton></>} />
    <section className="utp-section">
      <div className="utp-row utp-toolbar">
        <div className="utp-row"><UtSegment label="보기" value={view} options={[{ id: 'basic', label: '기본' }, { id: 'impact', label: '금액·변경 영향' }] as { id: View; label: string }[]} onChange={(next) => remember({ view: next })} />
          <label className="utp-switch"><input type="checkbox" role="switch" checked={query.mine} onChange={(event) => setQuery({ mine: event.target.checked })} />내 담당</label></div>
        <div className="utp-row"><label className="utp-search"><Search size={16} strokeWidth={1.5} aria-hidden="true" />
          <input value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="고객·프로젝트 검색" aria-label="고객·프로젝트 검색" />
          {keyword && <button type="button" aria-label="검색어 지우기" onClick={() => { setKeyword(''); setQuery({ keyword: '' }) }}><X size={14} strokeWidth={1.5} /></button>}
        </label>
        <FilterMenu query={query} customers={customers} onChange={setQuery} /></div>
        <span className="utp-grow" />
        <SortMenu value={query.sort} options={SORT_OPTIONS} onChange={(sort) => setQuery({ sort })} />
      </div>
      {chips.length > 0 && <div className="utp-row">
        {chips.map((chip) => <span key={chip.label} className="utp-chip">{chip.label}
          <button type="button" aria-label={`${chip.label} 해제`} onClick={chip.clear}><X size={14} strokeWidth={1.5} /></button></span>)}
        <span className="utp-grow" />
        <button type="button" className="utp-text-button" onClick={reset}><RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />필터 초기화</button>
      </div>}
      <div className="ut-table-wrap utp-list-table"><div className="utp-table-scroll">
        <table className="ut-table utp-table">
          <thead><tr>
            <th style={{ width: 52 }}><span className="wv-sr-only">즐겨찾기</span></th><th>프로젝트</th><th>상태</th>
            {view === 'basic' ? <><th>내 확인</th><th>열린 요청</th><th>담당 PM</th><th>계약 기간</th></> : <><th>계약 금액</th><th>추가 공수</th><th>추가 금액</th><th>일정 영향</th></>}
          </tr></thead>
          {load.state === 'ready' && <tbody>{rows.map((project) => <tr key={project.projectId} ref={(node) => { rowRefs.current[project.projectId] = node }} tabIndex={-1}
            className={`clickable${focusId === project.projectId ? ' selected' : ''}`} onClick={() => open(project)}>
            <td><button type="button" className="utp-star" aria-pressed={!!project.favorite} aria-label={project.favorite ? `${project.projectName} 즐겨찾기 해제` : `${project.projectName} 즐겨찾기`}
              onClick={(event) => { event.stopPropagation(); void toggleFavorite(project) }}><Star size={18} strokeWidth={1.5} fill={project.favorite ? 'currentColor' : 'none'} /></button></td>
            <td style={{ minWidth: 200, width: '32%' }}><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); open(project) }}>{project.projectName}</button><small>{project.customerName}</small></td>
            <td className="nowrap"><Tag tone={needsAttention(project) ? 'warning' : project.projectStatus === 'COMPLETED' ? 'success' : 'neutral'}>{needsAttention(project) ? '확인 필요' : STATUS_LABEL[project.projectStatus]}</Tag>
              {!project.myProjectRole && <small>구성원 아님 · 상세 권한 확인</small>}</td>
            {view === 'basic' ? <>
              <td className="nowrap">{countLabel(project.needsReviewCount) ? <><span className="strong">{countLabel(project.needsReviewCount)}</span><small>확인 필요 요청</small></> : unknown}</td>
              <td className="nowrap"><span className="strong">{project.openChangeRequestCount ?? project.changeRequestCount}건{newRequestCounts[project.projectId] ? <span className="utp-count utp-new">신규 {newRequestCounts[project.projectId]}</span> : null}</span><small>전체 {project.changeRequestCount}건</small></td>
              <td className="nowrap">{project.pmName ? `${project.pmName} PM` : <span className="muted">지정 안 됨</span>}</td>
              <td className="nowrap"><span className="strong">{deadlineLabel(project)}</span><small>{periodLabel(project.startDate, project.endDate)}</small></td>
            </> : <>
              <td className="nowrap">{money(project.contractAmount, project.projectCurrency) || unknown}</td>
              <td className="nowrap">{project.cumulativeImpact?.additionalMd != null ? `${project.cumulativeImpact.additionalMd} MD` : unknown}</td>
              <td className="nowrap">{money(project.cumulativeImpact?.additionalAmount ?? null, project.projectCurrency) || unknown}</td>
              <td className="nowrap">{project.cumulativeImpact?.scheduleImpactDays != null ? `${project.cumulativeImpact.scheduleImpactDays}일` : unknown}</td>
            </>}
          </tr>)}</tbody>}
        </table>
        {load.state === 'loading' && <StateBox kind="loading" title="프로젝트를 불러오고 있어요" />}
        {load.state === 'error' && <StateBox kind="error" title="프로젝트 목록을 불러오지 못했어요" desc={`다시 불러오기 전에는 프로젝트가 없다고 보지 않아요. ${load.message}`} action="다시 불러오기" onAction={() => setReload((value) => value + 1)} />}
        {load.state === 'ready' && !rows.length && (filtered
          ? <StateBox kind="empty" title="조건에 맞는 프로젝트가 없어요" desc="검색어나 필터를 바꾸거나 필터를 초기화해 보세요." action="필터 초기화" onAction={reset} />
          : <StateBox kind="empty" title="볼 수 있는 프로젝트가 없어요" desc="프로젝트를 만들거나 구성원으로 초대받으면 여기에 보여요." />)}
      </div></div>
      {load.state === 'ready' && load.data.totalPages > 1 && <Pager current={query.page + 1} pages={load.data.totalPages}
        total={`${load.data.totalElements}개 중 ${query.page * LIST_PAGE_SIZE + 1}–${query.page * LIST_PAGE_SIZE + rows.length}`} onChange={(page) => remember({ query: { ...query, page: page - 1 } })} />}
      {view === 'impact' && <p className="utp-table-foot">금액과 변경 영향은 서버가 집계한 값이에요 · 집계 전이거나 볼 권한이 없으면 0이 아니라 '확인 못 함'으로 보여요 · 실제 투입 공수는 아직 연결되지 않았어요</p>}
    </section>
    {notice && <UtToast tone="danger" onClose={() => setNotice('')}>{notice}</UtToast>}
  </>
}
