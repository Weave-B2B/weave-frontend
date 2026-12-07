import { isPendingQuestion } from './questionAnswer'
import { ApiError, errorMessage } from '../../../shared/api/client'
import {
  getOrchestrationStatus,
  recalculateOrchestrationStepMode,
  resumeOrchestration,
  continueOrchestration,
  reanalyzeOrchestration,
  reviewOrchestration,
  startOrchestrationStepMode,
  stepOrchestration,
  type OrchestrationView,
} from '../api/workflow'
import type { ExecutionLogEvent, ExecutionStepItem, OrchestrationApiAdapter, OrchestrationErrorDetail, OrchestrationRunnerOptions, OrchestrationRunnerSnapshot } from './orchestrationTypes'
import {
  countScopeEvidence,
  deriveScreenVariant,
  formatShortTime,
  formatTimeStamp,
  hasOpenQuestions,
  hydrateStepsFromView,
  isActiveTone,
  isCompletedPipelineStillRunning,
  reconcileStepsWithView,
  runShortLabelOf,
  summarizeDocuments,
  summarizeEstimateImpact,
} from './orchestrationSteps'

interface SessionRunRecord {
  runId: string | null
  view: OrchestrationView | null
  steps: ExecutionStepItem[]
  logs: ExecutionLogEvent[]
  attemptCount: number
  startedAt: string | null
  endedAt: string | null
  cancelledByUser: boolean
  errorDetail: OrchestrationErrorDetail | null
}

const sessionRegistry = new Map<string, SessionRunRecord>()

export function clearOrchestrationSessionCache() {
  sessionRegistry.clear()
}

const defaultAdapter: OrchestrationApiAdapter = {
  getStatus: getOrchestrationStatus,
  startStepMode: startOrchestrationStepMode,
  recalculateStepMode: recalculateOrchestrationStepMode,
  step: stepOrchestration,
  resume: resumeOrchestration,
  review: reviewOrchestration,
  continueRun: continueOrchestration,
  reanalyze: reanalyzeOrchestration,
}


export function createOrchestrationRunner(
  projectId: string,
  requestId: string,
  options: OrchestrationRunnerOptions = {},
) {
  const adapter: OrchestrationApiAdapter = { ...defaultAdapter, ...options.api }
  const pollIntervalMs = options.pollIntervalMs ?? 1000
  const delayThresholdMs = options.delayThresholdMs ?? 15_000
  const stallThresholdMs = options.stallThresholdMs ?? 120_000
  const autoStartWatchMs = options.autoStartWatchMs ?? 30_000
  const maxLoopSteps = options.maxLoopSteps ?? 16
  const nowFn = options.now ?? (() => new Date())
  const makeOpId = options.makeOperationId ?? (() => crypto.randomUUID())
  const useCache = options.useSessionCache ?? true
  const cacheKey = `${projectId}:${requestId}`

  const cached = useCache ? sessionRegistry.get(cacheKey) : undefined

  let disposed = false
  let epoch = 0
  let activeController: AbortController | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let stepStartedAtMs: number | null = null
  const listeners = new Set<() => void>()
  const operationIds = new Map<string, string>()

  let snapshot: OrchestrationRunnerSnapshot = {
    projectId,
    requestId,
    loadingInitial: true,
    notStarted: !cached?.runId,
    busy: false,
    view: cached?.view ?? null,
    steps: cached?.steps ? [...cached.steps] : [],
    variant: deriveScreenVariant({
      notStarted: !cached?.runId,
      busy: false,
      view: cached?.view ?? null,
      steps: cached?.steps ? [...cached.steps] : [],
      attemptCount: cached?.attemptCount ?? 1,
      elapsedSec: 0,
      delayThresholdMs,
      delayDismissed: false,
      cancelledByUser: cached?.cancelledByUser ?? false,
      errorDetail: cached?.errorDetail ?? null,
    }),
    attemptCount: cached?.attemptCount ?? 1,
    startedAt: cached?.startedAt ?? null,
    endedAt: cached?.endedAt ?? null,
    elapsedSec: 0,
    delayDismissed: false,
    cancelledByUser: cached?.cancelledByUser ?? false,
    errorDetail: cached?.errorDetail ?? null,
    logs: cached?.logs ? [...cached.logs] : [],
  }

  const syncCache = () => {
    if (!useCache || disposed) return
    sessionRegistry.set(cacheKey, {
      runId: snapshot.view?.runId ?? cached?.runId ?? null,
      view: snapshot.view ?? cached?.view ?? null,
      steps: snapshot.steps,
      logs: snapshot.logs,
      attemptCount: snapshot.attemptCount,
      startedAt: snapshot.startedAt,
      endedAt: snapshot.endedAt,
      cancelledByUser: snapshot.cancelledByUser,
      errorDetail: snapshot.errorDetail,
    })
  }

  // 'AI 재분석' 중: 1차 결과(접수·항목 분석·범위 판단)는 완료로 두고, 그 뒤 단계는 처음 분석처럼 진행 중부터 다시 보여 준다
  let reanalyzing = false
  const REANALYSIS_KEEP = new Set(['accepted', 'analyze_request', 'assess_scope', 'link_quote'])
  const reanalysisSteps = (steps: ExecutionStepItem[]): ExecutionStepItem[] => {
    const kept = steps.filter((s) => REANALYSIS_KEEP.has(s.key) || s.key.startsWith('assess_scope'))
    // 진행 중 단계가 있으면 그 단계까지(앞서 새로 끝난 재산정 포함)만 보이고, 이전 결과는 숨긴다
    const rest = steps.filter((s) => ['estimate_impact', 'draft_documents', 'finalize_review'].includes(s.key))
    const runningAt = rest.findIndex((s) => isActiveTone(s.tone))
    if (runningAt >= 0) return [...kept, ...rest.slice(0, runningAt + 1)]
    const label = formatTimeStamp(nowFn())
    return [...kept, {
      key: 'estimate_impact',
      title: '영향·공수·일정 재산정',
      summary: '바뀐 판단·답변을 반영해 공수·금액·일정을 다시 계산하고 있습니다',
      tone: 'running',
      badgeLabel: '진행 중',
      badgeVariant: 'info',
      updatedAt: label,
    }]
  }

  const emit = (patch: Partial<OrchestrationRunnerSnapshot>) => {
    if (disposed) return
    if (reanalyzing) {
      // 재분석 요청 직후에는 이전 결과(최종 검토 대기 등)가 남아 있으므로, 서버가 새로 준 상태로만 종료를 판단한다
      const status = patch.view?.status
      if (status && status !== 'running' && status !== 'ready') {
        reanalyzing = false  // 재분석이 끝났다: 서버 결과대로 전체 단계를 보여 준다
      } else if (patch.steps) {
        patch = { ...patch, steps: reanalysisSteps(patch.steps) }
      }
    }
    const next = { ...snapshot, ...patch }
    next.variant = deriveScreenVariant({
      notStarted: next.notStarted,
      busy: next.busy,
      view: next.view,
      steps: next.steps,
      attemptCount: next.attemptCount,
      elapsedSec: next.elapsedSec,
      delayThresholdMs,
      delayDismissed: next.delayDismissed,
      cancelledByUser: next.cancelledByUser,
      errorDetail: next.errorDetail,
    })
    snapshot = next
    syncCache()
    listeners.forEach((listener) => listener())
  }

  const getOperationId = (actionKey: string): string => {
    const existing = operationIds.get(actionKey)
    if (existing) return existing
    const created = makeOpId()
    operationIds.set(actionKey, created)
    return created
  }

  const clearOperationId = (actionKey: string) => {
    operationIds.delete(actionKey)
  }

  const appendLog = (entry: Omit<ExecutionLogEvent, 'id' | 'occurredAt'>) => {
    const occurredAt = formatShortTime(nowFn())
    const nextLog: ExecutionLogEvent = {
      ...entry,
      id: `${nowFn().getTime()}-${snapshot.logs.length + 1}`,
      occurredAt,
    }
    snapshot = { ...snapshot, logs: [nextLog, ...snapshot.logs] }
  }

  const upsertStep = (steps: ExecutionStepItem[], item: ExecutionStepItem): ExecutionStepItem[] => {
    const next = [...steps]
    const idx = next.findIndex((s) => s.key === item.key)
    if (idx >= 0) next[idx] = item
    else next.push(item)
    return next
  }

  const stopPolling = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
    stepStartedAtMs = null
  }

  const applyPolledStatus = (view: OrchestrationView) => {
    if (disposed || snapshot.cancelledByUser) return
    const steps = reconcileStepsWithView(snapshot.steps, view, formatTimeStamp(nowFn()))
    emit({ view, notStarted: false, steps })
  }

  const startStepMonitor = (runEpoch: number) => {
    stopPolling()
    stepStartedAtMs = nowFn().getTime()
    emit({ elapsedSec: 0, delayDismissed: false })

    pollTimer = setInterval(() => {
      if (disposed || runEpoch !== epoch) {
        stopPolling()
        return
      }
      const elapsedSec = stepStartedAtMs ? Math.floor((nowFn().getTime() - stepStartedAtMs) / 1000) : 0
      let steps = snapshot.steps
      if (elapsedSec * 1000 >= delayThresholdMs && !snapshot.delayDismissed) {
        steps = snapshot.steps.map((step) =>
          step.tone === 'running'
            ? {
                ...step,
                tone: 'delayed' as const,
                badgeLabel: '지연',
                badgeVariant: 'warning' as const,
                summary: `서버 응답을 기다리고 있습니다 (${elapsedSec}초 경과)`,
              }
            : step,
        )
      }
      emit({ elapsedSec, steps })

      void adapter
        .getStatus(projectId, requestId, activeController?.signal)
        .then((polled) => {
          if (disposed || runEpoch !== epoch) return
          applyPolledStatus(polled)
        })
        .catch(() => {
          /* 아직 Run 레코드가 커밋되기 전(404)이거나 일시적 폴링 오류는 무시하고 본 요청을 계속 기다린다 */
        })
    }, pollIntervalMs)
  }

  const applyStepResponse = (view: OrchestrationView, source: 'start' | 'step' | 'resume' | 'recalculate' | 'review') => {
    const timeLabel = formatTimeStamp(nowFn())
    let steps = [...snapshot.steps]

    steps = upsertStep(steps, {
      key: 'accepted',
      title: '작업 요청 접수',
      summary: `실행 ID ${view.runId.slice(0, 8)} 접수`,
      tone: 'completed',
      badgeLabel: '완료',
      badgeVariant: 'success',
      updatedAt: timeLabel,
    })

    // 지연 표시 중이던 단계가 완료로 전환될 수 있도록 처리
    const action = view.action

    if (action === 'analyze_request' || (view.agentStates?.agent1?.status === 'COMPLETED' && !steps.some((s) => s.key === 'analyze_request' && s.tone === 'completed'))) {
      const doneItem: ExecutionStepItem = {
        key: 'analyze_request',
        title: '요청 내용 및 항목 분석',
        summary: `요청 항목 ${(view.items ?? []).length}건 추출 완료`,
        tone: 'completed',
        badgeLabel: '완료',
        badgeVariant: 'success',
        updatedAt: timeLabel,
      }
      steps = upsertStep(steps, doneItem)
      if (action === 'analyze_request') {
        appendLog({
          runLabel: runShortLabelOf(view.runId),
          stageTitle: doneItem.title,
          eventTitle: doneItem.summary,
          badgeLabel: '완료',
          badgeVariant: 'success',
          targetLabel: `항목 ${(view.items ?? []).length}건`,
          isError: false,
          isRetry: source === 'resume',
        })
      }
    }

    if (action === 'assess_scope') {
      const { assessmentCount, evidenceCount } = countScopeEvidence(view)
      const runningRetry = steps.find((s) => s.key.startsWith('assess_scope_retry_') && (s.tone === 'running' || s.tone === 'delayed'))
      const hadFirstScopeDone = steps.some((s) => s.key === 'assess_scope' && s.tone === 'completed')
      const key = runningRetry ? runningRetry.key : hadFirstScopeDone ? `assess_scope_retry_${view.agentStates?.agent2?.resultRevision ?? 2}` : 'assess_scope'
      const title = key === 'assess_scope' ? '관련 문서·계약 근거 검토' : '추가 계약 근거 재검토'
      const partial = view.latestScopeAnalysis?.status === 'ERROR'
      const doneItem: ExecutionStepItem = {
        key,
        title,
        summary: `항목 ${assessmentCount}건 범위 판정 · 인용 근거 ${evidenceCount}건 확인`,
        tone: partial ? 'warning' : 'completed',
        badgeLabel: partial ? '일부 완료' : '완료',
        badgeVariant: partial ? 'warning' : 'success',
        updatedAt: timeLabel,
      }
      steps = upsertStep(steps, doneItem)
      appendLog({
        runLabel: runShortLabelOf(view.runId),
        stageTitle: title,
        eventTitle: doneItem.summary,
        badgeLabel: doneItem.badgeLabel,
        badgeVariant: doneItem.badgeVariant,
        targetLabel: `근거 ${evidenceCount}건`,
        isError: false,
        isRetry: key !== 'assess_scope',
      })
    }

    if (action === 'link_quote') {
      const doneItem: ExecutionStepItem = {
        key: 'link_quote',
        title: '견적 문의 대상 항목 연결',
        summary: '견적 문의 항목과 기능 검토 대상을 연결했습니다',
        tone: 'completed',
        badgeLabel: '완료',
        badgeVariant: 'success',
        updatedAt: timeLabel,
      }
      steps = upsertStep(steps, doneItem)
      appendLog({
        runLabel: runShortLabelOf(view.runId),
        stageTitle: doneItem.title,
        eventTitle: doneItem.summary,
        badgeLabel: '완료',
        badgeVariant: 'success',
        targetLabel: '견적 문의 연결',
        isError: false,
        isRetry: false,
      })
    }

    if (action === 'estimate_impact') {
      const doneItem: ExecutionStepItem = {
        key: 'estimate_impact',
        title: '영향·공수·일정 산정',
        summary: summarizeEstimateImpact(view),
        tone: 'completed',
        badgeLabel: '완료',
        badgeVariant: 'success',
        updatedAt: timeLabel,
      }
      steps = upsertStep(steps, doneItem)
      appendLog({
        runLabel: runShortLabelOf(view.runId),
        stageTitle: doneItem.title,
        eventTitle: doneItem.summary,
        badgeLabel: '완료',
        badgeVariant: 'success',
        targetLabel: view.estimateSummary?.pricing?.rate_card_id ? '단가표 적용' : '범위 내 확인',
        isError: false,
        isRetry: source === 'recalculate',
      })
    }

    if (action === 'draft_documents') {
      // 만약 polling 중 잘못 추측된 running 상태의 estimate_impact가 있으나 실제로는 estimate_impact 없이 직행한 경우 제거
      const pendingImpactIdx = steps.findIndex((s) => s.key === 'estimate_impact' && (s.tone === 'running' || s.tone === 'delayed'))
      if (pendingImpactIdx >= 0) {
        steps.splice(pendingImpactIdx, 1)
      }
      const hadEstimateStep = steps.some((s) => s.key === 'estimate_impact' && s.tone === 'completed')
      const doneItem: ExecutionStepItem = {
        key: 'draft_documents',
        title: hadEstimateStep ? '검토 결과 및 안내 초안 정리' : '검토 결과 및 회신 초안 정리',
        summary: summarizeDocuments(view, !hadEstimateStep),
        tone: 'completed',
        badgeLabel: '완료',
        badgeVariant: 'success',
        updatedAt: timeLabel,
      }
      steps = upsertStep(steps, doneItem)
      appendLog({
        runLabel: runShortLabelOf(view.runId),
        stageTitle: doneItem.title,
        eventTitle: doneItem.summary,
        badgeLabel: '완료',
        badgeVariant: 'success',
        targetLabel: `초안 ${Object.keys(view.documents ?? {}).length}건`,
        isError: false,
        isRetry: false,
      })
    }

    // 서버 상태(agentStates)와 맞춰, 끝난 단계는 완료로 바꾸고 진행 중 표시는 하나만 남긴다
    steps = reconcileStepsWithView(steps, view, timeLabel)

    const isTerminal =
      view.status === 'waiting_final_review' ||
      view.status === 'completed' ||
      view.status === 'waiting_input' ||
      view.status === 'waiting' ||
      view.status === 'error'

    const errorDetail: OrchestrationErrorDetail | null =
      view.status === 'error'
        ? {
            stageTitle: steps.find((s) => s.tone === 'error')?.title || 'Supervisor 실행 단계',
            message: view.reason || '실행 중 오류가 발생했습니다.',
            code: 'RUN_FAILED',
            status: 500,
            retryable: true,
          }
        : null

    if (view.status === 'waiting_final_review' && source !== 'review') {
      appendLog({
        runLabel: runShortLabelOf(view.runId),
        stageTitle: '분석 완료 · 담당자 검토 대기',
        eventTitle: '모든 자동 분석 단계가 완료되어 담당자 검토 대기 상태로 전환되었습니다',
        badgeLabel: '완료',
        badgeVariant: 'success',
        targetLabel: `리비전 #${view.stateRevision}`,
        isError: false,
        isRetry: false,
      })
    } else if (view.status === 'waiting_input') {
      const openCount = (view.questions ?? []).filter(isPendingQuestion).length
      appendLog({
        runLabel: runShortLabelOf(view.runId),
        stageTitle: '담당자 확인 질문 대기',
        eventTitle: `확인 필요 질문 ${openCount}건 발생 · 답변 대기`,
        badgeLabel: '정보 필요',
        badgeVariant: 'warning',
        targetLabel: `질문 ${openCount}건`,
        isError: false,
        isRetry: false,
      })
    } else if (view.status === 'waiting') {
      appendLog({
        runLabel: runShortLabelOf(view.runId),
        stageTitle: '작업 보류',
        eventTitle: view.reason || '담당자 확인을 위해 작업이 보류되었습니다',
        badgeLabel: '보류',
        badgeVariant: 'warning',
        targetLabel: `리비전 #${view.stateRevision}`,
        isError: false,
        isRetry: false,
      })
    }

    emit({
      view,
      notStarted: false,
      steps,
      errorDetail,
      endedAt: isTerminal ? timeLabel : snapshot.endedAt,
    })
  }

  const handleExecutionFailure = (error: unknown) => {
    const timeLabel = formatTimeStamp(nowFn())
    const apiErr = error instanceof ApiError ? error : null
    const message = apiErr ? apiErr.message : errorMessage(error)
    const code = apiErr ? apiErr.code : 'EXECUTION_ERROR'
    const status = apiErr ? apiErr.status : 0
    const retryable = apiErr ? apiErr.retryable !== false : true

    let failingTitle = 'AI 작업 실행'
    const activeIdx = snapshot.steps.findIndex((s) => s.tone === 'running' || s.tone === 'delayed')
    let steps = [...snapshot.steps]
    if (activeIdx >= 0) {
      failingTitle = steps[activeIdx].title
      steps[activeIdx] = {
        ...steps[activeIdx],
        tone: 'error',
        badgeLabel: '실패',
        badgeVariant: 'error',
        summary: message,
        updatedAt: timeLabel,
      }
    } else {
      steps = [
        ...steps,
        {
          key: 'execution_error',
          title: failingTitle,
          summary: message,
          tone: 'error',
          badgeLabel: '실패',
          badgeVariant: 'error',
          updatedAt: timeLabel,
        },
      ]
    }

    const errorDetail: OrchestrationErrorDetail = {
      stageTitle: failingTitle,
      message,
      code,
      status,
      retryable,
    }

    appendLog({
      runLabel: runShortLabelOf(snapshot.view?.runId),
      stageTitle: failingTitle,
      eventTitle: `${failingTitle} 실패 · ${message}`,
      badgeLabel: '실패',
      badgeVariant: 'error',
      targetLabel: code,
      isError: true,
      isRetry: snapshot.attemptCount > 1,
      detail: {
        userMessage: message,
        retryInfo: retryable ? '가능 · 완료된 이전 단계 결과는 서버에서 유지됩니다' : '설정을 확인한 뒤 다시 시도해 주세요',
        diagnosticCode: `${code}${status ? ` (HTTP ${status})` : ''}`,
      },
    })

    emit({
      busy: false,
      steps,
      errorDetail,
      endedAt: timeLabel,
    })
  }

  const runContinuousSteps = async (initialView: OrchestrationView, runEpoch: number) => {
    let current = initialView
    for (let i = 0; i < maxLoopSteps; i++) {
      if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) break
      if (current.status !== 'ready') break

      startStepMonitor(runEpoch)
      try {
        current = await adapter.step(projectId, requestId, current.stateRevision, activeController?.signal)
      } catch (error) {
        if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) return
        // 409 stateRevision 충돌 시 서버 최신 상태를 1회 동기화한다
        if (error instanceof ApiError && error.status === 409) {
          const synced = await adapter.getStatus(projectId, requestId, activeController?.signal)
          if (disposed || runEpoch !== epoch) return
          current = synced
          applyStepResponse(current, 'step')
          continue
        }
        throw error
      } finally {
        stopPolling()
      }

      if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) return
      applyStepResponse(current, 'step')
    }

    // 서버 워커가 외부에서 RUNNING 중일 때는 완료될 때까지 상태 폴링 유지
    if (!disposed && runEpoch === epoch && !snapshot.cancelledByUser && current.status === 'running') {
      startBackgroundRunningWatch(runEpoch)
    }
  }

  const startBackgroundRunningWatch = (runEpoch: number) => {
    stopPolling()
    stepStartedAtMs = nowFn().getTime()
    // 서버(AI 워커)가 실행을 이끈다. 화면을 닫아도 실행은 계속되고, 다시 열면 이 감시가 이어서 상태를 보여 준다.
    // 큐 지연·서버 재시작으로 리비전이 오래 그대로면 이어 실행을 한 번 다시 요청한다.
    let lastRevision = snapshot.view?.stateRevision ?? -1
    let lastChangeAtMs = nowFn().getTime()
    pollTimer = setInterval(() => {
      if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) {
        stopPolling()
        return
      }
      void adapter
        .getStatus(projectId, requestId, activeController?.signal)
        .then((latest) => {
          if (disposed || runEpoch !== epoch) return
          const settledPipeline = isCompletedPipelineStillRunning(latest)
          // Elapsed polls are not evidence of a question or a PM decision.
          // Optional draft confirmations must not stop watching server execution.
          const awaitingInputFallback = settledPipeline && hasOpenQuestions(latest)
          if (awaitingInputFallback) {
            stopPolling()
            const timeLabel = formatTimeStamp(nowFn())
            const steps = reconcileStepsWithView(snapshot.steps, latest, timeLabel, true)
            emit({ view: latest, notStarted: false, steps, endedAt: timeLabel })
            return
          }
          applyPolledStatus(latest)
          if (latest.status !== 'running') {
            stopPolling()
            applyStepResponse(latest, 'step')
            return
          }
          const nowMs = nowFn().getTime()
          if (latest.stateRevision !== lastRevision) {
            lastRevision = latest.stateRevision
            lastChangeAtMs = nowMs
          } else if (nowMs - lastChangeAtMs >= stallThresholdMs) {
            lastChangeAtMs = nowMs
            void adapter.continueRun(projectId, requestId, activeController?.signal).catch(() => {
              /* 다음 주기에 다시 확인한다 */
            })
          }
        })
        .catch(() => {
          /* 일시적 조회 오류 시 다음 주기에 재확인 */
        })
    }, pollIntervalMs)
  }

  /**
   * 변경 요청을 등록하면 서버가 AI 분석을 자동으로 시작하지만, 등록 직후 화면을 열면 실행이 아직 없을 수 있다.
   * 그때 '분석 전'에 멈추지 않도록 잠시 상태를 다시 조회하고, 실행이 생기면 진행 화면으로 이어서 보여 준다.
   */
  const watchForAutoStart = (loadEpoch: number) => {
    stopPolling()
    const deadline = nowFn().getTime() + autoStartWatchMs
    const timer = setInterval(() => {
      if (disposed || loadEpoch !== epoch || snapshot.busy || !snapshot.notStarted || nowFn().getTime() > deadline) {
        clearInterval(timer) // 다른 동작(분석 시작 등)이 시작됐거나 시간이 지났다
        if (pollTimer === timer) pollTimer = null
        return
      }
      void adapter
        .getStatus(projectId, requestId, activeController?.signal)
        .then(() => {
          if (disposed || loadEpoch !== epoch || !snapshot.notStarted) return
          clearInterval(timer)
          if (pollTimer === timer) pollTimer = null
          void loadInitialStatus()
        })
        .catch(() => {
          /* 아직 실행이 없으면(404) 다음 주기에 다시 확인한다 */
        })
    }, pollIntervalMs)
    pollTimer = timer
  }

  const loadInitialStatus = async (): Promise<OrchestrationView | null> => {
    disposed = false
    if (snapshot.busy) return snapshot.view
    const loadEpoch = ++epoch
    activeController?.abort()
    activeController = new AbortController()
    emit({ loadingInitial: true })

    try {
      const view = await adapter.getStatus(projectId, requestId, activeController.signal)
      if (disposed || loadEpoch !== epoch) return null
      // 다른 화면에서 시작한 재분석이 진행 중이면(영향 산정 결과가 낡음) 재분석 진행 화면으로 이어서 보여 준다
      if (view.status === 'running' && view.agentStates?.agent3?.stale) reanalyzing = true
      const timeLabel = formatTimeStamp(nowFn())
      const hydrated = hydrateStepsFromView(view, timeLabel)

      // 동일 runId에 세션 중 관측된 단계(예: link_quote 등)가 있으면 보존하며 병합
      const mergedSteps = cached?.runId === view.runId && cached.steps.length > 0
        ? reconcileStepsWithView(cached.steps, view, timeLabel)
        : hydrated

      const errorDetail: OrchestrationErrorDetail | null =
        view.status === 'error'
          ? {
              stageTitle: mergedSteps.find((s) => s.tone === 'error')?.title || 'AI 작업 실행',
              message: view.reason || '실행 중 오류가 발생했습니다.',
              code: 'RUN_FAILED',
              status: 500,
              retryable: true,
            }
          : null

      const immediateWaitingInput = isCompletedPipelineStillRunning(view) && hasOpenQuestions(view)
      emit({
        loadingInitial: false,
        notStarted: false,
        view,
        steps: mergedSteps,
        errorDetail,
        startedAt: snapshot.startedAt || timeLabel,
        endedAt: ['waiting_final_review', 'completed', 'error'].includes(view.status) || immediateWaitingInput
          ? snapshot.endedAt || timeLabel
          : null,
      })

      if (view.status === 'running' && !immediateWaitingInput) {
        startBackgroundRunningWatch(loadEpoch)
      }
      return view
    } catch (error) {
      if (disposed || loadEpoch !== epoch) return null
      if (error instanceof ApiError && error.status === 404) {
        if (cached?.view) {
          emit({
            loadingInitial: false,
            notStarted: false,
            view: cached.view,
            steps: cached.steps,
            errorDetail: null,
          })
          return cached.view
        }
        emit({
          loadingInitial: false,
          notStarted: true,
          view: null,
          steps: [],
          errorDetail: null,
        })
        if (!options.shouldWatchAutoStart) watchForAutoStart(loadEpoch)
        else void options.shouldWatchAutoStart().catch(() => true).then((watch) => {
          if (watch && !disposed && loadEpoch === epoch) watchForAutoStart(loadEpoch)
        })
        return null
      }
      handleExecutionFailure(error)
      emit({ loadingInitial: false })
      return null
    }
  }

  const start = async (rateCardId?: string | null): Promise<OrchestrationView | null> => {
    disposed = false
    if (snapshot.busy) return snapshot.view
    const runEpoch = ++epoch
    activeController?.abort()
    activeController = new AbortController()
    const timeLabel = formatTimeStamp(nowFn())

    const initialStep: ExecutionStepItem = {
      key: 'accepted',
      title: '작업 요청 접수',
      summary: 'Supervisor 실행 세션을 준비하고 있습니다',
      tone: 'running',
      badgeLabel: '진행 중',
      badgeVariant: 'info',
      updatedAt: timeLabel,
    }

    appendLog({
      runLabel: runShortLabelOf(snapshot.view?.runId),
      stageTitle: '작업 요청 접수',
      eventTitle: 'AI 요청 분석을 시작했습니다',
      badgeLabel: '진행 중',
      badgeVariant: 'info',
      targetLabel: requestId.slice(0, 8),
      isError: false,
      isRetry: false,
    })

    emit({
      loadingInitial: false,
      notStarted: false,
      busy: true,
      cancelledByUser: false,
      errorDetail: null,
      delayDismissed: false,
      elapsedSec: 0,
      attemptCount: 1,
      startedAt: timeLabel,
      endedAt: null,
      steps: [initialStep],
    })

    startStepMonitor(runEpoch)
    try {
      const firstView = await adapter.startStepMode(projectId, requestId, rateCardId, activeController.signal)
      stopPolling()
      if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) return null
      applyStepResponse(firstView, 'start')
      await runContinuousSteps(firstView, runEpoch)
      if (!disposed && runEpoch === epoch) emit({ busy: false })
      return snapshot.view
    } catch (error) {
      stopPolling()
      if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) return null
      handleExecutionFailure(error)
      return null
    }
  }

  const resume = async (): Promise<OrchestrationView | null> => {
    disposed = false
    if (snapshot.busy) return snapshot.view
    if (!snapshot.view) return start()

    const runEpoch = ++epoch
    activeController?.abort()
    activeController = new AbortController()
    const timeLabel = formatTimeStamp(nowFn())
    const nextAttempt = snapshot.attemptCount + 1
    const revision = snapshot.view.stateRevision
    const opKey = `resume:${revision}`
    const operationId = getOperationId(opKey)

    // 실패/취소 단계를 다시 진행 중으로 표시하되 이전 완료 단계(✓)는 모두 그대로 보존한다
    const steps = snapshot.steps
      .filter((s) => s.key !== 'waiting_hold' && s.key !== 'run_error' && s.key !== 'execution_error')
      .map((step) =>
        step.tone === 'error' || step.tone === 'cancelled'
          ? {
              ...step,
              tone: 'running' as const,
              badgeLabel: '진행 중',
              badgeVariant: 'info' as const,
              summary: '실패한 단계부터 다시 시도하고 있습니다',
              updatedAt: timeLabel,
            }
          : step,
      )

    appendLog({
      runLabel: runShortLabelOf(snapshot.view.runId),
      stageTitle: '실패 단계 재시도',
      eventTitle: `${nextAttempt}번째 시도를 시작했습니다`,
      badgeLabel: `재시도 중 · ${nextAttempt}번째 시도`,
      badgeVariant: 'info',
      targetLabel: `리비전 #${revision}`,
      isError: false,
      isRetry: true,
    })

    emit({
      busy: true,
      cancelledByUser: false,
      errorDetail: null,
      delayDismissed: false,
      elapsedSec: 0,
      attemptCount: nextAttempt,
      endedAt: null,
      steps,
    })

    startStepMonitor(runEpoch)
    try {
      const resumed = await adapter.resume(
        projectId,
        requestId,
        { expectedStateRevision: revision, operationId },
        activeController.signal,
      )
      clearOperationId(opKey)
      stopPolling()
      if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) return null
      applyStepResponse(resumed, 'resume')
      await runContinuousSteps(resumed, runEpoch)
      if (!disposed && runEpoch === epoch) emit({ busy: false })
      return snapshot.view
    } catch (error) {
      stopPolling()
      if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) return null
      const latest = await adapter.getStatus(projectId, requestId, activeController.signal).catch(() => null)
      if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) return null
      if (latest && latest.runId === snapshot.view?.runId && latest.stateRevision > revision) {
        clearOperationId(opKey)
        applyStepResponse(latest, 'resume')
        await runContinuousSteps(latest, runEpoch)
        if (!disposed && runEpoch === epoch) emit({ busy: false })
        return snapshot.view
      }
      handleExecutionFailure(error)
      return null
    }
  }

  /** 'AI 재분석': 서버가 영향 산정부터 다시 실행하도록 요청하고, 끝날 때까지 상태를 조회한다 */
  const reanalyze = async (): Promise<OrchestrationView | null> => {
    disposed = false
    if (snapshot.busy) return snapshot.view
    const runEpoch = ++epoch
    activeController?.abort()
    activeController = new AbortController()
    reanalyzing = true
    emit({ busy: true, cancelledByUser: false, errorDetail: null, endedAt: null, steps: snapshot.steps })
    try {
      const view = await adapter.reanalyze(projectId, requestId, activeController.signal)
      if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) return null
      applyStepResponse(view, 'resume')
      await runContinuousSteps(view, runEpoch)
      if (!disposed && runEpoch === epoch) emit({ busy: false })
      return snapshot.view
    } catch (error) {
      stopPolling()
      if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) return null
      // 이미 재분석이 진행 중이면(409) 실패로 보이지 않게 하고, 진행 중인 실행을 이어서 보여 준다
      if (error instanceof ApiError && error.status === 409) {
        const latest = await adapter.getStatus(projectId, requestId, activeController?.signal).catch(() => null)
        if (latest && !disposed && runEpoch === epoch) {
          applyStepResponse(latest, 'resume')
          await runContinuousSteps(latest, runEpoch)
          if (!disposed && runEpoch === epoch) emit({ busy: false })
          return snapshot.view
        }
      }
      handleExecutionFailure(error)
      return null
    }
  }

  const continueAfterAnswer = async (view: OrchestrationView): Promise<OrchestrationView | null> => {
    disposed = false
    if (snapshot.busy) {
      if (snapshot.view?.runId === view.runId && view.stateRevision >= snapshot.view.stateRevision) applyStepResponse(view, 'resume')
      return snapshot.view
    }
    const runEpoch = ++epoch
    activeController?.abort()
    activeController = new AbortController()
    emit({ busy: true, cancelledByUser: false, errorDetail: null, endedAt: null })
    try {
      applyStepResponse(view, 'resume')
      await runContinuousSteps(view, runEpoch)
      if (!disposed && runEpoch === epoch) emit({ busy: false })
      return snapshot.view
    } catch (error) {
      stopPolling()
      if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) return null
      handleExecutionFailure(error)
      return null
    }
  }

  const recalculate = async (reason = 'AI 작업 산정 규칙 재계산', rateCardId?: string | null): Promise<OrchestrationView | null> => {
    disposed = false
    if (snapshot.busy) return snapshot.view
    const runEpoch = ++epoch
    activeController?.abort()
    activeController = new AbortController()
    const timeLabel = formatTimeStamp(nowFn())

    // Agent 1·2 완료 단계는 유지하고 Agent 3 산정 이후 단계만 재실행 준비로 갱신
    const preserved = snapshot.steps.filter(
      (s) => !['estimate_impact', 'draft_documents', 'waiting_final_review', 'completed'].includes(s.key),
    )
    const nextSteps = upsertStep(preserved, {
      key: 'estimate_impact',
      title: '영향·공수·일정 산정',
      summary: '최신 단가표 및 기준선으로 공수·금액을 재계산하고 있습니다',
      tone: 'running',
      badgeLabel: '진행 중',
      badgeVariant: 'info',
      updatedAt: timeLabel,
    })

    appendLog({
      runLabel: runShortLabelOf(snapshot.view?.runId),
      stageTitle: '영향·공수·일정 산정',
      eventTitle: reason,
      badgeLabel: '진행 중',
      badgeVariant: 'info',
      targetLabel: '산정 재계산',
      isError: false,
      isRetry: true,
    })

    emit({
      busy: true,
      cancelledByUser: false,
      errorDetail: null,
      delayDismissed: false,
      elapsedSec: 0,
      endedAt: null,
      steps: nextSteps,
    })

    startStepMonitor(runEpoch)
    try {
      const updated = await adapter.recalculateStepMode(projectId, requestId, reason, rateCardId, activeController.signal)
      stopPolling()
      if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) return null
      applyStepResponse(updated, 'recalculate')
      await runContinuousSteps(updated, runEpoch)
      if (!disposed && runEpoch === epoch) emit({ busy: false })
      return snapshot.view
    } catch (error) {
      stopPolling()
      if (disposed || runEpoch !== epoch || snapshot.cancelledByUser) return null
      handleExecutionFailure(error)
      return null
    }
  }

  const submitFinalReview = async (decision: 'approve' | 'hold' | 'reject'): Promise<OrchestrationView> => {
    if (!snapshot.view) throw new Error('검토할 실행 결과가 없습니다.')
    const revision = snapshot.view.stateRevision
    const opKey = `review:${revision}:${decision}`
    const operationId = getOperationId(opKey)

    const updated = await adapter.review(projectId, requestId, {
      expectedStateRevision: revision,
      operationId,
      decision,
    })
    clearOperationId(opKey)
    if (!disposed) {
      const label = decision === 'approve' ? '최종 검토 승인' : decision === 'hold' ? '검토 보류' : '검토 반려'
      appendLog({
        runLabel: runShortLabelOf(updated.runId),
        stageTitle: label,
        eventTitle: `담당자가 '${label}' 결정을 저장했습니다`,
        badgeLabel: decision === 'approve' ? '완료' : '보류',
        badgeVariant: decision === 'approve' ? 'success' : 'warning',
        targetLabel: `리비전 #${updated.stateRevision}`,
        isError: false,
        isRetry: false,
      })
      applyStepResponse(updated, 'review')
    }
    return updated
  }

  const dismissDelay = () => {
    if (disposed) return
    const steps = snapshot.steps.map((step) =>
      step.tone === 'delayed'
        ? {
            ...step,
            tone: 'running' as const,
            badgeLabel: '진행 중',
            badgeVariant: 'info' as const,
            summary: '계속 서버 응답을 기다리고 있습니다',
          }
        : step,
    )
    emit({ delayDismissed: true, steps })
  }

  const confirmCancel = () => {
    if (disposed) return
    epoch++
    stopPolling()
    activeController?.abort()
    const timeLabel = formatTimeStamp(nowFn())
    const steps = snapshot.steps.map((step) =>
      step.tone === 'running' || step.tone === 'delayed'
        ? {
            ...step,
            tone: 'cancelled' as const,
            badgeLabel: '취소됨',
            badgeVariant: 'neutral' as const,
            summary: '사용자 취소 요청으로 다음 단계 자동 진행을 중단했습니다',
            updatedAt: timeLabel,
          }
        : step,
    )
    appendLog({
      runLabel: runShortLabelOf(snapshot.view?.runId),
      stageTitle: '작업 취소 요청',
      eventTitle: '사용자가 연속 실행 중단을 요청했습니다',
      badgeLabel: '취소됨',
      badgeVariant: 'neutral',
      targetLabel: requestId.slice(0, 8),
      isError: false,
      isRetry: false,
    })
    emit({
      busy: false,
      cancelledByUser: true,
      steps,
      endedAt: timeLabel,
    })
  }

  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  const getSnapshot = () => snapshot

  const dispose = () => {
    disposed = true
    epoch++
    stopPolling()
    activeController?.abort()
    listeners.clear()
  }

  const syncDomainFallback = (fallbackView: OrchestrationView) => {
    if (disposed) return
    if (snapshot.view && snapshot.view.runId && !snapshot.view.runId.startsWith('legacy-')) return
    if (snapshot.busy) return
    const timeLabel = formatTimeStamp(nowFn())
    const hydrated = hydrateStepsFromView(fallbackView, timeLabel)
    emit({
      loadingInitial: false,
      notStarted: false,
      view: fallbackView,
      steps: hydrated,
      errorDetail: null,
      startedAt: snapshot.startedAt || timeLabel,
      endedAt: ['waiting_final_review', 'completed', 'error'].includes(fallbackView.status)
        ? snapshot.endedAt || timeLabel
        : null,
    })
    syncCache()
  }

  return {
    subscribe,
    getSnapshot,
    loadInitialStatus,
    syncDomainFallback,
    start,
    resume,
    continueAfterAnswer,
    reanalyze,
    recalculate,
    submitFinalReview,
    dismissDelay,
    confirmCancel,
    dispose,
  }
}

export type OrchestrationRunner = ReturnType<typeof createOrchestrationRunner>
