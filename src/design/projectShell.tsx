/* Figma "04-요청 수신함-목록" — 공통 틀 (사이드바·GNB·LNB·헤더·탭). 사이드바·GNB 액션은 아직 기능이 없어 비활성으로 둔다 */
import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import {
  AlarmClock, Bell, Calendar, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, CircleUserRound, Copy, Ellipsis, Link, Plus, Search, Share2, UserPlus, type LucideIcon,
} from 'lucide-react'
// 사이드바 아이콘·로고: 팀 공용 Figma 에셋 (문서·기준선·AI 작업 화면과 같은 파일)
import brandIcon from './analysis/impact-assets/brand.svg'
import sidebarIcon from './analysis/impact-assets/sidebar.svg'
import folderIcon from './analysis/impact-assets/folder.svg'
import requestIcon from './analysis/impact-assets/request.svg'
import opportunityIcon from './analysis/impact-assets/opportunity.svg'
import agreementIcon from './analysis/impact-assets/agreement.svg'
import invoiceIcon from './analysis/impact-assets/invoice.svg'
import settingsIcon from './analysis/impact-assets/settings.svg'
import { shortDate } from './core'

type NavItem = { label: string; icon: string | LucideIcon }
const contract: NavItem[] = [
  { label: '프로젝트', icon: folderIcon }, { label: '변경 요청', icon: requestIcon }, { label: '제안 기회', icon: opportunityIcon },
  { label: '제안 합의', icon: agreementIcon }, { label: '청구', icon: invoiceIcon },
]

function NavButton({ item, active, onClick }: { item: NavItem; active?: boolean; onClick?: () => void }) {
  const Icon = item.icon
  return <button type="button" className={`wv-pd-nav-item${active ? ' active' : ''}`} disabled={!onClick} onClick={onClick} aria-current={active ? 'page' : undefined} title={item.label}>
    <span className="wv-pd-icon24">{typeof Icon === 'string' ? <img src={Icon} alt="" /> : <Icon size={20} strokeWidth={1.5} />}</span><span className="wv-pd-nav-label">{item.label}</span>
  </button>
}

/** 사이드바 — active: 선택된 메뉴 이름. onNavigate를 주면 프로젝트·변경 요청 메뉴만 이동하고 나머지는 디자인만 반영. 접으면 64px 아이콘 막대 */
export type SidebarTarget = '프로젝트' | '변경 요청'
export function AppSidebar({ favorite, active = '프로젝트', onNavigate }: { favorite: string; active?: string; onNavigate?: (target: SidebarTarget) => void }) {
  const [collapsed, setCollapsed] = useState(false)
  return <aside className={`wv-pd-sidebar${collapsed ? ' collapsed' : ''}`} aria-label="사이드바">
    <div className="wv-pd-brand">
      <span className="wv-pd-brand-name"><img src={brandIcon} alt="" className="wv-pd-logo" /><span className="wv-pd-nav-label">Product</span></span>
      <button type="button" className="wv-pd-icon-button small" aria-label={collapsed ? '사이드바 펼치기' : '사이드바 접기'} aria-expanded={!collapsed} onClick={() => setCollapsed((value) => !value)}><img src={sidebarIcon} alt="" /></button>
    </div>
    <nav className="wv-pd-nav">
      <div className="wv-pd-nav-group"><p>계약</p>{contract.map((item) => <NavButton key={item.label} item={item} active={item.label === active}
        onClick={onNavigate && (item.label === '프로젝트' || item.label === '변경 요청') ? () => onNavigate(item.label as SidebarTarget) : undefined} />)}</div>
      <hr className="wv-pd-divider" />
      <div className="wv-pd-nav-group"><p><ChevronDown size={14} strokeWidth={1.5} className="wv-pd-fold" aria-hidden="true" />즐겨찾기</p><NavButton item={{ label: favorite, icon: folderIcon }} /></div>
    </nav>
    <div className="wv-pd-nav-group utility">
      <NavButton item={{ label: '도움말', icon: CircleHelp }} />
      <NavButton item={{ label: '설정', icon: settingsIcon }} />
    </div>
    <div className="wv-pd-workspace">
      <span className="wv-pd-workspace-icon" aria-hidden="true"><i /></span>
      <span className="wv-pd-workspace-name">워크스페이스</span>
      <span className="wv-pd-role">관리자</span>
      <ChevronDown size={16} strokeWidth={1.5} className="wv-pd-fold" aria-hidden="true" />
    </div>
  </aside>
}

/** 상단 GNB — 뒤로 가기만 동작. AI 작업 현황은 후속 작업이라 비활성 */
export function AppGnb({ onBack }: { onBack: () => void }) {
  return <header className="wv-pd-gnb">
    <div className="wv-pd-row">
      <button type="button" className="wv-pd-icon-button" aria-label="뒤로" onClick={onBack}><ChevronLeft size={20} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-icon-button" aria-label="앞으로" disabled><ChevronRight size={20} strokeWidth={1.5} /></button>
    </div>
    <div className="wv-pd-row gap16">
      <button type="button" className="wv-pd-ai-task" disabled><AlarmClock size={16} strokeWidth={1.5} />AI 작업</button>
      <button type="button" className="wv-pd-ai" disabled>AI</button>
      <button type="button" className="wv-pd-outline" disabled><Plus size={16} strokeWidth={1.5} />빠른 생성</button>
      <div className="wv-pd-row">
        <button type="button" className="wv-pd-icon-button" aria-label="검색" disabled><Search size={16} strokeWidth={1.5} /></button>
        <button type="button" className="wv-pd-icon-button dot" aria-label="알림" disabled><Bell size={16} strokeWidth={1.5} /></button>
        <button type="button" className="wv-pd-icon-button" aria-label="내 정보" disabled><CircleUserRound size={16} strokeWidth={1.5} /></button>
      </div>
    </div>
  </header>
}

/** plain: 워크스페이스 화면 — 썸네일·복사·공유 도구 없이 경로만 */
export function ProjectLnb({ path, plain = false }: { path: string[]; plain?: boolean }) {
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
  { id: 'proposal', label: '제안·합의' }, { id: 'budget', label: '예산·정산' }, { id: 'docs', label: '문서', enabled: true }, { id: 'members', label: '멤버' },
]
export const primaryTabLabel = (id: PrimaryTab) => primaryTabs.find((tab) => tab.id === id)?.label || ''

/** '작업·일정' 같은 복합 라벨은 가운뎃점 대신 2px 점으로 나눈다 */
const compound = (label: string) => label.split('·').map((part, index) => <Fragment key={part}>{index > 0 && <i aria-hidden="true" />}{part}</Fragment>)

/** 1단 탭 + (변경 요청일 때) 그 아래에 붙는 2단 탭 */
export function ProjectTabs<S extends string>({ tab, onTab, sub, subTabs, onSub }: { tab: PrimaryTab; onTab: (tab: PrimaryTab) => void; sub: S; subTabs: { id: S; label: string }[]; onSub: (sub: S) => void }) {
  const active = useRef<HTMLButtonElement>(null)
  const [offset, setOffset] = useState(0)
  useLayoutEffect(() => { setOffset(active.current?.offsetLeft ?? 0) }, [tab])
  return <>
    <div className="wv-pd-tabs" role="tablist">{primaryTabs.map((item) => <button type="button" role="tab" key={item.id} ref={item.id === tab ? active : undefined}
      aria-selected={item.id === tab} aria-label={item.label} disabled={!item.enabled} className={item.id === tab ? 'active' : ''} onClick={() => onTab(item.id)}>{compound(item.label)}</button>)}</div>
    {tab === 'requests' && <div className="wv-pd-subtabs" role="tablist" style={{ paddingLeft: offset + 8 }}>{subTabs.map((item) => <button type="button" role="tab" key={item.id}
      aria-selected={item.id === sub} className={item.id === sub ? 'active' : ''} onClick={() => onSub(item.id)}>{item.label}</button>)}</div>}
  </>
}
