/* 전 화면 공통 사이드바 (Figma Navigation/Sidebar 240 / 64) — 프로젝트 상세·통합 수신함·문서·기준선·AI 작업 화면이 같이 쓴다.
 * 화면 CSS가 새지 않도록 각 화면 최상위 요소 바깥(AppFrame)에 그리고, 접힘 상태는 화면을 옮겨도 그대로 유지한다 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Check, ChevronDown, CircleHelp, Star, type LucideIcon } from 'lucide-react'
import sidebarIcon from '../../shared/assets/icons/sidebar.svg'
import { Folder, Handshake, Inbox, ListTodo, PanelLeft, PanelLeftClose, Settings } from 'lucide-react'
import { ZrChartLine, ZrCreditCard, ZrListChecks, ZrQuestionMark, type ZrIcon } from '../../shared/ui/zrIcons'
import folderIcon from '../../shared/assets/icons/folder.svg'
import requestIcon from '../../shared/assets/icons/request.svg'
import opportunityIcon from '../../shared/assets/icons/opportunity.svg'
import agreementIcon from '../../shared/assets/icons/agreement.svg'
import invoiceIcon from '../../shared/assets/icons/invoice.svg'
import settingsIcon from '../../shared/assets/icons/settings.svg'
import { flagOn } from '../../shared/lib/featureFlags'
import { HelpMenu } from '../HelpMenu'


export type SidebarWorkspace = { id: string; name: string; role: string }

/** 화면과 무관한 공통 정보·이동 — App이 한 번 넣어 준다 */
export type SidebarAccount = {
  workspace: string; role: string
  workspaces?: SidebarWorkspace[]
  selectedWorkspaceId?: string | null
  onSelectWorkspace?: (companyId: string) => void
  onProjects?: () => void; onRequests?: () => void; onSettings?: () => void
  /** 업무 현황 (새 디자인). 있을 때만 메뉴에 보인다 */
  onHome?: () => void
  /** 청구 (새 디자인). 화면이 넘긴 onInvoice 가 없을 때 쓴다 */
  onInvoice?: () => void
  /** 제안 기회 (새 디자인). 없으면 메뉴는 비활성 */
  onOpportunities?: () => void
  /** 새 디자인: 제안·합의 전체 목록 (어느 화면에서든) */
  onAgreements?: () => void
  /** 로그아웃 (GNB 계정 메뉴). 로그인 후에만 있다 */
  onLogout?: () => void
  /** 로그인 사용자 이름·이메일 (GNB 계정 메뉴) */
  userName?: string; userEmail?: string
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

/* 즐겨찾기 목록 접힘: 화면을 옮겨도(새로 고쳐도) 유지 */
const FAVORITES_KEY = 'wv.sidebar.favoritesFolded'
const favoritesListeners = new Set<() => void>()
let favoritesFoldedValue = (() => { try { return localStorage.getItem(FAVORITES_KEY) === '1' } catch { return false } })()
const subscribeFavorites = (listener: () => void) => { favoritesListeners.add(listener); return () => { favoritesListeners.delete(listener) } }
function setFavoritesFolded(next: boolean) {
  favoritesFoldedValue = next
  try { localStorage.setItem(FAVORITES_KEY, next ? '1' : '0') } catch { /* 저장 못 해도 이번 방문 동안은 유지 */ }
  favoritesListeners.forEach((listener) => listener())
}
const useFavoritesFolded = () => useSyncExternalStore(subscribeFavorites, () => favoritesFoldedValue, () => favoritesFoldedValue)

export type SidebarMenu = '업무 현황' | '프로젝트' | '변경 요청' | '제안 기회' | '제안 합의' | '청구' | '설정'
export type AppSidebarProps = {
  /** 선택된 메뉴 */ active?: SidebarMenu
  /** 즐겨찾기에 보일 프로젝트 이름과 이동 */ favorite?: string; onFavorite?: () => void
  /** 화면별로 열 수 있는 메뉴 (없으면 비활성) */ onAgreement?: () => void; onInvoice?: () => void; onRequests?: () => void
  /** '프로젝트' 메뉴 동작을 화면이 바꿀 때 (예: 프로젝트 홈 안에서 연 생성 화면을 닫기). 없으면 공통 동작(프로젝트 홈) */ onProjects?: () => void
}

function Item({ icon, label, active, onClick, count = 0 }: { icon: string | LucideIcon | ZrIcon; label: string; active?: boolean; onClick?: () => void; count?: number }) {
  const Icon = icon
  const collapsed = useSidebarCollapsed()
  const title = count > 0 ? `${label} (신규 ${count}건)` : label
  // 접힘: 브라우저 기본 툴팁 대신 사이드바 툴팁(data-tip)으로 이름을 보여 준다
  return <button type="button" className={`wv-sb-item${active ? ' active' : ''}`} disabled={!onClick} onClick={onClick} aria-current={active ? 'page' : undefined} title={collapsed ? undefined : title} aria-label={title} data-tip={title}>
    <span className="wv-sb-icon">{typeof Icon === 'string' ? <img src={Icon} alt="" /> : (() => { const C = Icon as ZrIcon; return <C size={20} strokeWidth={1.5} /> })()}</span><span className="wv-sb-label">{label}</span>
    {count > 0 && <span className="wv-sb-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
  </button>
}

export function AppSidebar({ active, favorite, onFavorite, onAgreement, onInvoice, onRequests, onProjects }: AppSidebarProps) {
  // 새 디자인: 아이콘을 ZR 02 세트(선형 아이콘)와 같은 모양으로 맞춘다
  const zr = flagOn('shell')
  const account = useContext(SidebarContext)
  const collapsed = useSidebarCollapsed()
  const favoritesFolded = useFavoritesFolded()
  // 접기 버튼을 누른 직후에는 마우스가 로고 자리에 남아 있어도 로고를 유지한다 (마우스가 나갔다 들어오면 펼치기 버튼으로 바뀐다)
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
  const openFavorite = (id: string) => account.favorites ? account.onOpenFavorite?.(id) : onFavorite?.()
  // 접힘 상태 즐겨찾기: 별 아이콘 하나만 두고, 누르면 오른쪽 보조창에서 프로젝트를 고른다
  const [favMenu, setFavMenu] = useState<{ top: number } | null>(null)
  // 도움말: 설정으로 보내지 않고 GNB '?'와 같은 도움말 메뉴(G5)를 연다
  const [helpOpen, setHelpOpen] = useState(false)
  const closeHelp = useCallback(() => setHelpOpen(false), [])
  const favRef = useRef<HTMLDivElement>(null)
  useEffect(() => { setFavMenu(null) }, [collapsed])
  useEffect(() => {
    if (!favMenu) return
    const onPointerDown = (event: PointerEvent) => { if (!favRef.current?.contains(event.target as Node)) setFavMenu(null) }
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setFavMenu(null) }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('pointerdown', onPointerDown); document.removeEventListener('keydown', onKeyDown) }
  }, [favMenu])
  // 접힘 상태 툴팁: 아이콘에 마우스를 올리거나 키보드로 이동하면 오른쪽에 이름을 띄운다.
  // 사이드바가 overflow:hidden이라 화면 기준(fixed) 위치로 그린다
  const [tip, setTip] = useState<{ text: string; top: number } | null>(null)
  useEffect(() => { if (!collapsed) setTip(null) }, [collapsed])
  const showTip = (target: EventTarget, keyboard = false) => {
    if (!collapsed || favMenu) return
    const el = (target as HTMLElement).closest<HTMLElement>('[data-tip]')
    if (!el || (keyboard && !el.matches(':focus-visible'))) { setTip(null); return }
    const rect = el.getBoundingClientRect()
    setTip({ text: el.dataset.tip || '', top: rect.top + rect.height / 2 })
  }
  const goHome = () => {
    // 현재 워크스페이스는 그대로 두고 업무 현황으로 이동한 뒤 '처리할 일' 영역을 보여준다
    if (account.onHome) account.onHome(); else window.location.hash = '/home'
    let tries = 0
    const reveal = () => { const target = document.getElementById('home-todo'); if (target) target.scrollIntoView({ block: 'start' }); else if (tries++ < 30) window.setTimeout(reveal, 100) }
    window.setTimeout(reveal, 0)
  }
  return <>
  {/* GNB 왼쪽 고정 영역: 워드마크 Ziper + 사이드바 토글. 접힘·펼침과 관계없이 같은 좌표, 항상 보이고 아이콘·툴팁으로 상태를 구분한다 */}
  <div className="wv-sb-brandbar">
    <button type="button" className="wv-sb-wordmark" aria-label="Ziper, 업무 현황의 처리할 일로 이동" onClick={goHome}>Ziper</button>
    <button type="button" className="wv-sb-toggle" aria-label={collapsed ? '사이드바 펼치기' : '사이드바 접기'} data-tip={collapsed ? '사이드바 펼치기' : '사이드바 접기'} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>{zr ? (collapsed ? <PanelLeft size={20} strokeWidth={1.5} color="#4e5968" /> : <PanelLeftClose size={20} strokeWidth={1.5} color="#4e5968" />) : <img src={sidebarIcon} alt="" />}</button>
  </div>
  <aside className={`wv-sb${collapsed ? ' collapsed' : ''}`} aria-label="사이드바"
    onPointerOver={(event) => showTip(event.target)} onPointerLeave={() => setTip(null)}
    onFocus={(event) => showTip(event.target, true)} onBlur={() => setTip(null)} onClick={() => setTip(null)}>
    {tip && <div className="wv-sb-tip" role="tooltip" style={{ top: tip.top }}>{tip.text}</div>}
    {/* 브랜드 줄 자리 (GNB 하단선과 이어짐). Ziper·토글은 사이드바 폭과 무관한 GNB 왼쪽 고정 영역(wv-sb-brandbar)에 있다 */}
    <div className="wv-sb-brand" aria-hidden="true" />
    <nav className="wv-sb-nav">
      <div className="wv-sb-group main"><p>계약</p>
        {account.onHome && <Item icon={zr ? ZrListChecks : ListTodo} label="업무 현황" active={active === '업무 현황'} onClick={account.onHome} />}
        <Item icon={zr ? Folder : folderIcon} label="프로젝트" active={active === '프로젝트'} onClick={onProjects ?? account.onProjects} />
        <Item icon={zr ? Inbox : requestIcon} label={flagOn('shell') ? '요청 분석' : '변경 요청'} active={active === '변경 요청'} onClick={onRequests ?? account.onRequests} count={account.newRequestCount} />
        <Item icon={zr ? ZrChartLine : opportunityIcon} label="제안 기회" active={active === '제안 기회'} onClick={account.onOpportunities} />
        <Item icon={zr ? Handshake : agreementIcon} label={flagOn('shell') ? '제안·합의' : '제안 합의'} active={active === '제안 합의'} onClick={account.onAgreements ?? onAgreement} />
        <Item icon={zr ? ZrCreditCard : invoiceIcon} label="청구" active={active === '청구'} onClick={onInvoice ?? account.onInvoice} />
      </div>
      {/* 즐겨찾기 묶음 (Figma Sidebar Favorites#2138:0, 즐겨찾기가 있을 때만) */}
      {favorites.length > 0 && <>
        <hr className="wv-sb-divider" />
        <div className="wv-sb-group favorites"><p><button type="button" className={`wv-sb-group-toggle${favoritesFolded ? ' folded' : ''}`} aria-expanded={!favoritesFolded} aria-controls="wv-sb-favorites"
          onClick={() => setFavoritesFolded(!favoritesFolded)}><ChevronDown size={14} strokeWidth={1.5} className="wv-sb-fold" aria-hidden="true" />즐겨찾기</button></p>
          {collapsed ? <div className="wv-sb-fav-wrap" ref={favRef}>
            <button type="button" className={`wv-sb-item${favMenu ? ' active' : ''}`} aria-label="즐겨찾기" data-tip="즐겨찾기" aria-haspopup="menu" aria-expanded={!!favMenu}
              onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); setTip(null); setFavMenu(favMenu ? null : { top: Math.max(8, Math.min(rect.top, window.innerHeight - 340)) }) }}>
              <span className="wv-sb-icon"><Star size={20} strokeWidth={1.5} /></span>
            </button>
            {favMenu && <div className="wv-sb-fav-menu" role="menu" aria-label="즐겨찾기 프로젝트" style={{ top: favMenu.top }}>
              <div className="wv-sb-workspace-menu-title">즐겨찾기</div>
              {favorites.map((item) => <button key={item.id || item.name} type="button" role="menuitem" className="wv-sb-workspace-option" title={item.name}
                disabled={account.favorites ? !account.onOpenFavorite : !onFavorite} onClick={() => { setFavMenu(null); openFavorite(item.id) }}>
                <span className="wv-sb-workspace-option-name">{item.name}</span>
              </button>)}
            </div>}
          </div> : <div id="wv-sb-favorites" hidden={favoritesFolded}>
            {favorites.map((item) => <Item key={item.id || item.name} icon={Star} label={item.name}
              onClick={(account.favorites ? account.onOpenFavorite : onFavorite) && (() => openFavorite(item.id))} />)}
          </div>}
        </div>
      </>}
    </nav>
    <div className="wv-sb-group utility">
      <span className="wv-sb-help-anchor" data-help-trigger><Item icon={zr ? ZrQuestionMark : CircleHelp} label="도움말" active={helpOpen} onClick={() => setHelpOpen((open) => !open)} /></span>
      {helpOpen && <HelpMenu placement="sidebar" onClose={closeHelp} />}
      <Item icon={zr ? Settings : settingsIcon} label="설정" active={active === '설정'} onClick={account.onSettings} />
    </div>
    {/* 새 디자인: 워크스페이스 전환은 GNB 계정 메뉴(아바타)로 옮긴다 */}
    {!zr && <div className="wv-sb-workspace-wrap" ref={switcherRef}>
      {canSwitch ? <>
        <button
          type="button"
          className={`wv-sb-workspace wv-sb-workspace-btn${menuOpen ? ' open' : ''}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label={`워크스페이스 전환: ${account.workspace || '워크스페이스'}`}
          title={collapsed ? undefined : account.workspace || '워크스페이스'}
          data-tip={account.workspace || '워크스페이스'}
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
      </> : <div className="wv-sb-workspace" data-tip={account.workspace || '워크스페이스'}>
        <span className="wv-sb-workspace-icon" aria-hidden="true"><i /></span>
        <span className="wv-sb-workspace-name">{account.workspace || '워크스페이스'}</span>
        {account.role && <span className="wv-sb-role">{account.role}</span>}
        <ChevronDown size={16} strokeWidth={1.5} className="wv-sb-fold" aria-hidden="true" />
      </div>}
    </div>}
  </aside>
  </>
}
