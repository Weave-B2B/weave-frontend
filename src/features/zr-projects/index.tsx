/* 새 디자인 프로젝트 화면 (실서비스). 공용 사이드바·GNB 안에 본문만 그린다. 전환 스위치가 켜졌을 때만 App이 연다 */
import type { ReactNode } from 'react'
import { AppFrame } from '../../layouts/AppLayout'
import { AppGnb } from '../../layouts/ProjectLayout'
import { ProjectListLive, type ProjectListLiveProps } from './ProjectListLive'
import { ProjectDetailLive, type ProjectDetailLiveProps } from './ProjectDetailLive'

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

/** 새 디자인에 아직 없는 기능(요청 휴지통·제외 메일·직접 등록 등)을 쓰는 기존 상세 주소. App은 legacy=1이면 스위치와 상관없이 기존 화면을 연다 */
export const legacyProjectHash = (projectId: string, tab = 'overview') => `#/project?${new URLSearchParams({ project: projectId, tab, legacy: '1' })}`

export type ZrProjectDetailProps = Omit<ProjectDetailLiveProps, 'onManageRequests'> & { onManageRequests?: () => void }
/** 기존 ProjectDetail 자리에 바꿔 끼운다. 탭은 #/project?project=&tab= 에 남아 새로고침·뒤로가기 후에도 유지된다 */
export function ZrProjectDetail(props: ZrProjectDetailProps) {
  const toLegacy = props.onManageRequests || (() => { window.location.hash = legacyProjectHash(props.project.id, 'requests') })
  return <Shell onBack={props.onHome}><ProjectDetailLive key={props.project.id} {...props} onManageRequests={toLegacy} /></Shell>
}
export { parseLiveTab, LIVE_TABS, type LiveTab } from './ProjectDetailLive'
