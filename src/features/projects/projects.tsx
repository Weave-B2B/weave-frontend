import { ProjectWorkTab } from './ProjectWorkTab'
import { ProjectBudgetTab } from './ProjectBudgetTab'
import { recordProjectView } from './api/projects'
/* Figma "⭐ Projects (확인용)" — 프로젝트 홈·상세·문서 기준·요청 목록과 모달 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Slot } from '../../components/Slot'
import { shortDate, won } from '../../shared/lib/format'
import { type ChangeRequest, type Project } from '../../shared/types/domain'
import { getProjectOverview, type ProjectOverviewDetail } from './api/projects'
import type { CustomerListResponse, ProjectListItem, ProjectListQuery, ProjectListResponse, ProjectScope, ProjectSummary } from './api/projects'
import { acceptIntake, deleteChangeRequest, dismissIntake, getChangeRequest, listDismissedRequests, listRequestTrash, purgeChangeRequest, restoreChangeRequest, listChangeRequests, channelLabel } from '../requests/api/changeRequests'
import { AppFrame } from '../../layouts/AppLayout'
import { AppGnb, ProjectLnb, type PrimaryTab } from '../../layouts/ProjectLayout'
import { ProjectTop } from './ProjectTop'
import { RequestDismissed, RequestDrawer, RequestInbox, RequestTable, RequestTrash, type RequestDismissedSource, type RequestTrashSource } from '../requests/projectRequests'
import { RequestReview } from '../requests/requestReview'
import { RequestCreateModal } from '../requests/RequestCreateModal'
import { toRequest } from '../requests/toRequest'
import { OverviewTab } from './projectOverview'
import { ProjectCreationFlow, type ProjectCreationResult } from './ProjectCreationFlow'
import { isOpenRequest, statusLabel } from '../requests/statusLabel'

/* ───────── 프로젝트 홈 ───────── */
const greeting = () => {
  const hour = Number(new Date().toLocaleString('en-US', { hour: '2-digit', hour12: false, timeZone: 'Asia/Seoul' }))
  return hour < 12 ? '좋은 아침입니다' : hour < 18 ? '좋은 오후입니다' : '좋은 저녁입니다'
}

/** 서버 요약 → 카드 문구. 아직 연결되지 않은 값(null)은 숫자 대신 '-', 구분자가 붙지 않게 한다 */
function summaryCards(summary: ProjectSummary | null): string[][] {
  const pending = '집계 준비 중'
  const count = (value: number | null | undefined) => value === null || value === undefined ? '-' : `${value.toLocaleString('ko-KR')}건`
  const join = (items: [string, number | null | undefined][]) => items.flatMap(([label, value]) => value === null || value === undefined ? [] : [`${label} ${count(value)}`]).join(' · ')
  const needs = summary?.needsReview, progress = summary?.inProgress, nego = summary?.negotiating
  const krw = summary?.unbilled?.find((item) => item.currency === 'KRW')
  return [
    ['확인 필요', count(needs?.count), needs?.count === null || !needs ? pending : join([['AI 검토', needs.aiReviewCount], ['승인', needs.approvalCount]]) || pending],
    ['처리 중', count(progress?.count), progress?.count === null || !progress ? pending : `프로젝트 ${progress.projectCount ?? '-'}개에서 진행 중`],
    ['고객 협의 중', count(nego?.count), nego?.count === null || !nego ? pending : `답변 대기 ${count(nego.awaitingReplyCount)}`],
    ['미청구', krw?.amount === null || !krw ? '-' : `${Math.round(krw.amount / 10000).toLocaleString('ko-KR')}만원`, !krw ? pending : `청구 가능 ${count(krw.billableCount)}`],
  ]
}
export function ProjectHome({ user, onProfile, onLogout, projects, onOpen, onCreate, managers, loadSummary, loadList, loadCustomers, toRow, onDownload }: { user: { name: string; email: string; provider: 'google' | 'email' } | null; onProfile: () => void; onLogout: () => void; projects: Project[]; onOpen: (id: string) => void; onCreate: (project: Project, pmCompanyMemberId?: string) => Promise<string | null> | void; managers?: { id: string; name: string }[]; loadSummary?: (mine: boolean, signal?: AbortSignal) => Promise<ProjectSummary>; loadList?: (query: ProjectListQuery, signal?: AbortSignal) => Promise<ProjectListResponse>; loadCustomers?: (scope: ProjectScope, signal?: AbortSignal) => Promise<CustomerListResponse>; toRow?: (item: ProjectListItem) => Project; onDownload?: (query: Omit<ProjectListQuery, 'page' | 'size'>) => Promise<void> }) {
  const [profileOpen, setProfileOpen] = useState(false)
  const [scope, setScope] = useState<'전체 프로젝트' | '내 프로젝트'>('전체 프로젝트')
  const [scopeOpen, setScopeOpen] = useState(false)
  const [tab, setTab] = useState<'진행 중' | '완료' | '전체'>('전체')
  const [client, setClient] = useState('')
  const [period, setPeriod] = useState('')
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  // 상단 요약: 조회 범위(전체/내 프로젝트)와 목록이 바뀌면 다시 집계한다
  const [summary, setSummary] = useState<ProjectSummary | null>(null)
  useEffect(() => {
    if (!loadSummary) return
    const controller = new AbortController()
    loadSummary(scope === '내 프로젝트', controller.signal).then((value) => setSummary(value)).catch(() => { if (!controller.signal.aborted) setSummary(null) })
    return () => controller.abort()
  }, [loadSummary, scope, projects])
  const scoped = projects.filter((item) => scope === '전체 프로젝트' || item.mine)
  const demoList = scoped.filter((item) => (tab === '전체' || item.status === tab) && (!client || item.client === client)
    && (!period || (item.start <= `${period}-31` && item.end >= `${period}-01`))
    && `${item.name} ${item.client}`.toLowerCase().includes(search.trim().toLowerCase()))
  const demoCount = (status: string) => scoped.filter((item) => item.status === status).length
  const demoClients = [...new Set(projects.map((item) => item.client))]
  /* ── 실제 연동: 조건을 서버에 넘기고 돌려받은 한 페이지를 그린다 ── */
  const live = Boolean(loadList)
  const [page, setPage] = useState(0)
  const [rows, setRows] = useState<ProjectListItem[]>([])
  const [tabCounts, setTabCounts] = useState<ProjectListResponse['tabCounts'] | null>(null)
  const [totalPages, setTotalPages] = useState(0)
  const [totalElements, setTotalElements] = useState(0)
  const [listState, setListState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [listError, setListError] = useState('')
  const [retry, setRetry] = useState(0)
  const [liveClients, setLiveClients] = useState<string[]>([])
  // 검색은 입력할 때마다 요청하지 않고 300ms 뒤에 반영한다
  const [keyword, setKeyword] = useState('')
  useEffect(() => {
    const timer = window.setTimeout(() => setKeyword(search.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [search])
  useEffect(() => { setPage(0) }, [scope, tab, client, period, keyword])
  useEffect(() => {
    if (!loadList) return
    const controller = new AbortController()
    setListState('loading')
    loadList({
      scope: scope === '내 프로젝트' ? 'MINE' : 'ALL',
      tab: tab === '진행 중' ? 'IN_PROGRESS' : tab === '완료' ? 'COMPLETED' : 'ALL',
      customerName: client || undefined, period: period || undefined, keyword: keyword || undefined, page,
    }, controller.signal).then((value) => {
      if (controller.signal.aborted) return
      setRows(value.content); setTabCounts(value.tabCounts); setTotalPages(value.totalPages); setTotalElements(value.totalElements)
      setListError(''); setListState('ready')
    }).catch((error) => {
      if (controller.signal.aborted) return
      setRows([]); setListError(error instanceof Error ? error.message : '프로젝트 목록을 불러오지 못했습니다.'); setListState('error')
    })
    return () => controller.abort()
  }, [loadList, scope, tab, client, period, keyword, page, retry])
  // 고객사 후보는 조회 범위만 따르고 탭·기간과 무관하다 (서버가 이름순 목록을 준다)
  useEffect(() => {
    if (!loadCustomers) return
    const controller = new AbortController()
    loadCustomers(scope === '내 프로젝트' ? 'MINE' : 'ALL', controller.signal)
      .then((value) => setLiveClients(value.customers.map((item) => item.customerName)))
      .catch(() => { if (!controller.signal.aborted) setLiveClients([]) })
    return () => controller.abort()
  }, [loadCustomers, scope])
  const list = live && toRow ? rows.map(toRow) : demoList
  const count = (status: string) => live ? (tabCounts ? (status === '진행 중' ? tabCounts.inProgress : status === '완료' ? tabCounts.completed : tabCounts.all) : 0) : demoCount(status)
  const clients = live ? liveClients : demoClients
  /* CSV 내보내기 — 화면의 현재 조건(탭·고객사·기간·검색·범위) 그대로, 페이지는 전체 */
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const onExport = () => {
    if (!onDownload) return
    setExporting(true); setExportError('')
    onDownload({
      scope: scope === '내 프로젝트' ? 'MINE' : 'ALL',
      tab: tab === '진행 중' ? 'IN_PROGRESS' : tab === '완료' ? 'COMPLETED' : 'ALL',
      customerName: client || undefined, period: period || undefined, keyword: keyword || undefined,
    }).catch((error) => setExportError(error instanceof Error ? error.message : '다시 시도해 주세요.')).finally(() => setExporting(false))
  }
  const resetFilters = () => { setSearch(''); setClient(''); setPeriod(''); setTab('전체') }
  if (creating) return <CreateProjectModal managers={managers} customers={clients} onClose={() => setCreating(false)} onCreate={async (project, pm) => (await onCreate(project, pm)) || null} />
  return <main className="wv-page">
    <header className="wv-page-head">
      <div><h1>Project Overview</h1><p>{greeting()} {user?.name ? `${user.name}님` : ''} · {new Date().toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'long' })}</p></div>
      <div className="wv-head-actions">
        <div className="wv-dropdown">
          <button type="button" className="wv-chip-button" aria-haspopup="menu" aria-expanded={scopeOpen} onClick={() => setScopeOpen((open) => !open)}>조회 범위<Slot size={16} /></button>
          {scopeOpen && <div className="wv-dropdown-menu" role="menu">{(['전체 프로젝트', '내 프로젝트'] as const).map((value) => <button type="button" role="menuitemradio" aria-checked={scope === value} key={value} className={scope === value ? 'selected' : ''} onClick={() => { setScope(value); setScopeOpen(false) }}>{value}</button>)}</div>}
        </div>
        <button type="button" className="wv-chip-button" onClick={onExport} disabled={exporting} aria-busy={exporting}>{exporting ? '내보내는 중…' : 'CSV 내보내기'}</button>
        <button type="button" className="wv-dark-button" onClick={() => setCreating(true)}>새 프로젝트 생성<Slot /></button>
        <ProfileMenu user={user} open={profileOpen} onToggle={setProfileOpen} onProfile={onProfile} onLogout={onLogout} />
      </div>
    </header>
    <section className="wv-card wv-metrics" aria-label="요약">
      {(loadSummary ? summaryCards(summary) : summaryCards(null)).map(([label, value, sub]) => <div key={label}><span className="wv-tag">{label}</span><strong>{value}</strong><small>{sub}</small></div>)}
    </section>
    <section className="wv-card wv-list">
      <div className="wv-list-toolbar">
        <div className="wv-list-title"><h2>프로젝트 목록</h2><div className="wv-tabs-small" role="tablist">{([['진행 중', count('진행 중')], ['완료', count('완료')], ['전체', count('전체')]] as const).map(([label, value]) => <button type="button" role="tab" aria-selected={tab === label} key={label} className={tab === label ? 'active' : ''} onClick={() => setTab(label)}>{label} {value}</button>)}</div></div>
        <div className="wv-filters">
          <label className="wv-filter"><span>고객사</span><select aria-label="고객사" value={client} onChange={(event) => setClient(event.target.value)}><option value="">전체</option>{clients.map((value) => <option key={value}>{value}</option>)}</select></label>
          <label className="wv-filter"><span>기간</span><input aria-label="기간" type="month" value={period} onChange={(event) => setPeriod(event.target.value)} /></label>
          <label className="wv-search"><input placeholder="프로젝트 · 고객사 검색" value={search} onChange={(event) => setSearch(event.target.value)} /><Slot /></label>
        </div>
      </div>
      <div className="wv-table-scroll"><table className="wv-table wv-project-table">
        <thead><tr>{['프로젝트 명 · 고객사', '담당PM', '계약금액', '기간', '변경 요청 / 확인필요', '누적 변경 영향', '상태'].map((label) => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{list.map((item) => <tr key={item.id} tabIndex={0} onClick={() => onOpen(item.id)} onKeyDown={(event) => { if (event.key === 'Enter') onOpen(item.id) }}>
          <td><strong>{item.name}</strong><small>{item.client}</small></td>
          <td><span className="wv-pm"><span className="wv-avatar" aria-hidden="true" />{item.manager || '-'}</span></td>
          <td>{item.amount ? won(item.amount) : '-'}</td>
          <td className="wv-period"><span>{item.start && item.end ? `${shortDate(item.start)}-${shortDate(item.end)}` : '-'}</span>{item.delay && <b>{item.delay}</b>}</td>
          <td>{item.stats ? `${item.stats.requestCount}건 / ${item.stats.needsReview ?? '-'}${item.stats.needsReview === null ? '' : '건'}` : `${item.requests.length}건 / ${item.requests.reduce((sum, request) => sum + request.reviewCount, 0)}건`}</td>
          <td className="wv-impact"><span>{item.impactMd}</span><span>{item.impactAmount}</span></td>
          <td>{item.status}</td>
        </tr>)}</tbody>
      </table></div>
      {listError && <p className="wv-field-error wv-left" role="alert">프로젝트 목록을 불러오지 못했습니다. {listError} <button type="button" className="wv-text" onClick={() => setRetry((value) => value + 1)}>다시 시도</button></p>}
      {exportError && <p className="wv-field-error wv-left" role="alert">CSV 내보내기에 실패했습니다. {exportError}</p>}
      {!list.length && !listError && (live && listState === 'loading' ? <p className="wv-empty">프로젝트를 불러오는 중이에요…</p>
        : <p className="wv-empty">{client || period || search.trim() ? '조건에 맞는 프로젝트가 없습니다.' : '아직 등록된 프로젝트가 없습니다.'}
          {(client || period || search.trim()) && <button type="button" className="wv-text" onClick={resetFilters}>필터 초기화</button>}</p>)}
      {live && !listError && totalPages > 1 && <div className="wv-pager">
        <button type="button" className="wv-text" onClick={() => setPage((value) => Math.max(0, value - 1))} disabled={page === 0}>이전</button>
        <span>{page + 1} / {totalPages} · 전체 {totalElements}건</span>
        <button type="button" className="wv-text" onClick={() => setPage((value) => Math.min(totalPages - 1, value + 1))} disabled={page + 1 >= totalPages}>다음</button>
      </div>}
    </section>
  </main>
}

/* 프로젝트 홈 오른쪽 위 프로필 버튼: 프로필 설정·로그아웃 */
function ProfileMenu({ user, open, onToggle, onProfile, onLogout }: { user: { name: string; email: string; provider: 'google' | 'email' } | null; open: boolean; onToggle: (open: boolean) => void; onProfile: () => void; onLogout: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) onToggle(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onToggle(false) }
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open, onToggle])
  const name = user?.name || '게스트'
  return <div className="wv-dropdown wv-profile-menu" ref={ref}>
    <button type="button" className="wv-profile-button" aria-label={`${name} 프로필 메뉴`} aria-haspopup="menu" aria-expanded={open} onClick={() => onToggle(!open)}>{name.slice(0, 1)}</button>
    {open && <div className="wv-dropdown-menu wv-profile-dropdown" role="menu">
      <div className="wv-profile-summary"><strong>{name}</strong><small>{user?.email || '로그인하지 않은 상태'}</small>{user?.provider === 'google' && <span className="wv-provider">Google 계정</span>}</div>
      <button type="button" role="menuitem" onClick={() => { onToggle(false); onProfile() }}>프로필 설정</button>
      <button type="button" role="menuitem" onClick={() => { onToggle(false); onLogout() }}>로그아웃</button>
    </div>}
  </div>
}

export function newProject(values: { name: string; client: string; role?: string; manager?: string; start?: string; end?: string; amount?: number }): Project {
  return { id: `p-${Date.now()}`, name: values.name, client: values.client, role: values.role || '', manager: values.manager || '', start: values.start || '', end: values.end || '',
    amount: values.amount || 0, impactMd: '+0MD', impactAmount: '0', status: '진행 중', mine: true, baselineNo: 1, docs: [], requests: [] }
}

/** Existing entry point name is retained; only creation now uses the Figma full-page flow. */
export function CreateProjectModal({ managers, customers, onClose, onCreate }: {
  managers?: { id: string; name: string }[]; customers?: string[]; onClose: () => void;
  onCreate: (project: Project & { contractType?: 'FIXED_PRICE' | 'TIME_AND_MATERIAL'; projectDescription?: string }, pmCompanyMemberId?: string) => Promise<ProjectCreationResult>
}) {
  return <ProjectCreationFlow managers={managers} customers={customers} onClose={onClose}
    onCreate={(values, pm) => onCreate({ ...newProject({ ...values, manager: managers?.find(item => item.id === pm)?.name }), contractType: values.contractType, projectDescription: values.projectDescription }, pm)} />
}

/* ───────── 프로젝트 상세 ───────── */

export function ProjectDetail({ project, live = false, canManage = true, isProjectPm = false, onChange, onAnalyze, onAssistant, onHome, onInbox, openRequestId, openFromInbox = false, onRequestOpened, onDocs, initialTab }: {
  project: Project; live?: boolean; onChange: (project: Project) => void; onAnalyze: (request: ChangeRequest) => void; onAssistant: (request: ChangeRequest) => void; onHome: () => void
  /** 수신함 "전체 요청 보기": 통합 수신함으로 */ onInbox?: () => void
  /** 통합 수신함에서 고른 요청: 불러오면 바로 원문 검토를 연다 */ openRequestId?: string
  /** 원문 검토를 통합 수신함에서 열었으면 목록으로·뒤로가 통합 수신함으로 돌아간다 */ openFromInbox?: boolean
  /** 고른 요청을 열었다: 다시 프로젝트 상세로 들어올 때 같은 요청이 또 열리지 않도록 비운다 */ onRequestOpened?: () => void
  /** 문서 탭: 문서·기준선 최종 디자인(#29) 화면으로 이동한다 (상단바·프로젝트 머리말도 그 화면 것을 쓴다) */ onDocs: () => void
  /** 처음 열 1단 탭 (주소의 ?tab=). 없으면 개요 */ initialTab?: PrimaryTab | null
  /** 프로젝트 PM 또는 회사 관리자: 휴지통 요청을 완전 삭제할 수 있다 */ canManage?: boolean
  /** 이 프로젝트의 PM: 작업 일정을 직접 등록·수정한다 */ isProjectPm?: boolean
}) {
  const [tab, setTab] = useState<PrimaryTab>(initialTab || 'overview')
  const [headerDetail, setHeaderDetail] = useState<ProjectOverviewDetail | null>(null)
  const [attention, setAttention] = useState<{ projectId: string; count: number | null } | null>(null)
  useEffect(() => {
    if (!live || !initialTab || initialTab === 'overview') return
    const controller = new AbortController()
    getProjectOverview(project.id, controller.signal).then(value => { if (!controller.signal.aborted) setHeaderDetail(value) }).catch(() => {})
    return () => controller.abort()
  }, [project.id, live, initialTab])
  const [sub, setSub] = useState<'inbox' | 'list'>('inbox')
  const [workView, setWorkView] = useState<'schedule' | 'linked'>('schedule')
  const [drawer, setDrawer] = useState<ChangeRequest | null>(null)
  /** 원문 검토 화면: 연 목록(수신함·요청 목록) 순서대로 이전·다음 요청으로 옮겨 간다 */
  const [review, setReview] = useState<{ ids: string[]; id: string; fromInbox?: boolean } | null>(null)
  const [modal, setModal] = useState<null | 'request'>(null)
  const [notice, setNotice] = useState('')
  const flash = (text: string) => { setNotice(text); window.setTimeout(() => setNotice(''), 2400) }
  const update = (patch: Partial<Project>) => onChange({ ...project, ...patch })
  useEffect(() => {
    if (live) void recordProjectView(project.id).catch(() => flash('최근 열람 기록을 저장하지 못했어요.'))
  }, [project.id, live])


  const [liveRequests, setLiveRequests] = useState<ChangeRequest[] | null>(null)
  const [requestsFailed, setRequestsFailed] = useState(false)
  const requests = live ? liveRequests || [] : project.requests
  /** 목록 응답에 출처가 있으면(#124) 그대로 쓰고, 구 백엔드면 요청별 상세(원문 출처)를 함께 불러온다 */
  const loadRequests = async () => {
    const list = await listChangeRequests(project.id)
    if (list.every((item) => item.sources)) { setLiveRequests(list.map((item) => toRequest(item))); return }
    const details = await Promise.all(list.map((item) => getChangeRequest(project.id, item.changeRequestId).catch(() => null)))
    setLiveRequests(list.map((item, index) => toRequest(item, details[index]?.sources)))
  }
  const reloadRequests = () => {
    setLiveRequests(null); setRequestsFailed(false)
    loadRequests().catch(() => { setLiveRequests([]); setRequestsFailed(true) })
  }
  /** Drawer 원문: 목록에는 원문이 없어 열 때 상세를 불러온다 */
  const openDrawer = (request: ChangeRequest) => {
    setDrawer(request)
    if (!live || request.originalText !== undefined) return
    getChangeRequest(project.id, request.id).then((detail) => {
      const originalText = detail.sources[0]?.originalText ?? ''
      setLiveRequests((rows) => rows?.map((row) => row.id === request.id ? { ...row, originalText } : row) ?? rows)
      setDrawer((current) => current?.id === request.id ? { ...current, originalText } : current)
    }).catch(() => undefined)
  }
  useEffect(() => {
    if (!live) return
    reloadRequests()
  }, [live, project.id])
  /** 요청 삭제: 실데이터는 건별 DELETE 후 목록을 다시 불러오고, 데모는 프로젝트에서 뺀다 */
  /** 휴지통 화면(요청 목록 탭 안). 데모는 지운 요청을 화면 상태로만 들고 있는다 */
  const [trashOpen, setTrashOpen] = useState(false)
  const [demoTrash, setDemoTrash] = useState<{ request: ChangeRequest; deletedAt: string }[]>([])
  /** 요청 삭제 = 휴지통으로 옮기기. 실데이터는 건별 DELETE 후 목록에서 빼고, 데모는 프로젝트에서 빼 휴지통 상태로 옮긴다 */
  const deleteRequests = async (ids: string[]) => {
    let done = ids
    if (live) {
      const results = await Promise.allSettled(ids.map((id) => deleteChangeRequest(project.id, id)))
      done = ids.filter((_, index) => results[index].status === 'fulfilled')
      if (done.length) setLiveRequests((rows) => rows?.filter((row) => !done.includes(row.id)) ?? rows)
    } else {
      const at = new Date().toISOString()
      setDemoTrash((current) => [...project.requests.filter((request) => ids.includes(request.id)).map((request) => ({ request, deletedAt: at })), ...current])
      update({ requests: project.requests.filter((request) => !ids.includes(request.id)) })
    }
    if (drawer && done.includes(drawer.id)) setDrawer(null)
    const failedCount = ids.length - done.length
    flash(failedCount ? `${failedCount}건을 휴지통으로 옮기지 못했어요.` : `요청 ${done.length}건을 휴지통으로 옮겼어요.`)
    return done
  }
  const trashSource = useMemo<RequestTrashSource>(() => {
    if (live) {
      const each = async (ids: string[], call: (id: string) => Promise<void>) => {
        const results = await Promise.allSettled(ids.map(call))
        return ids.filter((_, index) => results[index].status === 'fulfilled')
      }
      return {
        list: async () => (await listRequestTrash(project.id)).map((item) => ({
          id: item.changeRequestId, number: item.crNumber, title: item.aiTitle || item.title, channel: channelLabel(item.channel || undefined),
          requester: item.requester || '', deletedAt: item.deletedAt, locked: item.usedInProposal,
        })),
        restore: (ids) => each(ids, (id) => restoreChangeRequest(project.id, id)),
        purge: (ids) => each(ids, (id) => purgeChangeRequest(project.id, id)),
      }
    }
    return {
      list: async () => demoTrash.map(({ request, deletedAt }) => ({ id: request.id, number: request.number || '', title: request.title, channel: request.channel, requester: request.owner, deletedAt, locked: false })),
      restore: async (ids) => {
        update({ requests: [...demoTrash.filter((item) => ids.includes(item.request.id)).map((item) => item.request), ...project.requests] })
        setDemoTrash((current) => current.filter((item) => !ids.includes(item.request.id)))
        return ids
      },
      purge: async (ids) => { setDemoTrash((current) => current.filter((item) => !ids.includes(item.request.id))); return ids },
    }
  }, [live, project.id, project.requests, demoTrash])
  /** 제외된 메일 화면(요청 목록 탭 안, #85). 실제 연동일 때만 */
  const [dismissedOpen, setDismissedOpen] = useState(false)
  const dismissedSource = useMemo<RequestDismissedSource>(() => ({
    list: async () => (await listDismissedRequests(project.id)).map((item) => ({
      id: item.changeRequestId, number: item.crNumber, title: item.aiTitle || item.title, channel: channelLabel(item.channel || undefined),
      requester: item.requester || '', receivedAt: item.receivedAt || item.createdAt, reason: item.intake?.reason ?? null,
    })),
    accept: async (ids) => {
      const rows = await listDismissedRequests(project.id)
      const results = await Promise.allSettled(ids.map((id) => {
        const row = rows.find((item) => item.changeRequestId === id)
        return acceptIntake(project.id, { id, reviewVersionId: row?.reviewVersionId, itemCount: row?.scopeSummary?.totalItems ?? 0 })
      }))
      return ids.filter((_, index) => results[index].status === 'fulfilled')
    },
  }), [project.id])
  /** Drawer의 분류 확인: 제외하면 목록에서 빼고, 확정하면 목록을 다시 불러온다 */
  const dismissRequest = async (request: ChangeRequest) => {
    try {
      await dismissIntake(project.id, request.id)
      setLiveRequests((rows) => rows?.filter((row) => row.id !== request.id) ?? rows)
      setDrawer(null); flash('요청을 제외된 메일로 옮겼어요.')
    } catch { flash('요청을 제외하지 못했어요.') }
  }
  const acceptRequest = async (request: ChangeRequest) => {
    try {
      await acceptIntake(project.id, { id: request.id, reviewVersionId: request.reviewVersionId, itemCount: request.itemCount })
      setDrawer(null); flash('변경요청으로 확정했어요.')
      void loadRequests().catch(() => undefined)
    } catch { flash('변경요청으로 확정하지 못했어요.') }
  }
  const openReview = (list: ChangeRequest[]) => (request: ChangeRequest) => {
    setDrawer(null); setReview({ ids: list.map((item) => item.id), id: request.id }); window.scrollTo(0, 0)
  }
  const reviewing = review && requests.find((item) => item.id === review.id)
  const opened = useRef<string | null>(null)
  useEffect(() => {
    if (!openRequestId || opened.current === openRequestId || !requests.some((item) => item.id === openRequestId)) return
    opened.current = openRequestId
    setReview({ ids: requests.map((item) => item.id), id: openRequestId, fromInbox: openFromInbox })
    onRequestOpened?.()
  }, [openRequestId, requests])
  /** 요청 수신함은 끝나지 않은 요청만 (완료·취소 제외) */
  const openRequests = useMemo(() => requests.filter((request) => isOpenRequest(request.status)), [requests])
  const loadingRequests = live && !liveRequests


  if (review && reviewing) {
    const index = review.ids.indexOf(review.id)
    // 진입 위치로 돌아간다: 통합 수신함 → 통합 수신함, 프로젝트 수신함·요청 목록 → 그 탭 (탭 상태는 그대로 남아 있다)
    const back = () => { if (review.fromInbox && onInbox) onInbox(); else { setReview(null); setTab('requests') } }
    return <AppFrame sidebar={{ active: '변경 요청', favorite: headerDetail?.projectName || project.name }}><div className="wv-pd">
      <main className="wv-pd-main">
        <AppGnb onBack={back} projectId={project.id} requestId={live ? reviewing.id : undefined} />
        <ProjectLnb path={reviewing.demo?.crumbs || [headerDetail?.customerName || project.client, headerDetail?.projectName || project.name]} />
        <RequestReview request={reviewing} live={live} projectId={project.id} projectName={headerDetail?.projectName || project.name} client={headerDetail?.customerName || project.client} statusLabel={statusLabel}
          position={{ index, total: review.ids.length }} onBack={back} onAnalyze={() => onAnalyze(reviewing)}
          onMove={(step) => { const id = review.ids[index + step]; if (id) { setReview({ ...review, id }); window.scrollTo(0, 0) } }} />
      </main>
    </div></AppFrame>
  }

  return <AppFrame sidebar={{ active: '프로젝트', favorite: headerDetail?.projectName || project.name }}><div className="wv-pd">
    <main className="wv-pd-main">
      <ProjectTop project={project} live={live} detail={headerDetail} tab={tab} onHome={onHome} requestCount={requests.length} attentionRequestCount={attention?.projectId === project.id ? attention.count : null}
        onTab={(next) => { if (next === 'docs') { onDocs(); return } setTab(next); setDrawer(null); const params = new URLSearchParams({project:project.id,tab:next}); window.history.replaceState(null,'',`#/project?${params}`) }} sub={tab === 'tasks' ? workView : sub} onSub={(next) => { if (next === 'schedule' || next === 'linked') setWorkView(next); else setSub(next); setDrawer(null); setTrashOpen(false); setDismissedOpen(false) }}
        subTabs={tab === 'requests' ? [{ id: 'inbox', label: '수신함' }, { id: 'list', label: '요청 목록' }] : tab === 'tasks' ? [{ id: 'schedule', label: '일정' }, { id: 'linked', label: '업무' }] : []} />
      <section className="wv-pd-content">
      {tab === 'tasks' && <ProjectWorkTab key={`${project.id}-${workView}`} project={{...project,name:headerDetail?.projectName||project.name,start:headerDetail?headerDetail.startDate||'':project.start,end:headerDetail?headerDetail.endDate||'':project.end}} live={live} canEditSchedule={live&&isProjectPm} view={workView}/>}
      {tab === 'budget' && <ProjectBudgetTab projectId={project.id} live={live} canManage={canManage} onOverview={()=>setTab('overview')} onRequests={()=>{setTab('requests');setSub('list')}} onDocs={onDocs}/>}
      {tab === 'overview' && <OverviewTab key={`${live ? 'live' : 'demo'}:${project.id}`} projectId={project.id} live={live} onDetail={setHeaderDetail} onAttention={setAttention}
        onRequests={() => { setTab('requests'); setSub('list'); setDrawer(null); setTrashOpen(false); setDismissedOpen(false) }} onDocs={onDocs}
        onSource={item => {
          const request = requests.find(value => value.id === item.changeRequestId)
          if (request) openReview(requests)(request)
          else { setTab('requests'); setSub('list'); flash('요청 목록에서 원문을 확인해 주세요.') }
        }} onAnalysis={item => onAnalyze(toRequest(item))} />}
      {tab === 'requests' && sub === 'inbox' && <RequestInbox projectId={project.id} requests={openRequests} loading={loadingRequests} failed={requestsFailed} onRetry={reloadRequests} demo={!live} activeId={drawer?.id ?? null} onOpen={openReview(requests)} onAll={onInbox} onDelete={deleteRequests} />}
      {tab === 'requests' && sub === 'list' && trashOpen && <RequestTrash source={trashSource} canPurge={canManage} onBack={() => setTrashOpen(false)} onChanged={() => { if (live) void loadRequests().catch(() => undefined) }} />}
      {tab === 'requests' && sub === 'list' && dismissedOpen && <RequestDismissed source={dismissedSource} onBack={() => setDismissedOpen(false)} onChanged={() => void loadRequests().catch(() => undefined)} />}
      {tab === 'requests' && sub === 'list' && !trashOpen && !dismissedOpen && <RequestTable requests={requests} loading={loadingRequests} failed={requestsFailed} onRetry={reloadRequests} demo={!live} statusLabel={statusLabel} client={headerDetail?.customerName || project.client} activeId={drawer?.id ?? null} onOpen={openDrawer} onReview={openReview(requests)} onCreate={() => setModal('request')} onDelete={deleteRequests} onTrash={() => { setDrawer(null); setTrashOpen(true) }} onDismissed={live ? () => { setDrawer(null); setDismissedOpen(true) } : undefined} />}
      <p className="wv-toast" role="status">{notice}</p>
      </section>
    </main>
    {drawer && <RequestDrawer request={drawer} client={headerDetail?.customerName || project.client} onClose={() => setDrawer(null)} onAnalyze={() => onAnalyze(drawer)} onReview={() => openReview(requests)(drawer)} onAssistant={() => onAssistant(drawer)}
      onDismiss={live ? () => dismissRequest(drawer) : undefined} onAccept={live ? () => acceptRequest(drawer) : undefined} />}

    {modal === 'request' && <RequestCreateModal projectId={live ? project.id : undefined} onClose={() => setModal(null)} onSave={(request, analyze) => {
      setModal(null); setTab('requests'); setSub('list')
      if (live) { if (analyze && request.id) { onAnalyze(request); return } void loadRequests().catch(() => undefined); flash('변경 요청을 등록했어요.'); return }
      update({ requests: [request, ...project.requests] }); if (analyze) onAnalyze(request); else flash('임시 저장했어요.')
    }} />}
  </div></AppFrame>
}
