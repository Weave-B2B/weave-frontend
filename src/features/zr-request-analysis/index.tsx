/* 새 디자인(ZR) 요청 분석 화면의 실서비스 진입점. 전환 스위치 requestAnalysis 가 켜진 브라우저에서만 열린다.
 * 로그인·프로젝트 권한 검사를 지난 뒤에 그려지며, 데이터는 기존 API 모듈(ai-workspace/api, ai-task/orchestration*)만 쓴다.
 * 실제 호출이 실패하면 실패 상태를 그대로 보여 준다. 모의 데이터로 바꿔 채우지 않는다. */
import { RequestAnalysisLive } from './RequestAnalysisLive'

export type ZrRequestDetailProps = {
  projectId: string; projectName: string; requestId: string; onBack: () => void; onOpenImpact?: () => void
  /** 새 화면에 아직 없는 기능(영향 산정, 견적, 회신 메일, 실행 진단)을 기존 작업 화면에서 연다 */
  onOpenWorkspace?: () => void
  /** 기존 요청 상세(항목 편집·재분류·단계별 실행)를 이 요청에 한해 연다. 스위치는 그대로 둔다 */
  onUseLegacy: () => void
  /** 설정(단가표·연동·보안·계정). 새 화면에서도 기존 설정으로 갈 수 있어야 한다 */
  onSettings: () => void
  /** 수신함에서 다른 요청 열기 (앱의 요청 열기 경로). 없으면 주소만 바꾼다 */
  onOpenRequest?: (projectId: string, requestId: string) => void
  /** 견적 내부 확인 승인 권한 (company.canApprove). 없으면 요청한 사람 화면만 보인다 */
  canApprove?: boolean
}

export function ZrRequestDetail({ projectId, projectName, requestId, onBack, onOpenImpact, onOpenWorkspace, onUseLegacy, onSettings, onOpenRequest, canApprove }: ZrRequestDetailProps) {
  return <RequestAnalysisLive projectId={projectId} projectName={projectName} requestId={requestId} onBack={onBack} onOpenRequest={onOpenRequest} onOpenImpact={onOpenImpact} onOpenWorkspace={onOpenWorkspace} canApprove={canApprove}
    onSettings={onSettings} onUseLegacy={onUseLegacy} />
}
export { ZrRequestList } from './RequestList'
