/* 새 디자인(ZR) 요청 분석 화면의 실서비스 진입점. 전환 스위치 requestAnalysis 가 켜진 브라우저에서만 열린다.
 * 로그인·프로젝트 권한 검사를 지난 뒤에 그려지며, 데이터는 기존 API 모듈(ai-workspace/api, ai-task/orchestration*)만 쓴다.
 * 실제 호출이 실패하면 실패 상태를 그대로 보여 준다. 모의 데이터로 바꿔 채우지 않는다. */
import { RequestAnalysisLive } from './RequestAnalysisLive'

export type ZrRequestDetailProps = { projectId: string; projectName: string; requestId: string; onBack: () => void; onOpenImpact?: () => void; /** 새 화면에 아직 없는 기능(영향 산정, 견적, 회신 메일, 실행 진단)을 기존 작업 화면에서 연다 */ onOpenWorkspace?: () => void }

export function ZrRequestDetail({ projectId, requestId, onBack, onOpenWorkspace }: ZrRequestDetailProps) {
  return <RequestAnalysisLive projectId={projectId} requestId={requestId} onBack={onBack} onOpenWorkspace={onOpenWorkspace}
    onHome={() => { window.location.hash = '/home' }} onRequests={() => { window.location.hash = '/requests' }}
    onOpenRateCards={() => { window.location.hash = '/settings-rate-cards' }} onOpenDocs={() => { window.location.hash = `/baseline-docs?project=${encodeURIComponent(projectId)}` }}
    onUseLegacy={() => { window.location.hash = `${window.location.hash.replace(/^#/, '')}${window.location.hash.includes('?') ? '&' : '?'}zrFlag=requestAnalysis:off` }} />
}
