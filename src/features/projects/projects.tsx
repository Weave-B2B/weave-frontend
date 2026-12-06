import { recordProjectView } from './api/projects'
/* Figma "⭐ Projects (확인용)" — 프로젝트 홈·상세·문서 기준·요청 목록과 모달 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Field } from '../../components/Field'
import { Modal } from '../../components/Modal'
import { Slot } from '../../components/Slot'
import { shortDate, today, won } from '../../shared/lib/format'
import { type ChangeRequest, type Project } from '../../shared/types/domain'
import { getProjectOverview, type ProjectOverviewDetail } from './api/projects'
import type { CustomerListResponse, ProjectListItem, ProjectListQuery, ProjectListResponse, ProjectScope, ProjectSummary } from './api/projects'
import { isAcceptedFile, uploadFile } from '../documents/api/documents'
import { ApiError } from '../../shared/api/client'
import { createChangeRequest, deleteChangeRequest, getChangeRequest, listRequestTrash, purgeChangeRequest, restoreChangeRequest, listChangeRequests, channelLabel, channels, type ChangeRequestListItem, type ChangeRequestSource } from '../requests/api/changeRequests'
import { CircleAlert, Inbox, Files, Calendar } from 'lucide-react'
import { AppFrame } from '../../layouts/AppLayout'
import { AppGnb, ProjectHeader, ProjectLnb, ProjectTabs, primaryTabLabel, type PrimaryTab } from '../../layouts/ProjectLayout'
import { RequestDrawer, RequestInbox, RequestTable, RequestTrash, itemJudgmentLabel, type RequestTrashSource } from '../requests/projectRequests'
import { RequestReview } from '../requests/requestReview'
import { OverviewTab } from './projectOverview'
import './project-detail.css'
import { projectSchedule } from './projectSchedule'
import { ProjectCreationFlow, type ProjectCreationResult } from './ProjectCreationFlow'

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
const monthDay = (value: string | null | undefined) => value ? value.slice(5, 10).replace('-', '.') : '-'
const failMessage = (error: unknown) => error instanceof ApiError && error.status === 403 ? '이 프로젝트의 문서를 바꿀 권한이 없어요.'
  : error instanceof Error ? error.message : '처리하지 못했어요. 잠시 후 다시 시도해 주세요.'
/* 변경 요청 매핑 — 화면 접수 채널 ↔ BE channel */
/** 목록 항목 → 화면 요청. sources: 상세 응답의 원문 출처(구 백엔드) — 없으면 목록의 출처 필드(#124)를 쓴다 */
export const toRequest = (item: ChangeRequestListItem, sources?: ChangeRequestSource[]): ChangeRequest => {
  const source = sources?.[0]
  const receivedAt = source?.receivedAt || item.receivedAt || null
  const list = sources ? sources.map((value) => ({ channel: value.channel, receivedAt: value.receivedAt })) : item.sources || []
  return {
    id: item.changeRequestId, number: item.crNumber, title: item.aiTitle || item.title, status: item.progressStatus,
    channel: channelLabel(source?.channel || item.channel || undefined), owner: source?.requester || item.requester || '미지정',
    createdAt: item.createdAt, originalText: source?.originalText, analysis: item.scopeSummary?.analysisStatus ?? null, runStatus: item.analysisRunStatus ?? null, favorite: item.favorite ?? false,
    sources: list.map((value) => ({ channel: channelLabel(value.channel), receivedAt: value.receivedAt })),
    date: monthDay(receivedAt || item.createdAt), items: [], itemCount: item.scopeSummary?.totalItems ?? 0,
    reviewCount: item.scopeSummary?.pm ? item.scopeSummary.pm.unclear + item.scopeSummary.pm.unjudged : 0,
    itemRows: item.items?.map((value) => ({ content: value.content, judgment: itemJudgmentLabel(value.pmStatus) })),
  }
}
const statuses: Record<string, string> = { RECEIVED: '접수', IN_REVIEW: '검토 중', REVIEWING: '검토 중', NEGOTIATING: '고객 협의', APPROVED: '승인', CLOSED: '종료', CANCELLED: '취소' }
export const statusLabel = (code: string | undefined) => code ? statuses[code] || code : '-'

export function ProjectDetail({ project, live = false, canManage = true, onChange, onAnalyze, onAssistant, onHome, onInbox, openRequestId, openFromInbox = false, onRequestOpened, onDocs, initialTab }: {
  project: Project; live?: boolean; onChange: (project: Project) => void; onAnalyze: (request: ChangeRequest) => void; onAssistant: (request: ChangeRequest) => void; onHome: () => void
  /** 수신함 "전체 요청 보기": 통합 수신함으로 */ onInbox?: () => void
  /** 통합 수신함에서 고른 요청: 불러오면 바로 원문 검토를 연다 */ openRequestId?: string
  /** 원문 검토를 통합 수신함에서 열었으면 목록으로·뒤로가 통합 수신함으로 돌아간다 */ openFromInbox?: boolean
  /** 고른 요청을 열었다: 다시 프로젝트 상세로 들어올 때 같은 요청이 또 열리지 않도록 비운다 */ onRequestOpened?: () => void
  /** 문서 탭: 문서·기준선 최종 디자인(#29) 화면으로 이동한다 (상단바·프로젝트 머리말도 그 화면 것을 쓴다) */ onDocs: () => void
  /** 처음 열 1단 탭 (주소의 ?tab=). 없으면 개요 */ initialTab?: PrimaryTab | null
  /** 프로젝트 PM 또는 회사 관리자: 휴지통 요청을 완전 삭제할 수 있다 */ canManage?: boolean
}) {
  const [tab, setTab] = useState<PrimaryTab>(initialTab || 'overview')
  const [headerDetail, setHeaderDetail] = useState<ProjectOverviewDetail | null>(null)
  useEffect(() => {
    if (!live || !initialTab || initialTab === 'overview') return
    const controller = new AbortController()
    getProjectOverview(project.id, controller.signal).then(value => { if (!controller.signal.aborted) setHeaderDetail(value) }).catch(() => {})
    return () => controller.abort()
  }, [project.id, live, initialTab])
  const [sub, setSub] = useState<'inbox' | 'list'>('inbox')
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
  const loadingRequests = live && !liveRequests
  const headerStart = headerDetail ? headerDetail.startDate || '' : project.start
  const headerEnd = headerDetail ? headerDetail.endDate || '' : project.end
  const due = projectSchedule(headerStart, headerEnd).remaining
  const currentBaseline = headerDetail ? headerDetail.currentBaseline?.baselineVersionNo ?? null : project.stats?.currentBaselineVersionNo
  const metrics = [
    { label: '열린 변경 요청', value: live ? (headerDetail?.requestStatus?.openCount !== undefined ? `${headerDetail.requestStatus.openCount}건` : project.stats?.openRequestCount === undefined ? '-' : `${project.stats.openRequestCount}건`) : `${requests.length}건`, icon: Inbox },
    { label: '지금 처리할 일', value: '-', icon: CircleAlert },
    { label: '현재 기준선', value: live ? (currentBaseline === undefined ? '-' : currentBaseline === null ? '없음' : `V${currentBaseline}`) : project.baselineNo ? `V${project.baselineNo}` : '없음', icon: Files },
    { label: '마감까지', value: due === null ? '-' : due < 0 ? `${-due}일 지남` : `${due}일`, icon: Calendar },
  ]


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
      <AppGnb onBack={onHome} projectId={project.id} />
      <ProjectLnb path={[headerDetail?.customerName || project.client, headerDetail?.contractType === 'TIME_AND_MATERIAL' ? '준위임 계약' : headerDetail?.contractType === 'FIXED_PRICE' ? '도급 계약' : primaryTabLabel(tab)]} />
      <ProjectHeader name={headerDetail?.projectName || project.name} status={headerDetail ? ({PREPARING:'준비 중',IN_PROGRESS:'진행 중',COMPLETED:'완료',CANCELLED:'취소'}[headerDetail.projectStatus]) : project.status} start={headerStart} end={headerEnd} metrics={metrics} />
      <div className="wv-pd-gap" />
      <ProjectTabs tab={tab} onTab={(next) => { if (next === 'docs') { onDocs(); return } setTab(next); setDrawer(null) }} sub={sub} onSub={(next) => { setSub(next); setDrawer(null); setTrashOpen(false) }}
        subTabs={[{ id: 'inbox', label: '수신함' }, { id: 'list', label: '요청 목록' }]} />
      <section className="wv-pd-content">
      {tab === 'overview' && <OverviewTab key={`${live ? 'live' : 'demo'}:${project.id}`} projectId={project.id} live={live} onDetail={setHeaderDetail} />}
      {tab === 'requests' && sub === 'inbox' && <RequestInbox projectId={project.id} requests={requests} loading={loadingRequests} failed={requestsFailed} onRetry={reloadRequests} demo={!live} activeId={drawer?.id ?? null} onOpen={openReview(requests)} onAll={onInbox} onDelete={deleteRequests} />}
      {tab === 'requests' && sub === 'list' && trashOpen && <RequestTrash source={trashSource} canPurge={canManage} onBack={() => setTrashOpen(false)} onChanged={() => { if (live) void loadRequests().catch(() => undefined) }} />}
      {tab === 'requests' && sub === 'list' && !trashOpen && <RequestTable requests={requests} loading={loadingRequests} failed={requestsFailed} onRetry={reloadRequests} demo={!live} statusLabel={statusLabel} client={headerDetail?.customerName || project.client} activeId={drawer?.id ?? null} onOpen={openDrawer} onReview={openReview(requests)} onCreate={() => setModal('request')} onDelete={deleteRequests} onTrash={() => { setDrawer(null); setTrashOpen(true) }} />}
      <p className="wv-toast" role="status">{notice}</p>
      </section>
    </main>
    {drawer && <RequestDrawer request={drawer} client={headerDetail?.customerName || project.client} onClose={() => setDrawer(null)} onAnalyze={() => onAnalyze(drawer)} onReview={() => openReview(requests)(drawer)} onAssistant={() => onAssistant(drawer)} />}

    {modal === 'request' && <RequestCreateModal projectId={live ? project.id : undefined} onClose={() => setModal(null)} onSave={(request, analyze) => {
      setModal(null); setTab('requests'); setSub('list')
      if (live) { if (analyze && request.id) { onAnalyze(request); return } void loadRequests().catch(() => undefined); flash('변경 요청을 등록했어요.'); return }
      update({ requests: [request, ...project.requests] }); if (analyze) onAnalyze(request); else flash('임시 저장했어요.')
    }} />}
  </div></AppFrame>
}



/** projectOptions: 프로젝트가 정해지지 않은 화면(GNB 빠른 생성)에서 고를 프로젝트. onSave의 세 번째 값은 등록한 프로젝트 */
export function RequestCreateModal({ projectId: fixedProjectId, projectOptions, onClose, onSave }: { projectId?: string; projectOptions?: { id: string; name: string }[]; onClose: () => void; onSave: (request: ChangeRequest, analyze: boolean, projectId?: string) => void }) {
  const [chosenProject, setChosenProject] = useState('')
  const choosing = !fixedProjectId && !!projectOptions
  const projectId = fixedProjectId || (choosing ? chosenProject || undefined : undefined)
  const [channel, setChannel] = useState('이메일')
  const [text, setText] = useState('')
  const [files, setFiles] = useState<{ name: string; size: string; file?: File }[]>([])
  const [saving, setSaving] = useState(false)
  const [requester, setRequester] = useState('')
  const [team, setTeam] = useState('')
  const [date, setDate] = useState(today())
  const [error, setError] = useState('')
  /** 실제 연동은 문서와 같은 규칙(PDF · 50MB 이하)만 받는다 */
  const pick = (list: FileList | null) => {
    const all = Array.from(list || [])
    const valid = projectId ? all.filter(isAcceptedFile) : all
    setError(valid.length < all.length ? 'PDF 형식의 50MB 이하 파일만 첨부할 수 있어요.' : '')
    return valid.map((file) => ({ name: file.name, size: `${Math.max(1, Math.round(file.size / 1_048_576))}MB`, file }))
  }
  const save = async (analyze: boolean) => {
    if (choosing && !projectId) { setError('프로젝트를 선택해 주세요.'); return }
    if (!text.trim() && !files.length) { setError('요청 원문을 입력하거나 파일을 첨부해 주세요.'); return }
    const title = text.trim().split('\n')[0].slice(0, 40) || files[0].name
    if (projectId) {
      // BE는 원문이 필수다. 첨부는 저장소에 올린 뒤 fileObjectId로 넘긴다 (현재 PDF만 허용)
      if (!text.trim()) { setError('요청 원문을 입력해 주세요.'); return }
      setSaving(true); setError('')
      try {
        const fileObjectIds: string[] = []
        for (const item of files) fileObjectIds.push(await uploadFile(projectId, item.file!, 'REQUEST_ATTACHMENT'))
        const who = [requester.trim(), team.trim() && `(${team.trim()})`].filter(Boolean).join(' ')
        const created = await createChangeRequest(projectId, { title, originalText: text.trim(), channel: channels.find(([label]) => label === channel)?.[1] || 'OTHER',
          requester: who || null, receivedAt: new Date(`${date}T09:00:00+09:00`).toISOString(), fileObjectIds })
        onSave({ id: created.changeRequestId, number: created.crNumber, status: created.progressStatus, title, channel, owner: who || '미지정', date: date.slice(5).replace('-', '.'), reviewCount: 0, items: [] }, analyze, projectId)
      } catch (reason) { setError(failMessage(reason)) } finally { setSaving(false) }
      return
    }
    onSave({ id: `r-${Date.now()}`, title, channel, owner: requester || '미지정', date: date.slice(5).replace('-', '.'), reviewCount: 0, items: [] }, analyze)
  }
  return <Modal label="변경 요청 등록" onClose={onClose} className="wv-request-modal">
    <h2 className="wv-modal-title">변경 요청 등록</h2>
    <div className="wv-modal-form">
      {choosing && <Field label="프로젝트"><select value={chosenProject} onChange={(event) => { setChosenProject(event.target.value); setFiles([]) }}><option value="">선택</option>{projectOptions!.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>}
      <div className="wv-channel-tabs" role="tablist" aria-label="접수 채널">{['이메일', '회의 메모', '전화', '메신저', '기타'].map((value) => <button type="button" role="tab" aria-selected={channel === value} key={value} className={channel === value ? 'active' : ''} onClick={() => setChannel(value)}>{value}</button>)}</div>
      <label className="wv-source-box"><span className="wv-sr-only">요청 원문</span>{!text && <span className="wv-source-placeholder" aria-hidden="true"><Slot size={20} dark />원문을 입력하거나 붙여 넣어 주세요. (스크린샷, 음성 파일 등)</span>}<textarea value={text} onChange={(event) => setText(event.target.value)} /></label>
      <div className="wv-divider-label"><span>관련 자료(첨부)</span></div>
      {files.length ? <div className="wv-attach-list">{files.map((file, index) => <span className="wv-attach" key={`${file.name}-${index}`}><Slot size={22} dark /><span><strong>{file.name}</strong><small>{file.size}</small></span><button type="button" aria-label={`${file.name} 삭제`} onClick={() => setFiles((list) => list.filter((_, position) => position !== index))}>×</button></span>)}<label className="wv-attach-more" aria-label="파일 더 첨부">+<input type="file" multiple onChange={(event) => { setFiles((current) => [...current, ...pick(event.target.files)]); event.target.value = '' }} /></label></div>
        : <label className="wv-attach-zone"><span aria-hidden="true">+</span><small>요청과 함께 전달받은 파일이 있다면 첨부해주세요.</small><input type="file" multiple onChange={(event) => { setFiles(pick(event.target.files)); event.target.value = '' }} /></label>}
      <fieldset className="wv-pair"><legend className="wv-field-label">요청자</legend><div><input aria-label="요청자 이름" placeholder="김서연" value={requester} onChange={(event) => setRequester(event.target.value)} maxLength={50} /><input aria-label="요청자 소속" placeholder="소속" value={team} onChange={(event) => setTeam(event.target.value)} maxLength={50} /></div></fieldset>
      <Field label="요청 일시"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
      {error && <p className="wv-field-error" role="alert">{error}</p>}
      <div className="wv-modal-actions"><button type="button" className="wv-secondary" disabled={saving} onClick={() => void save(false)}>{projectId ? '등록' : '임시 저장'}</button><button type="button" className="wv-primary" disabled={saving} onClick={() => void save(true)}>{saving ? '등록 중…' : '등록하고 AI 분석'}</button></div>
    </div>
  </Modal>
}
