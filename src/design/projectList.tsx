/* Figma "프로젝트" 목록 (03-프로젝트 홈-목록-개요 > 목록) — 상단 요약 4개, 왼쪽 조건 패널, 프로젝트 표.
 * 값은 모두 서버 응답을 그대로 쓴다. 아직 집계가 연결되지 않은 값(null)은 0이 아니라 '-'로 표시하고,
 * 서버가 주지 않는 정보(확인 사항 상세)는 화면에서 만들어 내지 않는다. */
import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ListChecks } from 'lucide-react'
import { getProjectList, getProjectSummary, getCustomers, type CustomerListResponse, type ProjectListItem, type ProjectListQuery, type ProjectListResponse, type ProjectListTab, type ProjectScope, type ProjectSummary } from '../api/projects'
import { errorMessage } from '../api/client'
import { AppFrame } from './appSidebar'
import { ProjectLnb } from './projectShell'
import { CreateProjectModal } from './projects'
import { StatusBadge, type BadgeTone } from './projectRequests'
import './project-list.css'

/* ───────── 표시 규칙 ───────── */
const statusTone: Record<string, BadgeTone> = { PREPARING: 'neutral', IN_PROGRESS: 'ai', COMPLETED: 'success', CANCELLED: 'danger' }
const statusText: Record<string, string> = { PREPARING: '준비 중', IN_PROGRESS: '진행 중', COMPLETED: '완료', CANCELLED: '취소' }
/** 값이 없으면 0으로 속이지 않고 '-' */
const amount = (value: number | null | undefined, currency?: string) =>
  value === null || value === undefined ? '-' : `${value.toLocaleString('ko-KR')}${currency === 'KRW' ? '원' : currency ? ` ${currency}` : ''}`
const shortDate = (value: string | null | undefined) => value ? value.slice(2, 10).replace(/-/g, '.') : '-'
const daysText = (value: number | null | undefined) => value === null || value === undefined ? '-' : `${value > 0 ? '+' : ''}${value}일`
const signedMd = (value: number | null | undefined) => value === null || value === undefined ? '-' : `${value > 0 ? '+' : ''}${value}MD`
/** 오늘 기준 남은 일수 (마감 전 양수) */
const remainingDays = (end: string | null | undefined) => {
  if (!end) return null
  const diff = Math.ceil((Date.parse(`${end}T00:00:00`) - Date.parse(`${new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })}T00:00:00`)) / 86_400_000)
  return diff
}
const deadlineText = (end: string | null | undefined) => {
  const left = remainingDays(end)
  if (left === null) return '마감 미정'
  if (left === 0) return '마감 오늘'
  return left > 0 ? `마감 ${left}일 전` : `마감 ${-left}일 지남`
}

/* ───────── 상단 요약 카드: 서버 값 → 문구 ───────── */
type Metric = { key: string; label: string; value: string; lines: string[]; action: string; onAction: () => void }
function metricsOf(summary: ProjectSummary | null, onFilter: (action: 'needs' | 'review' | 'workspace') => void): Metric[] {
  const count = (value: number | null | undefined, unit: string) => value === null || value === undefined ? '-' : `${value.toLocaleString('ko-KR')}${unit}`
  const needs = summary?.needsReview, progress = summary?.inProgress
  const krw = summary?.unbilled?.find((item) => item.currency === 'KRW')
  const pending = '집계 준비 중'
  return [
    {
      key: 'needs', label: '확인이 필요한 프로젝트', value: needs?.count === null || !needs ? '-' : count(needs.count, '개'),
      lines: needs?.count === null || !needs ? [pending] : [`AI 검토 ${count(needs.aiReviewCount, '건')} · 승인 ${count(needs.approvalCount, '건')}`],
      action: '확인 필요 프로젝트만 보기', onAction: () => onFilter('needs')
    },
    {
      // BE: 종료·취소되지 않은 변경 요청 건수(openCount)와 그 요청이 있는 프로젝트 수
      key: 'review', label: '처리 중인 변경 요청', value: count(progress?.count, '건'),
      lines: progress?.count === null || !progress ? [pending] : [`진행 중 요청이 있는 프로젝트 ${count(progress.projectCount, '개')}`, '검토·판단이 끝나지 않은 요청'],
      action: '요청 모아 보기', onAction: () => onFilter('review')
    },
    {
      // 목록 요약에는 누적 영향 합계가 없다 (프로젝트별 행에만 있다). 합계를 만들어 내지 않고 안내만 한다
      key: 'impact', label: '누적 변경 영향', value: '-',
      lines: ['표의 누적 변경 영향 열에서 확인', '합계 집계는 백엔드 연결 후 제공'],
      action: '목록에서 확인', onAction: () => onFilter('workspace')
    },
    {
      key: 'unbilled', label: '미청구 금액', value: krw?.amount === null || !krw ? '-' : `${Math.round(krw.amount / 10_000).toLocaleString('ko-KR')}만원`,
      lines: !krw ? [pending] : [`청구 가능 ${count(krw.billableCount, '건')}`],
      action: '청구할 프로젝트 보기', onAction: () => onFilter('workspace')
    },
  ]
}

/** 왼쪽 조건 패널 — 조회 범위·상태·고객사·기간·검색 */
type Filters = { scope: ProjectScope; tab: ProjectListTab; customer: string; period: string; keyword: string }
function FilterPanel({ value, onChange, customers, counts }: { value: Filters; onChange: (next: Partial<Filters>) => void; customers: string[]; counts: ProjectListResponse['tabCounts'] | null }) {
  const [open, setOpen] = useState({ scope: true, status: true, customer: true, period: true })
  const section = (key: keyof typeof open, title: string) => <button type="button" className="wv-pl-sec" aria-expanded={open[key]} onClick={() => setOpen((current) => ({ ...current, [key]: !current[key] }))}>
    {title}<ChevronDown size={14} strokeWidth={1.6} aria-hidden="true" />
  </button>
  const tabLabel: Record<ProjectListTab, string> = { ALL: '전체', IN_PROGRESS: '진행 중', COMPLETED: '완료' }
  return <aside className="wv-pl-filter" aria-label="조회 조건">
    {section('scope', '조회 범위')}
    {open.scope && <div className="wv-pl-options" role="radiogroup" aria-label="조회 범위">
      {([['ALL', '전체 프로젝트'], ['MINE', '내 프로젝트']] as [ProjectScope, string][]).map(([id, label]) =>
        <label key={id} className="wv-pl-radio"><input type="radio" name="scope" checked={value.scope === id} onChange={() => onChange({ scope: id })} /><span>{label}</span></label>)}
    </div>}
    {section('status', '상태')}
    {open.status && <div className="wv-pl-options" role="radiogroup" aria-label="상태">
      {(['ALL', 'IN_PROGRESS', 'COMPLETED'] as ProjectListTab[]).map((id) =>
        <label key={id} className="wv-pl-radio"><input type="radio" name="tab" checked={value.tab === id} onChange={() => onChange({ tab: id })} />
          <span>{tabLabel[id]}{counts ? ` ${id === 'ALL' ? counts.all : id === 'IN_PROGRESS' ? counts.inProgress : counts.completed}` : ''}</span></label>)}
    </div>}
    {section('customer', '고객사')}
    {open.customer && <div className="wv-pl-options">
      <label className="wv-pl-radio"><input type="radio" name="customer" checked={!value.customer} onChange={() => onChange({ customer: '' })} /><span>전체 고객사</span></label>
      {customers.map((name) => <label key={name} className="wv-pl-radio"><input type="radio" name="customer" checked={value.customer === name} onChange={() => onChange({ customer: name })} /><span>{name}</span></label>)}
    </div>}
    {section('period', '기간')}
    {open.period && <label className="wv-pl-period"><span>해당 프로젝트 기간과 겹치는 달</span>
      {/* 값이 없을 때 브라우저가 '----년 ---'을 보여 주므로, 비어 있으면 안내 문구를 따로 띄운다 */}
      <input type="month" aria-label="기간" aria-description="선택하지 않으면 기간 조건을 적용하지 않습니다" value={value.period} onChange={(event) => onChange({ period: event.target.value })} data-empty={value.period ? undefined : ''} />
      {!value.period && <span className="wv-pl-period-hint" aria-hidden="true">선택하지 않으면 기간 조건 미적용</span>}
    </label>}
    <label className="wv-pl-search"><span>검색</span>
      <input type="search" placeholder="프로젝트 · 고객사 검색" value={value.keyword} onChange={(event) => onChange({ keyword: event.target.value })} /></label>
  </aside>
}

/** 표 한 행의 확인 사항 — 서버가 주는 건수만으로 만들고, 없으면 준비 중 */

export function ProjectListScreen({ onOpen, onCreate, onRequests, onNeedsReview, managers }: {
  /** 프로젝트 열기 */ onOpen: (projectId: string) => void
  /** 새 프로젝트 생성. 실패 시 서버 문구를 돌려주고 모달에 표시한다 */
  onCreate: (values: { name: string; client: string; role?: string; start?: string; end?: string; amount?: number }, pmCompanyMemberId?: string) => Promise<string | null>
  onRequests: () => void; onNeedsReview: () => void
  /** 담당 PM 후보 (회사 구성원) */ managers?: { id: string; name: string }[]
}) {
  const [creating, setCreating] = useState(false)
  const [filters, setFilters] = useState<Filters>({ scope: 'ALL', tab: 'ALL', customer: '', period: '', keyword: '' })
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [rows, setRows] = useState<ProjectListItem[]>([])
  const [counts, setCounts] = useState<ProjectListResponse['tabCounts'] | null>(null)
  const [totalPages, setTotalPages] = useState(0)
  const [totalElements, setTotalElements] = useState(0)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [summary, setSummary] = useState<ProjectSummary | null>(null)
  const [customers, setCustomers] = useState<string[]>([])
  const [onlyNeedsReview, setOnlyNeedsReview] = useState(false)

  // 검색은 입력이 멈춘 뒤 300ms 후에 서버로 보낸다
  useEffect(() => { const timer = window.setTimeout(() => setFilters((current) => current.keyword === search.trim() ? current : { ...current, keyword: search.trim() }), 300); return () => window.clearTimeout(timer) }, [search])
  useEffect(() => { setPage(0) }, [filters])
  useEffect(() => {
    const controller = new AbortController()
    setState('loading'); setError('')
    const query: ProjectListQuery = { scope: filters.scope, tab: filters.tab, customerName: filters.customer || undefined, period: filters.period || undefined, keyword: filters.keyword || undefined, page }
    getProjectList(query, controller.signal).then((value) => {
      if (controller.signal.aborted) return
      setRows(value.content); setCounts(value.tabCounts); setTotalPages(value.totalPages); setTotalElements(value.totalElements); setState('ready')
    }).catch((reason) => {
      if (controller.signal.aborted) return
      setRows([]); setError(errorMessage(reason)); setState('error')
    })
    return () => controller.abort()
  }, [filters, page, retry])
  useEffect(() => {
    const controller = new AbortController()
    getProjectSummary(filters.scope === 'MINE', controller.signal).then(setSummary).catch(() => { if (!controller.signal.aborted) setSummary(null) })
    return () => controller.abort()
  }, [filters.scope, retry])
  useEffect(() => {
    const controller = new AbortController()
    getCustomers(filters.scope, controller.signal).then((value: CustomerListResponse) => setCustomers(value.customers.map((item) => item.customerName))).catch(() => { if (!controller.signal.aborted) setCustomers([]) })
    return () => controller.abort()
  }, [filters.scope, retry])

  const shown = useMemo(() => onlyNeedsReview ? rows.filter((item) => (item.needsReviewCount ?? 0) > 0) : rows, [rows, onlyNeedsReview])
  const metrics = metricsOf(summary, (action) => {
    if (action === 'needs') { setOnlyNeedsReview(true); return }
    setOnlyNeedsReview(false)
    if (action === 'review') { onRequests(); return }
    setFilters((current) => ({ ...current, scope: 'ALL', tab: 'ALL' }))
  })

  return <AppFrame sidebar={{ active: '프로젝트' }}>
    <div className="wv-pl">
      <main className="wv-pl-main">
        <ProjectLnb plain path={['프로젝트']} />
        <header className="wv-pl-head">
          <div className="wv-pl-title">
            <h1>프로젝트</h1>
            <p>진행 중인 프로젝트와 변경 관리 현황을 한눈에 봅니다. 숫자는 조회 범위·상태·고객사·기간·검색 조건에 맞춰 다시 계산됩니다.</p>
          </div>
          <div className="wv-pl-actions">
            <button type="button" className="wv-pl-button" onClick={onNeedsReview}><ListChecks size={16} strokeWidth={1.6} />변경 요청 모아 보기</button>
            <button type="button" className="wv-pl-button primary" onClick={() => setCreating(true)}>새 프로젝트</button>
          </div>
        </header>

        <section className="wv-pl-metrics" aria-label="요약">
          {metrics.map((metric) => <article key={metric.key} className="wv-pl-metric">
            <p>{metric.label}</p>
            <strong>{metric.value}</strong>
            {metric.lines.map((line) => <span key={line}>{line}</span>)}
            <button type="button" className="wv-pl-link" onClick={metric.onAction}>{metric.action}<ChevronRight size={14} strokeWidth={1.6} /></button>
          </article>)}
        </section>

        <div className="wv-pl-body">
          <FilterPanel value={filters} onChange={(next) => setFilters((current) => ({ ...current, ...next }))} customers={customers} counts={counts} />
          <section className="wv-pl-list" aria-label="프로젝트 목록">
            <div className="wv-pl-list-head">
              <h2>프로젝트 목록 <small>{counts ? `전체 ${counts.all}개` : ''}</small></h2>
              <div className="wv-pl-list-tools">
                {onlyNeedsReview && <StatusBadge tone="warn">확인 필요만 보는 중</StatusBadge>}
                <label className="wv-pl-search-inline"><span className="wv-sr-only">프로젝트 검색</span>
                  <input type="search" placeholder="프로젝트 · 고객사 검색" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
              </div>
            </div>

            {state === 'error' ? <p className="wv-pl-state" role="alert">프로젝트 목록을 불러오지 못했습니다. {error}
              <button type="button" className="wv-pl-link" onClick={() => setRetry((value) => value + 1)}>다시 시도</button></p>
              : <div className="wv-pl-scroll">
                <table className="wv-pl-table">
                  <thead><tr>
                    <th scope="col">프로젝트</th><th scope="col">상태</th><th scope="col">기간 · 마감</th>
                    <th scope="col">미해결 변경 요청</th><th scope="col">누적 변경 영향</th><th scope="col">확인 사항</th>
                  </tr></thead>
                  <tbody>
                    {shown.map((item) => <tr key={item.projectId} tabIndex={0} onClick={() => onOpen(item.projectId)}
                      onKeyDown={(event) => { if (event.key === 'Enter') onOpen(item.projectId) }}>
                      <td className="wv-pl-name">
                        <strong>{item.projectName}</strong>
                        <small>{[item.customerName, item.companyRoleName, item.pmName && `PM ${item.pmName}`].filter(Boolean).join(' · ') || '-'}</small>
                      </td>
                      <td><StatusBadge tone={statusTone[item.projectStatus] || 'neutral'}>{statusText[item.projectStatus] || item.projectStatus}</StatusBadge></td>
                      <td className="wv-pl-period">
                        <span>{shortDate(item.startDate)} ~ {shortDate(item.endDate)}</span>
                        <small className={item.expectedDelayDays ? 'late' : ''}>{deadlineText(item.endDate)}{item.expectedDelayDays ? ` · 지연 ${daysText(item.expectedDelayDays)}` : ''}</small>
                      </td>
                      {/* 본문에는 미해결 건수만 둔다. 확인 필요 유무는 오른쪽 '확인 사항' 열에서 한 번만 말한다 */}
                      <td><span>{item.changeRequestCount}건</span></td>
                      <td className="wv-pl-impact"><span>{signedMd(item.cumulativeImpact?.additionalMd)}</span><small>{amount(item.cumulativeImpact?.additionalAmount, item.projectCurrency)}</small></td>
                      {/* null은 미연결(집계 전), 0은 실제 0건 — 둘을 구분한다 */}
                      <td className="wv-pl-notes">{item.needsReviewCount === null || item.needsReviewCount === undefined
                        ? <small>집계 준비 중</small>
                        : item.needsReviewCount > 0 ? <small className="attention">확인 필요 {item.needsReviewCount}건</small>
                          : <small>확인 필요 없음</small>}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>}

            {state !== 'error' && !shown.length && <p className="wv-pl-state">{state === 'loading' ? '프로젝트를 불러오는 중이에요…'
              : onlyNeedsReview ? '확인 필요한 프로젝트가 없습니다.'
                : filters.customer || filters.period || filters.keyword ? '조건에 맞는 프로젝트가 없습니다.' : '아직 등록된 프로젝트가 없습니다.'}</p>}

            {state !== 'error' && totalPages > 1 && <nav className="wv-pl-pager" aria-label="페이지">
              <button type="button" className="wv-pl-button" onClick={() => setPage((value) => Math.max(0, value - 1))} disabled={page === 0}><ChevronLeft size={16} strokeWidth={1.6} />이전</button>
              <span>{page + 1} / {totalPages} · 전체 {totalElements}건</span>
              <button type="button" className="wv-pl-button" onClick={() => setPage((value) => Math.min(totalPages - 1, value + 1))} disabled={page + 1 >= totalPages}>다음<ChevronRight size={16} strokeWidth={1.6} /></button>
            </nav>}
          </section>
        </div>
      </main>
    </div>
    {creating && <CreateProjectModal managers={managers} onClose={() => setCreating(false)}
      onCreate={async (project, pm) => { const message = await onCreate({ name: project.name, client: project.client, role: project.role, start: project.start, end: project.end, amount: project.amount }, pm); if (!message) { setCreating(false); setRetry((value) => value + 1) } return message }} />}
  </AppFrame>
}
