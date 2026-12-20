/* UT(56) 공통 틀 — GNB 56 · 사이드바 240/64 · 본문. 본문은 화면이 .ut-workspace(흰 작업면)나 자체 패널로 채운다 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Folder, Handshake, Inbox, Lightbulb, Receipt, ListTodo } from 'lucide-react'
import sidebarIcon from '../../shared/assets/icons/sidebar.svg'
import { UT_FACILITATOR_FLAGS, type UtScreen } from './contract'
import { UtButton, UtModal } from './ui'

const COLLAPSED_KEY = 'ut56.sidebar.collapsed'
/** 화면이 GNB 오른쪽에 자기 도구를 그릴 자리 (createPortal 대상) */
export const UT_GNB_SLOT_ID = 'ut56-gnb-slot'

const menus: { id: UtScreen; label: string; icon: ReactNode }[] = [
  { id: 'home', label: '업무 현황', icon: <ListTodo size={20} strokeWidth={1.5} /> },
  { id: 'projects', label: '프로젝트', icon: <Folder size={20} strokeWidth={1.5} /> },
  { id: 'requests', label: '요청 분석', icon: <Inbox size={20} strokeWidth={1.5} /> },
  { id: 'opportunities', label: '제안 기회', icon: <Lightbulb size={20} strokeWidth={1.5} /> },
  { id: 'agreements', label: '제안·합의', icon: <Handshake size={20} strokeWidth={1.5} /> },
  { id: 'billing', label: '청구', icon: <Receipt size={20} strokeWidth={1.5} /> },
]

export function UtShell({ active, crumbs, requestCount, onMenu, resetOpen, onReset, onResetCancel, flags, onFlag, forceRail = false, children }: {
  active: UtScreen; crumbs: string[]; requestCount: number; onMenu: (screen: UtScreen) => void
  resetOpen: boolean; onReset: () => void; onResetCancel: () => void
  flags: Record<string, unknown>; onFlag: (key: string, value: boolean) => void
  /** 화면이 본문 폭을 위해 사이드바를 잠시 레일로 접는다 (사용자 설정은 바꾸지 않는다) */
  forceRail?: boolean; children: ReactNode
}) {
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(COLLAPSED_KEY) === '1' } catch { return false } })
  // 1200 이하에서는 본문 폭을 지키기 위해 접힌 레일로 시작한다 (사용자가 직접 펼치면 그 선택을 따른다)
  const touched = useRef(false)
  useEffect(() => {
    const fit = () => { if (!touched.current && window.innerWidth <= 1200) setCollapsed(true) }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  useEffect(() => { if (!resetOpen) { try { setCollapsed(localStorage.getItem(COLLAPSED_KEY) === '1' || (!touched.current && window.innerWidth <= 1200)) } catch { /* 기본값 유지 */ } } }, [resetOpen])
  const toggle = () => {
    touched.current = true
    setCollapsed((value) => { try { localStorage.setItem(COLLAPSED_KEY, value ? '0' : '1') } catch { /* 이번 방문 동안만 유지 */ } return !value })
  }

  const rail = collapsed || forceRail
  return <div className={`ut56${rail ? ' collapsed' : ''}`}>
    <header className="ut-gnb">
      <div className="ut-gnb-brand">
        <button type="button" className="ut-gnb-logo" aria-label="Ziper 업무 현황으로 이동" onClick={() => { window.location.hash = '/ut/home' }}><strong>Ziper</strong></button>
        <button type="button" className="ut-icon-button" aria-label={rail ? '사이드바 펼치기' : '사이드바 접기'} aria-expanded={!rail} title={rail ? '사이드바 펼치기' : '사이드바 접기'} disabled={forceRail && !collapsed} onClick={toggle}><img src={sidebarIcon} alt="" /></button>
      </div>
      <nav className="ut-gnb-crumbs" aria-label="현재 위치">{crumbs.map((label, index) => <span key={`${label}-${index}`} aria-current={index === crumbs.length - 1 ? 'page' : undefined}>
        {index > 0 && <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />}<em title={label}>{label}</em></span>)}</nav>
      <div className="ut-gnb-actions"><div id={UT_GNB_SLOT_ID} /><span className="ut-avatar" aria-label="김하늘 PM">김</span></div>
    </header>
    <aside className="ut-sidebar" aria-label="주 메뉴">
      {menus.map((menu) => <button type="button" key={menu.id} className={`ut-sidebar-item${menu.id === active ? ' active' : ''}`} aria-current={menu.id === active ? 'page' : undefined}
        title={rail ? menu.label : undefined} onClick={() => onMenu(menu.id)}>
        <span className="ut-sidebar-icon">{menu.icon}</span><span className="ut-sidebar-label">{menu.label}</span>
        {menu.id === 'requests' && requestCount > 0 && <span className="ut-sidebar-count" aria-label={`내 확인 필요 ${requestCount}건`}>{requestCount}</span>}
      </button>)}
    </aside>
    <main className="ut-main">{children}</main>
    {resetOpen && <UtModal title="진행자 설정" width={480} onClose={onResetCancel} footer={<UtButton variant="secondary" onClick={onResetCancel}>닫기</UtButton>}>
      <div className="ut-facilitator">
        <section><h3>시험 상황</h3>
          <ul>{UT_FACILITATOR_FLAGS.map((flag) => <li key={flag.key}><label><input type="checkbox" checked={flags[flag.key] === true} onChange={(event) => onFlag(flag.key, event.target.checked)} />{flag.label}</label></li>)}</ul></section>
        <div className="ut-facilitator-reset"><p>선택·판단 결과·입력하던 내용·필터와 검색·AI 대화를 지우고 업무 현황 첫 화면으로 돌아갑니다.</p>
          <UtButton variant="danger" onClick={onReset}>처음 상태로 되돌리기</UtButton></div>
      </div>
    </UtModal>}
  </div>
}
