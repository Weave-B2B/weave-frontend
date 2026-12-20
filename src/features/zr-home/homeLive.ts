/* 업무 현황 (실서비스) 데이터 — 기존 API 결과만으로 만든다. 서버가 주지 않는 값은 null(확인 불가)로 두고 0으로 바꾸지 않는다 */
import type { ProjectHomeAttention } from '../projects/api/projects'
import type { ChangeRequestListItem } from '../requests/api/changeRequests'

export type LiveTaskType = '요청 판단' | '요청 재판단' | '신규 요청'
export type LiveTask = { id: string; type: LiveTaskType; title: string; target: string; projectId: string; requestId: string; detail: string; at: string }
export type LiveTasks = { todo: LiveTask[]; doing: LiveTask[] }

const titleOf = (request: ChangeRequestListItem) => request.aiTitle || request.title || request.crNumber

/** 요청 목록과 검토 현황에서 할 일을 만든다. 같은 요청은 한 줄만 (재판단 > 판단 > 신규 순) */
export function buildLiveTasks(requests: ChangeRequestListItem[], attention: ProjectHomeAttention | undefined, projectId: string): LiveTasks {
  const inProject = (id: string) => !projectId || id === projectId
  const reanalysis = new Set((attention?.available ? attention.requests : []).filter((item) => item.needsReanalysis).map((item) => item.changeRequestId))
  const todo: LiveTask[] = [], doing: LiveTask[] = []
  for (const request of requests) {
    if (!inProject(request.projectId)) continue
    const base = { id: request.changeRequestId, target: request.crNumber, projectId: request.projectId, requestId: request.changeRequestId, at: request.receivedAt || request.createdAt }
    if (request.analysisRunStatus === 'QUEUED' || request.analysisRunStatus === 'RUNNING') {
      doing.push({ ...base, type: '요청 판단', title: titleOf(request), detail: request.analysisRunStatus === 'QUEUED' ? 'AI 분석 대기 중' : 'AI 분석 중' })
      continue
    }
    const unjudged = request.scopeSummary?.pm ? request.scopeSummary.pm.unjudged + request.scopeSummary.pm.unclear : 0
    if (reanalysis.has(request.changeRequestId) || request.needsReanalysis) todo.push({ ...base, type: '요청 재판단', title: titleOf(request), detail: '기준 문서가 바뀌어 다시 확인이 필요해요' })
    else if (unjudged > 0) todo.push({ ...base, type: '요청 판단', title: titleOf(request), detail: `판단할 항목 ${unjudged}개` })
    else if (request.progressStatus === 'RECEIVED') todo.push({ ...base, type: '신규 요청', title: titleOf(request), detail: '접수 후 아직 검토를 시작하지 않았어요' })
  }
  const recent = (a: LiveTask, b: LiveTask) => b.at.localeCompare(a.at)
  return { todo: todo.sort(recent), doing: doing.sort(recent) }
}
