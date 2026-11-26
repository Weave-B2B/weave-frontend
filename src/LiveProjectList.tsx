/*
 * A-02 프로젝트 목록 — 백엔드 목록 API에 연결한 화면.
 * 프로토타입(Figma "03. 프로젝트 홈·목록·개요")의 배치를 따르되,
 * 백엔드가 아직 값을 주지 않는 칸(공수·비용/예산·마진·기회·위험)은 "—"로 둔다.
 * 없는 값을 임의로 만들지 않는다는 원칙을 화면에 그대로 드러낸다.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { errorMessage } from './api/client'
import { getCustomers, getProjectList, getProjectSummary, projectStatusName, type ProjectListItemDto, type ProjectListTabDto, type ProjectScopeDto } from './api/workflow'
import './project-list.css'

type Tab = { key: ProjectListTabDto; label: string }
const tabs: Tab[] = [
  { key: 'ALL', label: '전체' },
  { key: 'IN_PROGRESS', label: '진행 중' },
  { key: 'COMPLETED', label: '완료' },
]
type SortKey = 'default' | 'status'
const sortOptions: { key: SortKey; label: string }[] = [
  { key: 'default', label: '기준 순서' },
  { key: 'status', label: '상태 이름순' },
]
const periodOptions = [
  { key: '', label: '기간' },
  { key: 'active', label: '진행 기간' },
  { key: 'ended', label: '종료된 기간' },
]
const PAGE_SIZE = 20

/** 계약금액·추가 비용을 프로토타입 표기(만원 단위)로 바꾼다. 값이 없으면 "—" */
function money(value: number | null | undefined) {
  if (value === null || value === undefined) return '—'
  if (value >= 100_000_000) return `${(value / 100_000_000).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}억`
  return `${Math.round(value / 10_000).toLocaleString('ko-KR')}만`
}
/** 기간 표기 (프로토타입과 같은 26.09.10 형태) */
function shortDate(value: string | null) {
  return value ? value.slice(2, 10).replace(/-/g, '.') : null
}
function periodText(item: ProjectListItemDto) {
  const start = shortDate(item.startDate)
  const end = shortDate(item.endDate)
  if (!start && !end) return '기간 미등록'
  return `${start || '미정'}-${end || '미정'}`
}

export default function LiveProjectList({ search, setSearch, onOpen, onCreate }: {
  search: string; setSearch: (value: string) => void; onOpen: (id: string) => void; onCreate: () => void
}) {
  const [tab, setTab] = useState<ProjectListTabDto>('ALL')
  const [scope, setScope] = useState<ProjectScopeDto>('ALL')
  const [customer, setCustomer] = useState('')
  const [period, setPeriod] = useState('')
  const [sort, setSort] = useState<SortKey>('default')
  const [page, setPage] = useState(0)
  const [keyword, setKeyword] = useState(search)

  const [items, setItems] = useState<ProjectListItemDto[]>([])
  const [counts, setCounts] = useState({ inProgress: 0, completed: 0, all: 0 })
  const [totalElements, setTotalElements] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof getProjectSummary>> | null>(null)
  const [customers, setCustomers] = useState<{ customerName: string; projectCount: number }[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  // 검색어는 입력할 때마다 요청하지 않고 300ms 뒤에 반영한다
  useEffect(() => {
    const timer = window.setTimeout(() => setKeyword(search.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => { setPage(0) }, [tab, scope, customer, period, keyword])

  // 요약·고객사 목록은 탭과 무관하게 조회 범위만 따른다 (프로토타입: 요약 카드는 필터와 독립)
  useEffect(() => {
    const controller = new AbortController()
    Promise.allSettled([getProjectSummary(scope, controller.signal), getCustomers(scope, controller.signal)]).then(([summaryResult, customerResult]) => {
      if (controller.signal.aborted) return
      if (summaryResult.status === 'fulfilled') setSummary(summaryResult.value)
      if (customerResult.status === 'fulfilled') setCustomers(customerResult.value.customers)
    })
    return () => controller.abort()
  }, [scope])

  const load = useCallback(() => {
    // 요청마다 별도 AbortController를 쓴다. 이펙트에서 하나를 돌려쓰면 곧바로 재실행될 때 앞 요청까지 취소된다
    setLoading(true)
    getProjectList({
      scope, tab, customerName: customer || undefined,
      // 기간 조건은 백엔드가 월 단위(yearMonth)를 받으므로 "진행/종료" 구분은 화면에서 계산한다
      keyword: keyword || undefined, page, size: PAGE_SIZE,
    }).then((value) => {
      setItems(value.content); setCounts(value.tabCounts)
      setTotalElements(value.totalElements); setTotalPages(value.totalPages)
      setError('')
    }).catch((reason) => {
      setItems([]); setTotalElements(0); setTotalPages(0)
      setError(errorMessage(reason))
    }).finally(() => setLoading(false))
  }, [scope, tab, customer, keyword, page, retry])

  useEffect(() => { load() }, [load])

  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })
  const rows = useMemo(() => {
    const filtered = items.filter((item) => {
      if (period === 'active') return !item.endDate || item.endDate >= today
      if (period === 'ended') return Boolean(item.endDate && item.endDate < today)
      return true
    })
    if (sort !== 'status') return filtered
    return [...filtered].sort((left, right) => projectStatusName(left.projectStatus).localeCompare(projectStatusName(right.projectStatus), 'ko'))
  }, [items, period, sort, today])

  // 요약 API의 진행 중 집계가 비어 있으면(0/null) 목록 탭 건수로 채운다 (프로토타입의 "진행 중 프로젝트 N")
  const inProgress = summary?.inProgress.projectCount || counts.inProgress || 0
  const metrics = [
    { label: '진행 중 프로젝트', value: inProgress, detail: counts.inProgress ? `진행 중 탭 ${counts.inProgress}건` : '진행 중인 프로젝트가 없습니다' },
    // 위험 판단 기준(마진·일정)이 아직 없어 값을 만들지 않는다
    { label: '위험', value: '—', detail: '산정·일정 연결 후 표시' },
    { label: '미처리 변경 요청', value: summary?.inProgress.count ?? '—', detail: summary?.inProgress.projectCount ? `${summary.inProgress.projectCount}개 프로젝트에서 진행 중` : '집계 전' },
    { label: '신규 제안 기회', value: '—', detail: '제안 파트 연결 후 표시' },
  ]

  const resetFilters = () => { setSearch(''); setTab('ALL'); setCustomer(''); setPeriod(''); setScope('ALL'); setSort('default'); setPage(0) }
  const unfilled = Boolean(customer || period || keyword || tab !== 'ALL' || scope !== 'ALL')

  return <div className="project-overview pl">
    <header className="overview-heading">
      <div>
        <p className="pl-breadcrumb">계약</p>
        <h1>프로젝트</h1>
        <p>업데이트 {today.replace(/-/g, '.')}</p>
      </div>
      <div className="overview-actions">
        <label className="overview-select"><span>조회 범위</span>
          <select aria-label="조회 범위" value={scope} onChange={(event) => setScope(event.target.value as ProjectScopeDto)}>
            <option value="ALL">전체 프로젝트</option>
            <option value="MINE">내 프로젝트</option>
          </select>
        </label>
        <button className="overview-create" onClick={onCreate}>새 프로젝트</button>
      </div>
    </header>

    <section className="overview-metrics" aria-label="프로젝트 현황">
      {metrics.map((metric) => <div key={metric.label}>
        <span className="overview-metric-label">{metric.label}</span>
        <strong>{metric.value}</strong>
        <small>{metric.detail}</small>
      </div>)}
    </section>

    <section className="overview-list">
      <div className="overview-toolbar">
        <div className="overview-list-title">
          <h2>프로젝트 목록</h2>
          <div className="overview-tabs" role="tablist" aria-label="프로젝트 상태">
            {tabs.map((item) => <button key={item.key} role="tab" aria-selected={tab === item.key} className={tab === item.key ? 'selected' : ''} onClick={() => setTab(item.key)}>
              {item.label} {item.key === 'IN_PROGRESS' ? counts.inProgress : item.key === 'COMPLETED' ? counts.completed : counts.all}
            </button>)}
          </div>
        </div>
        <div className="overview-filters">
          <select aria-label="고객사" value={customer} onChange={(event) => setCustomer(event.target.value)}>
            <option value="">고객사</option>
            {customers.map((item) => <option key={item.customerName} value={item.customerName}>{item.customerName}</option>)}
          </select>
          <select aria-label="기간" value={period} onChange={(event) => setPeriod(event.target.value)}>
            {periodOptions.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>
          <select aria-label="정렬" value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>
            {sortOptions.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>
          <label className="overview-search">
            <input aria-label="프로젝트·고객사 검색" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="프로젝트 ∙ 고객사 검색" />
          </label>
        </div>
      </div>

      {error && <div className="live-error" role="alert"><strong>프로젝트 목록을 불러오지 못했습니다</strong><p>{error}</p><button onClick={() => setRetry((value) => value + 1)}>다시 시도</button></div>}
      {loading && <p className="live-state" role="status">프로젝트를 불러오는 중입니다.</p>}

      {!loading && !error && <div className="overview-table-scroll"><table className="pl-table">
        <thead><tr>
          <th className="pl-project">프로젝트</th>
          <th>상태</th>
          <th>공수</th>
          <th>비용·예산</th>
          <th>마진</th>
          <th className="pl-actions">해야 할 행동</th>
          <th className="pl-star"><span className="pl-sr-only">즐겨찾기</span></th>
        </tr></thead>
        <tbody>
          {rows.map((item) => <tr key={item.projectId}>
            <td className="pl-project">
              <button className="overview-project-link" onClick={() => onOpen(item.projectId)}>
                <strong>{item.projectName}</strong>
                <small>{item.customerName}{item.companyRoleName ? ` · ${item.companyRoleName}` : ''}</small>
              </button>
            </td>
            <td><span className="pl-status">{projectStatusName(item.projectStatus)}</span></td>
            <td>
              {/* 추가 공수는 D 영향 산정 연결 값. 없으면 — */}
              <span className="pl-value">{item.cumulativeImpact?.additionalMd != null ? `+${item.cumulativeImpact.additionalMd}MD` : '—'}</span>
              <small className="pl-sub">{periodText(item)}</small>
            </td>
            <td>
              <span className="pl-value">{money(item.cumulativeImpact?.additionalAmount)} / {money(item.contractAmount)}</span>
              <small className="pl-sub">{item.projectCurrency || '통화 미등록'}</small>
            </td>
            {/* 마진은 E 산정·F 청구가 연결된 뒤 계산한다 */}
            <td><span className="pl-value">—</span></td>
            <td className="pl-actions">
              <span className="pl-badge">요청 {item.changeRequestCount}건</span>
              {item.needsReviewCount != null && <span className="pl-badge">확인 필요 {item.needsReviewCount}건</span>}
              <small className="pl-sub">기회 — · 위험 —</small>
            </td>
            <td className="pl-star"><FavoriteButton projectId={item.projectId} /></td>
          </tr>)}
        </tbody>
      </table></div>}

      {!loading && !error && !rows.length && <div className="overview-empty">
        {unfilled ? '조건에 맞는 프로젝트가 없습니다.' : '아직 등록된 프로젝트가 없습니다.'}
        {unfilled && <button onClick={resetFilters}>필터 초기화</button>}
      </div>}

      {!loading && !error && totalPages > 1 && <nav className="pl-pager" aria-label="페이지">
        <button onClick={() => setPage((value) => Math.max(0, value - 1))} disabled={page === 0}>이전</button>
        <span>{page + 1} / {totalPages} · 전체 {totalElements}건</span>
        <button onClick={() => setPage((value) => Math.min(totalPages - 1, value + 1))} disabled={page + 1 >= totalPages}>다음</button>
      </nav>}
    </section>
  </div>
}

/** 즐겨찾기는 백엔드에 저장 필드가 없어 브라우저에만 남긴다 (계정 이동 시 사라짐) */
function FavoriteButton({ projectId }: { projectId: string }) {
  const key = 'weave.project-favorites'
  const [on, setOn] = useState(() => {
    try { const saved: unknown = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(saved) && saved.includes(projectId) } catch { return false }
  })
  const toggle = () => {
    setOn((current) => {
      try {
        const saved: unknown = JSON.parse(localStorage.getItem(key) || '[]')
        const ids = Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []
        localStorage.setItem(key, JSON.stringify(current ? ids.filter((id) => id !== projectId) : [...new Set([...ids, projectId])]))
      } catch { /* 저장소를 쓸 수 없으면 화면 상태만 바뀐다 */ }
      return !current
    })
  }
  return <button type="button" className={`pl-favorite${on ? ' on' : ''}`} aria-pressed={on} aria-label={on ? '즐겨찾기 해제' : '즐겨찾기'} onClick={toggle}>{on ? '★' : '☆'}</button>
}
