/* 화면 틀 — 사이드바 + 화면 본문. 사이드바 접힘 상태는 components/Sidebar의 단일 store를 쓴다 */
import type { ReactNode } from 'react'
import { AppSidebar, useSidebarCollapsed, type AppSidebarProps } from '../components/Sidebar'

/** 사이드바 + 화면 본문. children은 각 화면 최상위 요소(.wv-pd·.wv-bd·.wv-aitask) */
export function AppFrame({ sidebar, children }: { sidebar: AppSidebarProps; children: ReactNode }) {
  const collapsed = useSidebarCollapsed()
  return <div className={`wv-frame${collapsed ? ' collapsed' : ''}`}><AppSidebar {...sidebar} />{children}</div>
}
