/* 앱 전역 컨텍스트 — 화면 이동 > 사이드바 > AI 작업 현황 순서로 감싼다. 값은 App이 만든다 */
import type { ContextType, ReactNode } from 'react'
import { NavContext } from '../../shared/navigation'
import { SidebarContext } from '../../components/Sidebar'
import { AiActivityContext } from '../../features/ai-workspace'

export function Providers({ nav, sidebar, aiActivity, children }: {
  nav: ContextType<typeof NavContext>; sidebar: ContextType<typeof SidebarContext>; aiActivity: ContextType<typeof AiActivityContext>; children: ReactNode
}) {
  return <NavContext.Provider value={nav}><SidebarContext.Provider value={sidebar}><AiActivityContext.Provider value={aiActivity}>{children}</AiActivityContext.Provider></SidebarContext.Provider></NavContext.Provider>
}
