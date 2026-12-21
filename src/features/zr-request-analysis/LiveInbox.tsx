/* 요청 분석 수신함 (실서비스). 고른 프로젝트의 변경 요청 목록, '전체 프로젝트'면 워크스페이스 변경 요청 목록(기존 목록 API)을 보여 준다.
 * 상태는 목록 응답의 실행 상태·담당자 미판단 수·진행 상태로만 정하고, 응답이 없는 값은 지어내지 않는다 */
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDownUp, ChevronDown, ChevronLeft, Search, Star } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import { listChangeRequests, listWorkspaceRequests, type ChangeRequestListItem } from '../requests/api/changeRequests'
import { isOpenRequest, statusLabel } from '../requests/statusLabel'
import { favoritesFirst, isFavorite, toggleFavorite, useFavoriteOverrides } from '../requests/requestFavorites'
import { AiActivityContext } from '../ai-workspace/aiActivity'
import { channelKorean } from '../ai-workspace/ai-task/workspaceItem'
import gmail from '../../demo/ut56/requests/icons/gmail.svg'
import slack from '../../demo/ut56/requests/icons/slack.svg'
import fileText from '../../demo/ut56/requests/icons/file-text.svg'
import mail from '../../demo/ut56/requests/icons/mail.svg'
import { getLiveUi, patchLiveUi, useLiveUi, type LiveInboxTab } from './liveUi'
import { needsMe, STAGE_LABEL, STAGE_TONE, type StageKind, type StageMark } from './requestStage'

export type InboxStatus = 'analyzing' | 'needs-me' | 'waiting' | 'done' | 'other'
const TABS: [LiveInboxTab, string][] = [['all', '전체'], ['needs-me', '내 확인 필요'], ['waiting', '응답 대기']]

/** 목록 응답만으로 고른 단계. 요청 상세와 같은 이름(requestStage)을 쓴다.
 *  실행 중 → 분석 중, 끝난 요청 → 처리 완료, 실행 실패 → 분석 실패, 질문 대기 → 답변 필요, 담당자 미판단·불명확 → 담당자 판단 필요,
 *  최종 검토 대기 → 최종 검토 필요, AI 보류 → 담당자 확인 필요, 고객 협의 → 고객 협의, 그 밖은 서버 진행 상태 그대로.
 *  목록의 미판단 수는 일정·문의처럼 범위 판단 대상이 아닌 항목까지 세므로 수는 보이지 않고 이름만 쓴다 */
export const inboxStage = (r: ChangeRequestListItem): StageKind => {
  const run = (r.analysisRunStatus || '').toUpperCase()
  if (run === 'QUEUED' || run === 'RUNNING') return 'analyzing'
  if (!isOpenRequest(r.progressStatus)) return 'closed'
  if (run === 'FAILED') return 'failed'
  if (run === 'WAITING_INPUT') return 'answer'
  if ((r.scopeSummary?.pm?.unjudged ?? 0) + (r.scopeSummary?.pm?.unclear ?? 0) > 0) return 'judge'
  if (run === 'WAITING_PM_REVIEW') return 'final'
  if (run === 'HELD') return 'held'
  if (r.progressStatus === 'NEGOTIATING') return 'negotiating'
  return 'other'
}
const group = (kind: StageKind): InboxStatus => kind === 'analyzing' ? 'analyzing' : needsMe(kind) ? 'needs-me' : kind === 'negotiating' ? 'waiting' : kind === 'closed' ? 'done' : 'other'
/** 수신함 보기 묶음: 분석 중 / 내 확인 필요 / 응답 대기(고객 협의) / 처리 완료 / 그 밖 */
export const inboxStatus = (r: ChangeRequestListItem, mark?: StageMark | null): InboxStatus => group(mark?.kind ?? inboxStage(r))
/** 지금 연 요청은 상세가 고른 단계(mark)를 그대로 써서 카드와 상세가 다르게 보이지 않게 한다 */
export const inboxStatusLabel = (r: ChangeRequestListItem, mark?: StageMark | null) => {
  if (mark) return mark.label
  const kind = inboxStage(r)
  return STAGE_LABEL[kind] || statusLabel(r.progressStatus)
}
const inboxTone = (r: ChangeRequestListItem, mark?: StageMark | null) => STAGE_TONE[mark?.kind ?? inboxStage(r)]
export const itemCountLabel = (r: ChangeRequestListItem) => {
  const total = r.scopeSummary?.totalItems ?? r.items?.length ?? 0
  return total ? `항목 ${total}개` : inboxStage(r) === 'analyzing' ? '항목 집계 중' : '항목 미집계'
}
export const filterLiveInbox = (rows: ChangeRequestListItem[], tab: LiveInboxTab, query: string, marks: Record<string, StageMark> = {}) => {
  const q = query.trim().toLowerCase()
  return rows.filter((r) => (tab === 'all' || inboxStatus(r, marks[r.changeRequestId]) === tab)
    && (!q || (r.aiTitle || r.title).toLowerCase().includes(q) || r.title.toLowerCase().includes(q) || r.crNumber.toLowerCase().includes(q)))
}

/** 받은 시각(없으면 등록 시각) 기준 정렬. 기존 통합 수신함의 최근·오래된 수신순과 같다 */
export const sortLiveInbox = (rows: ChangeRequestListItem[], sort: 'NEWEST' | 'OLDEST') => {
  const at = (r: ChangeRequestListItem) => Date.parse(r.receivedAt || r.createdAt) || 0
  return [...rows].sort((a, b) => sort === 'OLDEST' ? at(a) - at(b) : at(b) - at(a))
}

const pad = (n: number) => String(n).padStart(2, '0')
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
export const receivedLabel = (iso: string | null | undefined, now = new Date()) => {
  if (!iso) return ''
  const at = new Date(iso)
  const diff = Math.round((dayStart(now) - dayStart(at)) / 86_400_000)
  return diff === 0 ? `${pad(at.getHours())}:${pad(at.getMinutes())}` : diff === 1 ? '어제' : `${at.getMonth() + 1}. ${at.getDate()}.`
}
const channelIcon = (channel: string | null | undefined) => {
  const code = (channel || '').toUpperCase()
  return code === 'GMAIL_AUTO' ? gmail : code === 'EMAIL' ? mail : code === 'SLACK' || code === 'MESSENGER' ? slack : fileText
}

const ALL = 'all'
type Load = { status: 'loading' } | { status: 'ready'; rows: ChangeRequestListItem[]; names: Record<string, string> } | { status: 'error'; message: string }

export function LiveInbox({ projectId, projectName, activeId, onOpen }: { projectId: string; projectName: string; activeId: string; onOpen: (projectId: string, requestId: string) => void }) {
  const ui = useLiveUi()
  const { projects } = useContext(AiActivityContext)
  const shownProject = ui.projectId === ALL || (ui.projectId && projects.some((p) => p.id === ui.projectId)) ? ui.projectId : projectId
  const shownName = shownProject === ALL ? '전체 프로젝트' : projects.find((p) => p.id === shownProject)?.name || (shownProject === projectId ? projectName : '프로젝트')
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const scroll = useRef(ui.inboxScroll)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ status: 'loading' })
    const request = shownProject === ALL
      ? listWorkspaceRequests({}, controller.signal).then((items) => ({ rows: items.map((i) => i.request), names: Object.fromEntries(items.map((i) => [i.request.projectId, i.projectName || ''])) }))
      : listChangeRequests(shownProject, controller.signal).then((rows) => ({ rows, names: {} }))
    request
      .then((value) => {
        if (controller.signal.aborted) return
        setLoad({ status: 'ready', ...value })
        // 요청 종류(변경·문의)는 목록 응답에만 있다. 상세 화면의 메일 버튼 이름에 쓴다
        const kinds = Object.fromEntries(value.rows.flatMap((r) => r.requestKind ? [[r.changeRequestId, r.requestKind]] : []))
        if (Object.keys(kinds).length) patchLiveUi((u) => ({ kinds: { ...u.kinds, ...kinds } }))
      })
      .catch((reason) => { if (!controller.signal.aborted) setLoad({ status: 'error', message: errorMessage(reason) }) })
    return () => controller.abort()
  }, [shownProject, attempt])
  useEffect(() => {
    if (!menu) return
    const close = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenu(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', onKey) }
  }, [menu])
  // 다른 요청을 열어도 목록 위치를 지킨다
  useLayoutEffect(() => {
    if (load.status === 'ready' && listRef.current) listRef.current.scrollTop = scroll.current
  }, [load.status])
  useLayoutEffect(() => () => { const top = scroll.current; patchLiveUi(() => ({ inboxScroll: top })) }, [])

  const all = load.status === 'ready' ? load.rows : []
  const rowProject = (r: ChangeRequestListItem) => (load.status === 'ready' && load.names[r.projectId]) || projects.find((p) => p.id === r.projectId)?.name || shownName
  const favorites = useFavoriteOverrides()
  const starred = (r: ChangeRequestListItem) => isFavorite(favorites, r.projectId, { id: r.changeRequestId, favorite: r.favorite })
  const marks: Record<string, StageMark> = ui.stage && ui.stage.id === activeId ? { [activeId]: ui.stage.mark } : {}
  const rows = favoritesFirst(sortLiveInbox(filterLiveInbox(all, ui.tab, ui.query, marks), ui.sort), starred)
  const counts: Record<LiveInboxTab, number> = { all: all.length, 'needs-me': all.filter((r) => inboxStatus(r, marks[r.changeRequestId]) === 'needs-me').length, waiting: all.filter((r) => inboxStatus(r, marks[r.changeRequestId]) === 'waiting').length }
  const filtered = ui.query.trim() !== '' || ui.tab !== 'all'
  const needsMe = load.status === 'ready' ? counts['needs-me'] : null
  useEffect(() => { if (needsMe !== null) patchLiveUi(() => ({ needsMe })) }, [needsMe])
  // 상세 응답에는 AI 제목이 없어 수신함 카드와 상세 제목이 달라 보이지 않게 목록의 AI 제목을 넘긴다
  useEffect(() => {
    if (load.status !== 'ready') return
    const titles = Object.fromEntries(load.rows.flatMap((r) => r.aiTitle ? [[r.changeRequestId, r.aiTitle]] : []))
    const current = getLiveUi().aiTitles || {}
    if (Object.entries(titles).some(([id, t]) => current[id] !== t)) patchLiveUi((u) => ({ aiTitles: Object.fromEntries(Object.entries({ ...u.aiTitles, ...titles }).slice(-300)) }))
  }, [load])

  return <aside className="utr-inbox" aria-label="수신함">
    <div className="utr-inbox-head">
      <h2>수신함</h2>
      <div className="utr-menu-anchor" ref={menuRef}>
        <button type="button" className="utr-chip" aria-haspopup="menu" aria-expanded={menu} title={shownName} disabled={!projects.length} onClick={() => setMenu((v) => !v)}>
          <span>{shownName}</span><ChevronDown size={16} strokeWidth={1.5} aria-hidden />
        </button>
        {menu && <div className="utr-popover" role="menu" aria-label="프로젝트 고르기">
          {[{ id: ALL, name: '전체 프로젝트' }, ...projects].map((p) => <button type="button" role="menuitemradio" aria-checked={shownProject === p.id} key={p.id}
            onClick={() => { scroll.current = 0; patchLiveUi(() => ({ projectId: p.id, inboxScroll: 0 })); setMenu(false) }}>{p.name}</button>)}
        </div>}
      </div>
      <button type="button" className="ut-icon-button" aria-label={`정렬 · ${ui.sort === 'OLDEST' ? '오래된 수신순' : '최근 수신순'}`} title={ui.sort === 'OLDEST' ? '오래된 수신순' : '최근 수신순'}
        onClick={() => patchLiveUi((u) => ({ sort: u.sort === 'OLDEST' ? 'NEWEST' : 'OLDEST' }))}><ArrowDownUp size={20} strokeWidth={1.5} /></button>
      <button type="button" className="ut-icon-button" aria-label="수신함 접기" onClick={() => patchLiveUi(() => ({ inboxOpen: false }))}><ChevronLeft size={20} strokeWidth={1.5} /></button>
    </div>
    <div className="utr-inbox-top">
      <label className="utr-search">
        <Search size={16} strokeWidth={1.5} aria-hidden />
        <input value={ui.query} placeholder="제목이나 번호로 찾기" aria-label="제목이나 번호로 찾기" onChange={(e) => patchLiveUi(() => ({ query: e.target.value }))} />
      </label>
      <div className="utr-tabs" role="tablist" aria-label="수신함 보기">
        {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={ui.tab === id} onClick={() => patchLiveUi(() => ({ tab: id }))}>{label}{load.status === 'ready' ? ` ${counts[id]}` : ''}</button>)}
      </div>
    </div>
    {load.status === 'loading' ? <div className="utr-inbox-empty" role="status"><p>요청을 불러오는 중이에요.</p></div>
      : load.status === 'error' ? <div className="utr-inbox-empty" role="alert">
        <p>요청 목록을 불러오지 못했어요. {load.message}</p>
        <button type="button" className="ut-button secondary sm" onClick={() => setAttempt((n) => n + 1)}>다시 불러오기</button>
      </div>
      : rows.length ? <ul className="utr-inbox-list" ref={listRef} aria-label="요청 목록" onScroll={(e) => { scroll.current = e.currentTarget.scrollTop }}>
        {rows.map((r) => {
          const mark = marks[r.changeRequestId]
          const active = r.changeRequestId === activeId
          const unread = r.isNew && !active
          const title = r.aiTitle || r.title
          const star = starred(r)
          return <li key={r.changeRequestId} className="lra-inbox-item">
            <button type="button" className={`utr-inbox-row${active ? ' selected' : ''}${unread ? ' unread' : ''}`} aria-current={active ? 'true' : undefined}
              title={`${title} · ${rowProject(r)}`} onClick={() => { patchLiveUi(() => ({ inboxScroll: scroll.current })); if (!active) onOpen(r.projectId || (shownProject === ALL ? projectId : shownProject), r.changeRequestId) }}>
              <span className="utr-src"><img src={channelIcon(r.channel)} alt={channelKorean(r.channel)} width={16} height={16} /></span>
              <span className="utr-inbox-body">
                <span className="utr-line"><span className="utr-inbox-title">{title}</span>{unread && <span className="utr-dot" role="img" aria-label="읽지 않음" />}</span>
                <span className="utr-line sub"><span className="utr-ellipsis">{rowProject(r)}</span><span className="utr-no">{r.crNumber}</span></span>
                <span className="utr-line meta">
                  <span className={`ut-badge ${inboxTone(r, mark)}`}>{inboxStatusLabel(r, mark)}</span>
                  <span className="utr-ellipsis">{itemCountLabel(r)}</span>
                  <span className="utr-time">{receivedLabel(r.receivedAt || r.createdAt)}</span>
                </span>
              </span>
            </button>
            <button type="button" className={`lra-fav${star ? ' on' : ''}`} aria-pressed={star} aria-label={`${r.crNumber} 즐겨찾기`}
              onClick={() => toggleFavorite(r.projectId, { id: r.changeRequestId, favorite: r.favorite }, star, true)}><Star size={16} strokeWidth={1.5} /></button>
          </li>
        })}
      </ul> : <div className="utr-inbox-empty" role="status">
        <p>{filtered ? '조건에 맞는 요청이 없어요.' : '받은 요청이 없어요.'}</p>
        {filtered && <button type="button" className="ut-button secondary sm" onClick={() => patchLiveUi(() => ({ query: '', tab: 'all' }))}>조건 초기화</button>}
      </div>}
  </aside>
}
