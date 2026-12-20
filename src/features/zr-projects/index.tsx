/* 새 디자인 프로젝트 화면 (실서비스). 공용 사이드바·GNB 안에 본문만 그린다. 전환 스위치가 켜졌을 때만 App이 연다 */
import type { ReactNode } from 'react'
import { AppFrame } from '../../layouts/AppLayout'
import { AppGnb } from '../../layouts/ProjectLayout'
import { ProjectListLive, type ProjectListLiveProps } from './ProjectListLive'

function Shell({ onBack, favorite, onFavorite, children }: { onBack: () => void; favorite?: string; onFavorite?: () => void; children: ReactNode }) {
  return <AppFrame sidebar={{ active: '프로젝트', favorite, onFavorite }}>
    <div className="wv-pd utp-live-frame">
      <main className="wv-pd-main">
        <AppGnb onBack={onBack} />
        <div className="ut56 utp-live"><div className="ut-main"><section className="ut-workspace"><div className="ut-scroll"><div className="ut-page">{children}</div></div></section></div></div>
      </main>
    </div>
  </AppFrame>
}

/** 기존 ProjectListScreen과 같은 props를 받아 바꿔 끼울 수 있다 */
export function ZrProjectList(props: ProjectListLiveProps) {
  return <Shell onBack={() => window.history.back()}><ProjectListLive {...props} /></Shell>
}
