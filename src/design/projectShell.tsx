/* Figma "요청 / 수신함 · 목록" — 프로젝트 상세 공통 틀 (사이드바·GNB·LNB·헤더·탭). 사이드바·GNB 액션은 아직 기능이 없어 비활성으로 둔다 */
import { useLayoutEffect, useRef, useState } from 'react'
import {
  Bell, Calendar, ChevronLeft, ChevronRight, CircleHelp, CircleUserRound, Copy, Ellipsis, Folder, GitPullRequestArrow, Handshake, House,
  Lightbulb, Link, PanelLeftClose, Receipt, Search, Settings, Share2, UserPlus, type LucideIcon,
} from 'lucide-react'
import { shortDate } from './core'

type NavItem = { label: string; icon: LucideIcon; active?: boolean }
const groups: { label: string; items: NavItem[] }[] = [
  { label: '내 할 일', items: [{ label: '홈', icon: House }] },
  { label: '계약', items: [{ label: '프로젝트', icon: Folder, active: true }, { label: '변경 요청', icon: GitPullRequestArrow }, { label: '제안 기회', icon: Lightbulb }, { label: '제안 합의', icon: Handshake }, { label: '청구', icon: Receipt }] },
]

function NavButton({ item }: { item: NavItem }) {
  const Icon = item.icon
  return <button type="button" className={`wv-pd-nav-item${item.active ? ' active' : ''}`} disabled aria-current={item.active ? 'page' : undefined}>
    <span className="wv-pd-icon24"><Icon size={20} strokeWidth={1.5} /></span><span>{item.label}</span>
  </button>
}

/** 사이드바 — 디자인만 반영 (메뉴 이동 기능 없음) */
export function AppSidebar({ favorite }: { favorite: string }) {
  return <aside className="wv-pd-sidebar" aria-label="사이드바">
    <div className="wv-pd-brand">
      <span className="wv-pd-brand-name"><span className="wv-pd-logo" aria-hidden="true" />Weave</span>
      <button type="button" className="wv-pd-icon-button small" disabled aria-label="사이드바 접기"><PanelLeftClose size={20} strokeWidth={1.5} /></button>
    </div>
    <nav className="wv-pd-nav">
      {groups.map((group, index) => <div key={group.label}>
        {index > 0 && <hr className="wv-pd-divider" />}
        <div className="wv-pd-nav-group"><p>{group.label}</p>{group.items.map((item) => <NavButton key={item.label} item={item} />)}</div>
      </div>)}
      <hr className="wv-pd-divider" />
      <div className="wv-pd-nav-group"><p>즐겨찾기</p><NavButton item={{ label: favorite, icon: Folder }} /></div>
    </nav>
    <div className="wv-pd-nav-group utility">
      <NavButton item={{ label: '도움말', icon: CircleHelp }} />
      <NavButton item={{ label: '설정', icon: Settings }} />
    </div>
    <div className="wv-pd-workspace"><span className="wv-pd-workspace-icon" aria-hidden="true"><i /></span><span>워크스페이스</span></div>
  </aside>
}

/** 상단 GNB — 뒤로 가기만 동작 */
export function AppGnb({ onBack }: { onBack: () => void }) {
  return <header className="wv-pd-gnb">
    <div className="wv-pd-row">
      <button type="button" className="wv-pd-icon-button" aria-label="뒤로" onClick={onBack}><ChevronLeft size={20} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-icon-button" aria-label="앞으로" disabled><ChevronRight size={20} strokeWidth={1.5} /></button>
    </div>
    <div className="wv-pd-row gap16">
      <button type="button" className="wv-pd-ai" disabled>AI</button>
      <div className="wv-pd-row">
        <button type="button" className="wv-pd-icon-button" aria-label="검색" disabled><Search size={16} strokeWidth={1.5} /></button>
        <button type="button" className="wv-pd-icon-button dot" aria-label="알림" disabled><Bell size={16} strokeWidth={1.5} /></button>
        <button type="button" className="wv-pd-icon-button" aria-label="내 정보" disabled><CircleUserRound size={16} strokeWidth={1.5} /></button>
      </div>
    </div>
  </header>
}

export function ProjectLnb({ path }: { path: string[] }) {
  return <div className="wv-pd-lnb">
    <div className="wv-pd-row">
      <span className="wv-pd-crumbs"><span className="wv-pd-thumb" aria-hidden="true" />{path.map((label, index) => <span key={`${label}-${index}`}>{index > 0 && <i aria-hidden="true" />}{label}</span>)}</span>
      <button type="button" className="wv-pd-icon-button" aria-label="링크 복사" disabled><Copy size={14} strokeWidth={1.5} /></button>
    </div>
    <div className="wv-pd-row">
      <span className="wv-pd-avatars" aria-hidden="true">{[0, 1, 2].map((key) => <span key={key}><CircleUserRound size={12} strokeWidth={1.5} /></span>)}</span>
      <button type="button" className="wv-pd-text-button" disabled><Share2 size={16} strokeWidth={1.5} />공유</button>
      <button type="button" className="wv-pd-icon-button" aria-label="링크" disabled><Link size={16} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-icon-button" aria-label="멤버 초대" disabled><UserPlus size={16} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-icon-button" aria-label="더보기" disabled><Ellipsis size={16} strokeWidth={1.5} /></button>
    </div>
  </div>
}

const statusBadge: Record<string, string> = { '준비 중': '준비', '진행 중': '진행', '완료': '완료', '취소': '취소' }
export function ProjectHeader({ name, status, start, end, metrics }: { name: string; status: string; start: string; end: string; metrics: { label: string; value: string; icon: LucideIcon }[] }) {
  const days = end ? Math.ceil((new Date(end).getTime() - Date.now()) / 86_400_000) : null
  const progress = start && end ? Math.min(100, Math.max(0, (Date.now() - new Date(start).getTime()) / (new Date(end).getTime() - new Date(start).getTime()) * 100)) : 0
  return <section className="wv-pd-header">
    <div className="wv-pd-project">
      <div className="wv-pd-title"><h1>{name}</h1><span className="wv-pd-badge">{statusBadge[status] || status}</span></div>
      <div className="wv-pd-timeline">
        <div className="wv-pd-date"><span><Calendar size={14} strokeWidth={1.5} />{start ? shortDate(start) : '-'} ~ {end ? shortDate(end) : '-'}</span>{days !== null && <small>{days >= 0 ? `D-${days}` : `D+${-days}`}</small>}</div>
        <i><b style={{ width: `${progress}%` }} /></i>
      </div>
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
  { id: 'overview', label: '개요' }, { id: 'tasks', label: '작업·일정' }, { id: 'requests', label: '변경 요청', enabled: true },
  { id: 'proposal', label: '제안·합의' }, { id: 'budget', label: '예산·청구' }, { id: 'docs', label: '문서', enabled: true }, { id: 'members', label: '멤버' },
]
export const primaryTabLabel = (id: PrimaryTab) => primaryTabs.find((tab) => tab.id === id)?.label || ''

/** 1단 탭 + (변경 요청일 때) 그 아래에 붙는 2단 탭 */
export function ProjectTabs<S extends string>({ tab, onTab, sub, subTabs, onSub }: { tab: PrimaryTab; onTab: (tab: PrimaryTab) => void; sub: S; subTabs: { id: S; label: string }[]; onSub: (sub: S) => void }) {
  const active = useRef<HTMLButtonElement>(null)
  const [offset, setOffset] = useState(0)
  useLayoutEffect(() => { setOffset(active.current?.offsetLeft ?? 0) }, [tab])
  return <>
    <div className="wv-pd-tabs" role="tablist">{primaryTabs.map((item) => <button type="button" role="tab" key={item.id} ref={item.id === tab ? active : undefined}
      aria-selected={item.id === tab} disabled={!item.enabled} className={item.id === tab ? 'active' : ''} onClick={() => onTab(item.id)}>{item.label}</button>)}</div>
    {tab === 'requests' && <div className="wv-pd-subtabs" role="tablist" style={{ paddingLeft: offset + 8 }}>{subTabs.map((item) => <button type="button" role="tab" key={item.id}
      aria-selected={item.id === sub} className={item.id === sub ? 'active' : ''} onClick={() => onSub(item.id)}>{item.label}</button>)}</div>}
  </>
}
