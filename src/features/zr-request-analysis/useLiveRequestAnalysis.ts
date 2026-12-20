/* 새 디자인 요청 분석 화면의 실제 데이터. 기존 실서비스 연동(workflow·orchestration 러너·계약 근거·판단 이력)을 그대로 쓰고
 * 실패하면 실패 상태로 둔다. 모의 응답으로 대신하지 않는다 */
import { useCallback, useRef, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { ApiError, errorMessage } from '../../shared/api/client'
import { getChangeRequest } from '../requests/api/changeRequests'
import { getCurrentBaseline, listDocuments, type BaselineDetail, type DocumentSummary } from '../documents/api/documents'
import { getProjectDetail, type ProjectDetailData } from '../projects/api/projects'
import { getEstimate, getImpactAnalysis, getJudgments, getOrchestrationStatus, getRequest, getScopeAnalysis, saveJudgment, type EstimateSummaryDto, type ImpactStatusDto, type JudgmentHistoryDto, type OrchestrationView, type RequestDetailDto, type ReviewDto, type ScopeAnalysisDto } from '../ai-workspace/api/workflow'
import { analysisCommand, createOrchestrationRunner } from '../ai-workspace/ai-task/orchestrationRunner'
import { answerQuestionSafely, isPendingQuestion } from '../ai-workspace/ai-task/questionAnswer'
import { buildMergedWorkspaceItems } from '../ai-workspace/ai-task/workspaceViewModel'
import type { PmScopeChoice } from '../ai-workspace/ai-task/AiTaskOverlays'
import { getAgreementHistory, listProposals, type HistoryEvent, type ProposalResponse } from '../agreements/api/estimateAgreement'

const AUTO_START_WINDOW_MS = 10 * 60_000
/** 화면을 열기만 해서 실행이 이어지지 않게, 러너의 자동 이어 실행(continue)은 방금 조회한 상태를 돌려준다.
 * 실행은 사용자가 누를 때만 하고, 같은 주기에 상태를 두 번 읽지 않는다 */
export const createViewOnlyRunnerApi = (fetchStatus = getOrchestrationStatus) => {
  let last: OrchestrationView | null = null
  return {
    getStatus: async (projectId: string, requestId: string, signal?: AbortSignal) => (last = await fetchStatus(projectId, requestId, signal)),
    continueRun: async (projectId: string, requestId: string, signal?: AbortSignal) => last ?? (last = await fetchStatus(projectId, requestId, signal)),
  }
}
export type LiveQuotes = { status: 'ready'; versions: ProposalResponse[]; history: HistoryEvent[] } | { status: 'error'; message: string }
export type Judgments = Record<string, JudgmentHistoryDto['judgments']>
/** 상태 조회 주기. 기본 1초는 실행 2분에 수백 건이라 팀 부하 시험 기준(3초)에 맞춘다 */
export const POLL_INTERVAL_MS = 3000
/** 보기 전용 화면은 ready에서 이어 실행을 보내지 않으니, 이만큼 바뀌지 않으면 감시를 멈추고 '상태 다시 확인'을 보인다 */
export const READY_IDLE_MS = 30_000
/** 요청 상세·범위 분석을 다시 읽을 때를 정한다. 실행 중 리비전만 바뀌면 같고, 상태가 바뀌거나 에이전트 결과가 새로 저장되면 달라진다 */
export const requestRefreshKey = (view: OrchestrationView | null | undefined) => !view ? ''
  : [view.runId, ['ready', 'running'].includes(view.status) ? 'active' : view.status,
    ...Object.entries(view.agentStates ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([name, agent]) => `${name}=${agent.currentResultId ?? ''}`)].join('|')
/** 항목 번호와 순서를 기존 요청 상세(저장된 항목 순서)와 맞춘다. 두 화면을 오갈 때 같은 번호가 같은 항목을 가리키게 한다 */
export const numberLikeLegacy = <T extends { requestItemId: string | null; displayNo: string }>(items: T[], review: ReviewDto | null) => {
  const order = new Map((review?.items ?? []).map((item, index) => [item.requestItemId, index]))
  if (!order.size) return items
  const rank = (item: T) => item.requestItemId != null && order.has(item.requestItemId) ? order.get(item.requestItemId)! : order.size + items.indexOf(item)
  return [...items].sort((a, b) => rank(a) - rank(b)).map((item) => item.requestItemId != null && order.has(item.requestItemId) ? { ...item, displayNo: `R${order.get(item.requestItemId)! + 1}` } : item)
}
/** 판단 이력은 항목 목록이 처음 생기거나 바뀔 때만 읽는다. 저장 직후에는 그 항목만 다시 읽는다 */
export const judgmentRefreshKey = (review: ReviewDto | null) => (review?.items ?? []).map((item) => item.requestItemId).sort().join('|')
type Load = { status: 'loading' } | { status: 'denied' } | { status: 'error'; message: string } | { status: 'ready' }

export function useLiveRequestAnalysis(projectId: string, requestId: string) {
  const runner = useMemo(() => createOrchestrationRunner(projectId, requestId, {
    api: createViewOnlyRunnerApi(),
    pollIntervalMs: POLL_INTERVAL_MS,
    shouldWatchAutoStart: async () => Date.now() - Date.parse((await getChangeRequest(projectId, requestId)).createdAt) < AUTO_START_WINDOW_MS,
  }), [projectId, requestId])
  const run = useSyncExternalStore(runner.subscribe, runner.getSnapshot, runner.getSnapshot)
  useEffect(() => { void runner.loadInitialStatus(); return () => runner.dispose() }, [runner])

  const [paused, setPaused] = useState(false)
  const resumeWatching = useCallback(() => { setPaused(false); void runner.loadInitialStatus() }, [runner])
  const runStatus = run.view?.status
  const runRevision = run.view?.stateRevision
  useEffect(() => {
    if (runStatus !== 'ready' || run.busy) return
    const timer = window.setTimeout(() => { runner.stopWatching(); setPaused(true) }, READY_IDLE_MS)
    return () => window.clearTimeout(timer)
  }, [runner, runStatus, runRevision, run.busy])
  // 탭이 숨으면 감시를 멈추고, 다시 보이면 한 번 읽어 이어 간다
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) runner.stopWatching()
      else if (!paused) void runner.loadInitialStatus()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [runner, paused])

  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [project, setProject] = useState<ProjectDetailData | null>(null)
  const [quotes, setQuotes] = useState<LiveQuotes | null>(null)
  const [quotesKey, setQuotesKey] = useState(0)
  const [baseline, setBaseline] = useState<BaselineDetail | null>(null)
  const [documents, setDocuments] = useState<DocumentSummary[]>([])
  const [request, setRequest] = useState<RequestDetailDto | null>(null)
  const [review, setReview] = useState<ReviewDto | null>(null)
  const [scope, setScope] = useState<ScopeAnalysisDto | null>(null)
  const [judgments, setJudgments] = useState<Judgments>({})
  const [impact, setImpact] = useState<ImpactStatusDto | null>(null)
  const [estimate, setEstimate] = useState<EstimateSummaryDto | null>(null)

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
      const reviewId = bundle.review?.reviewVersionId
      const [nextScope, nextImpact, nextEstimate] = await Promise.all([
        getScopeAnalysis(projectId, requestId, signal).catch(() => null),
        reviewId ? getImpactAnalysis(projectId, requestId, signal).catch(() => null) : null,
        reviewId ? getEstimate(reviewId, signal).catch(() => null) : null,
      ])
      if (signal?.aborted) return
      setScope(nextScope); setImpact(nextImpact); setEstimate(nextEstimate)
      setLoad({ status: 'ready' })
    } catch (error) {
      if (signal?.aborted) return
      setLoad(error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404) ? { status: 'denied' } : { status: 'error', message: errorMessage(error) })
    }
  }, [projectId, requestId])

  useEffect(() => {
    const controller = new AbortController()
    void reload(controller.signal)
    return () => controller.abort()
  }, [reload])
  // 실행 상태가 처음 도착한 것은 변화가 아니다(첫 조회와 같은 데이터). 이미 본 상태에서 바뀔 때만 다시 읽는다
  const refreshKey = requestRefreshKey(run.view)
  const seenKey = useRef('')
  useEffect(() => {
    const previous = seenKey.current
    seenKey.current = refreshKey
    if (!previous || !refreshKey || previous === refreshKey) return
    const controller = new AbortController()
    void reload(controller.signal)
    return () => controller.abort()
  }, [reload, refreshKey])

  // 견적(제안) 버전과 전달·고객 응답 이력. 검토 버전이 바뀌거나 견적을 쓰거나 기록한 뒤에만 읽는다. 견적이 없으면 서버가 404를 줄 수 있어 빈 목록으로 본다
  const reviewId = review?.reviewVersionId
  useEffect(() => {
    if (!reviewId) { setQuotes(null); return }
    const controller = new AbortController()
    const orEmpty = <T,>(error: unknown): T[] => { if (error instanceof ApiError && error.status === 404) return []; throw error }
    void Promise.all([listProposals(reviewId, controller.signal).catch(orEmpty<ProposalResponse>), getAgreementHistory(reviewId, controller.signal).catch(orEmpty<HistoryEvent>)])
      .then(([versions, history]) => { if (!controller.signal.aborted) setQuotes({ status: 'ready', versions, history }) })
      .catch((error) => { if (!controller.signal.aborted) setQuotes({ status: 'error', message: error instanceof ApiError && error.status >= 500 ? '서버에 일시적인 문제가 있어요.' : '' }) })
    return () => controller.abort()
  }, [reviewId, quotesKey])
  const reloadQuotes = useCallback(() => setQuotesKey((n) => n + 1), [])

  const itemKey = judgmentRefreshKey(review)
  useEffect(() => {
    if (!itemKey) return
    const controller = new AbortController()
    void Promise.all(itemKey.split('|').map(async (id) =>
      [id, (await getJudgments(projectId, id, controller.signal).catch(() => ({ judgments: [] }))).judgments] as const))
      .then((entries) => { if (!controller.signal.aborted) setJudgments(Object.fromEntries(entries)) })
    return () => controller.abort()
  }, [projectId, itemKey])

  const items = useMemo(() => numberLikeLegacy(buildMergedWorkspaceItems({ view: run.view, reviewDetail: review, scopeAnalysis: scope, baseline, documents }), review),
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
    setPaused(false)
    void (analysisCommand(run.view) === 'reanalyze' ? runner.reanalyze() : runner.start())
  }, [run.busy, run.view, runner])

  return { load, project, request, review, items, judgments, impact, estimate, quotes, reloadQuotes, paused, resumeWatching, questions, run, runner, analyze, answer, judge, reload }
}
