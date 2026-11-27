/* Figma "04-요청 수신함-목록" — 변경 요청 수신함 카드, 요청 목록(표·카드), 검색·필터, 요청 검토 Drawer */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Ellipsis, LayoutGrid, List, Star } from 'lucide-react'
import type { ChangeRequest } from './core'

/** 수신함: 아직 검토를 시작하지 않은 요청(접수 상태). 데모 데이터는 상태가 없어 모두 수신함에 둔다 */
export const isInbox = (request: ChangeRequest) => !request.status || request.status === 'RECEIVED'

/* 상태 뱃지 — ai(AI 진행)·warn(주의)·neutral(중립)·success(완료)·danger(실패) */
export type BadgeTone = 'ai' | 'warn' | 'neutral' | 'success' | 'danger'
export function StatusBadge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return <span className={`wv-pd-tag ${tone}`}>{children}</span>
}

const RUNNING = ['QUEUED', 'PENDING', 'RUNNING', 'IN_PROGRESS']
/** 최근 AI 범위 분석 상태 → 뱃지 */
export function analysisBadge(analysis: string | null | undefined): { label: string; tone: BadgeTone } {
  if (!analysis) return { label: '분석 전', tone: 'neutral' }
  if (RUNNING.includes(analysis)) return { label: 'AI 분석 중', tone: 'ai' }
  if (analysis === 'COMPLETED') return { label: '분석 완료', tone: 'success' }
  if (analysis === 'FAILED') return { label: '분석 실패', tone: 'danger' }
  return { label: analysis, tone: 'neutral' }
}
/** 판단 상태·다음 행동은 분석 상태와 미확정 항목 수로 정한다 */
const judgment = (request: ChangeRequest) => request.analysis !== 'COMPLETED' ? '판단 전' : request.reviewCount ? `담당자 판단 · 미확정 ${request.reviewCount}건` : '담당자 판단 · 항목별 결과'
const nextAction = (request: ChangeRequest) => {
  if (!request.analysis || request.analysis === 'FAILED') return 'AI 상세 검토 시작'
  if (RUNNING.includes(request.analysis)) return 'AI 분석 완료 대기'
  return request.reviewCount ? '근거 대조 후 항목별 판단 확정' : '영향 산정 확인'
}
/** 계약 근거가 아직 연결되지 않은 요청 = 완료된 AI 범위 분석이 없는 요청 */
const unlinked = (request: ChangeRequest) => request.analysis !== 'COMPLETED'
/** 상태가 없는 요청(데모)은 접수 단계로 본다 */
const stageOf = (request: ChangeRequest, statusLabel: (code?: string) => string) => statusLabel(request.status || 'RECEIVED')
const dateTime = (value: string) => value ? value.slice(0, 16).replace('T', ' ').replace(/-/g, '.') : '-'

type Common = { requests: ChangeRequest[]; loading: boolean; onOpen: (request: ChangeRequest) => void; activeId: string | null }

function Empty({ loading, text }: { loading: boolean; text: string }) {
  return <p className="wv-pd-state">{loading ? '불러오는 중…' : text}</p>
}

export function InboxCard({ request, active, checked, onCheck, onOpen }: { request: ChangeRequest; active: boolean; checked: boolean; onCheck: () => void; onOpen: () => void }) {
  const [open, setOpen] = useState(false)
  const rows = request.sources?.length ? request.sources.slice(0, 3) : [{ channel: request.channel, receivedAt: '' }]
  return <article className={`wv-pd-card${active ? ' active' : ''}`}>
    <div className="wv-pd-card-top">
      <span className="wv-pd-row gap8">
        <input type="checkbox" className="wv-pd-check" aria-label={`${request.title} 선택`} checked={checked} onChange={onCheck} />
        <button type="button" className="wv-pd-icon20" aria-label="즐겨찾기" disabled><Star size={16} strokeWidth={1.5} /></button>
      </span>
      <button type="button" className="wv-pd-icon20" aria-label="요청 메뉴" disabled><Ellipsis size={16} strokeWidth={1.5} /></button>
    </div>
    <div className="wv-pd-card-meta">
      <strong>{request.number || '-'}</strong>
      <span className="wv-pd-row gap4"><span className="wv-pd-assignee"><span aria-hidden="true" />{request.owner}</span><i className="wv-pd-dot" aria-hidden="true" /><span className="sub">{request.channel}</span></span>
    </div>
    <div className={`wv-pd-card-context${open ? ' open' : ''}`}>
      <button type="button" className="wv-pd-card-title" onClick={onOpen}>{request.title}</button>
      <button type="button" className="wv-pd-icon20 fold" aria-label={open ? '제목 접기' : '제목 펼치기'} aria-expanded={open} onClick={() => setOpen((value) => !value)}><ChevronDown size={14} strokeWidth={1.5} /></button>
    </div>
    <dl className="wv-pd-card-props">
      {rows.map((row, index) => <div key={index}>
        <dt><span>{index ? '추가' : '원문'}</span><i aria-hidden="true" /><span>{row.channel}</span></dt>
        <dd>{row.receivedAt ? dateTime(row.receivedAt) : request.date}</dd>
      </div>)}
    </dl>
  </article>
}

export function RequestInbox({ requests, loading, onOpen, activeId, onAll }: Common & { onAll?: () => void }) {
  const [checked, setChecked] = useState<string[]>([])
  const toggle = (id: string) => setChecked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  return <>
    <div className="wv-pd-section">
      <h2>요청 수신함</h2>
      <StatusBadge tone="neutral">범위 · 현재 프로젝트</StatusBadge>
      <button type="button" className="wv-pd-button" disabled={!onAll} onClick={onAll}>전체 요청 보기</button>
    </div>
    {!requests.length ? <Empty loading={loading} text="수신된 요청이 없습니다." /> : <div className="wv-pd-cards">
      {requests.map((request) => <InboxCard key={request.id} request={request} active={activeId === request.id} checked={checked.includes(request.id)} onCheck={() => toggle(request.id)} onOpen={() => onOpen(request)} />)}
    </div>}
  </>
}

/** 검색·필터 패널: 제목·요청번호·요청자 검색, 근거 미연결 빠른 필터, 전체 요청(초기화) */
function FilterPanel({ query, onQuery, onlyUnlinked, onUnlinked, onReset, onClose }: { query: string; onQuery: (value: string) => void; onlyUnlinked: boolean; onUnlinked: () => void; onReset: () => void; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    const onClick = (event: MouseEvent) => { if (!panel.current?.parentElement?.contains(event.target as Node)) onClose() }
    document.addEventListener('keydown', onKey); document.addEventListener('mousedown', onClick)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick) }
  }, [onClose])
  return <div ref={panel} className="wv-pd-filter" role="dialog" aria-label="검색·필터">
    <input className="wv-pd-input" type="search" placeholder="제목·요청 번호·요청자" value={query} autoFocus onChange={(event) => onQuery(event.target.value)} />
    <button type="button" className="wv-pd-button" aria-pressed={onlyUnlinked} onClick={onUnlinked}>근거 미연결</button>
    <button type="button" className="wv-pd-button" onClick={onReset}>전체 요청</button>
  </div>
}

function ListCard({ request, client, statusLabel, active, onOpen, onReview }: { request: ChangeRequest; client: string; statusLabel: (code?: string) => string; active: boolean; onOpen: () => void; onReview: () => void }) {
  const ai = analysisBadge(request.analysis)
  return <article className={`wv-pd-list-card${active ? ' active' : ''}`}>
    <div className="wv-pd-list-card-head">
      <strong>{request.number || '-'}</strong>
      <span>{[client, request.owner].filter(Boolean).join(' · ')}</span>
      <StatusBadge tone="neutral">{stageOf(request, statusLabel)}</StatusBadge>
    </div>
    <p className="wv-pd-list-card-title">{request.title}</p>
    <dl className="wv-pd-list-card-state">
      <div><dt>처리 단계</dt><dd>{stageOf(request, statusLabel)}</dd></div>
      <div><dt>AI 분석</dt><dd><StatusBadge tone={ai.tone}>{ai.label}</StatusBadge></dd></div>
      <div><dt>판단 상태</dt><dd>{judgment(request)}</dd></div>
      <div><dt>다음 행동</dt><dd>{nextAction(request)}</dd></div>
    </dl>
    <div className="wv-pd-list-card-foot">
      <button type="button" className="wv-pd-button" onClick={onReview}>원문-항목 검토</button>
      <button type="button" className="wv-pd-button" onClick={onOpen}>요청 열기</button>
    </div>
  </article>
}

export function RequestTable({ requests, loading, statusLabel, onOpen, onReview, activeId, onCreate, client }: Common & { statusLabel: (code?: string) => string; onReview: (request: ChangeRequest) => void; onCreate: () => void; client: string }) {
  const [newest, setNewest] = useState(true)
  const [view, setView] = useState<'list' | 'card'>('list')
  const [filterOpen, setFilterOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [onlyUnlinked, setOnlyUnlinked] = useState(false)
  const [checked, setChecked] = useState<string[]>([])
  // 요청일(서버 생성 시각)이 있으면 그 기준, 데모 데이터는 받은 순서를 최신순으로 본다
  const rows = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    const sorted = requests
      .filter((request) => (!onlyUnlinked || unlinked(request)) && (!keyword || [request.title, request.number, request.owner].some((value) => value?.toLowerCase().includes(keyword))))
      .map((request, index) => ({ request, index }))
      .sort((a, b) => (b.request.createdAt || '').localeCompare(a.request.createdAt || '') || a.index - b.index)
      .map(({ request }) => request)
    return newest ? sorted : sorted.reverse()
  }, [requests, newest, query, onlyUnlinked])
  const filtered = !!query.trim() || onlyUnlinked
  const allChecked = rows.length > 0 && rows.every((row) => checked.includes(row.id))
  const toggle = (id: string) => setChecked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  return <>
    <div className="wv-pd-section">
      <h2>요청 목록</h2>
      <span className="wv-pd-anchor">
        <button type="button" className={`wv-pd-button${filtered ? ' on' : ''}`} aria-expanded={filterOpen} onClick={() => setFilterOpen((value) => !value)}>검색·필터</button>
        {filterOpen && <FilterPanel query={query} onQuery={setQuery} onlyUnlinked={onlyUnlinked} onUnlinked={() => setOnlyUnlinked((value) => !value)}
          onReset={() => { setQuery(''); setOnlyUnlinked(false); setFilterOpen(false) }} onClose={() => setFilterOpen(false)} />}
      </span>
      <button type="button" className="wv-pd-button" onClick={() => setNewest((value) => !value)}>{newest ? '최신순 정렬' : '오래된순 정렬'}</button>
      <span className="wv-pd-view" role="group" aria-label="보기 전환">
        <button type="button" aria-label="리스트형 보기" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={16} strokeWidth={2} /></button>
        <button type="button" aria-label="카드형 보기" aria-pressed={view === 'card'} onClick={() => setView('card')}><LayoutGrid size={16} strokeWidth={2} /></button>
      </span>
      <button type="button" className="wv-pd-button primary" onClick={onCreate}>변경 요청 등록</button>
    </div>
    {view === 'list' ? <div className="wv-pd-table" role="table" aria-label="요청 목록">
      <div className="wv-pd-tr head" role="row">
        <input type="checkbox" className="wv-pd-check" aria-label="전체 선택" checked={allChecked} onChange={() => setChecked(allChecked ? [] : rows.map((row) => row.id))} />
        <span role="columnheader" className="w72">요청 번호</span><span role="columnheader" className="w200">제목</span><span role="columnheader" className="w140">수신 출처</span>
        <span role="columnheader" className="w120 sub">요청일</span><span role="columnheader" className="w200 sub strong">진행 상태</span><span role="columnheader" className="w120 sub">AI 분석</span>
        <span role="columnheader" className="grow sub">다음 행동</span><span role="columnheader" className="w112" aria-label="상세 검토" />
      </div>
      {rows.map((request) => {
        const ai = analysisBadge(request.analysis)
        return <div key={request.id} role="row" tabIndex={0} className={`wv-pd-tr${activeId === request.id ? ' active' : ''}`}
          onClick={() => onOpen(request)} onKeyDown={(event) => { if (event.key === 'Enter' && event.target === event.currentTarget) onOpen(request) }}>
          <input type="checkbox" className="wv-pd-check" aria-label={`${request.title} 선택`} checked={checked.includes(request.id)} onClick={(event) => event.stopPropagation()} onChange={() => toggle(request.id)} />
          <span role="cell" className="w72 ink">{request.number || '-'}</span>
          <span role="cell" className="w200 ink">{request.title}</span>
          <span role="cell" className="w140">{[request.channel, request.owner].filter((value) => value && value !== '-').join(' · ') || '-'}</span>
          <span role="cell" className="w120">{request.date}</span>
          <span role="cell" className="w200 stack"><span>{stageOf(request, statusLabel)}</span><span>{judgment(request)}</span></span>
          <span role="cell" className="w120"><StatusBadge tone={ai.tone}>{ai.label}</StatusBadge></span>
          <span role="cell" className="grow">{nextAction(request)}</span>
          <span role="cell" className="w112"><button type="button" className="wv-pd-button" onClick={(event) => { event.stopPropagation(); onReview(request) }}>원문-항목 검토</button></span>
        </div>
      })}
    </div> : <div className="wv-pd-list-cards">
      {rows.map((request) => <ListCard key={request.id} request={request} client={client} statusLabel={statusLabel} active={activeId === request.id} onOpen={() => onOpen(request)} onReview={() => onReview(request)} />)}
    </div>}
    {!rows.length && <Empty loading={loading} text={filtered ? '조건에 맞는 요청이 없습니다.' : '등록된 변경 요청이 없습니다.'} />}
  </>
}

/** 오른쪽에서 열리는 요청 검토 패널. Esc로 닫는다 */
export function RequestDrawer({ request, client, onClose, onAnalyze, onReview, onAssistant }: { request: ChangeRequest; client: string; onClose: () => void; onAnalyze: () => void; onReview: () => void; onAssistant: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return <aside className="wv-pd-drawer" role="dialog" aria-label={`${request.title} 검토`}>
    <div className="wv-pd-drawer-head">
      <div>
        <p>{[request.number, client].filter(Boolean).join(' · ')}</p>
        <h2>{request.title}</h2>
      </div>
      <button type="button" className="wv-pd-button" onClick={onClose}>닫기</button>
    </div>
    <div className="wv-pd-row gap8">
      <button type="button" className="wv-pd-button" onClick={onAnalyze}>AI 상세 검토</button>
      <button type="button" className="wv-pd-button" onClick={onReview}>원문-항목 검토</button>
    </div>
    <div className="wv-pd-evidence">
      {request.originalText ? <p className="wv-pd-original">{request.originalText}</p>
        : request.items.length ? <ul>{request.items.map((item) => <li key={item.title}><button type="button" onClick={onAssistant}>{item.title}</button><span>{item.scope} · {item.status}</span></li>)}</ul>
          : <p>원문이 없습니다.</p>}
    </div>
    <strong>예상 영향</strong>
    <p>공수·일정은 적용 범위 확인 후 산정</p>
  </aside>
}
