/* Figma "요청 / 통합 수신함" — 사이드바 "변경 요청": 참여 중인 프로젝트의 요청을 한 곳에서 본다.
 * "요청 등록 전 수집 메시지"는 백엔드가 아직 없어(후속 과제) 데모 화면에서만 예시로 보여 준다 */
import { useEffect, useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { ChangeRequest, Project } from '../../shared/types/domain'
import { AppFrame } from '../../layouts/AppLayout'
import { AppGnb, ProjectLnb } from '../../layouts/ProjectLayout'
import { ContentState, InboxCard, confirmDelete, STATE_TEXT, SyncStoppedBanner, useDemoKeys, type ViewState } from './projectRequests'
import { StatusBadge } from '../../components/Badge'
import { toRequest } from './toRequest'
import { isOpenRequest } from './statusLabel'
import { demoCollectedMessage as sample } from '../../demo/requestDemoData'
import { deleteChangeRequest, listWorkspaceRequests } from './api/changeRequests'
import { favoritesFirst, isFavorite, toggleFavorite, useFavoriteOverrides } from './requestFavorites'
import { REQUEST_KIND_LABELS, countKinds, matchesKind, splitNewCount, type RequestKindFilter } from './requestKind'

type Row = { request: ChangeRequest; projectId: string }
const SCOPE = '전체 담당 프로젝트'

export function WorkspaceRequests({ projects, live, onHome, onOpen, onProject, newRequestCounts = {}, newInquiryCounts = {} }: {
  projects: Project[]; live: boolean
  /** 프로젝트 ID별 신규 변경 요청 수 (머리말 안내 문장) */
  newRequestCounts?: Record<string, number>
  /** 프로젝트 ID별 신규 중 문의·일정 수 (#147) */
  newInquiryCounts?: Record<string, number>
  onHome: () => void; onOpen: (projectId: string, requestId: string) => void
  /** 프로젝트 범위 칩: 그 프로젝트의 수신함으로 */ onProject: (projectId: string) => void
}) {
  const [keyword, setKeyword] = useState('')
  const [query, setQuery] = useState('')
  const [newest, setNewest] = useState(true)
  const [kind, setKind] = useState<RequestKindFilter>('ALL')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  /** 프로젝트별 요청 수: 검색어 없이 불러온 결과로 센다 */
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [checked, setChecked] = useState<string[]>([])
  const [message, setMessage] = useState(false)
  const [override, setOverride] = useState<{ state: ViewState | null; banner: boolean }>({ state: null, banner: false })
  const [notice, setNotice] = useState('')
  /** 데모에서 지운 요청 (화면에서만 뺀다) */
  const [removed, setRemoved] = useState<string[]>([])

  // 검색어는 입력이 멈춘 뒤 서버에 보낸다
  useEffect(() => { const timer = window.setTimeout(() => setQuery(keyword), 300); return () => window.clearTimeout(timer) }, [keyword])
  useEffect(() => {
    if (!live) return
    const controller = new AbortController()
    setFailed(false); setRows(null)
    listWorkspaceRequests({ keyword: query, sort: newest ? 'NEWEST' : 'OLDEST' }, controller.signal)
      .then((items) => {
        // 통합 수신함도 끝나지 않은 요청만 (완료·취소 제외)
        const next = items.filter((item) => isOpenRequest(item.request.progressStatus))
          .map((item) => ({ request: toRequest(item.request), projectId: item.request.projectId }))
        setRows(next)
        if (!query.trim()) setCounts(next.reduce<Record<string, number>>((sum, row) => ({ ...sum, [row.projectId]: (sum[row.projectId] || 0) + 1 }), {}))
      })
      .catch(() => { if (!controller.signal.aborted) { setRows([]); setFailed(true) } })
    return () => controller.abort()
  }, [live, query, newest, reload])

  // 데모(로그인 전 화면 목록): 프로젝트에 딸린 예시 요청을 화면에서 거른다
  const demo = useMemo<Row[]>(() => {
    const word = query.trim().toLowerCase()
    const list = projects.flatMap((project) => project.requests.map((request) => ({ request, projectId: project.id })))
      .filter(({ request, projectId }) => !removed.includes(`${projectId}:${request.id}`))
      .filter(({ request }) => !word || [request.title, request.number, request.owner, request.originalText].some((value) => value?.toLowerCase().includes(word)))
    return newest ? list : [...list].reverse()
  }, [projects, query, newest, removed])
  const demoCounts = useMemo(() => Object.fromEntries(projects.map((project) => [project.id,
    project.requests.filter((request) => !removed.includes(`${project.id}:${request.id}`)).length])), [projects, removed])
  const overrides = useFavoriteOverrides()
  /** 즐겨찾기를 앞으로, 각 그룹 안은 수신순 정렬을 따른다 */
  const loaded = live ? rows || [] : demo
  const kindCounts = useMemo(() => countKinds(loaded.map((row) => row.request.requestKind)), [loaded])
  const shown = useMemo(() => favoritesFirst(loaded.filter((row) => matchesKind(row.request.requestKind, kind)),
    (row) => isFavorite(overrides, row.projectId, row.request)), [loaded, kind, overrides])
  const scopeCounts = live ? counts : demoCounts
  const chips = projects.filter((project) => scopeCounts[project.id])

  const show = (state: ViewState) => () => setOverride({ state, banner: false })
  useDemoKeys(!live, {
    W: show(STATE_TEXT.waiting), Z: show(STATE_TEXT.emptyAll), E: show(STATE_TEXT.error), L: show(STATE_TEXT.loading), N: show(STATE_TEXT.noResults),
    D: () => setOverride({ state: null, banner: true }), R: () => setOverride({ state: null, banner: false }),
  })
  const state: ViewState | null = override.state || (live && !rows ? STATE_TEXT.loading : failed ? STATE_TEXT.error
    : !shown.length ? query.trim() ? STATE_TEXT.noResults : STATE_TEXT.emptyAll : null)
  /** 카드 메뉴 삭제 = 휴지통으로 옮기기 (분석 진행 중이면 중단 확인) */
  const remove = async ({ request, projectId }: Row) => {
    if (!confirmDelete([request])) return
    const key = `${projectId}:${request.id}`
    const flash = (text: string) => { setNotice(text); window.setTimeout(() => setNotice(''), 2400) }
    if (live) {
      try { await deleteChangeRequest(projectId, request.id) } catch { flash('휴지통으로 옮기지 못했어요.'); return }
      setRows((current) => current?.filter((row) => !(row.projectId === projectId && row.request.id === request.id)) ?? current)
      setCounts((current) => ({ ...current, [projectId]: Math.max(0, (current[projectId] || 1) - 1) }))
    } else setRemoved((current) => [...current, key])
    setChecked((current) => current.filter((item) => item !== key))
    flash('요청 1건을 휴지통으로 옮겼어요.')
  }
  const toggleCheck = (id: string) => setChecked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])

  return <AppFrame sidebar={{ active: '변경 요청' }}><div className="wv-pd">
    <main className="wv-pd-main">
      <AppGnb onBack={onHome} />
      <ProjectLnb plain path={['변경 요청', SCOPE]} />
      <header className="wv-ws-head">
        <h1>변경 요청</h1>
        {projects.filter((project) => (newRequestCounts[project.id] ?? 0) > 0).map((project) => {
          const { change, inquiry } = splitNewCount(newRequestCounts[project.id], newInquiryCounts[project.id] ?? 0)
          const parts = [change && `${REQUEST_KIND_LABELS.CHANGE} ${change}개`, inquiry && `${REQUEST_KIND_LABELS.INQUIRY} ${inquiry}개`].filter(Boolean)
          return <p key={project.id}>{project.name}에 신규 {parts.join(', ')}가 들어왔어요.</p>
        })}
      </header>
      <section className="wv-pd-content">
        {!live && <CollectedMessages onOpen={() => setMessage(true)} />}

        <div className="wv-pd-section"><h2>요청</h2></div>
        <div className="wv-ws-toolbar">
          <span className="wv-ws-chip on" aria-current="true">{SCOPE}</span>
          {chips.map((project) => <button type="button" key={project.id} className="wv-ws-chip" onClick={() => onProject(project.id)}>{project.name} · {scopeCounts[project.id]}</button>)}
          <span className="wv-rv-spacer" />
          <span className="wv-pd-view" role="group" aria-label="요청 종류">
            {(['ALL', 'CHANGE', 'INQUIRY'] as const).map((value) => <button type="button" key={value} className="wv-pd-button" aria-pressed={kind === value} onClick={() => setKind(value)}>
              {value === 'ALL' ? '전체' : `${REQUEST_KIND_LABELS[value]} ${kindCounts[value]}`}</button>)}
          </span>
          <label className="wv-ws-search"><Search size={14} strokeWidth={1.5} aria-hidden="true" />
            <input type="search" placeholder="요청 ID·제목·원문 검색" value={keyword} onChange={(event) => setKeyword(event.target.value)} /></label>
          <button type="button" className="wv-pd-button" onClick={() => setNewest((value) => !value)}>{newest ? '최근 수신순' : '오래된 수신순'}</button>
        </div>
        {override.banner && <SyncStoppedBanner />}
        {state ? <ContentState state={state} onRetry={override.state ? () => setOverride({ state: null, banner: false }) : () => setReload((value) => value + 1)} />
          : <div className="wv-pd-cards">{shown.map((row) => { const { request, projectId } = row; return <InboxCard key={`${projectId}:${request.id}`} request={request} active={false}
            checked={checked.includes(`${projectId}:${request.id}`)} onCheck={() => toggleCheck(`${projectId}:${request.id}`)} onOpen={() => onOpen(projectId, request.id)}
            favorite={isFavorite(overrides, projectId, request)} onFavorite={() => toggleFavorite(projectId, request, isFavorite(overrides, projectId, request), live)}
            onDelete={() => void remove(row)} /> })}</div>}
        {notice && <p className="wv-toast" role="status">{notice}</p>}
      </section>
    </main>
    {message && <MessageDrawer onClose={() => setMessage(false)} />}
  </div></AppFrame>
}

/* ───────── 요청 등록 전 수집 메시지 (UI만, 데모 데이터) ───────── */
function CollectedMessages({ onOpen }: { onOpen: () => void }) {
  return <section className="wv-ws-messages" aria-label="요청 등록 전 수집 메시지">
    <div className="wv-pd-row gap8"><h2>요청 등록 전 수집 메시지</h2><StatusBadge tone="warn">프로젝트 미지정 3</StatusBadge></div>
    <p className="wv-rv-sub">외부 채널에서 수집했지만 아직 정식 변경 요청이 아닌 메시지입니다.<br />프로젝트를 지정해도 요청으로 자동 등록되지 않으며, 등록 방식은 정책 확정 후 연결합니다.</p>
    <article className="wv-ws-message">
      <div>
        <small>{[sample.channel, sample.author, sample.at].join(' · ')}</small>
        <p>{sample.text}</p>
        <span className="wv-pd-row gap4"><StatusBadge tone="warn">프로젝트 확인 필요</StatusBadge><StatusBadge tone="neutral">후보 {sample.candidates.length}개</StatusBadge><StatusBadge tone="neutral">정식 요청 아님</StatusBadge></span>
      </div>
      <span className="wv-pd-row gap16">
        <button type="button" className="wv-pd-button" onClick={onOpen}>원문 보기</button>
        <button type="button" className="wv-pd-button" disabled>프로젝트 지정</button>
      </span>
    </article>
    <small className="wv-rv-muted">미지정 3건 중 1건을 예시로 표시합니다.</small>
  </section>
}

function MessageDrawer({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return <div className="wv-ws-dim" onClick={onClose}>
    <aside className="wv-ws-drawer" role="dialog" aria-label="수집 메시지" onClick={(event) => event.stopPropagation()}>
      <header><h2>수집 메시지</h2><button type="button" className="wv-pd-icon-button" aria-label="닫기" onClick={onClose}><X size={20} strokeWidth={1.5} /></button></header>
      <span className="wv-pd-row gap4"><StatusBadge tone="warn">프로젝트 확인 필요</StatusBadge><StatusBadge tone="neutral">정식 요청 아님</StatusBadge></span>
      <dl className="wv-ws-source">
        <div><dt>수집 채널</dt><dd>{sample.channel} (내부 채널)</dd></div>
        <div><dt>작성자</dt><dd>{sample.author}</dd></div>
        <div><dt>수집 시각</dt><dd>{sample.at}</dd></div>
        <div><dt>구분</dt><dd>{sample.kind}</dd></div>
      </dl>
      <div className="wv-ws-text"><small>메시지</small><p>{sample.text}</p></div>
      <div className="wv-ws-candidates">
        <h3>프로젝트 후보 {sample.candidates.length}</h3>
        {sample.candidates.map((item) => <div key={item.name}><strong>{item.name}</strong><p>{item.reason}</p></div>)}
        <small className="wv-rv-muted">추천 근거는 참고용입니다. 선택한 프로젝트는 이 메시지에만 적용되며 정식 요청 등록이 아닙니다. 요청 등록 방식은 정책 확정 후 연결합니다.</small>
      </div>
      <footer><button type="button" className="wv-pd-button" onClick={onClose}>닫기</button><button type="button" className="wv-pd-button accent" disabled>프로젝트 지정</button></footer>
    </aside>
  </div>
}
