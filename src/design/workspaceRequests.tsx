/* Figma "요청 / 통합 수신함" — 사이드바 "변경 요청": 참여 중인 프로젝트의 요청을 한 곳에서 본다.
 * 아래 "요청 등록 전 수집 메시지"는 백엔드가 아직 없어(후속 과제) 데모 화면에서만 예시로 보여 준다 */
import { useEffect, useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { ChangeRequest, Project } from './core'
import { AppGnb, AppSidebar, ProjectLnb, type SidebarTarget } from './projectShell'
import { InboxCard, StatusBadge } from './projectRequests'
import { statusLabel, toRequest } from './projects'
import { listWorkspaceRequests } from '../api/changeRequests'
import { ApiError } from '../api/client'

type Row = { request: ChangeRequest; projectId: string }
const STATUSES = ['', 'RECEIVED', 'IN_REVIEW', 'NEGOTIATING', 'APPROVED', 'CLOSED', 'CANCELLED']

export function WorkspaceRequests({ projects, live, workspace, onNavigate, onHome, onOpen }: {
  projects: Project[]; live: boolean; workspace: string
  onNavigate: (target: SidebarTarget) => void; onHome: () => void; onOpen: (projectId: string, requestId: string) => void
}) {
  const [status, setStatus] = useState('')
  const [scope, setScope] = useState<string[]>([])
  const [keyword, setKeyword] = useState('')
  const [query, setQuery] = useState('')
  const [newest, setNewest] = useState(true)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState('')
  const [checked, setChecked] = useState<string[]>([])
  const [message, setMessage] = useState(false)

  // 검색어는 입력이 멈춘 뒤 서버에 보낸다
  useEffect(() => { const timer = window.setTimeout(() => setQuery(keyword), 300); return () => window.clearTimeout(timer) }, [keyword])
  useEffect(() => {
    if (!live) return
    const controller = new AbortController()
    setError('')
    listWorkspaceRequests({ projectIds: scope, keyword: query, progressStatus: status || undefined, sort: newest ? 'NEWEST' : 'OLDEST' }, controller.signal)
      .then((items) => setRows(items.map((item) => ({ request: toRequest(item.request), projectId: item.request.projectId }))))
      .catch((reason) => { if (!controller.signal.aborted) { setRows([]); setError(reason instanceof ApiError ? reason.message : '요청을 불러오지 못했어요.') } })
    return () => controller.abort()
  }, [live, scope, query, status, newest])

  // 데모(로그인 전 화면 목록): 프로젝트에 딸린 예시 요청을 화면에서 거른다
  const demo = useMemo<Row[]>(() => {
    const word = query.trim().toLowerCase()
    const list = projects.filter((project) => !scope.length || scope.includes(project.id))
      .flatMap((project) => project.requests.map((request) => ({ request, projectId: project.id })))
      .filter(({ request }) => (!status || (request.status || 'RECEIVED') === status) && (!word || [request.title, request.number, request.owner].some((value) => value?.toLowerCase().includes(word))))
    return newest ? list : [...list].reverse()
  }, [projects, scope, query, status, newest])
  const shown = live ? rows || [] : demo
  const loading = live && !rows
  const toggleScope = (id: string) => setScope((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  const toggleCheck = (id: string) => setChecked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])

  return <div className="wv-pd">
    <AppSidebar favorite={projects[0]?.name || ''} active="변경 요청" onNavigate={onNavigate} />
    <main className="wv-pd-main">
      <AppGnb onBack={onHome} />
      <ProjectLnb plain path={[workspace || '워크스페이스', '변경 요청']} />
      <header className="wv-ws-head">
        <h1>변경 요청</h1>
        <p>접근 권한이 있는 프로젝트의 정식 변경 요청을 모아 봅니다. 프로젝트 안의 수신함에는 해당 프로젝트 요청만 표시됩니다.</p>
      </header>
      <section className="wv-pd-content">
        <div className="wv-pd-section"><h2>요청</h2></div>
        <div className="wv-ws-toolbar">
          <label className={`wv-ws-chip${status ? '' : ' on'}`}>
            <select aria-label="진행 상태" value={status} onChange={(event) => setStatus(event.target.value)}>
              {STATUSES.map((code) => <option key={code} value={code}>상태: {code ? statusLabel(code) : '전체'}</option>)}
            </select>
          </label>
          {projects.map((project) => <button type="button" key={project.id} className={`wv-ws-chip${scope.includes(project.id) ? ' on' : ''}`} aria-pressed={scope.includes(project.id)}
            onClick={() => toggleScope(project.id)}>{[project.client, project.name].filter(Boolean).join(' · ')}</button>)}
          <span className="wv-rv-spacer" />
          <label className="wv-ws-search"><Search size={14} strokeWidth={1.5} aria-hidden="true" />
            <input type="search" placeholder="제목·요청 번호·요청자 검색" value={keyword} onChange={(event) => setKeyword(event.target.value)} /></label>
          <button type="button" className="wv-pd-button" onClick={() => setNewest((value) => !value)}>{newest ? '최신순' : '오래된순'}</button>
        </div>
        {error && <p className="wv-pd-state" role="alert">{error}</p>}
        {!shown.length ? !error && <p className="wv-pd-state">{loading ? '불러오는 중…' : query || status || scope.length ? '조건에 맞는 요청이 없습니다.' : '수신된 요청이 없습니다.'}</p>
          : <div className="wv-pd-cards">{shown.map(({ request, projectId }) => <InboxCard key={`${projectId}:${request.id}`} request={request} active={false}
            checked={checked.includes(`${projectId}:${request.id}`)} onCheck={() => toggleCheck(`${projectId}:${request.id}`)} onOpen={() => onOpen(projectId, request.id)} />)}</div>}

        {!live && <CollectedMessages onOpen={() => setMessage(true)} />}
      </section>
    </main>
    {message && <MessageDrawer onClose={() => setMessage(false)} />}
  </div>
}

/* ───────── 요청 등록 전 수집 메시지 (UI만, 데모 데이터) ───────── */
const sample = {
  channel: 'Slack #cs-접수', author: '내부 김민준', at: '11.24 11:02', kind: '내부 메모 · 고객 원문 아님',
  text: '[전화 메모] 달빛 담당자 통화 · SMS 발송 시점을 다시 확인해 달라고 함',
  candidates: [
    { name: 'P-03 · 달빛구독 프로젝트', reason: '본문에 “달빛”·“SMS 발송” 포함 · 최근 요청 CR-042와 주제 유사' },
    { name: 'P-01 · 모노마켓 커머스 플랫폼 구축', reason: '같은 작성자가 최근 메모를 남긴 프로젝트' },
  ],
}

function CollectedMessages({ onOpen }: { onOpen: () => void }) {
  return <section className="wv-ws-messages" aria-label="요청 등록 전 수집 메시지">
    <div className="wv-pd-row gap8"><h2>요청 등록 전 수집 메시지</h2><StatusBadge tone="warn">재검토 필요</StatusBadge></div>
    <p className="wv-rv-sub">외부 채널에서 수집했지만 아직 정식 변경 요청이 아닌 메시지입니다. 프로젝트를 지정해도 요청으로 자동 등록되지 않으며, 등록 방식은 정책 확정 후 연결합니다.</p>
    <article className="wv-ws-message">
      <div>
        <small>{[sample.channel, sample.author, sample.at].join(' · ')}</small>
        <p>{sample.text}</p>
        <span className="wv-pd-row gap4"><StatusBadge tone="warn">재검토 필요</StatusBadge><StatusBadge tone="neutral">요청 전</StatusBadge><StatusBadge tone="neutral">프로젝트 미지정</StatusBadge></span>
      </div>
      <button type="button" className="wv-pd-button" onClick={onOpen}>원문 보기</button>
      <button type="button" className="wv-pd-button" disabled>프로젝트 지정</button>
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
      <span className="wv-pd-row gap4"><StatusBadge tone="warn">재검토 필요</StatusBadge><StatusBadge tone="neutral">프로젝트 미지정</StatusBadge></span>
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
