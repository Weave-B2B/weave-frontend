/* Figma "04-요청 수신함-목록" — 공통 틀 (GNB·LNB·헤더·탭; 사이드바는 components/Sidebar). GNB 액션은 아직 기능이 없어 비활성으로 둔다 */
import { Fragment, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AiActivityContext, AiActivityPanel } from '../features/ai-workspace/aiActivity'
import {
  AlarmClock, Bell, CircleHelp, Sparkles, ChevronLeft, ChevronRight, CircleUserRound, Copy, Ellipsis, Link, Plus, Search, Share2, UserPlus, type LucideIcon,
} from 'lucide-react'
import { ProjectTimeline } from '../features/projects/ProjectTimeline'
import { ZrBot, ZrQuestionMark } from '../shared/ui/zrIcons'
import { CompanyVerificationNotice } from '../features/settings/CompanyEmailVerification'
import { SidebarContext } from '../components/Sidebar'
import { flagOn } from '../shared/lib/featureFlags'
import { HelpMenu } from '../components/HelpMenu'
import { SearchPopover } from '../features/zr-search/SearchPopover'

/** 상단 GNB 동작 — 모든 화면 공통 기본 동작(AiActivityContext)을 쓰고, 넘긴 값이 있으면 그 화면 동작으로 바꾼다.
 * [AI 작업] = AI 작업 현황, [알림] = 시스템 알림 목록, [AI] = AI 대화, [검색] = 실행 기록, [빠른 생성] = 변경 요청 등록 팝업. [앞으로]는 비활성 */
export type AppGnbActions = {
  onActivity?: () => void
  /** AI 작업 버튼 옆 상태 표시 (진행·확인 건수 등) */
  activityBadge?: ReactNode
  onAi?: () => void
  onQuickCreate?: () => void
  onSearch?: () => void
  onNotifications?: () => void
}

/** 상단 GNB — 모든 화면 공통. projectId·requestId: 지금 보고 있는 프로젝트·요청 (AI 작업 현황·AI 대화·빠른 생성 대상) */
export function AppGnb({ onBack, projectId, requestId, onActivity, activityBadge, onAi, onQuickCreate, onSearch, onNotifications }: { onBack: () => void; projectId?: string; requestId?: string } & AppGnbActions) {
  const [activity, setActivity] = useState(false)
  const { openAi, quickCreate, notifications = [] } = useContext(AiActivityContext)
  const [notificationOpen, setNotificationOpen] = useState(false)
  const showActivity = onActivity || (() => setActivity(true))
  const ai = onAi || (openAi && (() => openAi('chat', { projectId, requestId })))
  const shell = flagOn('shell')
  // 새 디자인: 검색은 통합 검색(서버 기능 준비 중)이라 실행 기록을 열지 않는다. 실행 기록은 [AI 작업]에서 연다
  const [searchNotice, setSearchNotice] = useState(false)
  const [helpNotice, setHelpNotice] = useState(false)
  const closeHelp = useCallback(() => setHelpNotice(false), [])
  const closeSearch = useCallback(() => setSearchNotice(false), [])
  const search = onSearch || (shell ? () => setSearchNotice((value) => !value) : openAi && (() => openAi('runs', { projectId, requestId })))
  const create = onQuickCreate || (quickCreate && (() => quickCreate(projectId)))
  // 새 디자인 GNB (Figma GNB 1955:30652 · 07-1-1): 왼쪽은 사이드바 로고 줄과 이어지는 빈 영역, 오른쪽은 검색·만들기 | AI 실행 현황·알림·도움말 | 계정.
  // 뒤로·앞으로는 Figma에 없어 브라우저 이동으로 대신한다. AI 대화(기존 기능)는 쓸 수 있는 화면에서 보조 버튼으로 유지한다
  if (shell) return <><header className="wv-pd-gnb zr-gnb">
    {/* GNB 경로 자리 (Guide R57, Start=Page): 상세 화면의 상위 경로가 여기로 온다. 사이드바 접힘과 무관하게 같은 좌표 */}
    <div id="zr-gnb-crumbs" className="zr-gnb-crumbs" />
    <div className="zr-gnb-right">
      <span className="wv-pd-notify-wrap">
        <button type="button" className="zr-gnb-icon" aria-label="전체 검색" aria-haspopup="dialog" data-search-trigger aria-expanded={searchNotice} onClick={search}><Search size={20} strokeWidth={1.5} /></button>
        {searchNotice && <SearchPopover onClose={closeSearch} />}
      </span>
      <button type="button" className="zr-gnb-create" disabled={!create} onClick={create}><Plus size={16} strokeWidth={1.5} />만들기</button>
      <span className="zr-gnb-gap" aria-hidden="true" />
      <button type="button" className="zr-gnb-ghost" aria-haspopup="dialog" onClick={showActivity}><ZrBot size={16} />AI 실행 현황{activityBadge}</button>
      {ai && <button type="button" className="zr-gnb-ghost zr-gnb-ai" onClick={ai}><Sparkles size={16} strokeWidth={1.5} />AI</button>}
      <span className="wv-pd-notify-wrap">
        <button type="button" className={`zr-gnb-icon${notifications.length ? ' dot' : ''}`} aria-label={notifications.length ? `알림 ${notifications.length}건` : '알림'}
          aria-haspopup="dialog" aria-expanded={notificationOpen} onClick={onNotifications || (() => setNotificationOpen((value) => !value))}><Bell size={20} strokeWidth={1.5} /></button>
        {notificationOpen && <NotificationPanel items={notifications} onClose={() => setNotificationOpen(false)} />}
      </span>
      <span className="wv-pd-notify-wrap">
        <button type="button" className="zr-gnb-icon" aria-label="도움말" aria-haspopup="menu" data-help-trigger onClick={() => setHelpNotice((value) => !value)} aria-expanded={helpNotice}><ZrQuestionMark size={20} /></button>
        {helpNotice && <HelpMenu onClose={closeHelp} />}
      </span>
      <span className="zr-gnb-gap" aria-hidden="true" />
      <AccountMenu />
    </div>
    {activity && <AiActivityPanel projectId={projectId} onClose={() => setActivity(false)} />}
  </header><CompanyVerificationNotice /></>
  return <><header className="wv-pd-gnb">
    <div className="wv-pd-row">
      <button type="button" className="wv-pd-icon-button" aria-label="뒤로" onClick={onBack}><ChevronLeft size={20} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-icon-button" aria-label="앞으로" disabled><ChevronRight size={20} strokeWidth={1.5} /></button>
    </div>
    <div className="wv-pd-row gap16">
      <button type="button" className="wv-pd-ai-task" aria-haspopup="dialog" onClick={showActivity}><AlarmClock size={16} strokeWidth={1.5} />AI 작업{activityBadge}</button>
      <button type="button" className="wv-pd-ai" disabled={!ai} onClick={ai}>AI</button>
      <button type="button" className={shell ? 'wv-pd-outline zr-create' : 'wv-pd-outline'} disabled={!create} onClick={create}><Plus size={16} strokeWidth={1.5} />{shell ? '만들기' : '빠른 생성'}</button>
      <div className="wv-pd-row">
        <span className="wv-pd-notify-wrap">
          <button type="button" className="wv-pd-icon-button" aria-label="검색" aria-expanded={shell ? searchNotice : undefined} disabled={!search} onClick={search}><Search size={16} strokeWidth={1.5} /></button>
          {searchNotice && <div className="wv-pd-notify" role="dialog" aria-label="통합 검색"><p>통합 검색은 준비 중이에요. 프로젝트는 프로젝트 목록에서, AI 실행 기록은 [AI 작업]에서 찾을 수 있어요.</p></div>}
        </span>
        <span className="wv-pd-notify-wrap">
          <button type="button" className={`wv-pd-icon-button${notifications.length ? ' dot' : ''}`} aria-label={notifications.length ? `알림 ${notifications.length}건` : '알림'}
            aria-haspopup="dialog" aria-expanded={notificationOpen} onClick={onNotifications || (() => setNotificationOpen((value) => !value))}><Bell size={16} strokeWidth={1.5} /></button>
          {notificationOpen && <NotificationPanel items={notifications} onClose={() => setNotificationOpen(false)} />}
        </span>
        {shell && <span className="wv-pd-notify-wrap">
          <button type="button" className="wv-pd-icon-button" aria-label="도움말" onClick={() => setHelpNotice((value) => !value)} aria-expanded={helpNotice}><CircleHelp size={16} strokeWidth={1.5} /></button>
          {helpNotice && <div className="wv-pd-notify" role="dialog" aria-label="도움말"><p>도움말 문서는 준비 중이에요.</p></div>}
        </span>}
        <AccountMenu />
      </div>
    </div>
    {activity && <AiActivityPanel projectId={projectId} onClose={() => setActivity(false)} />}
  </header><CompanyVerificationNotice /></>
}

/** GNB 계정 메뉴 (새 디자인 G6, 스위치 shell). 개인 설정, 워크스페이스 전환, 로그아웃은 기존 기능을 그대로 부른다. 스위치가 꺼져 있으면 기존처럼 비활성 */
function AccountMenu() {
  const account = useContext(SidebarContext)
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    const onClick = (event: MouseEvent) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('keydown', onKey); document.addEventListener('mousedown', onClick)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick) }
  }, [open])
  const enabled = flagOn('shell') && !!account.onLogout
  if (!enabled) return <button type="button" className="wv-pd-icon-button" aria-label="내 정보" disabled><CircleUserRound size={16} strokeWidth={1.5} /></button>
  const workspaces = account.workspaces ?? []
  const pick = (run?: () => void) => { setOpen(false); run?.() }
  return <span className="wv-pd-notify-wrap" ref={wrap}>
    <button type="button" className="zr-gnb-avatar" aria-label="내 정보" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{(account.userName || '나').trim().slice(0, 1)}</button>
    {open && <div className="wv-pd-notify wv-gnb-account" role="menu" aria-label="내 정보">
      <div className="wv-gnb-account-head"><strong>{account.userName || '내 계정'}</strong>{account.userEmail && <span>{account.userEmail}</span>}</div>
      <button type="button" role="menuitem" onClick={() => pick(account.onSettings)}>개인 설정</button>
      {workspaces.length > 0 && account.onSelectWorkspace && <>
        <p className="wv-gnb-account-label">워크스페이스</p>
        {workspaces.map((item) => <button key={item.id} type="button" role="menuitemradio" aria-checked={item.id === account.selectedWorkspaceId}
          onClick={() => pick(item.id === account.selectedWorkspaceId ? undefined : () => account.onSelectWorkspace?.(item.id))}>{item.name}<small>{item.role}</small></button>)}
      </>}
      <hr />
      <button type="button" role="menuitem" onClick={() => pick(account.onLogout)}>로그아웃</button>
    </div>}
  </span>
}

/** GNB 알림 목록. 항목을 누르면 그 화면으로 가고 닫힌다. Esc·바깥 클릭으로 닫는다 */
function NotificationPanel({ items, onClose }: { items: { id: string; message: string; onOpen: () => void }[]; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    const onClick = (event: MouseEvent) => { if (!panel.current?.parentElement?.contains(event.target as Node)) onClose() }
    document.addEventListener('keydown', onKey); document.addEventListener('mousedown', onClick)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick) }
  }, [onClose])
  return <div ref={panel} className="wv-pd-notify" role="dialog" aria-label="알림">
    {items.length ? <ul>{items.map((item) => <li key={item.id}><button type="button" onClick={() => { onClose(); item.onOpen() }}>{item.message}</button></li>)}</ul>
      : <p>새 알림이 없습니다.</p>}
  </div>
}

/** plain: 워크스페이스 화면 — 썸네일·복사·공유 도구 없이 경로만 */
export function ProjectLnb({ path, plain = false, onMembers }: { path: string[]; plain?: boolean; onMembers?: () => void }) {
  if (plain) return <div className="wv-pd-lnb"><span className="wv-pd-crumbs">{path.map((label, index) => <span key={`${label}-${index}`}>{index > 0 && <i aria-hidden="true" />}{label}</span>)}</span></div>
  return <div className="wv-pd-lnb">
    <div className="wv-pd-row">
      <span className="wv-pd-crumbs"><span className="wv-pd-thumb" aria-hidden="true" />{path.map((label, index) => <span key={`${label}-${index}`}>{index > 0 && <i aria-hidden="true" />}{label}</span>)}</span>
      <button type="button" className="wv-pd-icon-button" aria-label="링크 복사" disabled><Copy size={14} strokeWidth={1.5} /></button>
    </div>
    <div className="wv-pd-row">
      <span className="wv-pd-avatars" aria-hidden="true">{[0, 1, 2].map((key) => <span key={key}><CircleUserRound size={12} strokeWidth={1.5} /></span>)}</span>
      <button type="button" className="wv-pd-text-button" disabled><Share2 size={16} strokeWidth={1.5} />공유</button>
      <button type="button" className="wv-pd-icon-button" aria-label="링크" disabled><Link size={16} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-icon-button" aria-label="프로젝트 멤버" disabled={!onMembers} onClick={onMembers}><UserPlus size={16} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-icon-button" aria-label="더보기" disabled><Ellipsis size={16} strokeWidth={1.5} /></button>
    </div>
  </div>
}

const statusBadge: Record<string, string> = { '준비 중': '준비', '진행 중': '진행', '완료': '완료', '취소': '취소' }
export function ProjectHeader({ name, status, start, end, metrics }: { name: string; status: string; start: string; end: string; metrics: { label: string; value: string; icon: LucideIcon }[] }) {
  return <section className="wv-pd-header">
    <div className="wv-pd-project">
      <div className="wv-pd-title"><h1>{name}</h1><span className="wv-pd-badge">{statusBadge[status] || status}</span></div>
      <ProjectTimeline start={start} end={end} />
    </div>
    <div className="wv-pd-summary" aria-label="프로젝트 현황">
      {metrics.map(({ label, value, icon: Icon }) => <div key={label}>
        <p><Icon size={12} strokeWidth={2} />{label}</p><strong>{value}</strong>
      </div>)}
      <button type="button" className="wv-pd-summary-more" aria-label="지표 더보기" disabled><Ellipsis size={14} /></button>
    </div>
  </section>
}

export type PrimaryTab = 'overview' | 'tasks' | 'requests' | 'proposal' | 'budget' | 'docs' | 'members'
const primaryTabs: { id: PrimaryTab; label: string; enabled?: boolean }[] = [
  { id: 'overview', label: '개요', enabled: true }, { id: 'tasks', label: '작업·일정', enabled: true }, { id: 'requests', label: '변경 요청', enabled: true },
  { id: 'proposal', label: '제안·합의' }, { id: 'budget', label: '예산·정산', enabled: true }, { id: 'docs', label: '문서', enabled: true }, { id: 'members', label: '멤버', enabled: true },
]
export const primaryTabLabel = (id: PrimaryTab) => primaryTabs.find((tab) => tab.id === id)?.label || ''
/** 주소의 ?tab= 값을 1단 탭으로 읽는다. 모르는 값이면 null (이동하지 않는다) */
export const parsePrimaryTab = (value: string | null): PrimaryTab | null =>
  primaryTabs.some((tab) => tab.id === value) ? value as PrimaryTab : null

/** '작업·일정' 같은 복합 라벨은 가운뎃점 대신 2px 점으로 나눈다 */
const compound = (label: string) => label.split('·').map((part, index) => <Fragment key={part}>{index > 0 && <i aria-hidden="true" />}{part}</Fragment>)

/** 1단 탭 + 그 아래에 붙는 2단 탭 (subTabs가 있을 때, 선택된 1단 탭 아래에서 시작) */
export function ProjectTabs<S extends string>({ tab, onTab, sub, subTabs, onSub }: { tab: PrimaryTab; onTab: (tab: PrimaryTab) => void; sub: S; subTabs: { id: S; label: string }[]; onSub: (sub: S) => void }) {
  const active = useRef<HTMLButtonElement>(null)
  const [offset, setOffset] = useState(0)
  useLayoutEffect(() => { setOffset(active.current?.offsetLeft ?? 0) }, [tab])
  return <>
    <div className="wv-pd-tabs" role="tablist">{primaryTabs.map((item) => <button type="button" role="tab" key={item.id} ref={item.id === tab ? active : undefined}
      aria-selected={item.id === tab} aria-label={item.label} disabled={!item.enabled} className={item.id === tab ? 'active' : ''} onClick={() => onTab(item.id)}>{compound(item.label)}</button>)}</div>
    {subTabs.length > 0 && <div className="wv-pd-subtabs" role="tablist" style={{ paddingLeft: offset + 8 }}>{subTabs.map((item) => <button type="button" role="tab" key={item.id}
      aria-selected={item.id === sub} className={item.id === sub ? 'active' : ''} onClick={() => onSub(item.id)}>{item.label}</button>)}</div>}
  </>
}
