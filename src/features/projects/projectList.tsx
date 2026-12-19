/* Figma 프로젝트 홈: 개인 즐겨찾기·최근 열람, 서버 필터·정렬, 실제 검토 대상 연결. */
import { useContext, useEffect, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Ellipsis, Search, Star } from 'lucide-react'
import { getProjectList, getCustomers, setProjectFavorite, type ProjectListItem, type ProjectListResponse, type ProjectListTab, type ProjectScope, type ProjectListSort, type ProjectContractType } from './api/projects'
import { errorMessage } from '../../shared/api/client'
import { AppFrame } from '../../layouts/AppLayout'
import { AppGnb } from '../../layouts/ProjectLayout'
import { AiActivityContext, AiActivityPanel } from '../ai-workspace/aiActivity'
import { listChangeRequests, type ChangeRequestListItem } from '../requests/api/changeRequests'
import { CreateProjectModal } from './projects'
import type { ProjectCreationResult } from './ProjectCreationFlow'
import { StatusBadge, type BadgeTone } from '../../components/Badge'
import { ProjectTimeline } from './ProjectTimeline'
import { Modal } from '../../components/Modal'
import { REQUEST_KIND_LABELS, splitNewCount } from '../requests/requestKind'

const statusTone: Record<string, BadgeTone> = { PREPARING: 'neutral', IN_PROGRESS: 'ai', COMPLETED: 'success', CANCELLED: 'danger' }
const statusText: Record<string, string> = { PREPARING: '준비 중', IN_PROGRESS: '진행 중', COMPLETED: '완료', CANCELLED: '취소' }
const contractText: Record<string, string> = { FIXED_PRICE: '도급 계약', TIME_AND_MATERIAL: '준위임 계약' }
const tabs: [ProjectListTab, string][] = [['ALL', '전체'], ['IN_PROGRESS', '진행 중'], ['NEEDS_REVIEW', '확인 필요'], ['COMPLETED', '완료 및 보관'], ['FAVORITES', '즐겨찾기']]
type Filters = { scope: ProjectScope; tab: ProjectListTab; customer: string; contractType: ProjectContractType | ''; sort: ProjectListSort; keyword: string; page: number }
const initialFilters: Filters = { scope: 'ALL', tab: 'ALL', customer: '', contractType: '', sort: 'RECENTLY_VIEWED', keyword: '', page: 0 }

export function ProjectListScreen({ onOpen, onCreate, onOpenWorkspace, onFavoriteChange, managers, newRequestCounts = {}, newInquiryCounts = {} }: {
  onOpen: (projectId: string) => void
  /** 즐겨찾기 저장 성공 (사이드바 반영용) */
  onFavoriteChange?: (projectId: string, favorite: boolean) => void
  onCreate: (values: { name: string; client: string; role?: string; start?: string; end?: string; amount?: number; contractType?: ProjectContractType; projectDescription?: string }, pmCompanyMemberId?: string) => Promise<ProjectCreationResult>
  onOpenWorkspace: (projectId: string, requestId: string) => void
  managers?: { id: string; name: string }[]
  /** 프로젝트 ID별 신규 변경 요청 수 (이름 옆 빨간 숫자) */
  newRequestCounts?: Record<string, number>
  /** 프로젝트별 신규 중 문의·일정 수 (#147) */
  newInquiryCounts?: Record<string, number>
}) {
  const [creating, setCreating] = useState(false), [activity, setActivity] = useState(false)
  const [filters, setFilters] = useState<Filters>(initialFilters)
  const [search, setSearch] = useState(''), [retry, setRetry] = useState(0)
  const [result, setResult] = useState<ProjectListResponse | null>(null)
  const [customers, setCustomers] = useState<string[]>([]), [error, setError] = useState(''), [loading, setLoading] = useState(true)
  const [actionError, setActionError] = useState(''), [saving, setSaving] = useState<Set<string>>(new Set())
  const [targets, setTargets] = useState<'received' | 'reanalysis' | null>(null)
  const change = (values: Partial<Filters>) => setFilters(current => ({ ...current, ...values, page: 0 }))
  // 새 프로젝트 생성: 주소가 바뀌지 않는 화면이라 방문 기록을 하나 남겨, 브라우저 뒤로가기도 이전 화면이 아니라 프로젝트 홈으로 돌아오게 한다
  const openCreate = () => { window.history.pushState({ ...window.history.state, wvProjectCreate: true }, ''); setCreating(true) }
  const closeCreate = () => {
    setRetry(value => value + 1)
    if (window.history.state?.wvProjectCreate) window.history.back() // popstate에서 닫힌다
    else setCreating(false)
  }
  useEffect(() => {
    if (!creating) return
    const onPop = () => { if (!window.history.state?.wvProjectCreate) setCreating(false) }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [creating])
  // 신규 고객 요청·진행중인 AI 분석: 접근 가능한 프로젝트 전체의 요청 목록에서 센다. 하나라도 못 읽으면 '-'
  //  - 신규 고객 요청: 진행 상태가 접수(RECEIVED)로 남아 있는 요청
  //  - 진행중인 AI 분석: 분석 대기(QUEUED, 워커 큐 대기)·분석 중(RUNNING)인 요청
  const { projects: aiProjects } = useContext(AiActivityContext)
  const aiProjectKey = aiProjects.map(project => project.id).join(',')
  /** undefined: 불러오는 중, null: 실패 */
  const [allRequests, setAllRequests] = useState<ChangeRequestListItem[] | null | undefined>(undefined)
  useEffect(() => {
    const controller = new AbortController(); setAllRequests(undefined)
    Promise.all(aiProjects.map(project => listChangeRequests(project.id, controller.signal)))
      .then(lists => { if (!controller.signal.aborted) setAllRequests(lists.flat()) })
      .catch(() => { if (!controller.signal.aborted) setAllRequests(null) })
    return () => controller.abort()
  }, [aiProjectKey, retry])
  const receivedRequests = allRequests?.filter(item => item.progressStatus === 'RECEIVED') ?? null
  const analyzing = allRequests?.filter(item => item.analysisRunStatus === 'QUEUED' || item.analysisRunStatus === 'RUNNING').length ?? null
  useEffect(() => {
    const timer = setTimeout(() => setFilters(current => current.keyword === search.trim() ? current : { ...current, keyword: search.trim(), page: 0 }), 300)
    return () => clearTimeout(timer)
  }, [search])
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('')
    getProjectList({ scope: filters.scope, tab: filters.tab, customerName: filters.customer || undefined,
      contractType: filters.contractType || undefined, sort: filters.sort, keyword: filters.keyword || undefined, page: filters.page }, controller.signal)
      .then(value => { if (!controller.signal.aborted) { setResult(value); setLoading(false) } })
      .catch(reason => { if (!controller.signal.aborted) { setResult(null); setError(errorMessage(reason)); setLoading(false) } })
    return () => controller.abort()
  }, [filters, retry])
  useEffect(() => {
    const controller = new AbortController()
    getCustomers(filters.scope, controller.signal).then(value => { if (!controller.signal.aborted) setCustomers(value.customers.map(item => item.customerName)) }).catch(() => {})
    return () => controller.abort()
  }, [filters.scope, retry])
  const toggleFavorite = async (item: ProjectListItem) => {
    if (saving.has(item.projectId)) return
    setActionError(''); setSaving(current => new Set(current).add(item.projectId))
    const value = !item.favorite
    setResult(current => current ? { ...current, content: current.content.map(row => row.projectId === item.projectId ? { ...row, favorite: value } : row) } : current)
    try { await setProjectFavorite(item.projectId, value); onFavoriteChange?.(item.projectId, value); setRetry(current => current + 1) }
    catch (reason) {
      setResult(current => current ? { ...current, content: current.content.map(row => row.projectId === item.projectId ? { ...row, favorite: item.favorite } : row) } : current)
      setActionError(`즐겨찾기를 저장하지 못했습니다. ${errorMessage(reason)}`)
    } finally { setSaving(current => { const next = new Set(current); next.delete(item.projectId); return next }) }
  }
  const showNeedsReview = () => {
    setSearch(''); setFilters(current => ({ ...initialFilters, scope: current.scope, tab: 'NEEDS_REVIEW' }))
  }
  if (creating) return <CreateProjectModal managers={managers} customers={customers} onClose={closeCreate}
    onCreate={(project, pm) => onCreate({ name: project.name, client: project.client, start: project.start, end: project.end, contractType: project.contractType, projectDescription: project.projectDescription }, pm)} />
  const rows = result?.content || []
  const attention = result?.attention
  const metric = (value: number | null | undefined, unit = '건') => attention?.available && value != null ? `${value}${unit}` : '-'
  const targetRequests = targets === 'received'
    ? (receivedRequests || []).map(request => ({ projectId: request.projectId, changeRequestId: request.changeRequestId, title: request.aiTitle || request.title || request.crNumber }))
    : (attention?.requests || []).filter(request => request.needsReanalysis)
  const targetsReady = targets === 'received' ? receivedRequests !== null : !!attention?.available
  return <AppFrame sidebar={{ active: '프로젝트' }}><div className="wv-pl">
    <AppGnb onBack={() => window.history.back()} />
    <main className="wv-pl-main"><header className="wv-pl-head"><h1>프로젝트</h1><div className="wv-pl-actions">
      <button type="button" className="wv-pl-button primary" onClick={openCreate}>새 프로젝트 생성</button>
    </div></header>
    <div className="wv-pl-section-label">
      <strong>지금 확인할 일</strong>
      <span>현재 프로젝트 열람 권한은 {filters.scope === 'MINE' ? '내 프로젝트로 부여된 일부' : '사내 프로젝트 전체'}입니다. </span>
    </div>
    <section className="wv-pl-metrics" aria-label="지금 확인할 일">
      <SummaryCard title="확인 필요 프로젝트" value={metric(attention?.needsReviewProjects, '개')} detail="고객 요청이 들어온 프로젝트" action="해당 프로젝트만 보기" onClick={showNeedsReview} />
      <SummaryCard title="신규 고객 요청" value={receivedRequests == null ? '-' : `${receivedRequests.length}건`} detail="접수 후 아직 검토를 시작하지 않은 요청" action="요청 보기" onClick={() => setTargets('received')} />
      <SummaryCard title="재분석 필요" value={metric(attention?.reanalysisRequests)} detail="기준 문서가 바뀌어 재분석이 필요한 요청" action="AI Workspace에서 확인" onClick={() => setTargets('reanalysis')} />
      <SummaryCard title="진행중인 AI 분석" value={analyzing == null ? '-' : `${analyzing}건`} detail="분석 중이거나 분석 대기 중인 요청" action="AI 작업 현황 열기" onClick={() => setActivity(true)} />
    </section>
    {!loading && !error && !attention?.available && <p className="wv-pl-state" role="status">검토 현황을 불러오지 못했습니다. <button type="button" className="wv-pl-link" onClick={() => setRetry(value => value + 1)}>다시 시도</button></p>}
    <p className="wv-pl-summary-note"></p>
    <section className="wv-pl-list" aria-label="프로젝트 목록"><div className="wv-pl-toolbar">
      <nav className="wv-pl-tabs" aria-label="프로젝트 상태">{tabs.map(([id, label]) => <button key={id} type="button" aria-current={filters.tab === id ? 'page' : undefined} className={filters.tab === id ? 'active' : ''} onClick={() => change({ tab: id })}>{label}</button>)}</nav>
      <label className="wv-pl-search-inline"><Search size={16} /><input aria-label="프로젝트 검색" type="search" placeholder="프로젝트 검색" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <details className="wv-pl-sort"><summary className="wv-pl-button">정렬<ChevronDown size={14} /></summary><div role="menu" aria-label="정렬">
        {([['DEADLINE_ASC', '마감 임박순'], ['RECENTLY_VIEWED', '최근 열람 순(기본)'], ['RESET', '필터 초기화']] as const).map(([value, label]) => <button type="button" key={value} role="menuitemradio" aria-checked={value !== 'RESET' && filters.sort === value} onClick={event => {
          change({ sort: value === 'RESET' ? 'RECENTLY_VIEWED' : value }); event.currentTarget.closest('details')?.removeAttribute('open')
        }}>{label}</button>)}
      </div></details>
      <div className="wv-pl-filters"><select aria-label="고객사" value={filters.customer} onChange={event => change({ customer: event.target.value })}><option value="">고객사</option>{customers.map(name => <option key={name}>{name}</option>)}</select>
        <select aria-label="계약 유형" value={filters.contractType} onChange={event => change({ contractType: event.target.value === 'RESET' ? '' : event.target.value as Filters['contractType'] })}>
          <option value="" disabled hidden>계약 유형</option><option value="FIXED_PRICE">도급 계약</option><option value="TIME_AND_MATERIAL">준위임 계약</option><option value="RESET">필터 초기화</option>
        </select>
        <label className="wv-pl-mine">내 프로젝트<input role="switch" aria-label="내 프로젝트" type="checkbox" checked={filters.scope === 'MINE'} onChange={event => change({ scope: event.target.checked ? 'MINE' : 'ALL' })} /></label>
      </div></div>
      <p className="wv-pl-condition">표시 조건 · {tabs.find(([id]) => id === filters.tab)?.[1]}{filters.customer ? ` · ${filters.customer}` : ''}{filters.contractType ? ` · ${contractText[filters.contractType]}` : ''} · {filters.sort === 'DEADLINE_ASC' ? '마감 임박순' : '최근 열람 순(기본)'}{filters.tab === 'COMPLETED' ? ' · 완료 프로젝트' : ''}</p>
      {actionError && <p className="wv-pl-state" role="alert">{actionError}</p>}
      {error ? <p className="wv-pl-state" role="alert">프로젝트 목록을 불러오지 못했습니다. {error}<button type="button" className="wv-pl-link" onClick={() => setRetry(value => value + 1)}>다시 시도</button></p> :
        <div className="wv-pl-scroll" aria-busy={loading}><table className="wv-pl-table"><thead><tr><th>프로젝트</th><th>상태</th><th>기간·마감</th><th>미해결 변경 요청</th><th>현재 기준선</th><th>확인 사항</th><th>최근 갱신</th><th><span className="wv-sr-only">즐겨찾기·메뉴</span></th></tr></thead>
          <tbody>{!loading && rows.map(item => <ProjectRow key={item.projectId} item={item} newCount={newRequestCounts[item.projectId] ?? 0} newInquiryCount={newInquiryCounts[item.projectId] ?? 0} onOpen={onOpen} onFavorite={() => void toggleFavorite(item)} saving={saving.has(item.projectId)} />)}</tbody></table></div>}
      {!error && (loading || !rows.length) && <p className="wv-pl-state">{loading ? '프로젝트를 불러오는 중입니다.' : '조건에 맞는 프로젝트가 없습니다.'}</p>}
      {result && !loading && result.totalPages > 1 && <nav className="wv-pl-pager" aria-label="페이지"><button type="button" className="wv-pl-button" disabled={filters.page === 0} onClick={() => setFilters(value => ({ ...value, page: value.page - 1 }))}><ChevronLeft size={16} />이전</button><span>{filters.page + 1}/{result.totalPages} · 전체 {result.totalElements}개</span><button type="button" className="wv-pl-button" disabled={filters.page + 1 >= result.totalPages} onClick={() => setFilters(value => ({ ...value, page: value.page + 1 }))}>다음<ChevronRight size={16} /></button></nav>}
    </section></main>{activity && <AiActivityPanel onClose={() => setActivity(false)} />}
    {targets && <Modal label={targets === 'received' ? '신규 고객 요청' : '문서 변경 후 재검토'} onClose={() => setTargets(null)} className="wv-pl-target-dialog">
      <h2>{targets === 'received' ? '신규 고객 요청' : '문서 변경 후 재검토'}</h2>
      <p>{targets === 'received' ? '확인할 요청을 선택해 주세요.' : 'AI Workspace에서 확인할 요청을 선택해 주세요. 분석은 자동 실행되지 않습니다.'}</p>
      {loading || (targets === 'received' && allRequests === undefined) ? <p role="status">불러오는 중입니다.</p> : !targetsReady ? <p role="alert">검토 현황을 불러오지 못했습니다. <button type="button" onClick={() => setRetry(value => value + 1)}>다시 시도</button></p>
        : !targetRequests.length ? <p>현재 해당하는 요청이 없습니다.</p> : <ul>{targetRequests.map(request => <li key={request.changeRequestId}><span>{request.title}</span><button type="button" className="wv-pl-button" onClick={() => {
          setTargets(null); onOpenWorkspace(request.projectId, request.changeRequestId)
        }}>{targets === 'received' ? '요청 열기' : 'AI Workspace 열기'}</button></li>)}</ul>}
      <button type="button" className="wv-pl-button" onClick={() => setTargets(null)}>닫기</button>
    </Modal>}
  </div></AppFrame>
}
function SummaryCard({ title, value, detail, action, onClick }: { title: string; value: string; detail: string; action: string; onClick: () => void }) {
  return <article className="wv-pl-metric"><p>{title}</p><strong>{value}</strong><span>{detail}</span><button type="button" className="wv-pl-link" onClick={onClick}>{action}<ChevronRight size={14} /></button></article>
}
/** 신규 요청 수: 변경 요청과 문의·일정을 따로 (#147) */
function NewBadges({ total, inquiry }: { total: number; inquiry: number }) {
  const { change, inquiry: other } = splitNewCount(total, inquiry)
  const badge = (count: number, label: string, tone: string) => count > 0 && <span className={`wv-pl-new-count${tone}`} title={`신규 ${label} ${count}건`} aria-label={`신규 ${label} ${count}건`}>{count > 99 ? '99+' : count}</span>
  return <>{badge(change, REQUEST_KIND_LABELS.CHANGE, '')}{badge(other, REQUEST_KIND_LABELS.INQUIRY, ' inquiry')}</>
}
function ProjectRow({ item, newCount, newInquiryCount, onOpen, onFavorite, saving }: { item: ProjectListItem; newCount: number; newInquiryCount: number; onOpen: (id: string) => void; onFavorite: () => void; saving: boolean }) {
  return <tr tabIndex={0} onClick={() => onOpen(item.projectId)} onKeyDown={event => { if (event.target === event.currentTarget && event.key === 'Enter') onOpen(item.projectId) }}>
    <td className="wv-pl-name"><strong>{item.projectName}<NewBadges total={newCount} inquiry={newInquiryCount} /></strong><small>{item.customerName} · {item.contractType ? contractText[item.contractType] : '계약 유형 미확인'}</small></td>
    <td><StatusBadge tone={statusTone[item.projectStatus]}>{statusText[item.projectStatus]}</StatusBadge></td>
    <td><ProjectTimeline start={item.startDate} end={item.endDate} /></td>
    <td>{item.openChangeRequestCount === undefined ? '확인할 수 없음' : `미해결 ${item.openChangeRequestCount}건`}</td>
    <td>{item.currentBaseline === undefined ? '확인할 수 없음' : item.currentBaseline === null ? '기준선 없음' : `V${item.currentBaseline.baselineVersionNo}`}</td>
    <td>{item.needsReviewCount == null ? <small>확인 정보 없음</small> : item.needsReviewCount > 0 ? <StatusBadge tone="warn">확인 필요 {item.needsReviewCount}건</StatusBadge> : <small>확인 필요 없음</small>}</td>
    <td><small title="최근 갱신 시각 조회 기능 준비 중">—</small></td>
    <td><div className="wv-pl-row-actions" onClick={event => event.stopPropagation()}><button className={`wv-pl-icon ${item.favorite ? 'is-favorite' : ''}`} type="button" disabled={saving} aria-label={`${item.projectName} 즐겨찾기`} aria-pressed={!!item.favorite} onClick={onFavorite}><Star size={17} fill={item.favorite ? 'currentColor' : 'none'} /></button><button className="wv-pl-icon" type="button" disabled aria-label={`${item.projectName} 더보기`} title="추가 메뉴 준비 중"><Ellipsis size={17} /></button></div></td>
  </tr>
}
