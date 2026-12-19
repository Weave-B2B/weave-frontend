/* 전 화면 공통 사이드바 (Figma Navigation/Sidebar 240 / 64) — 프로젝트 상세·통합 수신함·문서·기준선·AI 작업 화면이 같이 쓴다.
 * 화면 CSS가 새지 않도록 각 화면 최상위 요소 바깥(AppFrame)에 그리고, 접힘 상태는 화면을 옮겨도 그대로 유지한다 */
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Check, ChevronDown, CircleHelp, type LucideIcon } from 'lucide-react'
import sidebarIcon from '../../shared/assets/icons/sidebar.svg'
import folderIcon from '../../shared/assets/icons/folder.svg'
import requestIcon from '../../shared/assets/icons/request.svg'
import opportunityIcon from '../../shared/assets/icons/opportunity.svg'
import agreementIcon from '../../shared/assets/icons/agreement.svg'
import invoiceIcon from '../../shared/assets/icons/invoice.svg'
import settingsIcon from '../../shared/assets/icons/settings.svg'

const brandIcon = `${import.meta.env.BASE_URL}zipercent-logo.svg`

export type SidebarWorkspace = { id: string; name: string; role: string }

/** 화면과 무관한 공통 정보·이동 — App이 한 번 넣어 준다 */
export type SidebarAccount = {
  workspace: string; role: string
  workspaces?: SidebarWorkspace[]
  selectedWorkspaceId?: string | null
  onSelectWorkspace?: (companyId: string) => void
  onProjects?: () => void; onRequests?: () => void; onSettings?: () => void
  /** 로그인 후: 내 즐겨찾기 프로젝트와 이동. 없으면(로그인 전 미리보기) 화면이 넘긴 favorite을 쓴다 */
  favorites?: { id: string; name: string }[]; onOpenFavorite?: (projectId: string) => void
  /** 로그인 후: 아직 열지 않은 신규 변경 요청 수 ("변경 요청" 메뉴의 빨간 숫자) */
  newRequestCount?: number
}
export const SidebarContext = createContext<SidebarAccount>({ workspace: '', role: '' })

/* 접힘 상태: 화면을 옮겨도(새로 고쳐도) 유지 */
const KEY = 'wv.sidebar.collapsed'
const listeners = new Set<() => void>()
let collapsedValue = (() => { try { return localStorage.getItem(KEY) === '1' } catch { return false } })()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
function setCollapsed(next: boolean) {
  collapsedValue = next
  try { localStorage.setItem(KEY, next ? '1' : '0') } catch { /* 저장 못 해도 이번 방문 동안은 유지 */ }
  listeners.forEach((listener) => listener())
}
export const useSidebarCollapsed = () => useSyncExternalStore(subscribe, () => collapsedValue, () => collapsedValue)

export type SidebarMenu = '프로젝트' | '변경 요청' | '제안 기회' | '제안 합의' | '청구' | '설정'
export type AppSidebarProps = {
  /** 선택된 메뉴 */ active?: SidebarMenu
  /** 즐겨찾기에 보일 프로젝트 이름과 이동 */ favorite?: string; onFavorite?: () => void
  /** 화면별로 열 수 있는 메뉴 (없으면 비활성) */ onAgreement?: () => void; onInvoice?: () => void; onRequests?: () => void
}

function Item({ icon, label, active, onClick, count = 0 }: { icon: string | LucideIcon; label: string; active?: boolean; onClick?: () => void; count?: number }) {
  const Icon = icon
  const title = count > 0 ? `${label} (신규 ${count}건)` : label
  return <button type="button" className={`wv-sb-item${active ? ' active' : ''}`} disabled={!onClick} onClick={onClick} aria-current={active ? 'page' : undefined} title={title} aria-label={title}>
    <span className="wv-sb-icon">{typeof Icon === 'string' ? <img src={Icon} alt="" /> : <Icon size={20} strokeWidth={1.5} />}</span><span className="wv-sb-label">{label}</span>
    {count > 0 && <span className="wv-sb-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
  </button>
}

export function AppSidebar({ active, favorite, onFavorite, onAgreement, onInvoice, onRequests }: AppSidebarProps) {
  const account = useContext(SidebarContext)
  const collapsed = useSidebarCollapsed()
  const [menuOpen, setMenuOpen] = useState(false)
  const switcherRef = useRef<HTMLDivElement>(null)
  const workspaces = account.workspaces ?? []
  const canSwitch = workspaces.length > 0 && !!account.onSelectWorkspace
  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!switcherRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])
  useEffect(() => {
    setMenuOpen(false)
  }, [account.selectedWorkspaceId])
  const favorites = account.favorites ?? (favorite ? [{ id: '', name: favorite }] : [])
  return <aside className={`wv-sb${collapsed ? ' collapsed' : ''}`} aria-label="사이드바">
    <div className="wv-sb-brand">
      <span className="wv-sb-brand-name"><img src={brandIcon} alt="" /><span className="wv-sb-label">zipercent</span></span>
      <button type="button" className="wv-sb-toggle" aria-label={collapsed ? '사이드바 펼치기' : '사이드바 접기'} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><img src={sidebarIcon} alt="" /></button>
    </div>
    <nav className="wv-sb-nav">
      <div className="wv-sb-group"><p>계약</p>
        <Item icon={folderIcon} label="프로젝트" active={active === '프로젝트'} onClick={account.onProjects} />
        <Item icon={requestIcon} label="변경 요청" active={active === '변경 요청'} onClick={onRequests ?? account.onRequests} count={account.newRequestCount} />
        <Item icon={opportunityIcon} label="제안 기회" active={active === '제안 기회'} />
        <Item icon={agreementIcon} label="제안 합의" active={active === '제안 합의'} onClick={onAgreement} />
        <Item icon={invoiceIcon} label="청구" active={active === '청구'} onClick={onInvoice} />
      </div>
      {favorites.length > 0 && <>
        <hr className="wv-sb-divider" />
        <div className="wv-sb-group"><p><ChevronDown size={14} strokeWidth={1.5} className="wv-sb-fold" aria-hidden="true" />즐겨찾기</p>
          {favorites.map((item) => <Item key={item.id || item.name} icon={folderIcon} label={item.name}
            onClick={account.favorites ? (account.onOpenFavorite && (() => account.onOpenFavorite!(item.id))) : onFavorite} />)}
        </div>
      </>}
    </nav>
    <div className="wv-sb-group utility">
      <Item icon={CircleHelp} label="도움말" onClick={account.onSettings} />
      <Item icon={settingsIcon} label="설정" active={active === '설정'} onClick={account.onSettings} />
    </div>
    <div className="wv-sb-workspace-wrap" ref={switcherRef}>
      {canSwitch ? <>
        <button
          type="button"
          className={`wv-sb-workspace wv-sb-workspace-btn${menuOpen ? ' open' : ''}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label={`워크스페이스 전환: ${account.workspace || '워크스페이스'}`}
          title={account.workspace || '워크스페이스'}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span className="wv-sb-workspace-icon" aria-hidden="true"><i /></span>
          <span className="wv-sb-workspace-name">{account.workspace || '워크스페이스'}</span>
          {account.role && <span className="wv-sb-role">{account.role}</span>}
          <ChevronDown size={16} strokeWidth={1.5} className="wv-sb-fold" aria-hidden="true" />
        </button>
        {menuOpen && <div className="wv-sb-workspace-menu" role="menu" aria-label="소속 워크스페이스 목록">
          <div className="wv-sb-workspace-menu-title">워크스페이스</div>
          {workspaces.map((item) => {
            const selected = item.id === account.selectedWorkspaceId
            return <button
              key={item.id}
              type="button"
              role="menuitemradio"
              aria-checked={selected}
              className={`wv-sb-workspace-option${selected ? ' active' : ''}`}
              onClick={() => {
                setMenuOpen(false)
                if (!selected) account.onSelectWorkspace?.(item.id)
              }}
            >
              <span className="wv-sb-workspace-option-name">{item.name}</span>
              <span className="wv-sb-role">{item.role}</span>
              {selected && <Check size={14} strokeWidth={2} className="wv-sb-workspace-check" aria-hidden="true" />}
            </button>
          })}
        </div>}
      </> : <div className="wv-sb-workspace">
        <span className="wv-sb-workspace-icon" aria-hidden="true"><i /></span>
        <span className="wv-sb-workspace-name">{account.workspace || '워크스페이스'}</span>
        {account.role && <span className="wv-sb-role">{account.role}</span>}
        <ChevronDown size={16} strokeWidth={1.5} className="wv-sb-fold" aria-hidden="true" />
      </div>}
    </div>
  </aside>
}
