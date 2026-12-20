/* GNB [AI 작업] — 어느 화면에서든 AI 작업 현황 Drawer를 연다 (AI 작업 및 판단 화면과 같은 Drawer).
 * 열 때마다 대상 프로젝트의 요청과 실행 상태를 새로 읽는다 */
import { createContext, useContext, useEffect, useState } from 'react'
import { flagOn } from '../../shared/lib/featureFlags'
import { listChangeRequests } from '../requests/api/changeRequests'
import { getOrchestrationStatus } from './api/workflow'
import { AiActivityDrawer, type ProjectRunSummaryRow } from './ai-task/AiTaskOverlays'
import type { AiTaskSubview } from './ai-task/aiTaskStatus'

type AiActivity = {
  /** 실제 연동 중인 프로젝트 (로그인 전 데모는 빈 목록) */
  projects: { id: string; name: string }[]
  open: (projectId: string, requestId: string, subview: AiTaskSubview) => void
  /** GNB [AI]·[검색]: 보고 있는 요청 → 마지막으로 연 요청 → 프로젝트의 첫 요청 → 선택 화면 순으로 연다 */
  openAi?: (subview: 'chat' | 'runs', at?: { projectId?: string; requestId?: string }) => void
  /** GNB [빠른 생성]: 변경 요청 등록 팝업 (projectId가 없으면 팝업에서 프로젝트를 고른다) */
  quickCreate?: (projectId?: string) => void
  /** GNB [알림]: 시스템 전체 알림 (지금은 신규 변경 요청). 비면 알림 없음 */
  notifications?: GnbNotification[]
}
/** GNB 알림 한 건 — 문구와 누르면 열 화면. 알림 종류가 늘면 여기에 항목을 더한다 */
export type GnbNotification = { id: string; message: string; onOpen: () => void }
export const AiActivityContext = createContext<AiActivity>({ projects: [], open: () => undefined })

/** projectId가 있으면 그 프로젝트만, 없으면 참여 중인 프로젝트 전체 */
export function AiActivityPanel({ projectId, onClose }: { projectId?: string; onClose: () => void }) {
  const { projects, open } = useContext(AiActivityContext)
  const targets = projectId ? projects.filter((project) => project.id === projectId) : projects
  const key = targets.map((project) => project.id).join(',')
  const [rows, setRows] = useState<ProjectRunSummaryRow[]>([])

  useEffect(() => {
    const controller = new AbortController()
    Promise.all(targets.map((project) => listChangeRequests(project.id).catch(() => [])))
      .then((lists) => Promise.all(lists.flat().map(async (request) => ({
        request, loading: false,
        // 목록의 실행 상태가 null이면 실행이 없다 (status는 404). 값이 없으면(구 백엔드) 조회한다
        view: request.analysisRunStatus === null ? null
          : await getOrchestrationStatus(request.projectId, request.changeRequestId, controller.signal).catch(() => null),
      }))))
      .then((next) => { if (!controller.signal.aborted) setRows(next) })
    return () => controller.abort()
  }, [key])

  const name = (id: string) => projects.find((project) => project.id === id)?.name || ''
  const first = rows[0]?.request
  return <AiActivityDrawer open projectName={targets.length === 1 ? targets[0].name : '전체 담당 프로젝트'} rows={rows} projectNameOf={(row) => name(row.request.projectId)} onClose={onClose}
    onOpenRequestSubview={(requestId, subview) => {
      const row = rows.find((item) => item.request.changeRequestId === requestId)
      if (row) open(row.request.projectId, requestId, subview)
    }}
    // 새 셸: 전체 실행은 AI 실행 기록 화면(G9). 아니면 기존 AI 작업 화면의 실행 목록
    onOpenAllRuns={() => { if (flagOn('shell')) { onClose(); window.location.hash = '/ai-runs' } else if (first) open(first.projectId, first.changeRequestId, 'runs') }} />
}
