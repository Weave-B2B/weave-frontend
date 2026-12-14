/* 전 화면 공통 사이드바 (Figma Navigation/Sidebar 240 / 64) — 프로젝트 상세·통합 수신함·문서·기준선·AI 작업 화면이 같이 쓴다.
 * 화면 CSS가 새지 않도록 각 화면 최상위 요소 바깥(AppFrame)에 그리고, 접힘 상태는 화면을 옮겨도 그대로 유지한다 */
import { createContext, useContext, useSyncExternalStore } from 'react'
import { ChevronDown, CircleHelp, type LucideIcon } from 'lucide-react'
import brandIcon from '../../shared/assets/icons/brand.svg'
import sidebarIcon from '../../shared/assets/icons/sidebar.svg'
import folderIcon from '../../shared/assets/icons/folder.svg'
import requestIcon from '../../shared/assets/icons/request.svg'
import opportunityIcon from '../../shared/assets/icons/opportunity.svg'
import agreementIcon from '../../shared/assets/icons/agreement.svg'
import invoiceIcon from '../../shared/assets/icons/invoice.svg'
import settingsIcon from '../../shared/assets/icons/settings.svg'

/** 화면과 무관한 공통 정보·이동 — App이 한 번 넣어 준다 */
export type SidebarAccount = {
  workspace: string; role: string
  companyId?: string; workspaces?: { id: string; name: string; role: string }[]; onWorkspace?: (id: string) => void
  onProjects?: () => void; onRequests?: () => void; onSettings?: () => void
  /** 로그인 후: 내 즐겨찾기 프로젝트와 이동. 없으면(로그인 전 미리보기) 화면이 넘긴 favorite을 쓴다 */
  favorites?: { id: string; name: string }[]; onOpenFavorite?: (projectId: string) => void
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
export const useSidebarCollapsed = () => useSyncExternalStore(subscribe, () => collapsedValue)

export type SidebarMenu = '프로젝트' | '변경 요청' | '제안 기회' | '제안 합의' | '청구'
export type AppSidebarProps = {
  /** 선택된 메뉴 */ active?: SidebarMenu
  /** 즐겨찾기에 보일 프로젝트 이름과 이동 */ favorite?: string; onFavorite?: () => void
  /** 화면별로 열 수 있는 메뉴 (없으면 비활성) */ onAgreement?: () => void; onInvoice?: () => void; onRequests?: () => void
}

function Item({ icon, label, active, onClick }: { icon: string | LucideIcon; label: string; active?: boolean; onClick?: () => void }) {
  const Icon = icon
  return <button type="button" className={`wv-sb-item${active ? ' active' : ''}`} disabled={!onClick} onClick={onClick} aria-current={active ? 'page' : undefined} title={label}>
    <span className="wv-sb-icon">{typeof Icon === 'string' ? <img src={Icon} alt="" /> : <Icon size={20} strokeWidth={1.5} />}</span><span className="wv-sb-label">{label}</span>
  </button>
}

export function AppSidebar({ active, favorite, onFavorite, onAgreement, onInvoice, onRequests }: AppSidebarProps) {
  const account = useContext(SidebarContext)
  const collapsed = useSidebarCollapsed()
  const favorites = account.favorites ?? (favorite ? [{ id: '', name: favorite }] : [])
  return <aside className={`wv-sb${collapsed ? ' collapsed' : ''}`} aria-label="사이드바">
    <div className="wv-sb-brand">
      <span className="wv-sb-brand-name"><img src={brandIcon} alt="" /><span className="wv-sb-label">Product</span></span>
      <button type="button" className="wv-sb-toggle" aria-label={collapsed ? '사이드바 펼치기' : '사이드바 접기'} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><img src={sidebarIcon} alt="" /></button>
    </div>
    <nav className="wv-sb-nav">
      <div className="wv-sb-group"><p>계약</p>
        <Item icon={folderIcon} label="프로젝트" active={active === '프로젝트'} onClick={account.onProjects} />
        <Item icon={requestIcon} label="변경 요청" active={active === '변경 요청'} onClick={onRequests ?? account.onRequests} />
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
      <Item icon={settingsIcon} label="설정" onClick={account.onSettings} />
    </div>
    <div className="wv-sb-workspace">
      <span className="wv-sb-workspace-icon" aria-hidden="true"><i /></span>
      {account.workspaces && account.workspaces.length > 1 && account.onWorkspace ? <select aria-label="워크스페이스 선택" title="현재 워크스페이스" value={account.companyId || ''} onChange={event => account.onWorkspace?.(event.target.value)} style={{ minWidth: 0, width: '100%', background: 'transparent', border: 0, font: 'inherit', color: 'inherit' }}>
        {account.workspaces.map((item, index) => <option key={item.id} value={item.id}>{item.name} · {item.role}{account.workspaces!.filter(other => other.name === item.name && other.role === item.role).length > 1 ? ` (${index + 1})` : ''}</option>)}
      </select> : <span className="wv-sb-workspace-name">{account.workspace || '워크스페이스'}</span>}
      {account.role && <span className="wv-sb-role">{account.role}</span>}
      <ChevronDown size={16} strokeWidth={1.5} className="wv-sb-fold" aria-hidden="true" />
    </div>
  </aside>
}
