/* 새 디자인(ZR) 요청 분석 화면의 실서비스 진입점. 전환 스위치 requestAnalysis 가 켜진 브라우저에서만 열린다.
 * 로그인·프로젝트 권한 검사를 지난 뒤에 그려지며, 데이터는 기존 API 모듈(ai-workspace/api, ai-task/orchestration*)만 쓴다.
 * 실제 호출이 실패하면 실패 상태를 그대로 보여 준다. 모의 데이터로 바꿔 채우지 않는다. */
import { RequestAnalysisLive } from './RequestAnalysisLive'

export type ZrRequestDetailProps = { projectId: string; projectName: string; requestId: string; onBack: () => void; onOpenImpact?: () => void }

export function ZrRequestDetail({ projectId, requestId, onBack }: ZrRequestDetailProps) {
  return <RequestAnalysisLive projectId={projectId} requestId={requestId} onBack={onBack}
    onHome={() => { window.location.hash = '/home' }} onRequests={() => { window.location.hash = '/requests' }}
    onUseLegacy={() => { window.location.hash = `${window.location.hash.replace(/^#/, '')}${window.location.hash.includes('?') ? '&' : '?'}zrFlag=requestAnalysis:off` }} />
}
