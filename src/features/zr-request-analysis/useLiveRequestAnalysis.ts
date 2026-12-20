/* 새 디자인 요청 분석 화면의 실제 데이터. 기존 실서비스 연동(workflow·orchestration 러너·계약 근거·판단 이력)을 그대로 쓰고
 * 실패하면 실패 상태로 둔다. 모의 응답으로 대신하지 않는다 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { ApiError, errorMessage } from '../../shared/api/client'
import { getChangeRequest } from '../requests/api/changeRequests'
import { getCurrentBaseline, listDocuments, type BaselineDetail, type DocumentSummary } from '../documents/api/documents'
import { getProjectDetail, type ProjectDetailData } from '../projects/api/projects'
import { getJudgments, getOrchestrationStatus, getRequest, getScopeAnalysis, saveJudgment, type JudgmentHistoryDto, type RequestDetailDto, type ReviewDto, type ScopeAnalysisDto } from '../ai-workspace/api/workflow'
import { analysisCommand, createOrchestrationRunner } from '../ai-workspace/ai-task/orchestrationRunner'
import { answerQuestionSafely, isPendingQuestion } from '../ai-workspace/ai-task/questionAnswer'
import { buildMergedWorkspaceItems } from '../ai-workspace/ai-task/workspaceViewModel'
import type { PmScopeChoice } from '../ai-workspace/ai-task/AiTaskOverlays'

const AUTO_START_WINDOW_MS = 10 * 60_000
/** 화면을 열기만 해서 실행이 이어지지 않게, 러너의 자동 이어 실행(continue)은 상태 조회로 바꾼다. 실행은 사용자가 누를 때만 한다 */
export const viewOnlyRunnerApi = { continueRun: getOrchestrationStatus }
export type Judgments = Record<string, JudgmentHistoryDto['judgments']>
type Load = { status: 'loading' } | { status: 'denied' } | { status: 'error'; message: string } | { status: 'ready' }

export function useLiveRequestAnalysis(projectId: string, requestId: string) {
  const runner = useMemo(() => createOrchestrationRunner(projectId, requestId, {
    api: viewOnlyRunnerApi,
    shouldWatchAutoStart: async () => Date.now() - Date.parse((await getChangeRequest(projectId, requestId)).createdAt) < AUTO_START_WINDOW_MS,
  }), [projectId, requestId])
  const run = useSyncExternalStore(runner.subscribe, runner.getSnapshot, runner.getSnapshot)
  useEffect(() => { void runner.loadInitialStatus(); return () => runner.dispose() }, [runner])

  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [project, setProject] = useState<ProjectDetailData | null>(null)
  const [baseline, setBaseline] = useState<BaselineDetail | null>(null)
  const [documents, setDocuments] = useState<DocumentSummary[]>([])
  const [request, setRequest] = useState<RequestDetailDto | null>(null)
  const [review, setReview] = useState<ReviewDto | null>(null)
  const [scope, setScope] = useState<ScopeAnalysisDto | null>(null)
  const [judgments, setJudgments] = useState<Judgments>({})

  useEffect(() => {
    const controller = new AbortController()
    void getProjectDetail(projectId, controller.signal).then(setProject).catch(() => undefined)
    void getCurrentBaseline(projectId).then((r) => { if (!controller.signal.aborted) setBaseline(r.currentBaseline) }).catch(() => undefined)
    void listDocuments(projectId).then((d) => { if (!controller.signal.aborted) setDocuments(d) }).catch(() => undefined)
    return () => controller.abort()
  }, [projectId])

  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const bundle = await getRequest(projectId, requestId, signal)
      if (signal?.aborted) return
      setRequest(bundle.value); setReview(bundle.review)
      setScope(await getScopeAnalysis(projectId, requestId, signal).catch(() => null))
      const entries = await Promise.all((bundle.review?.items ?? []).map(async (item) =>
        [item.requestItemId, (await getJudgments(projectId, item.requestItemId, signal).catch(() => ({ judgments: [] }))).judgments] as const))
      if (signal?.aborted) return
      setJudgments(Object.fromEntries(entries))
      setLoad({ status: 'ready' })
    } catch (error) {
      if (signal?.aborted) return
      setLoad(error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404) ? { status: 'denied' } : { status: 'error', message: errorMessage(error) })
    }
  }, [projectId, requestId])

  // 실행 상태가 바뀌면(항목 분리·범위 분석 저장) 요청 상세와 판단을 다시 읽는다
  const revision = run.view?.stateRevision
  useEffect(() => {
    const controller = new AbortController()
    void reload(controller.signal)
    return () => controller.abort()
  }, [reload, revision])

  const items = useMemo(() => buildMergedWorkspaceItems({ view: run.view, reviewDetail: review, scopeAnalysis: scope, baseline, documents }),
    [run.view, review, scope, baseline, documents])
  const questions = (run.view?.questions ?? []).filter(isPendingQuestion)

  const judge = useCallback(async (requestItemId: string, choice: PmScopeChoice, reason: string, evidenceIds: string[]) => {
    const refresh = async () => {
      const refreshed = await getJudgments(projectId, requestItemId)
      setJudgments((prev) => ({ ...prev, [requestItemId]: refreshed.judgments }))
    }
    try { await saveJudgment(projectId, requestItemId, choice, reason.trim() || null, evidenceIds.filter((id) => !id.startsWith('orch-'))) }
    catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        await refresh().catch(() => undefined)
        throw new Error('그사이 다른 판단이 저장됐어요. 최신 판단 이력을 불러왔으니 확인하고 다시 저장해 주세요.')
      }
      throw e
    }
    await refresh()
  }, [projectId])

  const answer = useCallback(async (questionId: string, text: string, disposition: 'provided' | 'unknown') => {
    if (!run.view) return
    const updated = await answerQuestionSafely(projectId, requestId, run.view, questionId, text, disposition)
    void runner.continueAfterAnswer(updated)
  }, [projectId, requestId, run.view, runner])

  const analyze = useCallback(() => {
    if (run.busy) return
    void (analysisCommand(run.view) === 'reanalyze' ? runner.reanalyze() : runner.start())
  }, [run.busy, run.view, runner])

  return { load, project, request, review, items, judgments, questions, run, runner, analyze, answer, judge, reload }
}
