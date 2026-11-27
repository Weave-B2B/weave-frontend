/* Figma "⭐ Projects (확인용)" — 프로젝트 홈·상세·문서 기준·요청 목록과 모달 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Field, Modal, MoreMenu, Slot, shortDate, today, won, type ChangeRequest, type DocRole, type Project, type ProjectDoc } from './core'
import type { CustomerListResponse, ProjectListItem, ProjectListQuery, ProjectListResponse, ProjectScope, ProjectSummary } from '../api/projects'
import {
  addBaselineDocuments, changeBaselineDocumentRole, createBaseline, createDocument, endBaseline, getCurrentBaseline, isAcceptedFile, isAcceptedWorkbookFile, IMPACT_WORKBOOK_LABEL, listDocuments,
  removeBaselineDocument, setApprovalStatus, uploadFile, type BaselineDocument, type BaselineInput, type DocumentCategory, type DocumentType,
} from '../api/documents'
import { ApiError } from '../api/client'
import { createChangeRequest, getChangeRequest, listChangeRequests, type ChangeRequestListItem, type ChannelCode } from '../api/changeRequests'
import { retryDocumentProcessing, updateDocumentVersion } from '../api/workflow'
import { DocumentOptionsDialog } from './analysis/DocumentOptionsDialog'

/* ───────── 프로젝트 홈 ───────── */
const demoSummary = [['확인 필요', 'N건', 'AI 검토: 3건 · 승인: N'], ['처리 중', 'N건', '4개 프로젝트에서 진행 중'], ['고객 협의 중', 'N건', '답변 대기 3건'], ['미청구', 'N만원', '청구 가능 4건']]
/** 서버 요약 → 카드 문구. 아직 연결되지 않은 값(null)은 숫자 대신 '-'로 보여 준다 */
function summaryCards(summary: ProjectSummary | null): string[][] {
  const pending = '집계 준비 중'
  const count = (value: number | null | undefined) => value === null || value === undefined ? '-' : `${value.toLocaleString('ko-KR')}건`
  const needs = summary?.needsReview, progress = summary?.inProgress, nego = summary?.negotiating
  const krw = summary?.unbilled.find((item) => item.currency === 'KRW')
  return [
    ['확인 필요', count(needs?.count), needs?.count === null || !needs ? pending : `AI 검토: ${needs.aiReviewCount ?? '-'}건 · 승인: ${needs.approvalCount ?? '-'}건`],
    ['처리 중', count(progress?.count), progress?.projectCount === null || !progress ? pending : `${progress.projectCount}개 프로젝트에서 진행 중`],
    ['고객 협의 중', count(nego?.count), nego?.count === null || !nego ? pending : `답변 대기 ${nego.awaitingReplyCount ?? '-'}건`],
    ['미청구', krw?.amount === null || !krw ? '-' : `${Math.round(krw.amount / 10000).toLocaleString('ko-KR')}만원`, !krw ? pending : `청구 가능 ${krw.billableCount ?? '-'}건`],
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
  return <main className="wv-page">
    <header className="wv-page-head">
      <div><h1>Project Overview</h1><p>좋은 아침입니다. 업데이트 날짜</p></div>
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
      {(loadSummary ? summaryCards(summary) : demoSummary).map(([label, value, sub]) => <div key={label}><span className="wv-tag">{label}</span><strong>{value}</strong><small>{sub}</small></div>)}
    </section>
    <section className="wv-card wv-list">
      <div className="wv-list-toolbar">
        <div className="wv-list-title"><h2>프로젝트 목록</h2><div className="wv-tabs-small" role="tablist">{([['진행 중', count('진행 중')], ['완료', count('완료')], ['전체', scoped.length]] as const).map(([label, value]) => <button type="button" role="tab" aria-selected={tab === label} key={label} className={tab === label ? 'active' : ''} onClick={() => setTab(label)}>{label} {value}</button>)}</div></div>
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
          <td><span className="wv-avatar" title={item.manager} aria-label={item.manager} /></td>
          <td>{item.amount ? won(item.amount) : '000,000,000'}</td>
          <td className="wv-period"><span>{item.start && item.end ? `${shortDate(item.start)}-${shortDate(item.end)}` : '00.00.00-00.00'}</span>{item.delay && <b>{item.delay}</b>}</td>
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
    {creating && <CreateProjectModal managers={managers} onClose={() => setCreating(false)} onCreate={async (project, pm) => { const message = await onCreate(project, pm); if (!message) setCreating(false); return message || null }} />}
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

/* 새 프로젝트 생성 — 회사의 역할은 직접 입력(예: SI 업체).
 * managers가 있으면(로그인 후) 담당자는 회사 구성원 중에서 고르고, 그 구성원이 프로젝트 PM이 된다 */
function CreateProjectModal({ managers, onClose, onCreate }: { managers?: { id: string; name: string }[]; onClose: () => void; onCreate: (project: Project, pmCompanyMemberId?: string) => Promise<string | null> }) {
  const [amount, setAmount] = useState('')
  const [start, setStart] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    if (!form.reportValidity() || busy) return
    const data = new FormData(form)
    const text = (key: string) => String(data.get(key) || '').trim()
    if (!text('name') || !text('client') || !text('role') || !text('manager')) return
    const pm = managers?.find((item) => item.id === text('manager'))
    setBusy(true); setError('')
    try {
      const message = await onCreate(newProject({ name: text('name'), client: text('client'), role: text('role'), manager: pm?.name || text('manager'), start: text('start'), end: text('end'), amount: Number(amount) }), pm?.id)
      if (message) setError(message)
    } catch (reason) { setError(reason instanceof Error ? reason.message : '프로젝트를 만들지 못했어요.') }
    finally { setBusy(false) }
  }
  return <Modal label="새 프로젝트 생성" onClose={onClose} className="wv-create-modal">
    <h2 className="wv-modal-title">새 프로젝트 생성</h2>
    <form className="wv-modal-form" onSubmit={submit}>
      <Field label="프로젝트명"><input name="name" placeholder="모노마켓 커머스 구축" required maxLength={100} /></Field>
      <Field label="고객사 / 수행사 이름"><input name="client" placeholder="모노마켓" required maxLength={100} /></Field>
      <fieldset className="wv-pair"><legend className="wv-field-label">회사의 역할</legend><div><input name="role" aria-label="회사의 역할" placeholder="SI 업체" required maxLength={50} className="strong" />{managers?.length ? <select name="manager" aria-label="담당자명" required defaultValue={managers[0].id} style={{ width: '100%', height: 46, padding: '0 20px', border: '1px solid var(--line-strong)', borderRadius: 6, background: '#fff', fontSize: 13 }}>{managers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select> : <input name="manager" aria-label="담당자명" placeholder="담당자명" required maxLength={50} />}</div></fieldset>
      <Field label="프로젝트 기간"><span className="wv-date-range"><input name="start" type="date" aria-label="프로젝트 시작일" required value={start} onChange={(event) => setStart(event.target.value)} /><span>-</span><input name="end" type="date" aria-label="프로젝트 종료일" min={start || undefined} required /></span></Field>
      <Field label="총 계약 금액"><input aria-label="총 계약 금액" inputMode="numeric" placeholder="000,000,000" required value={amount.replace(/\B(?=(\d{3})+(?!\d))/g, ',')} onChange={(event) => setAmount(event.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 15))} /></Field>
      {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
      <button className="wv-primary wv-block wv-tall" type="submit" disabled={busy}>프로젝트 생성</button>
    </form>
  </Modal>
}

/* ───────── 프로젝트 상세 ───────── */
const docTypes = ['기능명세서', '과업범위기술서', '계약서', '견적서', '변경합의서', '승인 증빙', IMPACT_WORKBOOK_LABEL, '기타']
const shortType: Record<string, string> = { 기능명세서: '기능명세', 과업범위기술서: '과업범위', 계약서: '계약', 견적서: '견적서', 변경합의서: '변경합의', '승인 증빙': '승인 증빙', 기타: '기타' }
/* 실제 연동용 매핑 — 화면 문서 유형 ↔ BE DocumentType */
const typeCode: Record<string, DocumentType> = { 기능명세서: 'FUNCTIONAL_SPEC', 과업범위기술서: 'SOW', 계약서: 'CONTRACT', 견적서: 'QUOTATION', 변경합의서: 'CHANGE_ORDER', '승인 증빙': 'APPROVAL_EVIDENCE', [IMPACT_WORKBOOK_LABEL]: 'IMPACT_WORKBOOK', 기타: 'OTHER' }
const typeLabel: Record<DocumentType, string> = { FUNCTIONAL_SPEC: '기능명세', SOW: '과업범위', CONTRACT: '계약', QUOTATION: '견적서', CHANGE_ORDER: '변경합의', APPROVAL_EVIDENCE: '승인 증빙', IMPACT_WORKBOOK: IMPACT_WORKBOOK_LABEL, OTHER: '기타' }
const categoryLabel: Record<DocumentCategory, string> = { CONTRACT_SCOPE: '계약 · 범위', PLANNING_SPEC: '기획 · 명세', ESTIMATE_COST: '견적 · 비용', AGREEMENT_APPROVAL: '합의 · 승인', OTHER: '기타' }
const roleLabel: Record<BaselineDocument['roleDisplay'], DocRole> = { APPLIED: '기준 적용', UNDER_REVIEW: '검토 중', REFERENCE: '참고' }
const monthDay = (value: string | null | undefined) => value ? value.slice(5, 10).replace('-', '.') : '-'
const toDoc = (doc: BaselineDocument): ProjectDoc => ({
  id: doc.documentVersionId, documentId: doc.documentId, title: doc.documentTitle, type: typeLabel[doc.documentType] || doc.documentType,
  version: `V${doc.documentVersionNo}`, role: roleLabel[doc.roleDisplay], registered: monthDay(doc.registeredAt), effective: doc.documentEffectiveDate, processing: doc.processingStatus,
  approved: doc.documentApprovalStatus === 'APPROVED',
})
/** 화면 판단 역할 → 기준선 역할 (검토 중은 BASELINE + 초안) */
const toInput = (doc: ProjectDoc): BaselineInput => ({ documentVersionId: doc.id, judgmentRole: doc.role === '참고' ? 'REFERENCE' : 'BASELINE' })
const failMessage = (error: unknown) => error instanceof ApiError && error.status === 403 ? '이 프로젝트의 문서를 바꿀 권한이 없어요.'
  : error instanceof Error ? error.message : '처리하지 못했어요. 잠시 후 다시 시도해 주세요.'
/* 변경 요청 매핑 — 화면 접수 채널 ↔ BE channel */
const channels: [string, ChannelCode][] = [['이메일', 'EMAIL'], ['회의 메모', 'MEETING'], ['전화', 'PHONE'], ['메신저', 'MESSENGER'], ['기타', 'OTHER']]
const channelLabel = (code: string | undefined) => channels.find(([, value]) => value === code)?.[0] || code || '-'
const toRequest = (item: ChangeRequestListItem, source?: { requester: string | null; channel: string; receivedAt: string }): ChangeRequest => ({
  id: item.changeRequestId, number: item.crNumber, title: item.aiTitle || item.title, status: item.progressStatus, channel: channelLabel(source?.channel), owner: source?.requester || '미지정',
  date: monthDay(source?.receivedAt || item.createdAt), items: [], itemCount: item.scopeSummary?.totalItems ?? 0,
  reviewCount: item.scopeSummary?.pm ? item.scopeSummary.pm.unclear + item.scopeSummary.pm.unjudged : 0,
})
const statuses: Record<string, string> = { RECEIVED: '접수', IN_REVIEW: '검토 중', REVIEWING: '검토 중', NEGOTIATING: '고객 협의', APPROVED: '승인', CLOSED: '종료', CANCELLED: '취소' }
const statusLabel = (code: string | undefined) => code ? statuses[code] || code : '-'
const signed = (value: number | null | undefined, unit: string) => value === null || value === undefined ? '-' : `${value > 0 ? '+' : ''}${value.toLocaleString('ko-KR')}${unit}`

export function ProjectDetail({ project, live = false, onChange, onAnalyze, onAssistant, onHome }: { project: Project; live?: boolean; onChange: (project: Project) => void; onAnalyze: (request: ChangeRequest) => void; onAssistant: (request: ChangeRequest) => void; onHome: () => void }) {
  const [tab, setTab] = useState<'docs' | 'requests'>('docs')
  const [modal, setModal] = useState<null | 'doc' | 'picker' | 'request' | 'end'>(null)
  // 문서 옵션 수정 창의 대상 문서 (실제 연동일 때만)
  const [optionDoc, setOptionDoc] = useState<ProjectDoc | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const [selectedDoc, setSelectedDoc] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const hasDocs = project.docs.length > 0
  const pending = project.docs.filter((doc) => doc.pending)
  const days = project.end ? Math.ceil((new Date(project.end).getTime() - Date.now()) / 86_400_000) : null
  const progress = project.start && project.end ? Math.min(100, Math.max(0, (Date.now() - new Date(project.start).getTime()) / (new Date(project.end).getTime() - new Date(project.start).getTime()) * 100)) : 0
  const flash = (text: string) => { setNotice(text); window.setTimeout(() => setNotice(''), 2400) }
  const update = (patch: Partial<Project>) => onChange({ ...project, ...patch })

  /* 실제 연동: 현재 기준선을 다시 불러와 표를 채운다. 기준선이 바뀔 때마다 BE가 새 번호(#N+1)를 만든다 */
  const [impactDocs, setImpactDocs] = useState<ProjectDoc[]>([])
  const [baselineId, setBaselineId] = useState<string | null>(null)
  const [baselineDate, setBaselineDate] = useState<string | null>(null)
  const [liveRequests, setLiveRequests] = useState<ChangeRequest[] | null>(null)
  const requests = live ? liveRequests || [] : project.requests
  const reviewTotal = requests.reduce((sum, request) => sum + request.reviewCount, 0)
  const [loading, setLoading] = useState(live)
  const [busy, setBusy] = useState(false)
  const latest = useRef(project)
  latest.current = project
  const refresh = async () => {
    const [{ currentBaseline }, documents] = await Promise.all([getCurrentBaseline(project.id), listDocuments(project.id)])
    setImpactDocs(documents.filter((d) => d.documentType === 'IMPACT_WORKBOOK' && d.latestVersion).map((d) => ({
      id: d.latestVersion!.documentVersionId, documentId: d.documentId, title: d.documentTitle, type: IMPACT_WORKBOOK_LABEL,
      version: `V${d.latestVersion!.documentVersionNo}`, role: d.latestVersion!.documentApprovalStatus === 'APPROVED' ? '기준 적용' : '검토 중',
      registered: monthDay(d.createdAt), effective: d.latestVersion!.documentEffectiveDate, processing: d.latestVersion!.processingStatus,
      approved: d.latestVersion!.documentApprovalStatus === 'APPROVED',
    })))
    setBaselineId(currentBaseline?.baselineId || null)
    setBaselineDate(currentBaseline?.baselineEffectiveDate || null)
    onChange({ ...latest.current, docs: currentBaseline?.documents.map(toDoc) || [], baselineNo: currentBaseline?.baselineVersionNo || latest.current.baselineNo })
  }
  /** 목록에는 채널·요청자가 없어 요청별 상세(원문 출처)를 함께 불러온다 */
  const loadRequests = async () => {
    const list = await listChangeRequests(project.id)
    const details = await Promise.all(list.map((item) => getChangeRequest(project.id, item.changeRequestId).catch(() => null)))
    setLiveRequests(list.map((item, index) => toRequest(item, details[index]?.sources[0])))
  }
  useEffect(() => {
    if (!live) return
    loadRequests().catch((error) => { setLiveRequests([]); flash(failMessage(error)) })
    refresh().catch((error) => flash(failMessage(error))).finally(() => setLoading(false))
  }, [live, project.id])
  /** 서버 작업 → 표 새로 고침 → 안내. 실패하면 표를 서버 상태로 되돌린다 */
  const run = async (task: () => Promise<unknown>, done: string) => {
    if (busy) return
    setBusy(true)
    try { await task(); await refresh(); flash(done) }
    catch (error) { flash(failMessage(error)); await refresh().catch(() => undefined) }
    finally { setBusy(false) }
  }

  // 문서 추가: 기준선이 비어 있으면 바로 반영, 이미 기준 문서가 있으면 "새로운 기준 생성 / 현재 버전에 적용" 선택 대기
  const addDocs = (added: ProjectDoc[]) => {
    const workbooks = added.filter((d) => d.type === IMPACT_WORKBOOK_LABEL)
    const docs = added.filter((d) => d.type !== IMPACT_WORKBOOK_LABEL)
    if (workbooks.length) {
      setImpactDocs((current) => [...current, ...workbooks])
      if (live && !docs.length) void refresh().catch((e) => flash(failMessage(e)))
    }
    if (!docs.length) { flash('영향 산정 자료를 저장했어요. 계약 기준선·임베딩에는 포함되지 않아요.'); return }
    if (live && !baselineId) { void run(() => createBaseline(project.id, docs.map(toInput), docs[0]?.effective || null), '문서를 등록했어요.'); return }
    if (!hasDocs) { update({ docs }); flash('문서를 등록했어요.') }
    else update({ docs: [...project.docs, ...docs.map((doc) => ({ ...doc, pending: true }))] })
  }
  const settle = (mode: 'new' | 'current' | 'cancel') => {
    if (mode === 'cancel') { update({ docs: project.docs.filter((doc) => !doc.pending) }); if (live) flash('등록한 문서는 \'등록된 문서 불러오기\'에서 다시 추가할 수 있어요.'); return }
    if (live && baselineId) {
      const added = project.docs.filter((doc) => doc.pending)
      const effective = added[0]?.effective || null
      if (mode === 'new') void run(() => createBaseline(project.id, [...project.docs.filter((doc) => !doc.pending && doc.role !== '참고'), ...added].map(toInput), effective), '새로운 기준을 만들었어요.')
      else void run(() => addBaselineDocuments(project.id, baselineId, added.map(toInput), null), '현재 기준에 적용했어요.')
      return
    }
    const docs = project.docs.map((doc) => ({ ...doc, pending: false }))
    // 새 기준선은 판단에 쓰는 문서(기준 적용·검토 중)만 이어받는다
    if (mode === 'new') { update({ baselineNo: project.baselineNo + 1, docs: docs.filter((doc) => doc.role !== '참고') }); flash(`새로운 기준 #${project.baselineNo + 1}을 만들었어요.`) }
    else { update({ docs }); flash(`현재 기준 #${project.baselineNo}에 적용했어요.`) }
  }

  /* 판단 역할 변경 — BE 규칙: 기준선에 들어간 승인 버전은 초안으로 되돌릴 수 없다.
   * 검토 중 → 기준 적용(버전 승인) / 기준 적용 → 참고(기준선 역할) / 참고 → 판단 기준(승인 여부에 따라 기준 적용·검토 중) */
  const changeRole = (doc: ProjectDoc) => {
    if (!baselineId || !doc.documentId) return
    const documentId = doc.documentId
    if (doc.role === '검토 중') void run(() => setApprovalStatus(project.id, documentId, doc.id, 'APPROVED'), '기준 적용으로 바꿨어요.')
    else if (doc.role === '기준 적용') void run(() => changeBaselineDocumentRole(project.id, baselineId, doc.id, 'REFERENCE'), '참고 문서로 바꿨어요.')
    else void run(() => changeBaselineDocumentRole(project.id, baselineId, doc.id, 'BASELINE'), '판단 기준 문서로 바꿨어요.')
  }
  const endCurrent = () => {
    setModal(null)
    if (live) { if (baselineId) void run(() => endBaseline(project.id, baselineId), `기준 #${project.baselineNo}을 종료했어요.`); return }
    update({ docs: [], baselineNo: project.baselineNo + 1 })
  }

  return <main className="wv-page wv-detail">
    <button type="button" className="wv-back" onClick={onHome}>← 프로젝트 홈</button>
    <header className="wv-detail-head">
      <div>
        <div className="wv-detail-title"><h1>{project.name}</h1>
          <span className="wv-timeline"><small>{project.start ? project.start.slice(5).replace('-', '.') : '00.00'}</small><i><b style={{ width: `${progress}%` }} /></i><small>{project.end ? project.end.slice(5).replace('-', '.') : '00.00'}</small>{days !== null && <em>· {days >= 0 ? `D-${days}일 남았어요` : `${-days}일 지났어요`}</em>}</span>
        </div>
        <p>{project.client} · {project.role || '직무'}</p>
      </div>
      <button type="button" className="wv-square-button" aria-label="프로젝트 메뉴">···</button>
    </header>
    <section className="wv-card wv-detail-metrics" aria-label="프로젝트 현황">
      <div><h2>누적 변경 영향</h2><div className="wv-metric-row">
        {project.stats ? <><Metric label="추가 공수" value={signed(project.stats.additionalMd, 'MD')} sub="확정 요청 기준" /><Metric label="추가 비용" value={signed(project.stats.additionalAmount, '원')} sub="확정 요청 기준" /><Metric label="일정 영향" value={signed(project.stats.scheduleDays, '일')} sub="확정 요청 기준" /></>
          : hasDocs ? <><Metric label="추가 공수" value="+24MD" sub="확정 요청 기준" /><Metric label="추가 비용" value="+320만원" sub="확정 요청 기준" /><Metric label="일정 영향" value="+N일" sub="납기 11.27→12.04" /></>
          : <><Metric label="추가 공수" value="0" sub="확정 요청 기준" /><Metric label="추가 비용" value="0" sub="확정 요청 기준" /><Metric label="일정 영향" value="0" sub="납기 11.27→12.04" /></>}
      </div></div>
      <div><h2>요청 현황</h2><div className="wv-metric-row">
        {project.stats ? <><Metric label="확인 필요" value={project.stats.needsReview === null ? '-' : `${project.stats.needsReview}건`} /><Metric label="전체 요청" value={`${liveRequests?.length ?? project.stats.requestCount}건`} /><Metric label="고객 협의" value="-" sub="집계 준비 중" /></>
          : <><Metric label="확인 필요" value={hasDocs ? `${reviewTotal ? 3 : 0}건` : '0'} /><Metric label="내부 검토" value={hasDocs ? '2건' : '0'} /><Metric label="고객 협의" value={hasDocs ? '1건' : '0'} /></>}
      </div></div>
    </section>
    <section className="wv-card wv-detail-body">
      <div className="wv-segmented" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'docs'} className={tab === 'docs' ? 'active' : ''} onClick={() => setTab('docs')}>문서 기준</button>
        <button type="button" role="tab" aria-selected={tab === 'requests'} className={tab === 'requests' ? 'active' : ''} onClick={() => setTab('requests')}>요청 목록</button>
      </div>

      {tab === 'docs' && <>
        <div className="wv-section-head">
          <div>
            {hasDocs ? <h2 className="wv-baseline">#{project.baselineNo}<MoreMenu label="기준 메뉴" open={menu === 'baseline'} onToggle={(open) => setMenu(open ? 'baseline' : null)} items={[
              { label: '기준 수정하기', onClick: () => setModal('picker') },
              { label: '기준 종료/삭제', onClick: () => setModal('end'), danger: true },
            ]} /></h2> : <h2>등록된 문서가 없습니다.</h2>}
            <p className="wv-bullet">AI가 변경 요청 판단에 사용하는 문서</p>
          </div>
          <div className="wv-section-actions">
            {hasDocs && <button type="button" className="wv-dark-button" onClick={() => setModal('picker')}>등록된 문서 불러오기<Slot /></button>}
            <button type="button" className="wv-dark-button" onClick={() => setModal('doc')}>문서 추가<Slot /></button>
          </div>
        </div>
        <div className="wv-table-scroll"><table className="wv-table wv-doc-table">
          <thead><tr><th>기준 문서</th><th>문서 유형</th><th>버전</th><th>판단 역할</th><th>등록일</th></tr></thead>
          <tbody>
            {!hasDocs && <tr className="wv-placeholder-row"><td>{loading ? '불러오는 중…' : '-'}</td><td>-</td><td>-</td><td>-</td><td>-</td></tr>}
            {project.docs.map((doc) => <tr key={doc.id} className={`${selectedDoc === doc.id ? 'selected' : ''}${doc.pending ? ' pending' : ''}${doc.role !== '참고' ? ' strong' : ''}`} onClick={() => !doc.pending && setSelectedDoc((current) => current === doc.id ? null : doc.id)}>
              <td>{doc.title}{doc.processing && doc.processing !== 'READY' && <small className="wv-field-hint"> · {doc.processing === 'FAILED' ? '분석 실패' : '분석 대기'}</small>}</td><td>{doc.type}</td><td>{doc.version}</td><td>{doc.role}</td>
              <td><span className="wv-row-end">{doc.registered}{selectedDoc === doc.id && <MoreMenu label={`${doc.title} 메뉴`} open={menu === doc.id} onToggle={(open) => setMenu(open ? doc.id : null)} items={[
                { label: '판단 역할 변경', onClick: () => live ? changeRole(doc) : update({ docs: project.docs.map((item) => item.id === doc.id ? { ...item, role: nextRole(item.role) } : item) }) },
                ...(live && doc.documentId ? [{ label: '문서 옵션 수정', onClick: () => setOptionDoc(doc) }] : []),
                { label: '문서 삭제', danger: true, onClick: () => { if (live && baselineId) void run(() => removeBaselineDocument(project.id, baselineId, doc.id), '기준에서 문서를 뺐어요.'); else update({ docs: project.docs.filter((item) => item.id !== doc.id) }); setSelectedDoc(null) } },
              ]} />}</span></td>
            </tr>)}
          </tbody>
        </table></div>
        {pending.length > 0 && <div className="wv-pending-bar" role="region" aria-label="추가한 문서 적용 방식">
          <span>추가한 문서 {pending.length}건을 어떻게 적용할까요?</span>
          <button type="button" disabled={busy} onClick={() => settle('new')}>새로운 기준 생성</button>
          <button type="button" disabled={busy} onClick={() => settle('current')}>현재 버전에 적용</button>
          <button type="button" disabled={busy} onClick={() => settle('cancel')}>취소</button>
        </div>}
      </>}

      {tab === 'docs' && <section aria-label="영향 산정 자료">
        <h2>영향 산정 자료</h2><p className="wv-bullet">계약 기준선·임베딩 제외. 승인되고 적용일이 지난 최신 엑셀을 Agent 3에서 사용합니다.</p>
        <table className="wv-table"><thead><tr><th>자료명</th><th>버전</th><th>상태</th><th>사용 승인</th>{live && <th>옵션</th>}</tr></thead><tbody>
          {!impactDocs.length && <tr><td colSpan={live ? 5 : 4}>등록된 일정·공수 자료가 없어요.</td></tr>}
          {impactDocs.map((d) => <tr key={d.id}><td>{d.title}</td><td>{d.version}</td><td>저장 완료 · 임베딩 제외</td><td>{d.role === '검토 중'
            ? <button type="button" disabled={busy} onClick={() => live && d.documentId ? void run(() => setApprovalStatus(project.id, d.documentId!, d.id, 'APPROVED'), '산정 자료 사용을 승인했어요.') : setImpactDocs((rows) => rows.map((row) => row.id === d.id ? { ...row, role: '기준 적용' } : row))}>사용 승인</button>
            : `승인 · 적용일 ${d.effective || '즉시'}`}</td>{live && <td>{d.documentId && <button type="button" className="wv-text" disabled={busy} onClick={() => setOptionDoc(d)}>수정</button>}</td>}</tr>)}
        </tbody></table>
      </section>}

      {tab === 'requests' && <>
        <div className="wv-section-head wv-request-head">
          <div className="wv-current-baseline">{live ? <><h2>{baselineId ? `현재 기준 #${project.baselineNo}` : '기준 없음'}</h2><Slot size={16} /><span>{baselineDate ? `${shortDate(baselineDate)}부터 적용` : '문서 기준 탭에서 문서를 등록해 주세요'}</span></> : <><h2>현재 기준 V1.2</h2><Slot size={16} /><span>26.09.02부터 적용</span></>}</div>
          <div className="wv-section-actions"><MoreMenu label="요청 목록 메뉴" open={menu === 'requests'} onToggle={(open) => setMenu(open ? 'requests' : null)} items={[{ label: '기준선 변경', onClick: () => setTab('docs') }]} /><button type="button" className="wv-dark-button" onClick={() => setModal('request')}>변경 요청 등록<Slot /></button></div>
        </div>
        <div className="wv-table-scroll"><table className="wv-table wv-request-table">
          <thead><tr><th>제목</th><th>채널</th><th>담당자</th><th>요청일</th><th>추출 요청</th><th>검토 필요</th></tr></thead>
          <tbody>{requests.map((request) => [
            <tr key={request.id} className="strong" aria-expanded={expanded === request.id} tabIndex={0} onClick={() => setExpanded((current) => current === request.id ? null : request.id)} onKeyDown={(event) => { if (event.key === 'Enter') setExpanded((current) => current === request.id ? null : request.id) }}>
              <td><span className="wv-row-title"><Slot size={12} />{request.title}</span></td><td>{request.channel}</td><td>{request.owner}</td><td>{request.date}</td><td>{request.itemCount ?? request.items.length}건</td><td>{request.reviewCount}건</td>
            </tr>,
            expanded === request.id && live && <tr key={`${request.id}-items`} className="wv-nested-row"><td colSpan={6}><div className="wv-nested">
              <p className="wv-empty">진행 상태: {statusLabel(request.status)} — 요청 항목 분류·근거 검색 및 판단·영향 산정은 AI 분석 화면에서 진행해요.</p>
              <button type="button" className="wv-text" onClick={() => onAnalyze(request)}>AI 분석 화면에서 보기 →</button>
            </div></td></tr>,
            expanded === request.id && !live && <tr key={`${request.id}-items`} className="wv-nested-row"><td colSpan={6}><div className="wv-nested">
              <table className="wv-table"><thead><tr><th>변경 요청</th><th>범위 판단</th><th>처리 상태</th></tr></thead>
                <tbody>{request.items.map((item) => <tr key={item.title} className="strong" tabIndex={0} onClick={() => onAssistant(request)} onKeyDown={(event) => { if (event.key === 'Enter') onAssistant(request) }}><td>{item.title}</td><td>{item.scope}</td><td>{item.status}</td></tr>)}</tbody>
              </table>
              <button type="button" className="wv-text" onClick={() => onAnalyze(request)}>AI 분석 화면에서 보기 →</button>
            </div></td></tr>,
          ])}</tbody>
        </table></div>
        {!requests.length && <p className="wv-empty">{live && !liveRequests ? '불러오는 중…' : '등록된 변경 요청이 없습니다.'}</p>}
      </>}
      <p className="wv-toast" role="status">{notice}</p>
    </section>

    {modal === 'doc' && <DocAddModal projectId={live ? project.id : undefined} hasBaseline={hasDocs} onClose={() => setModal(null)} onAdd={(docs) => { addDocs(docs); setModal(null) }} />}
    {modal === 'picker' && <DocPickerModal projectId={live ? project.id : undefined} onClose={() => setModal(null)} onAdd={(docs) => { addDocs(docs); setModal(null) }} />}
    {modal === 'request' && <RequestCreateModal projectId={live ? project.id : undefined} onClose={() => setModal(null)} onSave={(request, analyze) => {
      setModal(null); setTab('requests')
      if (live) { if (analyze && request.id) { onAnalyze(request); return } void loadRequests().catch(() => undefined); flash('변경 요청을 등록했어요.'); return }
      update({ requests: [request, ...project.requests] }); if (analyze) onAnalyze(request); else flash('임시 저장했어요.')
    }} />}
    {optionDoc?.documentId && <DocumentOptionsDialog key={optionDoc.id} document={{ title: optionDoc.title, version: optionDoc.version, approved: optionDoc.approved ?? optionDoc.role !== '검토 중', effectiveDate: optionDoc.effective ?? null, processingStatus: optionDoc.processing ?? null }}
      onClose={() => setOptionDoc(null)}
      onSave={(changes) => updateDocumentVersion(project.id, optionDoc.documentId!, optionDoc.id, changes).then(() => { setOptionDoc(null); flash('문서 옵션을 저장했어요.'); void refresh().catch((e) => flash(failMessage(e))) })}
      onRetry={() => retryDocumentProcessing(project.id, optionDoc.documentId!, optionDoc.id).then(() => { setOptionDoc(null); flash('색인 재시도를 요청했어요.'); void refresh().catch((e) => flash(failMessage(e))) })} />}
    {modal === 'end' && <Modal label="기준 종료/삭제" onClose={() => setModal(null)} className="wv-confirm-modal">
      <h2 className="wv-modal-title">기준 #{project.baselineNo}을 종료할까요?</h2>
      <p className="wv-confirm-text">기준 문서 목록이 비워지고, 새 문서를 추가하면 새 기준이 시작돼요.</p>
      <div className="wv-modal-actions"><button type="button" className="wv-secondary" onClick={() => setModal(null)}>취소</button><button type="button" className="wv-black" onClick={endCurrent}>종료/삭제</button></div>
    </Modal>}
  </main>
}

const nextRole = (role: DocRole): DocRole => role === '기준 적용' ? '검토 중' : role === '검토 중' ? '참고' : '기준 적용'

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <div className="wv-metric"><span className="wv-tag">{label}</span><strong>{value}</strong>{sub && <small>{sub}</small>}</div>
}

/* 문서 추가 — 토글 켜짐: 기준 적용 / 꺼짐: 검토 중(참고용 체크 시 참고) */
type UploadFile = { id: string; name: string; size: string; state: '추출 완료' | '업로드 중' | '업로드 완료' | '업로드 실패'; fileObjectId?: string; reason?: string }
function DocAddModal({ projectId, hasBaseline, onClose, onAdd }: { projectId?: string; hasBaseline: boolean; onClose: () => void; onAdd: (docs: ProjectDoc[]) => void }) {
  const [saving, setSaving] = useState(false)
  const [files, setFiles] = useState<UploadFile[]>([])
  const [active, setActive] = useState(0)
  const [meta, setMeta] = useState<{ type: string; version: string }[]>([])
  const [effective, setEffective] = useState(today())
  const [useAsBaseline, setUseAsBaseline] = useState(true)
  const [reference, setReference] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const accept = (list: FileList | null) => {
    if (!list) return
    // 계약 PDF와 영향 산정 전용 XLSX를 파일 용도부터 분리한다.
    const valid = Array.from(list).filter((file) => projectId ? isAcceptedFile(file) || isAcceptedWorkbookFile(file) : /\.(pdf|docx|xlsx)$/i.test(file.name) && file.size <= 52_428_800)
    if (valid.length < list.length) setError(projectId ? 'PDF는 50MB, 일정·공수 XLSX는 10MB 이하로 올려 주세요.' : 'PDF, DOCX, XLSX 형식의 50MB 이하 파일만 올릴 수 있어요.'); else setError('')
    const added = valid.map((file) => ({ id: `${file.name}-${Math.random()}`, name: file.name, size: `${Math.max(1, Math.round(file.size / 1_048_576))}MB`, state: '업로드 중' as const }))
    setFiles((current) => [...current, ...added])
    setMeta((current) => [...current, ...added.map((file) => ({ type: guessType(file.name), version: projectId ? 'V1' : 'V1.0' }))])
    const patch = (id: string, value: Partial<UploadFile>) => setFiles((current) => current.map((item) => item.id === id ? { ...item, ...value } : item))
    if (!projectId) { added.forEach((file) => window.setTimeout(() => patch(file.id, { state: /\.xlsx$/i.test(file.name) ? '업로드 완료' : '추출 완료' }), 1200)); return }
    // 고른 즉시 저장소에 올린다. 문서 등록은 '등록' 버튼에서
    added.forEach((file, index) => {
      uploadFile(projectId, valid[index], /\.xlsx$/i.test(file.name) ? 'IMPACT_WORKBOOK' : 'CONTRACT_DOCUMENT')
        .then((fileObjectId) => patch(file.id, { state: '업로드 완료', fileObjectId }))
        .catch((reason) => patch(file.id, { state: '업로드 실패', reason: failMessage(reason) }))
    })
  }
  const remove = (index: number) => { setFiles((current) => current.filter((_, position) => position !== index)); setMeta((current) => current.filter((_, position) => position !== index)); setActive(0) }
  const current = meta[active]
  const impact = current?.type === IMPACT_WORKBOOK_LABEL
  const role: DocRole = useAsBaseline ? '기준 적용' : reference ? '참고' : '검토 중'
  const submit = async () => {
    if (!files.length) { setError('등록할 파일을 올려 주세요.'); return }
    if (files.some((file) => file.state === '업로드 실패')) { setError('업로드에 실패한 파일을 지운 뒤 등록해 주세요.'); return }
    if (files.some((file) => file.state === '업로드 중')) { setError('업로드가 끝난 뒤 등록할 수 있어요.'); return }
    if (files.some((f, i) => /\.xlsx$/i.test(f.name) !== (meta[i].type === IMPACT_WORKBOOK_LABEL))) { setError('XLSX는 일정·공수 자료 유형으로만 등록할 수 있어요.'); return }
    if (projectId) {
      // 문서를 모두 등록한 뒤 기준선 반영은 상위(ProjectDetail)에서 한 번에 한다
      setSaving(true); setError('')
      try {
        const docs: ProjectDoc[] = []
        for (const [index, file] of files.entries()) {
          const title = file.name.replace(/\.[^.]+$/, '')
          const created = await createDocument(projectId, { documentTitle: title, documentType: typeCode[meta[index].type] || 'OTHER', fileObjectId: file.fileObjectId!,
            documentApprovalStatus: role === '기준 적용' ? 'APPROVED' : 'DRAFT', documentEffectiveDate: effective || null })
          docs.push({ id: created.documentVersionId, documentId: created.documentId, title, type: shortType[meta[index].type] || meta[index].type,
            version: `V${created.documentVersionNo}`, role, registered: today().slice(5).replace('-', '.'), effective: effective || null, processing: created.processingStatus })
        }
        onAdd(docs)
      } catch (reason) { setError(failMessage(reason)) } finally { setSaving(false) }
      return
    }
    const date = effective.slice(5).replace('-', '.')
    onAdd(files.map((file, index) => ({ id: `doc-${Date.now()}-${index}`, title: file.name.replace(/\.[^.]+$/, ''), type: shortType[meta[index].type] || meta[index].type, version: meta[index].version.toUpperCase(), role, registered: date })))
  }
  return <Modal label="문서추가" onClose={onClose} className="wv-doc-modal">
    <h2 className="wv-modal-title">문서추가</h2>
    <div className="wv-modal-form">
      <div className="wv-field"><span className="wv-field-label">파일 업로드</span>
        <label className={`wv-dropzone${dragging ? ' dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); accept(event.dataTransfer.files) }}>
          <Slot size={22} dark /><strong>파일을 이곳으로 드래그하거나 클릭하여 업로드하세요.</strong><small>PDF 최대 50MB · 일정·공수 XLSX 최대 10MB</small>
          <input type="file" multiple accept={projectId ? '.pdf,.xlsx' : '.pdf,.docx,.xlsx'} onChange={(event) => { accept(event.target.files); event.target.value = '' }} />
        </label>
      </div>
      {files.map((file, index) => <div className="wv-file" key={file.id}><Slot size={22} dark /><span><strong>{file.name}</strong><small>{file.size} · {file.state}{file.reason ? ` · ${file.reason}` : ''}</small></span><button type="button" className="wv-file-remove" aria-label={`${file.name} 삭제`} onClick={() => remove(index)}>×</button></div>)}
      {current && <div className="wv-two">
        <Field label="문서 유형"><select value={current.type} onChange={(event) => setMeta((list) => list.map((item, position) => position === active ? { ...item, type: event.target.value } : item))}>{docTypes.map((type) => <option key={type} disabled={/\.xlsx$/i.test(files[active]?.name || '') !== (type === IMPACT_WORKBOOK_LABEL)}>{type}</option>)}</select></Field>
        <Field label="버전"><span className="wv-input-with-hint"><input value={current.version} readOnly={!!projectId} onChange={(event) => setMeta((list) => list.map((item, position) => position === active ? { ...item, version: event.target.value } : item))} maxLength={10} /><small>{!projectId && hasBaseline ? '동일한 이름이 있어요' : ''}</small></span></Field>
        {files.length > 1 && <div className="wv-file-tabs" role="tablist" aria-label="파일 선택">{files.map((file, index) => <button type="button" role="tab" aria-selected={active === index} key={file.id} className={active === index ? 'active' : ''} onClick={() => setActive(index)}>파일 {index + 1}</button>)}</div>}
      </div>}
      <Field label={impact ? "산정 자료 적용일" : "기준 적용일"} hint={impact ? "승인된 자료를 이 날짜부터 영향 산정에 사용합니다." : "이 날짜부터 변경 요청 판단에 적용됩니다."}><input type="date" value={effective} onChange={(event) => setEffective(event.target.value)} required /></Field>
      <div className="wv-toggle-row">
        <span id="baseline-toggle">{impact ? "영향 산정 자료 사용 승인" : "이 문서를 변경 요청 판단 기준으로 사용"}</span>
        <button type="button" role="switch" aria-checked={useAsBaseline} aria-labelledby="baseline-toggle" className={`wv-switch${useAsBaseline ? ' on' : ''}`} onClick={() => { setUseAsBaseline((value) => !value); setReference(false) }}><i /></button>
      </div>
      {impact ? <small className="wv-field-hint">계약 기준선·임베딩에는 포함되지 않습니다. 승인 전에는 산정에 사용하지 않습니다.</small> : useAsBaseline ? <small className="wv-field-hint">{current ? `${current.type} ${current.version} 적용일 이후 요청부터 새로운 기준으로 분석됩니다.` : '적용일 이후 요청부터 새로운 기준으로 분석됩니다.'}</small>
        : <label className="wv-check"><input type="checkbox" checked={reference} onChange={(event) => setReference(event.target.checked)} />참고용</label>}
      {error && <p className="wv-field-error" role="alert">{error}</p>}
      <div className="wv-modal-actions"><button type="button" className="wv-gray" onClick={onClose}>취소</button><button type="button" className="wv-black" disabled={saving} onClick={() => void submit()}>{saving ? '등록 중…' : files.every((f) => /\.xlsx$/i.test(f.name)) ? '자료 등록' : '등록 및 기준 변경'}</button></div>
    </div>
  </Modal>
}
const guessType = (name: string) => /\.xlsx$/i.test(name) ? IMPACT_WORKBOOK_LABEL : /명세|spec/i.test(name) ? '기능명세서' : /sow|과업/i.test(name) ? '과업범위기술서' : /견적|quo/i.test(name) ? '견적서' : /계약|ctr/i.test(name) ? '계약서' : '기타'

/* 등록된 문서 불러오기 */
const library = [
  { id: 'l1', title: '정보시스템 구축 계약서', code: 'CTR-A-001-v1.0', group: '계약 · 범위', type: '계약' },
  { id: 'l2', title: '최초 견적서', code: 'QUO-A-001-v1.0', group: '견적 · 비용', type: '견적서' },
  { id: 'l3', title: '과업범위기술서', code: 'SOW-A-001-v1.0', group: '계약 · 범위', type: '과업범위' },
  { id: 'l4', title: '기능 명세서', code: 'FSP-A-001-v1.0', group: '기획 · 명세', type: '기능명세' },
  { id: 'l5', title: '배송 조회 링크 변경합의서', code: 'CO-A-001-v1.0', group: '합의 · 승인', type: '변경합의' },
]
type PickItem = { id: string; title: string; code: string; group: string; type: string; version: string; date: string; status: string; doc?: ProjectDoc }
const demoLibrary: PickItem[] = library.map((doc) => ({ ...doc, version: 'V0.1', date: '2026.09.01', status: '검토 완료' }))
function DocPickerModal({ projectId, onClose, onAdd }: { projectId?: string; onClose: () => void; onAdd: (docs: ProjectDoc[]) => void }) {
  const [group, setGroup] = useState('전체')
  const [items, setItems] = useState<PickItem[]>(projectId ? [] : demoLibrary)
  const [selected, setSelected] = useState<string[]>(projectId ? [] : ['l1', 'l2'])
  const [status, setStatus] = useState(projectId ? '불러오는 중…' : '')
  // 실제 연동: 프로젝트에 등록됐지만 현재 기준선에 없는 문서(최신 버전)만 보여 준다
  useEffect(() => {
    if (!projectId) return
    let alive = true
    listDocuments(projectId).then((docs) => {
      if (!alive) return
      const list = docs.filter((doc) => doc.documentType !== 'IMPACT_WORKBOOK' && doc.latestVersion && !doc.includedInCurrentBaseline).map((doc): PickItem => {
        const version = doc.latestVersion!
        const role: DocRole = version.documentApprovalStatus === 'APPROVED' ? '기준 적용' : '검토 중'
        return { id: version.documentVersionId, title: doc.documentTitle, code: `${doc.documentCode}-v${version.documentVersionNo}`, group: categoryLabel[doc.category] || '기타',
          type: typeLabel[doc.documentType] || doc.documentType, version: `V${version.documentVersionNo}`, date: doc.createdAt.slice(0, 10).replace(/-/g, '.'),
          status: version.documentApprovalStatus === 'APPROVED' ? '검토 완료' : '검토 중',
          doc: { id: version.documentVersionId, documentId: doc.documentId, title: doc.documentTitle, type: typeLabel[doc.documentType] || doc.documentType, version: `V${version.documentVersionNo}`,
            role, registered: monthDay(doc.createdAt), effective: version.documentEffectiveDate, processing: version.processingStatus } }
      })
      setItems(list); setStatus(list.length ? '' : '불러올 수 있는 문서가 없어요. 기준에 없는 등록 문서가 여기에 보여요.')
    }).catch((error) => alive && setStatus(failMessage(error)))
    return () => { alive = false }
  }, [projectId])
  const list = useMemo(() => items.filter((doc) => group === '전체' || doc.group === group), [items, group])
  const toggle = (id: string) => setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])
  const add = () => onAdd(selected.map((id, index) => {
    const doc = items.find((item) => item.id === id)!
    return doc.doc || { id: `lib-${Date.now()}-${index}`, title: doc.title, type: doc.type, version: doc.version, role: '검토 중', registered: today().slice(5).replace('-', '.') }
  }))
  return <Modal label="등록된 문서 불러오기" onClose={onClose} className="wv-picker-modal">
    <h2 className="wv-picker-title">등록된 문서 불러오기</h2>
    <div className="wv-picker-tabs" role="tablist">{['전체', '계약 · 범위', '기획 · 명세', '견적 · 비용', '합의 · 승인'].map((value) => <button type="button" role="tab" aria-selected={group === value} key={value} className={group === value ? 'active' : ''} onClick={() => setGroup(value)}>{value}</button>)}</div>
    {status && <p className="wv-empty">{status}</p>}
    <ul className="wv-picker-list">{list.map((doc) => { const on = selected.includes(doc.id); return <li key={doc.id}>
      <button type="button" aria-pressed={on} className={on ? 'selected' : ''} onClick={() => toggle(doc.id)}>
        <span><strong>{doc.title}</strong><small>{doc.code}</small></span><span>{doc.version}</span><span>{doc.date}</span><span className="wv-status-chip">{doc.status}</span><span className="wv-pick-mark" aria-hidden="true">{on ? '×' : '⋮'}</span>
      </button></li> })}</ul>
    <div className="wv-picked">{selected.map((id) => { const doc = items.find((item) => item.id === id); return doc && <button type="button" key={id} onClick={() => toggle(id)} aria-label={`${doc.title} 선택 해제`}>{doc.title}<Slot size={14} /></button> })}</div>
    <div className="wv-modal-actions"><button type="button" className="wv-secondary" onClick={onClose}>취소</button><button type="button" className="wv-primary" disabled={!selected.length} onClick={add}>선택 문서 추가</button></div>
  </Modal>
}

/* 변경 요청 등록 */
function RequestCreateModal({ projectId, onClose, onSave }: { projectId?: string; onClose: () => void; onSave: (request: ChangeRequest, analyze: boolean) => void }) {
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
        onSave({ id: created.changeRequestId, number: created.crNumber, status: created.progressStatus, title, channel, owner: who || '미지정', date: date.slice(5).replace('-', '.'), reviewCount: 0, items: [] }, analyze)
      } catch (reason) { setError(failMessage(reason)) } finally { setSaving(false) }
      return
    }
    onSave({ id: `r-${Date.now()}`, title, channel, owner: requester || '미지정', date: date.slice(5).replace('-', '.'), reviewCount: 0, items: [] }, analyze)
  }
  return <Modal label="변경 요청 등록" onClose={onClose} className="wv-request-modal">
    <h2 className="wv-modal-title">변경 요청 등록</h2>
    <div className="wv-modal-form">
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
