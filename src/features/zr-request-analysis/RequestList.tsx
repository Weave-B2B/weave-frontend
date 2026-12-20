/* 새 디자인(ZR) 요청 분석 목록. 사이드바 '요청 분석'의 첫 화면.
 * 왼쪽은 요청 상세와 같은 수신함(기존 목록 API: 프로젝트별 변경 요청·워크스페이스 변경 요청), 오른쪽은 요청을 고르기 전 안내다.
 * 기존 통합 수신함에만 있는 기능(요청 유형 필터·여러 건 삭제·수집 메시지)은 '기존 목록으로 보기'로 그대로 연다. */
import { Inbox as InboxIcon } from 'lucide-react'
import { AppFrame } from '../../layouts/AppLayout'
import { AppGnb, ProjectLnb } from '../../layouts/ProjectLayout'
import { LiveInbox } from './LiveInbox'
import { patchLiveUi, useLiveUi } from './liveUi'

export type ZrRequestListProps = {
  /** 수신함에서 요청 열기 (앱의 요청 열기 경로) */
  onOpenRequest: (projectId: string, requestId: string) => void
  /** 기존 통합 수신함 열기 */
  onUseLegacy: () => void
  onHome: () => void
}

export function ZrRequestList({ onOpenRequest, onUseLegacy, onHome }: ZrRequestListProps) {
  const ui = useLiveUi()
  return <AppFrame sidebar={{ active: '변경 요청' }}>
    <div className="wv-pd lra-frame lra-list">
      <main className="wv-pd-main">
        <AppGnb onBack={onHome} />
        <ProjectLnb plain path={['요청 분석']} />
        <div className="ut56 lra"><div className="ut-main lra-body">
          {ui.inboxOpen && <LiveInbox projectId="all" projectName="전체 프로젝트" activeId="" onOpen={onOpenRequest} />}
          <section className="ut-workspace utr-workspace lra-main lra-list-empty" aria-label="요청 분석">
            <div className="ut-state">
              <InboxIcon size={24} strokeWidth={1.5} aria-hidden />
              <strong>수신함에서 요청을 골라 주세요</strong>
              <p>고른 요청의 고객 원문, AI 분석, 범위 판단과 견적이 이 자리에 열려요.</p>
              <div className="lra-list-actions">
                {!ui.inboxOpen && <button type="button" className="ut-button primary" onClick={() => patchLiveUi(() => ({ inboxOpen: true }))}>수신함 열기</button>}
                <button type="button" className="ut-button secondary" onClick={onUseLegacy}>기존 목록으로 보기 (유형 필터·여러 건 삭제)</button>
              </div>
            </div>
          </section>
        </div></div>
      </main>
    </div>
  </AppFrame>
}
