import { MailMaskingBadge } from './MailMaskingBadge'
/* Figma "04-요청 수신함-목록" — 변경 요청 수신함 카드, 요청 목록(표·카드), 검색·필터, 요청 검토 Drawer, 조회 상태 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Ellipsis, EllipsisVertical, LayoutGrid, List, Star, Trash2 } from 'lucide-react'
import type { ChangeRequest } from '../../shared/types/domain'
import { favoritesFirst, isFavorite, toggleFavorite, useFavoriteOverrides } from './requestFavorites'
import { StatusBadge, type BadgeTone } from '../../components/Badge'
import { REQUEST_KIND_LABELS, kindOf, matchesKind, type RequestKindFilter } from './requestKind'

/** 메일 발신자 `"이름" <주소>` → 이름. 이름이 없거나 형식이 다르면 그대로 */
export const senderName = (value: string) => value.match(/^\s*"?([^"<]*?)"?\s*<[^>]*>\s*$/)?.[1].trim() || value
/** 마우스를 올리면 tip을 바로 띄운다. 부모의 overflow에 잘리지 않도록 body에 그린다 */
export function Tip({ tip, children }: { tip?: string; children: ReactNode }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  if (!tip) return <>{children}</>
  return <span onMouseEnter={(event) => { const rect = event.currentTarget.getBoundingClientRect(); setAt({ x: rect.left, y: rect.bottom + 4 }) }} onMouseLeave={() => setAt(null)}>
    {children}
    {at && createPortal(<span className="wv-tip" role="tooltip" style={{ left: at.x, top: at.y }}>{tip}</span>, document.body)}
  </span>
}
/** 요청자: 메일 주소 형식이면 이름만 보이고 마우스 오버 시 전체 값 */
export function Sender({ value }: { value: string }) {
  const name = senderName(value)
  return <Tip tip={name !== value ? value : undefined}>{name}</Tip>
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
export const UNJUDGED = '담당자 판단 · 미확정'
/** 항목 하나의 최근 담당자 판단 → 문구 (판단 전이면 미확정) */
export const itemJudgmentLabel = (pm: string | null | undefined) =>
  pm === 'IN_SCOPE' ? '범위 내' : pm === 'OUT_OF_SCOPE' ? '범위 밖' : pm === 'UNCLEAR' ? '판단 보류' : UNJUDGED
/** 항목 행 번호: AI 화면과 같은 번호(displayNo). 없으면 항목이 하나면 '요청', 여럿이면 순서대로 R1~ */
export const itemLabel = (displayNo: string | null | undefined, index: number, total: number) =>
  displayNo || (total === 1 ? '요청' : `R${index + 1}`)
/** AI 화면 번호 순(R1, R2…)으로 정렬. 번호가 없는 항목은 뒤에 원래 순서대로 */
export const sortByDisplayNo = <T,>(rows: T[], displayNo: (row: T) => string | null | undefined) => {
  const rank = (row: T) => { const match = /^R(\d+)$/.exec(displayNo(row) || ''); return match ? Number(match[1]) : Infinity }
  return rows.map((row, index) => ({ row, index })).sort((a, b) => rank(a.row) - rank(b.row) || a.index - b.index).map(({ row }) => row)
}
const itemLabels = (rows: ChangeRequest['itemRows']) =>
  sortByDisplayNo(rows || [], (row) => row.displayNo).map((row, index, all) => ({ ...row, label: itemLabel(row.displayNo, index, all.length) }))
/** 판단 상태·다음 행동은 분석 상태와 미확정 항목 수로 정한다 */
const judgment = (request: ChangeRequest) => request.analysis !== 'COMPLETED' ? '판단 전' : request.reviewCount ? `${UNJUDGED} ${request.reviewCount}건` : '담당자 판단 · 항목별 결과'
const nextAction = (request: ChangeRequest) => {
  if (!request.analysis || request.analysis === 'FAILED') return 'AI 상세 검토 시작'
  if (RUNNING.includes(request.analysis)) return 'AI 분석 완료 대기'
  return request.reviewCount ? '근거 대조 후 항목별 판단 확정' : '영향 산정 확인'
}
/** 계약 근거가 아직 연결되지 않은 요청 = 완료된 AI 범위 분석이 없는 요청 */
const unlinked = (request: ChangeRequest) => request.demo ? !request.demo.evidence.linked : request.analysis !== 'COMPLETED'
/** 요청 목록 한 줄에 보여 줄 값. 데모는 Figma 예시 값을 그대로 쓴다 */
function listValues(request: ChangeRequest, statusLabel: (code?: string) => string) {
  if (request.demo) return { ...request.demo.list, action: request.demo.list.extra }
  return {
    stage: statusLabel(request.status || 'RECEIVED'), judgment: judgment(request),
    impact: request.analysis === 'COMPLETED' && !request.reviewCount ? '-' : '정보 부족',
    extra: unlinked(request) ? '연결된 계약 근거 없음' : nextAction(request), action: nextAction(request),
    requester: request.owner, aiBadge: analysisBadge(request.analysis),
  }
}

/* ───────── 조회 상태 (Feedback/Content state) ───────── */
export type ViewState = { kind: 'Loading' | 'Empty' | 'Error' | 'No results' | 'Permission'; title: string; description: string }
export const STATE_TEXT = {
  waiting: { kind: 'Loading', title: '요청 수신 대기', description: '새 요청이 도착하면 이곳에 표시됩니다.' },
  loading: { kind: 'Loading', title: '요청을 불러오고 있습니다', description: '확인 전 요청은 0건으로 표시하지 않습니다.' },
  emptyAll: { kind: 'Empty', title: '요청이 없습니다', description: '접근 권한이 있는 프로젝트에 등록된 정식 변경 요청이 없습니다.' },
  emptyProject: { kind: 'Empty', title: '요청이 없습니다', description: '이 프로젝트에 등록된 정식 변경 요청이 없습니다.' },
  emptyList: { kind: 'Empty', title: '요청이 없습니다', description: '이 프로젝트에 등록된 변경 요청이 없습니다.' },
  error: { kind: 'Error', title: '요청을 불러오지 못했습니다', description: '다시 시도' },
  noResults: { kind: 'No results', title: '검색 결과가 없습니다', description: '요청 ID·제목·원문 검색어나 범위를 바꿔 보세요.' },
  noFilterResults: { kind: 'No results', title: '검색 결과가 없습니다', description: '검색·필터를 초기화해 주세요.' },
  permission: { kind: 'Permission', title: '원문에 접근할 수 없습니다', description: '원문을 조회할 수 있는 권한을 확인해 주세요.' },
} satisfies Record<string, ViewState>

/** 목록·카드 영역의 조회 상태. 실패 상태는 '다시 시도'로 다시 불러온다 */
export function ContentState({ state, onRetry }: { state: ViewState; onRetry?: () => void }) {
  const retry = state.kind === 'Error' && onRetry
  return <div className={`wv-cs ${state.kind === 'Error' ? 'error' : ''}`} role={state.kind === 'Error' ? 'alert' : 'status'} aria-busy={state.kind === 'Loading'}>
    <strong>{state.title}</strong>
    {retry ? <button type="button" className="wv-pd-button" onClick={onRetry}>{state.description}</button> : <p>{state.description}</p>}
  </div>
}

/** 연동 중단 안내 (수집 연동이 끊겨도 기존 요청은 조회할 수 있다) */
export function SyncStoppedBanner() {
  return <p className="wv-sync-stopped" role="status"><StatusBadge tone="warn">연동 중단</StatusBadge>기존 요청 조회 가능</p>
}

/** 로그인 전 데모에서만: Figma 프로토타입 단축키로 조회 상태를 바꿔 본다 (입력 중에는 무시) */
export function useDemoKeys(enabled: boolean, handlers: Record<string, () => void>) {
  const ref = useRef(handlers); ref.current = handlers
  useEffect(() => {
    if (!enabled) return
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (event.metaKey || event.ctrlKey || event.altKey || target?.closest('input, textarea, select, [contenteditable="true"]')) return
      ref.current[event.key.toUpperCase()]?.()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [enabled])
}

/** 삭제 확인. AI 분석이 진행 중인 요청이 있으면 중단하고 삭제할지 묻는다 (서버가 삭제하며 분석을 멈춘다) */
const isAnalyzing = (request: ChangeRequest) => request.runStatus === 'QUEUED' || request.runStatus === 'RUNNING'

const decimal = (value: number) => Number(value).toLocaleString('ko-KR', { maximumFractionDigits: 2 })
/** 수신함 카드 공수·원가 한 줄. 산정 전·분석 중이면 null, 원가 권한이 없으면(totalCost null) 공수만. 확정 전에는 "예상" */
export const estimateSentence = (request: ChangeRequest) => {
  const estimate = request.estimate
  if (!estimate || isAnalyzing(request)) return null
  const cost = estimate.totalCost != null ? `과 원가 ${Math.round(estimate.totalCost).toLocaleString('ko-KR')}원` : ''
  return `공수 ${decimal(estimate.totalHours)}h (${decimal(estimate.totalMd)} MD)${cost} 변동이 ${estimate.confirmed ? '있습니다.' : '예상됩니다.'}`
}
export const confirmDelete = (targets: ChangeRequest[]) => {
  const analyzing = targets.filter(isAnalyzing).length
  if (analyzing) return window.confirm(targets.length > 1
    ? `선택한 요청 ${targets.length}건 중 ${analyzing}건은 분석 진행 중입니다. 중단하고 삭제하시겠습니까?`
    : '분석 진행 중입니다. 중단하고 삭제하시겠습니까?')
  return window.confirm(targets.length > 1 ? `선택한 요청 ${targets.length}건을 휴지통으로 옮길까요?` : '요청을 휴지통으로 옮길까요?')
}

/* ───────── 수신함 카드 (Requests/Inbox item) ───────── */
/** AI 요약의 첫 문장 (마침표·물음표·느낌표 또는 줄바꿈까지) */
const firstSentence = (text: string | null | undefined) => {
  const value = text?.trim()
  if (!value) return null
  return (value.match(/^[^\n]*?[.!?。](?=\s|$)/)?.[0] ?? value.split('\n')[0]).trim()
}

export function InboxCard({ request, active, checked, onCheck, onOpen, onDelete, favorite = false, onFavorite }: {
  request: ChangeRequest; active: boolean; checked: boolean; onCheck: () => void; onOpen: () => void
  /** 즐겨찾기 상태와 전환. onFavorite가 없으면 별 버튼을 비활성으로 둔다 */ favorite?: boolean; onFavorite?: () => void
  /** 더보기 메뉴의 삭제. 없으면 메뉴 버튼을 비활성으로 둔다 */ onDelete?: () => void
}) {
  const estimate = estimateSentence(request)
  const summary = firstSentence(request.summary)
  const kind = kindOf(request.requestKind)
  const stage = cardStage(request)
  const itemRows = itemLabels(request.itemRows)
  const hover = useItemsHover(itemRows.length > 0)
  // 카드 어디를 눌러도 연다. 체크박스·버튼은 각자 동작
  const openCard = (event: React.MouseEvent) => { if (!(event.target as HTMLElement).closest('button, input, a, label')) onOpen() }
  // 구성: 식별·종류·단계 배지·컨트롤 한 줄 → 제목·AI 요약 → 산정 문장 → 출처(보낸 사람·채널·수신일)
  return <article className={`wv-pd-card${active ? ' active' : ''}`} onClick={openCard} {...hover.handlers}>
    {hover.at && createPortal(<div className="wv-pd-card-items-tip" role="tooltip" style={{ left: hover.at.x, top: hover.at.y }}>
      <strong>요청 항목 {itemRows.length}개</strong>
      <ul>{itemRows.map((row) => <li key={row.requestItemId || row.label}><span className="label">{row.label}</span><span className="text">{row.content}</span>{row.judgment !== UNJUDGED && <span className="judgment">{row.judgment}</span>}</li>)}</ul>
    </div>, document.body)}
    <div className="wv-pd-card-top">
      <span className="wv-pd-row gap8">
        <input type="checkbox" className="wv-pd-check" aria-label={`${request.title} 선택`} checked={checked} onChange={onCheck} />
        <strong className="wv-pd-card-number">{request.number || '-'}</strong>
        {request.isNew && <span className="wv-pd-new">NEW</span>}
        <span className="wv-pd-card-kind">{REQUEST_KIND_LABELS[kind]}</span>
        {stage.tone === 'outline' ? <span className="wv-pd-card-kind">{stage.label}</span> : <StatusBadge tone={stage.tone}>{stage.label}</StatusBadge>}
      </span>
      <span className="wv-pd-row gap4">
        <button type="button" className="wv-pd-icon20 star" aria-label="즐겨찾기" aria-pressed={favorite} disabled={!onFavorite} onClick={onFavorite}><Star size={16} strokeWidth={1.5} /></button>
        {onDelete ? <RowActionMenu label={request.title} onDelete={onDelete} />
          : <button type="button" className="wv-pd-icon20" aria-label="요청 메뉴" disabled><Ellipsis size={16} strokeWidth={1.5} /></button>}
      </span>
    </div>
    <div className="wv-pd-card-body">
      <button type="button" className="wv-pd-card-title" onClick={onOpen}>{request.title}</button>
      {summary && <p className="wv-pd-card-summary">{summary}</p>}
    </div>
    {estimate && <div className="wv-pd-card-status"><p className="wv-pd-card-estimate">{estimate}</p></div>}
    <div className="wv-pd-card-source">
      <span className="name"><Sender value={request.owner} /></span><i className="wv-pd-dot" aria-hidden="true" /><span>{request.channel}</span><i className="wv-pd-dot" aria-hidden="true" /><span>{request.date}</span>
    </div>
  </article>
}

/** 카드에 마우스를 잠시 올리면 마우스 옆에 분석된 요청 항목을 띄운다 (화면 밖으로 나가지 않게 반대쪽으로 넘긴다) */
function useItemsHover(enabled: boolean) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const last = useRef({ x: 0, y: 0 }), timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const place = (x: number, y: number) => {
    const width = 360, height = 240, gap = 16
    return { x: x + gap + width > window.innerWidth ? Math.max(8, x - gap - width) : x + gap, y: y + gap + height > window.innerHeight ? Math.max(8, y - gap - height) : y + gap }
  }
  const handlers = !enabled ? {} : {
    onMouseEnter: (event: React.MouseEvent) => {
      last.current = { x: event.clientX, y: event.clientY }
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setAt(place(last.current.x, last.current.y)), 400)
    },
    onMouseMove: (event: React.MouseEvent) => {
      last.current = { x: event.clientX, y: event.clientY }
      setAt((current) => current && place(event.clientX, event.clientY))
    },
    onMouseLeave: () => { window.clearTimeout(timer.current); setAt(null) },
  }
  return { at, handlers }
}

/** 카드의 단계 배지 (하나만). 위에서부터 먼저 맞는 것:
 *  확인 질문(오케스트레이션 질문 대기) → AI 분석 중(워커 큐 대기·실행) → 분석 실패 → AI 분석 완료(판정 확정 대기)
 *  → 제안 진행(판정 확정 후 합의서·메일 단계) → 분석 전.
 *  제안 진행은 임시 기준: 합의서·메일 생성 여부가 목록 응답에 없어, 모든 항목 판정이 확정되면 표시한다 */
const cardStage = (request: ChangeRequest): { label: string; tone: BadgeTone | 'outline' } => {
  const run = (request.runStatus || '').toUpperCase()
  const analysis = (request.analysis || '').toUpperCase()
  if (run === 'WAITING_INPUT') return { label: '확인 질문', tone: 'warn' }
  if (run === 'QUEUED' || run === 'RUNNING' || (!run && RUNNING.includes(analysis))) return { label: 'AI 분석 중', tone: 'ai' }
  if (run === 'FAILED' || analysis === 'FAILED') return { label: '분석 실패', tone: 'danger' }
  // HELD: 실행은 진행 상태지만 AI가 보류하고 담당자 판단·확인을 기다린다 (실제 분석 중 아님)
  const analyzed = run === 'COMPLETED' || run === 'WAITING_PM_REVIEW' || run === 'HELD' || (!run && analysis === 'COMPLETED')
  if (analyzed) return request.reviewCount > 0 ? { label: 'AI 분석 완료', tone: 'success' } : { label: '제안 진행', tone: 'outline' }
  return { label: '분석 전', tone: 'neutral' }
}

/** 데모 단축키로 바꾼 조회 상태 (null = 실제 상태를 따른다) */
type Override = { state: ViewState | null; banner: boolean }
const NO_OVERRIDE: Override = { state: null, banner: false }

export function RequestInbox({ projectId, requests, loading, failed, onRetry, onOpen, activeId, onAll, onDelete, demo }: {
  projectId: string; requests: ChangeRequest[]; loading: boolean; failed: boolean; onRetry: () => void; onOpen: (request: ChangeRequest) => void; activeId: string | null
  onAll?: () => void; demo: boolean
  /** 요청 삭제. 끝나면 성공한 id를 돌려준다 */ onDelete: (ids: string[]) => Promise<string[]>
}) {
  const [checked, setChecked] = useState<string[]>([])
  const [override, setOverride] = useState<Override>(NO_OVERRIDE)
  const toggle = (id: string) => setChecked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  const overrides = useFavoriteOverrides()
  const favoriteOf = (request: ChangeRequest) => isFavorite(overrides, projectId, request)
  const cards = useMemo(() => favoritesFirst(requests, favoriteOf), [requests, overrides, projectId])
  const remove = async (id: string) => {
    if (!confirmDelete(requests.filter((request) => request.id === id))) return
    const done = await onDelete([id])
    setChecked((current) => current.filter((item) => !done.includes(item)))
  }
  const show = (state: ViewState) => () => setOverride({ state, banner: false })
  useDemoKeys(demo, {
    W: show(STATE_TEXT.waiting), Z: show(STATE_TEXT.emptyProject), E: show(STATE_TEXT.error), P: show(STATE_TEXT.permission), L: show(STATE_TEXT.loading),
    D: () => setOverride({ state: null, banner: true }), R: () => setOverride(NO_OVERRIDE),
  })
  const state: ViewState | null = override.state || (loading ? STATE_TEXT.loading : failed ? STATE_TEXT.error : !requests.length ? STATE_TEXT.emptyProject : null)
  return <>
    <div className="wv-pd-section">
      <h2>요청 수신함</h2>
      <StatusBadge tone="neutral">이 프로젝트 요청만 표시</StatusBadge>
      <button type="button" className="wv-pd-button" disabled={!onAll} onClick={onAll}>전체 요청 보기</button>
    </div>
    {override.banner && <SyncStoppedBanner />}
    {state ? <ContentState state={state} onRetry={override.state ? () => setOverride(NO_OVERRIDE) : onRetry} /> : <div className="wv-pd-cards">
      {cards.map((request) => <InboxCard key={request.id} request={request} favorite={favoriteOf(request)} onFavorite={() => toggleFavorite(projectId, request, favoriteOf(request), !demo)} active={activeId === request.id} checked={checked.includes(request.id)} onCheck={() => toggle(request.id)} onOpen={() => onOpen(request)} onDelete={() => void remove(request.id)} />)}
    </div>}
  </>
}

/* ───────── 요청 목록 ───────── */
type Filter = { query: string; onlyUnlinked: boolean; kind: RequestKindFilter }
const NO_FILTER: Filter = { query: '', onlyUnlinked: false, kind: 'ALL' }
/** 검색·필터 패널: 요청 ID·제목·요청자 검색, 근거 미연결 빠른 필터, 전체 요청(초기화) */
function FilterPanel({ filter, onChange, onClose }: { filter: Filter; onChange: (filter: Filter) => void; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    const onClick = (event: MouseEvent) => { if (!panel.current?.parentElement?.contains(event.target as Node)) onClose() }
    document.addEventListener('keydown', onKey); document.addEventListener('mousedown', onClick)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick) }
  }, [onClose])
  return <div ref={panel} className="wv-pd-filter" role="dialog" aria-label="검색·필터">
    <input className="wv-pd-input" type="search" placeholder="요청 ID·제목·요청자" value={filter.query} autoFocus onChange={(event) => onChange({ ...filter, query: event.target.value })} />
    <button type="button" className="wv-pd-button" aria-pressed={filter.onlyUnlinked} onClick={() => { onChange({ ...filter, onlyUnlinked: !filter.onlyUnlinked }); onClose() }}>근거 미연결</button>
    {(['CHANGE', 'INQUIRY'] as const).map((kind) => <button type="button" key={kind} className="wv-pd-button" aria-pressed={filter.kind === kind}
      onClick={() => { onChange({ ...filter, kind: filter.kind === kind ? 'ALL' : kind }); onClose() }}>{REQUEST_KIND_LABELS[kind]}</button>)}
    <button type="button" className="wv-pd-button" onClick={() => { onChange(NO_FILTER); onClose() }}>전체 요청</button>
  </div>
}

function ListCard({ request, client, statusLabel, active, onOpen }: { request: ChangeRequest; client: string; statusLabel: (code?: string) => string; active: boolean; onOpen: () => void }) {
  const values = listValues(request, statusLabel)
  return <article className={`wv-pd-list-card${active ? ' active' : ''}`}>
    <div className="wv-pd-list-card-head">
      <strong>{request.number || '-'}</strong>
      <span>{request.demo ? values.requester : <>{client && `${client} · `}<Sender value={request.owner} /></>}</span>
      <StatusBadge tone="neutral">출처 · {request.channel}</StatusBadge>
      {request.intakeReview && <StatusBadge tone="warn">검토 필요</StatusBadge>}
      {active && <StatusBadge tone="ai">선택</StatusBadge>}
    </div>
    <p className="wv-pd-list-card-title">{request.title}</p>
    <dl className="wv-pd-list-card-state">
      <div><dt>처리 단계</dt><dd>{values.stage}</dd></div>
      <div><dt>AI 분석</dt><dd><StatusBadge tone={values.aiBadge.tone}>{values.aiBadge.label}</StatusBadge></dd></div>
      <div><dt>판단 상태</dt><dd>{values.judgment.replace('\n', ' · ')}</dd></div>
      <div><dt>다음 행동</dt><dd>{request.demo ? request.demo.evidence.linked ? '근거 대조 후 항목별 판단 확정' : '원문 확인 후 계약 근거 연결' : values.action}</dd></div>
    </dl>
    <div className="wv-pd-list-card-foot">
      <button type="button" className="wv-pd-button" onClick={onOpen}>요청 열기</button>
    </div>
  </article>
}

/** 더보기 메뉴(삭제). 표가 가로 스크롤 영역이라 메뉴는 화면 기준(fixed)으로 띄운다
 * components/MoreMenu와 다른 목록 행 전용 메뉴(고정 위치 드롭다운). 통합은 공용 UI 작업(#11)에서 결정 */
function RowActionMenu({ label, onDelete, vertical = false, cell = false }: { label: string; onDelete: () => void; vertical?: boolean; cell?: boolean }) {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!position) return
    const close = () => setPosition(null)
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    const onClick = (event: MouseEvent) => { if (!menu.current?.contains(event.target as Node)) close() }
    document.addEventListener('keydown', onKey); document.addEventListener('mousedown', onClick); window.addEventListener('scroll', close, true)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); window.removeEventListener('scroll', close, true) }
  }, [position])
  const Icon = vertical ? EllipsisVertical : Ellipsis
  return <span role={cell ? 'cell' : undefined} className={cell ? 'w20 menu' : 'wv-pd-more'} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
    <button type="button" className="wv-pd-icon20 more" aria-label={`${label} 메뉴`} aria-haspopup="menu" aria-expanded={!!position}
      onMouseDown={(event) => { if (position) event.stopPropagation() }}
      onClick={(event) => {
        if (position) { setPosition(null); return }
        const rect = event.currentTarget.getBoundingClientRect()
        setPosition({ top: rect.bottom + 4, left: rect.right })
      }}><Icon size={16} strokeWidth={1.5} /></button>
    {position && <div ref={menu} className="wv-dropdown-menu wv-pd-row-menu" role="menu" style={{ top: position.top, left: position.left }}>
      <button type="button" role="menuitem" className="danger" onClick={() => { setPosition(null); onDelete() }}>삭제</button>
    </div>}
  </span>
}

const byNumber = (a: ChangeRequest, b: ChangeRequest) => (a.number || '').localeCompare(b.number || '', 'ko', { numeric: true }) || (a.createdAt || '').localeCompare(b.createdAt || '')

export function RequestTable({ requests, loading, failed, onRetry, statusLabel, onOpen, activeId, onCreate, onDelete, onTrash, onDismissed, client, demo }: {
  requests: ChangeRequest[]; loading: boolean; failed: boolean; onRetry: () => void; statusLabel: (code?: string) => string
  onOpen: (request: ChangeRequest) => void; activeId: string | null; onCreate: () => void; client: string; demo: boolean
  /** 요청 삭제 (한 건·선택한 여러 건). 끝나면 성공한 id를 돌려준다 */ onDelete: (ids: string[]) => Promise<string[]>
  /** 휴지통 화면으로 */ onTrash: () => void
  /** 제외된 메일 화면으로 (실제 연동일 때만) */ onDismissed?: () => void
}) {
  const [ascending, setAscending] = useState(true)
  const [view, setView] = useState<'list' | 'card'>('list')
  const [filterOpen, setFilterOpen] = useState(false)
  const [filter, setFilter] = useState<Filter>(NO_FILTER)
  const [override, setOverride] = useState<ViewState | null>(null)
  const [checked, setChecked] = useState<string[]>([])
  useDemoKeys(demo, {
    E: () => setOverride(STATE_TEXT.error), Z: () => setOverride(STATE_TEXT.emptyList),
    N: () => setOverride({ ...STATE_TEXT.noFilterResults, description: '검색어나 필터 조건을 바꿔 보세요.' }), R: () => { setOverride(null); setFilter(NO_FILTER) },
  })
  const rows = useMemo(() => {
    const keyword = filter.query.trim().toLowerCase()
    const sorted = requests
      .filter((request) => (!filter.onlyUnlinked || unlinked(request)) && matchesKind(request.requestKind, filter.kind) && (!keyword || [request.title, request.number, request.owner].some((value) => value?.toLowerCase().includes(keyword))))
      .sort(byNumber)
    return ascending ? sorted : sorted.reverse()
  }, [requests, ascending, filter])
  const filtered = !!filter.query.trim() || filter.onlyUnlinked || filter.kind !== 'ALL'
  const filterLabel = filter.query.trim() ? `검색: ${filter.query.trim()}` : filter.onlyUnlinked ? '근거 미연결' : filter.kind !== 'ALL' ? REQUEST_KIND_LABELS[filter.kind] : '검색·필터'
  const state: ViewState | null = override || (loading ? STATE_TEXT.loading : failed ? STATE_TEXT.error
    : !requests.length ? STATE_TEXT.emptyList : !rows.length ? STATE_TEXT.noFilterResults : null)
  const allChecked = rows.length > 0 && rows.every((row) => checked.includes(row.id))
  const toggle = (id: string) => setChecked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  /** 화면에 보이는 행 중 체크한 것만 지운다 (필터로 가려진 행은 제외) */
  const selected = rows.filter((row) => checked.includes(row.id)).map((row) => row.id)
  const [deleting, setDeleting] = useState(false)
  const remove = async (ids: string[]) => {
    if (!ids.length || deleting) return
    if (!confirmDelete(requests.filter((request) => ids.includes(request.id)))) return
    setDeleting(true)
    try {
      const done = await onDelete(ids)
      setChecked((current) => current.filter((id) => !done.includes(id)))
    } finally { setDeleting(false) }
  }
  return <>
    <div className="wv-pd-section">
      <h2>요청 목록</h2>
      <span className="wv-pd-anchor">
        <button type="button" className={`wv-pd-button${filtered ? ' on' : ''}`} aria-expanded={filterOpen} onClick={() => setFilterOpen((value) => !value)}>{filterLabel}</button>
        {filterOpen && <FilterPanel filter={filter} onChange={(next) => { setFilter(next); setOverride(null) }} onClose={() => setFilterOpen(false)} />}
      </span>
      <button type="button" className="wv-pd-button" onClick={() => setAscending((value) => !value)}>{ascending ? '번호 오름차순' : '번호 내림차순'}</button>
      <span className="wv-pd-view" role="group" aria-label="보기 전환">
        <button type="button" aria-label="리스트형 보기" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={16} strokeWidth={2} /></button>
        <button type="button" aria-label="카드형 보기" aria-pressed={view === 'card'} onClick={() => setView('card')}><LayoutGrid size={16} strokeWidth={2} /></button>
      </span>
      {view === 'list' && selected.length > 0 && <button type="button" className="wv-pd-button danger" disabled={deleting} onClick={() => void remove(selected)}>선택 삭제 ({selected.length})</button>}
      {onDismissed && <button type="button" className="wv-pd-button" onClick={onDismissed}>제외된 메일</button>}
      <button type="button" className="wv-pd-button" onClick={onTrash}><Trash2 size={14} strokeWidth={1.5} />휴지통</button>
      <button type="button" className="wv-pd-button primary" onClick={onCreate}>변경 요청 등록</button>
    </div>
    {view === 'list' ? <div className="wv-pd-table" role="table" aria-label="요청 목록">
      <div className="wv-pd-tr head" role="row">
        <input type="checkbox" className="wv-pd-check" aria-label="전체 선택" checked={allChecked} disabled={!!state} onChange={() => setChecked(allChecked ? [] : rows.map((row) => row.id))} />
        <span role="columnheader" className="w72">요청 ID</span><span role="columnheader" className="w200">요청 요약</span><span role="columnheader" className="w140">수신 출처</span>
        <span role="columnheader" className="w120 sub">현재 단계</span><span role="columnheader" className="w200 sub">판단 상태</span><span role="columnheader" className="w120 sub">영향 산정</span>
        <span role="columnheader" className="grow sub">추가 확인</span><span role="columnheader" className="w20" aria-label="메뉴" />
      </div>
      {!state && rows.map((request) => {
        const values = listValues(request, statusLabel)
        return <div key={request.id} role="row" tabIndex={0} className={`wv-pd-tr${activeId === request.id ? ' active' : ''}`}
          onClick={() => onOpen(request)} onKeyDown={(event) => { if (event.key === 'Enter' && event.target === event.currentTarget) onOpen(request) }}>
          <input type="checkbox" className="wv-pd-check" aria-label={`${request.title} 선택`} checked={checked.includes(request.id)} onClick={(event) => event.stopPropagation()} onChange={() => toggle(request.id)} />
          <span role="cell" className="w72 ink">{request.number || '-'}</span>
          <span role="cell" className="w200 ink">{request.title}{request.intakeReview && <> <StatusBadge tone="warn">검토 필요</StatusBadge></>}</span>
          <span role="cell" className="w140 ink">{request.channel || '-'}</span>
          <span role="cell" className="w120">{values.stage}</span>
          <span role="cell" className="w200 stack">{values.judgment.split('\n').map((line) => <span key={line}>{line}</span>)}</span>
          <span role="cell" className="w120">{values.impact}</span>
          <span role="cell" className="grow">{values.extra}</span>
          <RowActionMenu cell vertical label={request.title} onDelete={() => void remove([request.id])} />
        </div>
      })}
    </div> : !state && <div className="wv-pd-list-cards">
      {rows.map((request) => <ListCard key={request.id} request={request} client={client} statusLabel={statusLabel} active={activeId === request.id} onOpen={() => onOpen(request)} />)}
    </div>}
    {state && <ContentState state={state} onRetry={override ? () => setOverride(null) : failed ? onRetry : () => setFilter(NO_FILTER)} />}
  </>
}

/* ───────── 요청 휴지통 — 복원하거나 완전 삭제한다 (문서함 휴지통과 같은 동작) ───────── */
const PURGE_DENIED = '권한이 없습니다. 담당 PM 또는 관리자만 완전 삭제할 수 있습니다.'
export type TrashRequest = { id: string; number: string; title: string; channel: string; requester: string; deletedAt: string; locked: boolean }
/** 복원·완전 삭제는 여러 건을 한 번에 처리하고 성공한 id를 돌려준다 */
export type RequestTrashSource = { list: () => Promise<TrashRequest[]>; restore: (ids: string[]) => Promise<string[]>; purge: (ids: string[]) => Promise<string[]> }

export function RequestTrash({ source, canPurge, onBack, onChanged }: {
  source: RequestTrashSource; onBack: () => void; onChanged: () => void
  /** 완전 삭제 권한 (프로젝트 PM·회사 관리자). 없으면 버튼은 보이되 누르면 안내한다 */ canPurge: boolean
}) {
  const [list, setList] = useState<TrashRequest[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState<'' | 'restore' | 'purge'>('')
  const [picked, setPicked] = useState<string[]>([])
  const load = () => {
    setFailed(false)
    source.list().then((rows) => { setList(rows); setPicked((current) => current.filter((id) => rows.some((row) => row.id === id))) })
      .catch(() => { setList(null); setFailed(true) })
  }
  useEffect(load, [source])
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), 4000); return () => window.clearTimeout(timer) }, [notice])
  const rows = list || []
  const selected = rows.filter((row) => picked.includes(row.id))
  const locked = selected.filter((row) => row.locked)
  const all = rows.length > 0 && rows.every((row) => picked.includes(row.id))
  const toggle = (id: string) => setPicked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  const act = async (kind: 'restore' | 'purge') => {
    if (busy || !selected.length) return
    if (kind === 'purge' && !canPurge) { window.alert(PURGE_DENIED); return }
    if (kind === 'purge' && !window.confirm(selected.length > 1 ? `선택한 요청 ${selected.length}건을 완전히 삭제할까요? 되돌릴 수 없어요.` : `${selected[0].number} 요청을 완전히 삭제할까요? 되돌릴 수 없어요.`)) return
    setBusy(kind)
    const ids = selected.map((row) => row.id)
    const done = await (kind === 'restore' ? source.restore(ids) : source.purge(ids)).catch(() => [] as string[])
    const failedCount = ids.length - done.length
    const label = kind === 'restore' ? '복원' : '완전 삭제'
    setNotice([done.length ? (kind === 'restore' ? `요청 ${done.length}건을 요청 목록으로 복원했어요.` : `요청 ${done.length}건을 완전히 삭제했어요.`) : '', failedCount ? `${failedCount}건을 ${label}하지 못했어요.` : ''].filter(Boolean).join(' '))
    setBusy(''); setPicked([]); load(); if (done.length) onChanged()
  }
  const purgeHint = !selected.length ? undefined : locked.length ? `제안·합의에 쓰인 요청은 완전 삭제할 수 없어요: ${locked.map((row) => row.number).join(', ')}` : undefined
  return <>
    <div className="wv-pd-section">
      <button type="button" className="wv-pd-button" onClick={onBack}>요청 목록</button>
      <h2>휴지통</h2>
      <span className="wv-rv-spacer" />
      <button type="button" className="wv-pd-button" disabled={!selected.length || !!busy} onClick={() => void act('restore')}>{busy === 'restore' ? '복원 중…' : `복원${selected.length ? ` (${selected.length})` : ''}`}</button>
      <button type="button" className="wv-pd-button danger" disabled={!selected.length || !!purgeHint || !!busy} title={purgeHint} onClick={() => void act('purge')}>{busy === 'purge' ? '삭제 중…' : `완전 삭제${selected.length ? ` (${selected.length})` : ''}`}</button>
    </div>
    {notice && <p className="wv-toast" role="status">{notice}</p>}
    {purgeHint && <p className="wv-pd-trash-warning" role="alert">{purgeHint}</p>}
    {failed ? <ContentState state={{ kind: 'Error', title: '휴지통을 불러오지 못했습니다', description: '다시 시도' }} onRetry={load} />
      : list === null ? <ContentState state={{ kind: 'Loading', title: '휴지통을 불러오고 있습니다', description: '' }} />
      : !rows.length ? <ContentState state={{ kind: 'Empty', title: '휴지통이 비어 있습니다', description: '' }} />
      : <div className="wv-pd-table" role="table" aria-label="요청 휴지통">
        <div className="wv-pd-tr head" role="row">
          <input type="checkbox" className="wv-pd-check" aria-label="휴지통 요청 모두 선택" checked={all} onChange={() => setPicked(all ? [] : rows.map((row) => row.id))} />
          <span role="columnheader" className="w72">요청 ID</span><span role="columnheader" className="w200">요청 요약</span><span role="columnheader" className="w140">수신 출처</span>
          <span role="columnheader" className="w120 sub">삭제한 날</span><span role="columnheader" className="grow sub">완전 삭제</span>
        </div>
        {rows.map((row) => <div key={row.id} role="row" className="wv-pd-tr" onClick={() => toggle(row.id)}>
          <input type="checkbox" className="wv-pd-check" aria-label={`${row.title} 선택`} checked={picked.includes(row.id)} onClick={(event) => event.stopPropagation()} onChange={() => toggle(row.id)} />
          <span role="cell" className="w72 ink">{row.number || '-'}</span>
          <span role="cell" className="w200 ink">{row.title}</span>
          <span role="cell" className="w140 ink">{!row.channel && !row.requester ? '-' : <>{row.channel}{row.channel && row.requester && ' · '}{row.requester && <Sender value={row.requester} />}</>}</span>
          <span role="cell" className="w120">{row.deletedAt ? row.deletedAt.slice(2, 10).replace(/-/g, '.') : '-'}</span>
          <span role="cell" className="grow"><StatusBadge tone={row.locked ? 'warn' : 'success'}>{row.locked ? '불가 · 제안·합의' : '가능'}</StatusBadge></span>
        </div>)}
      </div>}
  </>
}

/* ───────── 제외된 메일 — 변경요청이 아닌 것으로 분류된 수집 메일 (#85). 변경요청으로 확정하면 요청 목록으로 돌아간다 ───────── */
export type DismissedRequest = { id: string; number: string; title: string; channel: string; requester: string; receivedAt: string | null; reason: string | null }
/** 확정은 여러 건을 한 번에 처리하고 성공한 id를 돌려준다 */
export type RequestDismissedSource = { list: () => Promise<DismissedRequest[]>; accept: (ids: string[]) => Promise<string[]> }

export function RequestDismissed({ source, onBack, onChanged }: { source: RequestDismissedSource; onBack: () => void; onChanged: () => void }) {
  const [list, setList] = useState<DismissedRequest[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const load = () => {
    setFailed(false)
    source.list().then((rows) => { setList(rows); setPicked((current) => current.filter((id) => rows.some((row) => row.id === id))) })
      .catch(() => { setList(null); setFailed(true) })
  }
  useEffect(load, [source])
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), 4000); return () => window.clearTimeout(timer) }, [notice])
  const rows = list || []
  const selected = rows.filter((row) => picked.includes(row.id))
  const all = rows.length > 0 && rows.every((row) => picked.includes(row.id))
  const toggle = (id: string) => setPicked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  const accept = async () => {
    if (busy || !selected.length) return
    setBusy(true)
    const ids = selected.map((row) => row.id)
    const done = await source.accept(ids).catch(() => [] as string[])
    const failedCount = ids.length - done.length
    setNotice([done.length ? `요청 ${done.length}건을 변경요청으로 확정했어요.` : '', failedCount ? `${failedCount}건을 확정하지 못했어요.` : ''].filter(Boolean).join(' '))
    setBusy(false); setPicked([]); load(); if (done.length) onChanged()
  }
  return <>
    <div className="wv-pd-section">
      <button type="button" className="wv-pd-button" onClick={onBack}>요청 목록</button>
      <h2>제외된 메일</h2>
      <span className="wv-rv-spacer" />
      <button type="button" className="wv-pd-button primary" disabled={!selected.length || busy} onClick={() => void accept()}>{busy ? '확정 중…' : `변경요청으로 확정${selected.length ? ` (${selected.length})` : ''}`}</button>
    </div>
    {notice && <p className="wv-toast" role="status">{notice}</p>}
    {failed ? <ContentState state={{ kind: 'Error', title: '제외된 메일을 불러오지 못했습니다', description: '다시 시도' }} onRetry={load} />
      : list === null ? <ContentState state={{ kind: 'Loading', title: '제외된 메일을 불러오고 있습니다', description: '' }} />
      : !rows.length ? <ContentState state={{ kind: 'Empty', title: '제외된 메일이 없습니다', description: '' }} />
      : <div className="wv-pd-table" role="table" aria-label="제외된 메일">
        <div className="wv-pd-tr head" role="row">
          <input type="checkbox" className="wv-pd-check" aria-label="제외된 메일 모두 선택" checked={all} onChange={() => setPicked(all ? [] : rows.map((row) => row.id))} />
          <span role="columnheader" className="w72">요청 ID</span><span role="columnheader" className="w200">요청 요약</span><span role="columnheader" className="w140">수신 출처</span>
          <span role="columnheader" className="w120 sub">수신일</span><span role="columnheader" className="grow sub">제외 사유</span>
        </div>
        {rows.map((row) => <div key={row.id} role="row" className="wv-pd-tr" onClick={() => toggle(row.id)}>
          <input type="checkbox" className="wv-pd-check" aria-label={`${row.title} 선택`} checked={picked.includes(row.id)} onClick={(event) => event.stopPropagation()} onChange={() => toggle(row.id)} />
          <span role="cell" className="w72 ink">{row.number || '-'}</span>
          <span role="cell" className="w200 ink">{row.title}</span>
          <span role="cell" className="w140 ink">{!row.channel && !row.requester ? '-' : <>{row.channel}{row.channel && row.requester && ' · '}{row.requester && <Sender value={row.requester} />}</>}</span>
          <span role="cell" className="w120">{row.receivedAt ? row.receivedAt.slice(2, 10).replace(/-/g, '.') : '-'}</span>
          <span role="cell" className="grow">{row.reason || '-'}</span>
        </div>)}
      </div>}
  </>
}

/** 오른쪽에서 열리는 요청 검토 패널(488px). Esc로 닫는다. 판단·질문 초안·이력은 AI 작업 화면에서 다룬다 */
export function RequestDrawer({ request, client, onClose, onAnalyze, onAssistant, onDismiss, onAccept }: {
  request: ChangeRequest; client: string; onClose: () => void; onAnalyze: () => void; onAssistant: () => void
  /** 수집 메일 분류 확인 (실제 연동, 자동 수집 요청일 때만). 확정은 검토 필요일 때만 보인다 */ onDismiss?: () => Promise<void>; onAccept?: () => Promise<void>
}) {
  const [intakeBusy, setIntakeBusy] = useState(false)
  const intakeAction = (action?: () => Promise<void>) => () => {
    if (!action || intakeBusy) return
    setIntakeBusy(true); void action().finally(() => setIntakeBusy(false))
  }
  const showIntake = !!onDismiss && !!request.intakeClassified && !request.runStatus
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  const sourceOf = (owner: string) => request.demo ? request.demo.drawer.source : request.sources?.length ? [request.channel, owner].filter((value) => value && value !== '미지정').join(' / ') : '수집 채널 미확인'
  const source = sourceOf(senderName(request.owner))
  const sourceTip = sourceOf(request.owner) !== source ? sourceOf(request.owner) : undefined
  const impact = request.demo ? request.demo.drawer.impact : request.analysis === 'COMPLETED' ? '공수·일정은 적용 범위 확인 후 산정' : '분석 후 표시됩니다.'
  const judgments = itemLabels(request.itemRows)
  return <aside className="wv-pd-drawer" role="dialog" aria-label={`${request.title} 검토`}>
    <div className="wv-pd-drawer-head">
      <div>
        <p>{[request.number, client].filter(Boolean).join(' · ')}</p>
        <h2>{request.title}</h2>
      </div>
      <button type="button" className="wv-pd-button" onClick={onClose}>닫기</button>
    </div>
    {(request.intakeClassified || request.intakeMaskingStatus) && <div className="wv-pd-row gap8">
      <MailMaskingBadge status={request.intakeMaskingStatus} reason={request.intakeReason} />
    </div>}
    {showIntake && <div className="wv-pd-row gap8">
      {request.intakeReview && <StatusBadge tone="warn">검토 필요</StatusBadge>}
      <button type="button" className="wv-pd-button danger" disabled={intakeBusy} onClick={intakeAction(onDismiss)}>제외</button>
      {request.intakeReview && onAccept && <button type="button" className="wv-pd-button primary" disabled={intakeBusy} onClick={intakeAction(onAccept)}>변경요청으로 확정</button>}
    </div>}
    <div className="wv-pd-row gap8">
      <button type="button" className="wv-pd-button" onClick={onAnalyze}>AI 상세 검토</button>
    </div>
    <small className="wv-pd-drawer-source"><Tip tip={sourceTip}>{source}</Tip></small>
    <div className="wv-pd-evidence">
      {request.originalText ? <p className="wv-pd-original">{request.originalText}</p>
        : request.items.length ? <ul>{request.items.map((item) => <li key={item.title}><button type="button" onClick={onAssistant}>{item.title}</button><span>{item.scope} · {item.status}</span></li>)}</ul>
          : <p>원문이 없습니다.</p>}
    </div>
    <strong className="wv-pd-drawer-label">예상 영향</strong>
    <p>{impact}</p>
    <div className="wv-pd-row gap8">
      <button type="button" className="wv-pd-button" onClick={onAnalyze}>판단 및 전략 검토</button>
      <button type="button" className="wv-pd-button" onClick={onAnalyze}>확인 질문 초안 작성</button>
    </div>
    {judgments.length > 0 && <dl className="wv-pd-drawer-judgments" aria-label="항목별 담당자 판단">
      {judgments.map((row) => <div key={row.label}><dt>{row.label} · {row.content}</dt><dd>{row.judgment}</dd></div>)}
    </dl>}
    <button type="button" className="wv-pd-button" onClick={onAnalyze}>요청 판단 이력 보기</button>
  </aside>
}
