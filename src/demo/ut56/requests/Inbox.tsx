import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, Search } from 'lucide-react'
import { UT_REQUEST_STATUS_LABEL, utItemCountLabel, utReceivedLabel, utRequestStatus, type UtProject, type UtRequest } from '../contract'
import { patchLocal, useRequestsLocal, type InboxTab } from './local'
import gmail from './icons/gmail.svg'
import slack from './icons/slack.svg'
import fileText from './icons/file-text.svg'
import mail from './icons/mail.svg'

const channelIcon = { mail: gmail, slack, manual: fileText }
const channelName = { mail: '메일', slack: 'Slack', manual: '직접 등록' }
/** Gmail이 아닌 일반 메일로 받은 요청 (Figma 수신함 원본 기준) */
const plainMail = new Set(['CR-038', 'CR-034'])
const tone = { 'needs-me': 'warning', waiting: 'neutral', analyzing: 'brand', done: 'success' } as const
const tabs: [InboxTab, string][] = [['all', '전체'], ['needs-me', '내 확인 필요'], ['waiting', '응답 대기']]

export const filterInbox = (requests: UtRequest[], tab: InboxTab, query: string, project: string) => {
  const q = query.trim().toLowerCase()
  return requests.filter((r) => (tab === 'all' || utRequestStatus(r) === tab)
    && (project === 'all' || r.projectId === project)
    && (!q || r.title.toLowerCase().includes(q) || r.id.toLowerCase().includes(q)))
}

export function Inbox({ requests, projects, activeId, onOpen }: { requests: UtRequest[]; projects: UtProject[]; activeId?: string; onOpen: (requestId: string) => void }) {
  const local = useRequestsLocal()
  const rows = filterInbox(requests, local.tab, local.query, local.project)
  const counts = { all: requests.length, 'needs-me': requests.filter((r) => utRequestStatus(r) === 'needs-me').length, waiting: requests.filter((r) => utRequestStatus(r) === 'waiting').length }
  const owners = projects.filter((p) => requests.some((r) => r.projectId === p.id))
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (!menu) return
    const close = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenu(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', onKey) }
  }, [menu])
  // 접었다 열거나 다른 화면에서 돌아와도 목록 위치를 지킨다
  const scroll = useRef(local.inboxScroll)
  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = scroll.current
    return () => { const top = scroll.current; patchLocal(() => ({ inboxScroll: top })) }
  }, [])
  const filtered = local.query.trim() !== '' || local.project !== 'all' || local.tab !== 'all'
  const projectName = owners.find((p) => p.id === local.project)?.name

  return <aside className="utr-inbox" aria-label="수신함">
    <div className="utr-inbox-head">
      <h2>수신함</h2>
      <div className="utr-menu-anchor" ref={menuRef}>
        <button type="button" className={`utr-chip${local.project !== 'all' ? ' on' : ''}`} aria-haspopup="menu" aria-expanded={menu} title={projectName} onClick={() => setMenu((v) => !v)}>
          <span>{projectName || '프로젝트'}</span><ChevronDown size={16} strokeWidth={1.5} aria-hidden />
        </button>
        {menu && <div className="utr-popover" role="menu" aria-label="프로젝트로 거르기">
          {[{ id: 'all', name: '전체 프로젝트' }, ...owners].map((p) => <button type="button" role="menuitemradio" aria-checked={local.project === p.id} key={p.id}
            onClick={() => { patchLocal(() => ({ project: p.id })); setMenu(false) }}>{p.name}</button>)}
        </div>}
      </div>
      <button type="button" className="ut-icon-button" aria-label="수신함 접기" onClick={() => patchLocal(() => ({ inboxOpen: false }))}><ChevronLeft size={20} strokeWidth={1.5} /></button>
    </div>
    <div className="utr-inbox-top">
      <label className="utr-search">
        <Search size={16} strokeWidth={1.5} aria-hidden />
        <input value={local.query} placeholder="제목이나 번호로 찾기" aria-label="제목이나 번호로 찾기" onChange={(e) => patchLocal(() => ({ query: e.target.value }))} />
      </label>
      <div className="utr-tabs" role="tablist" aria-label="수신함 보기">
        {tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={local.tab === id} onClick={() => patchLocal(() => ({ tab: id }))}>{label} {counts[id]}</button>)}
      </div>
    </div>
    {rows.length ? <ul className="utr-inbox-list" ref={listRef} aria-label="요청 목록" onScroll={(e) => { scroll.current = e.currentTarget.scrollTop }}>
      {rows.map((r) => {
        const status = utRequestStatus(r)
        const owner = projects.find((p) => p.id === r.projectId)
        return <li key={r.id}>
          <button type="button" className={`utr-inbox-row${r.id === activeId ? ' selected' : ''}${r.unread ? ' unread' : ''}`} aria-current={r.id === activeId ? 'true' : undefined}
            title={`${r.title} · ${owner?.name || ''}`} onClick={() => { patchLocal(() => ({ inboxScroll: scroll.current })); onOpen(r.id) }}>
            <span className="utr-src"><img src={plainMail.has(r.id) ? mail : channelIcon[r.channel]} alt={plainMail.has(r.id) ? '메일' : channelName[r.channel]} width={16} height={16} /></span>
            <span className="utr-inbox-body">
              <span className="utr-line"><span className="utr-inbox-title">{r.title}</span>{r.unread && <span className="utr-dot" role="img" aria-label="읽지 않음" />}</span>
              <span className="utr-line sub"><span className="utr-ellipsis">{owner?.name}</span><span className="utr-no">{r.id}</span></span>
              <span className="utr-line meta">
                <span className={`ut-badge ${tone[status]}`}>{UT_REQUEST_STATUS_LABEL[status]}</span>
                <span className="utr-ellipsis">항목 {utItemCountLabel(r)}</span>
                <span className="utr-time">{utReceivedLabel(r.receivedAt)}</span>
              </span>
            </span>
          </button>
        </li>
      })}
    </ul> : <div className="utr-inbox-empty" role="status">
      <p>{filtered ? '조건에 맞는 요청이 없어요.' : '받은 요청이 없어요.'}</p>
      {filtered && <button type="button" className="ut-button secondary sm" onClick={() => patchLocal(() => ({ query: '', project: 'all', tab: 'all' }))}>조건 초기화</button>}
    </div>}
  </aside>
}
