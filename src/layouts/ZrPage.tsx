/* 새 디자인 화면 틀 (실서비스) — 공용 사이드바·GNB 안에 새 디자인 본문(.ut56 토큰 범위)을 그린다.
 * 사이드바의 접기·즐겨찾기·워크스페이스 전환·설정은 기존 기능 그대로다 */
import type { ReactNode } from 'react'
import { AppFrame } from './AppLayout'
import { AppGnb } from './ProjectLayout'
import type { SidebarMenu } from '../components/Sidebar'

export function ZrPage({ active, onBack, className = '', children }: { active?: SidebarMenu; onBack: () => void; className?: string; children: ReactNode }) {
  return <AppFrame sidebar={active ? { active } : {}}>
    <div className="wv-pd utp-live-frame">
      <main className="wv-pd-main">
        <AppGnb onBack={onBack} />
        <div className="ut56 utp-live"><div className="ut-main"><section className={`ut-workspace ${className}`.trim()}><div className="ut-scroll"><div className="ut-page">{children}</div></div></section></div></div>
      </main>
    </div>
  </AppFrame>
}
