import { ApiError } from '../../../shared/api/client'
import { isSyntheticRunView } from './syntheticView'
import { createContinuationRecovery } from './orchestrationRecovery'
import {
  getOrchestrationProgress,
  getOrchestrationStatus,
  recalculateOrchestrationStepMode,
  resumeOrchestration,
  continueOrchestration,
  reanalyzeOrchestration,
  reviewOrchestration,
  startOrchestrationStepMode,
  stepOrchestration,
  type OrchestrationView,
  type ProgressEventDto,
} from '../api/workflow'
import {
  clearOrchestrationSessionCache,
  getOrchestrationSessionCache,
  setOrchestrationSessionCache,
} from './orchestrationCache'
import { createOrchestrationPoller } from './orchestrationPolling'
import { createProgressDisplayController } from './progressDisplay'
import {
  deriveScreenVariant,
  formatTimeStamp,
  hasOpenQuestions,
  hydrateStepsFromView,
  isCompletedPipelineStillRunning,
  reconcileStepsWithView,
  runShortLabelOf,
} from './orchestrationSteps'
import {
  applyStepResponseTransition,
  buildErrorDetailFromView,
  buildFailureTransition,
  dismissDelayedSteps,
  filterReanalysisSteps,
  markStepsCancelled,
  prepareRecalculateSteps,
  prepareResumeSteps,
  prependLogs,
  type NewLogInput,
  type StepTransitionSource,
} from './orchestrationTransitions'
import type {
  ExecutionStepItem,
  OrchestrationApiAdapter,
  OrchestrationRunnerOptions,
  OrchestrationRunnerSnapshot,
} from './orchestrationTypes'

export { clearOrchestrationSessionCache }

/** 'AI 분석 시작' 버튼이 부를 명령: 서버 실행이 있으면 재분석, 없거나 임시 실행이면 처음 시작 (#108) */
export const analysisCommand = (view: Pick<OrchestrationView, 'runId'> | null): 'start' | 'reanalyze' =>
  view && !isSyntheticRunView(view) ? 'reanalyze' : 'start'

const defaultAdapter: OrchestrationApiAdapter = {
  getStatus: getOrchestrationStatus,
  getProgress: getOrchestrationProgress,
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

  const cached = useCache ? getOrchestrationSessionCache(cacheKey) : undefined

  let disposed = false
  let epoch = 0
  let reanalyzing = false
  let activeController: AbortController | null = null
  const listeners = new Set<() => void>()
  const operationIds = new Map<string, string>()
  let progressRunId: string | null = cached?.view?.runId ?? null
  let progressLastSeq = 0
  const seenProgressIds = new Set<string>()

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
    endedAt: cached?.endedAt ?? null,
    elapsedSec: 0,
    delayDismissed: false,
    cancelledByUser: cached?.cancelledByUser ?? false,
    errorDetail: cached?.errorDetail ?? null,
    logs: cached?.logs ? [...cached.logs] : [],
    progressEvents: [],
  }

  const syncCache = () => {
    if (!useCache || disposed) return
    setOrchestrationSessionCache(cacheKey, {
      runId: snapshot.view?.runId ?? cached?.runId ?? null,
      view: snapshot.view ?? cached?.view ?? null,
      steps: snapshot.steps,
      logs: snapshot.logs,
      attemptCount: snapshot.attemptCount,
      endedAt: snapshot.endedAt,
      cancelledByUser: snapshot.cancelledByUser,
      errorDetail: snapshot.errorDetail,
    })
  }

  const progressController = createProgressDisplayController({
    now: () => nowFn().getTime(),
    onChange: () => {
      if (disposed) return
      const updatedSteps = progressController.applyToSteps(snapshot.steps)
      if (updatedSteps === snapshot.steps) return
      snapshot = { ...snapshot, steps: updatedSteps }
      syncCache()
      listeners.forEach((listener) => listener())
    },
  })

  const emit = (patch: Partial<OrchestrationRunnerSnapshot>) => {
    if (disposed) return
    if (reanalyzing) {
      // 재분석 요청 직후에는 이전 결과(최종 검토 대기 등)가 남아 있으므로, 서버가 새로 준 상태로만 종료를 판단한다
      const status = patch.view?.status
      if (status && status !== 'running' && status !== 'ready') {
        reanalyzing = false
      } else if (patch.steps) {
        patch = { ...patch, steps: filterReanalysisSteps(patch.steps, nowFn()) }
      }
    }
    const next = { ...snapshot, ...patch }
    if (patch.view !== undefined || patch.steps !== undefined) {
      progressController.ingest(next.view, next.steps)
      next.steps = progressController.applyToSteps(next.steps)
    }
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

  const appendLogs = (entries: NewLogInput[]) => {
    if (entries.length === 0) return
    snapshot = { ...snapshot, logs: prependLogs(snapshot.logs, entries, nowFn()) }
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

  const isStaleEpoch = (runEpoch: number) => disposed || runEpoch !== epoch

  const applyStepResponse = (view: OrchestrationView, source: StepTransitionSource) => {
    const result = applyStepResponseTransition({
      steps: snapshot.steps,
      endedAt: snapshot.endedAt,
      view,
      source,
      now: nowFn(),
    })
    appendLogs(result.newLogs)
    emit({
      view,
      notStarted: false,
      steps: result.steps,
      errorDetail: result.errorDetail,
      endedAt: result.endedAt,
    })
  }

  const handleExecutionFailure = (error: unknown) => {
    const failure = buildFailureTransition({
      steps: snapshot.steps,
      runId: snapshot.view?.runId,
      attemptCount: snapshot.attemptCount,
      error,
      now: nowFn(),
    })
    appendLogs([failure.logEntry])
    emit({
      busy: false,
      steps: failure.steps,
      errorDetail: failure.errorDetail,
      endedAt: failure.endedAt,
    })
  }

  const recoverContinuation = createContinuationRecovery({
    request: (signal) => adapter.continueRun(projectId, requestId, signal),
    signal: () => activeController?.signal,
    now: () => nowFn().getTime(),
    isCurrent: (view, runEpoch) => !isStaleEpoch(runEpoch) && !snapshot.cancelledByUser
      && view.runId === snapshot.view?.runId && view.stateRevision >= (snapshot.view?.stateRevision ?? -1),
  })

  const appendProgressEvents = (runId: string, events: ProgressEventDto[], lastSeq: number) => {
    if (disposed) return
    if (progressRunId !== runId) {
      progressRunId = runId
      progressLastSeq = 0
      seenProgressIds.clear()
      snapshot = { ...snapshot, progressEvents: [] }
    }
    const fresh = events.filter((ev) => !seenProgressIds.has(ev.eventId))
    if (fresh.length === 0) {
      progressLastSeq = Math.max(progressLastSeq, lastSeq)
      return
    }
    fresh.forEach((ev) => seenProgressIds.add(ev.eventId))
    progressLastSeq = Math.max(progressLastSeq, lastSeq, fresh[fresh.length - 1].seq)
    const merged = [...(snapshot.progressEvents ?? []), ...fresh].sort((a, b) => a.seq - b.seq)
    progressController.ingestEvents(snapshot.view, fresh, snapshot.steps)
    const updatedSteps = progressController.applyToSteps(snapshot.steps)
    snapshot = { ...snapshot, progressEvents: merged, steps: updatedSteps }
    syncCache()
    listeners.forEach((listener) => listener())
  }

  const poller = createOrchestrationPoller({
    projectId,
    requestId,
    adapter,
    pollIntervalMs,
    delayThresholdMs,
    stallThresholdMs,
    autoStartWatchMs,
    nowFn,
    isStaleEpoch,
    getSnapshot: () => snapshot,
    getSignal: () => activeController?.signal,
    emit,
    onStepResponse: applyStepResponse,
    onProgressEvents: appendProgressEvents,
    getLastProgressSeq: (runId) => (progressRunId === runId ? progressLastSeq : 0),
    recoverContinuation,
    onAutoStartDetected: () => {
      void loadInitialStatus()
    },
  })

  const runContinuousSteps = async (initialView: OrchestrationView, runEpoch: number) => {
    let current = initialView
    for (let i = 0; i < maxLoopSteps; i++) {
      if (isStaleEpoch(runEpoch) || snapshot.cancelledByUser) break
      if (current.status !== 'ready') break

      poller.startStepMonitor(runEpoch)
      try {
        current = await adapter.step(projectId, requestId, current.stateRevision, activeController?.signal)
      } catch (error) {
        if (isStaleEpoch(runEpoch) || snapshot.cancelledByUser) return
        // 409 stateRevision 충돌 시 서버 최신 상태를 1회 동기화한다
        if (error instanceof ApiError && error.status === 409) {
          const synced = await adapter.getStatus(projectId, requestId, activeController?.signal)
          if (isStaleEpoch(runEpoch)) return
          current = synced
          applyStepResponse(current, 'step')
          continue
        }
        throw error
      } finally {
        poller.stopPolling()
      }

      if (isStaleEpoch(runEpoch) || snapshot.cancelledByUser) return
      applyStepResponse(current, 'step')
    }

    // 서버 워커가 외부에서 RUNNING 중일 때는 완료될 때까지 상태 폴링 유지
    if (!isStaleEpoch(runEpoch) && !snapshot.cancelledByUser && current.status === 'running') {
      poller.startBackgroundRunningWatch(runEpoch)
    }
  }

  const beginEpoch = (): number => {
    disposed = false
    const runEpoch = ++epoch
    activeController?.abort()
    activeController = new AbortController()
    return runEpoch
  }

  const executeRunCommand = async (params: {
    source: StepTransitionSource
    monitorStep?: boolean
    prepare?: () => void
    invoke: (signal: AbortSignal) => Promise<OrchestrationView>
    onRecoverError?: (error: unknown, signal: AbortSignal) => Promise<OrchestrationView | null>
  }): Promise<OrchestrationView | null> => {
    disposed = false
    if (snapshot.busy) return snapshot.view
    const runEpoch = beginEpoch()
    const controller = activeController!

    params.prepare?.()
    if (params.monitorStep) poller.startStepMonitor(runEpoch)

    try {
      const view = await params.invoke(controller.signal)
      poller.stopPolling()
      if (isStaleEpoch(runEpoch) || snapshot.cancelledByUser) return null
      applyStepResponse(view, params.source)
      await runContinuousSteps(view, runEpoch)
      if (!isStaleEpoch(runEpoch)) emit({ busy: false })
      return snapshot.view
    } catch (error) {
      poller.stopPolling()
      if (isStaleEpoch(runEpoch) || snapshot.cancelledByUser) return null
      if (params.onRecoverError) {
        const recovered = await params.onRecoverError(error, controller.signal)
        if (isStaleEpoch(runEpoch) || snapshot.cancelledByUser) return null
        if (recovered) {
          applyStepResponse(recovered, params.source)
          await runContinuousSteps(recovered, runEpoch)
          if (!isStaleEpoch(runEpoch)) emit({ busy: false })
          return snapshot.view
        }
      }
      handleExecutionFailure(error)
      return null
    }
  }

  const loadInitialStatus = async (): Promise<OrchestrationView | null> => {
    disposed = false
    if (snapshot.busy) return snapshot.view
    const loadEpoch = beginEpoch()
    const signal = activeController!.signal
    emit({ loadingInitial: true })

    try {
      const view = await adapter.getStatus(projectId, requestId, signal)
      if (isStaleEpoch(loadEpoch)) return null
      // 다른 화면에서 시작한 재분석이 진행 중이면(영향 산정 결과가 낡음) 재분석 진행 화면으로 이어서 보여 준다
      if (view.status === 'running' && view.agentStates?.agent3?.stale) reanalyzing = true
      const timeLabel = formatTimeStamp(nowFn())
      const hydrated = hydrateStepsFromView(view, timeLabel)

      // 동일 runId에 세션 중 관측된 단계(예: link_quote 등)가 있으면 보존하며 병합
      const mergedSteps =
        cached?.runId === view.runId && cached.steps.length > 0
          ? reconcileStepsWithView(cached.steps, view, timeLabel)
          : hydrated

      const immediateWaitingInput = isCompletedPipelineStillRunning(view) && hasOpenQuestions(view)
      emit({
        loadingInitial: false,
        notStarted: false,
        view,
        steps: mergedSteps,
        errorDetail: buildErrorDetailFromView(view, mergedSteps, 'AI 작업 실행'),
        endedAt:
          ['waiting_final_review', 'completed', 'error'].includes(view.status) || immediateWaitingInput
            ? snapshot.endedAt || timeLabel
            : null,
      })

      if (adapter.getProgress && view.runId) {
        const getProgress = adapter.getProgress
        void (async () => {
          let afterSeq = 0
          while (!isStaleEpoch(loadEpoch)) {
            const res = await getProgress(projectId, requestId, afterSeq, signal)
            if (isStaleEpoch(loadEpoch) || res.runId !== view.runId || !res.events?.length || res.lastSeq <= afterSeq) return
            appendProgressEvents(view.runId, res.events, res.lastSeq)
            afterSeq = res.lastSeq
            if (res.events.length < 500) return
          }
        })().catch(() => {})
      }
      if (view.status === 'ready' && !view.reason && !hasOpenQuestions(view) && !snapshot.cancelledByUser) {
        const continued = await recoverContinuation(view, loadEpoch)
        if (isStaleEpoch(loadEpoch)) return null
        if (continued) applyStepResponse(continued, 'step')
        if (!continued || ['running', 'ready'].includes(continued.status)) poller.startBackgroundRunningWatch(loadEpoch)
      } else if (view.status === 'running' && !immediateWaitingInput) {
        poller.startBackgroundRunningWatch(loadEpoch)
      }
      return snapshot.view
    } catch (error) {
      if (isStaleEpoch(loadEpoch)) return null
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
        if (!options.shouldWatchAutoStart) poller.watchForAutoStart(loadEpoch)
        else void options.shouldWatchAutoStart().catch(() => true).then((watch) => {
          if (watch && !disposed && loadEpoch === epoch) poller.watchForAutoStart(loadEpoch)
        })
        return null
      }
      handleExecutionFailure(error)
      emit({ loadingInitial: false })
      return null
    }
  }

  const start = async (rateCardId?: string | null): Promise<OrchestrationView | null> =>
    executeRunCommand({
      source: 'start',
      monitorStep: true,
      prepare: () => {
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
        appendLogs([
          {
            runLabel: runShortLabelOf(snapshot.view?.runId),
            stageTitle: '작업 요청 접수',
            eventTitle: 'AI 요청 분석을 시작했습니다',
            badgeLabel: '진행 중',
            badgeVariant: 'info',
            targetLabel: requestId.slice(0, 8),
            isError: false,
            isRetry: false,
          },
        ])
        emit({
          loadingInitial: false,
          notStarted: false,
          busy: true,
          cancelledByUser: false,
          errorDetail: null,
          delayDismissed: false,
          elapsedSec: 0,
          attemptCount: 1,
          endedAt: null,
          steps: [initialStep],
        })
      },
      invoke: (signal) => adapter.startStepMode(projectId, requestId, rateCardId, signal),
    })

  const resume = async (): Promise<OrchestrationView | null> => {
    if (!snapshot.view) return start()
    const revision = snapshot.view.stateRevision
    const opKey = `resume:${revision}`
    const operationId = getOperationId(opKey)

    return executeRunCommand({
      source: 'resume',
      monitorStep: true,
      prepare: () => {
        const nextAttempt = snapshot.attemptCount + 1
        appendLogs([
          {
            runLabel: runShortLabelOf(snapshot.view?.runId),
            stageTitle: '실패 단계 재시도',
            eventTitle: `${nextAttempt}번째 시도를 시작했습니다`,
            badgeLabel: `재시도 중 · ${nextAttempt}번째 시도`,
            badgeVariant: 'info',
            targetLabel: `리비전 #${revision}`,
            isError: false,
            isRetry: true,
          },
        ])
        emit({
          busy: true,
          cancelledByUser: false,
          errorDetail: null,
          delayDismissed: false,
          elapsedSec: 0,
          attemptCount: nextAttempt,
          endedAt: null,
          steps: prepareResumeSteps(snapshot.steps, nowFn()),
        })
      },
      invoke: async (signal) => {
        const resumed = await adapter.resume(
          projectId,
          requestId,
          { expectedStateRevision: revision, operationId },
          signal,
        )
        clearOperationId(opKey)
        return resumed
      },
      onRecoverError: async (_error, signal) => {
        const latest = await adapter.getStatus(projectId, requestId, signal).catch(() => null)
        if (latest && latest.runId === snapshot.view?.runId && latest.stateRevision > revision) {
          clearOperationId(opKey)
          return latest
        }
        return null
      },
    })
  }

  /** 'AI 재분석': 서버가 영향 산정부터 다시 실행하도록 요청하고, 끝날 때까지 상태를 조회한다 */
  const reanalyze = async (): Promise<OrchestrationView | null> =>
    executeRunCommand({
      source: 'resume',
      prepare: () => {
        reanalyzing = true
        emit({ busy: true, cancelledByUser: false, errorDetail: null, endedAt: null, steps: snapshot.steps })
      },
      invoke: (signal) => adapter.reanalyze(projectId, requestId, signal),
      onRecoverError: async (error, signal) => {
        // 이미 재분석이 진행 중이면(409) 실패로 보이지 않게 하고, 진행 중인 실행을 이어서 보여 준다
        if (error instanceof ApiError && error.status === 409) {
          return adapter.getStatus(projectId, requestId, signal).catch(() => null)
        }
        return null
      },
    })

  const continueAfterAnswer = async (view: OrchestrationView): Promise<OrchestrationView | null> => {
    disposed = false
    if (snapshot.busy) {
      if (snapshot.view?.runId === view.runId && view.stateRevision >= snapshot.view.stateRevision) {
        applyStepResponse(view, 'resume')
      }
      return snapshot.view
    }
    return executeRunCommand({
      source: 'resume',
      prepare: () => {
        emit({ busy: true, cancelledByUser: false, errorDetail: null, endedAt: null })
      },
      invoke: async () => view,
    })
  }

  const recalculate = async (reason = 'AI 작업 산정 규칙 재계산', rateCardId?: string | null, preserveRateCard = false): Promise<OrchestrationView | null> =>
    executeRunCommand({
      source: 'recalculate',
      monitorStep: true,
      prepare: () => {
        appendLogs([
          {
            runLabel: runShortLabelOf(snapshot.view?.runId),
            stageTitle: '영향·공수·일정 산정',
            eventTitle: reason,
            badgeLabel: '진행 중',
            badgeVariant: 'info',
            targetLabel: '산정 재계산',
            isError: false,
            isRetry: true,
          },
        ])
        emit({
          busy: true,
          cancelledByUser: false,
          errorDetail: null,
          delayDismissed: false,
          elapsedSec: 0,
          endedAt: null,
          steps: prepareRecalculateSteps(snapshot.steps, nowFn()),
        })
      },
      invoke: (signal) => adapter.recalculateStepMode(projectId, requestId, reason, rateCardId, signal,
        preserveRateCard ? snapshot.view?.stateRevision : undefined),
      onRecoverError: async (error, signal) => {
        if (!preserveRateCard || !(error instanceof ApiError) || error.status !== 409) return null
        const latest = await adapter.getStatus(projectId, requestId, signal).catch(() => null)
        return latest && latest.runId === snapshot.view?.runId && latest.stateRevision > snapshot.view.stateRevision
          ? latest : null
      },
    })

  /** latest: 직전에 산정을 고쳐 리비전이 올라갔을 수 있으면 서버의 최신 리비전으로 승인한다 */
  const submitFinalReview = async (decision: 'approve' | 'hold' | 'reject', options: { latest?: boolean } = {}): Promise<OrchestrationView> => {
    if (!snapshot.view) throw new Error('검토할 실행 결과가 없습니다.')
    const revision = options.latest
      ? (await adapter.getStatus(projectId, requestId)).stateRevision
      : snapshot.view.stateRevision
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
      appendLogs([
        {
          runLabel: runShortLabelOf(updated.runId),
          stageTitle: label,
          eventTitle: `담당자가 '${label}' 결정을 저장했습니다`,
          badgeLabel: decision === 'approve' ? '완료' : '보류',
          badgeVariant: decision === 'approve' ? 'success' : 'warning',
          targetLabel: `리비전 #${updated.stateRevision}`,
          isError: false,
          isRetry: false,
        },
      ])
      applyStepResponse(updated, 'review')
    }
    return updated
  }

  const dismissDelay = () => {
    if (disposed) return
    emit({ delayDismissed: true, steps: dismissDelayedSteps(snapshot.steps) })
  }

  const confirmCancel = () => {
    if (disposed) return
    epoch++
    poller.stopPolling()
    activeController?.abort()
    const now = nowFn()
    appendLogs([
      {
        runLabel: runShortLabelOf(snapshot.view?.runId),
        stageTitle: '작업 취소 요청',
        eventTitle: '사용자가 연속 실행 중단을 요청했습니다',
        badgeLabel: '취소됨',
        badgeVariant: 'neutral',
        targetLabel: requestId.slice(0, 8),
        isError: false,
        isRetry: false,
      },
    ])
    emit({
      busy: false,
      cancelledByUser: true,
      steps: markStepsCancelled(snapshot.steps, now),
      endedAt: formatTimeStamp(now),
    })
  }

  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  const getSnapshot = () => snapshot

  /** 화면이 숨었거나 더 바뀔 일이 없을 때 상태 감시만 멈춘다. 구독은 그대로이고, loadInitialStatus로 다시 시작한다 */
  const stopWatching = () => {
    if (snapshot.busy) return
    epoch++
    poller.stopPolling()
  }

  const dispose = () => {
    disposed = true
    epoch++
    progressController.dispose()
    poller.stopPolling()
    activeController?.abort()
    listeners.clear()
  }

  const syncDomainFallback = (fallbackView: OrchestrationView) => {
    if (disposed) return
    if (snapshot.view && snapshot.view.runId && !isSyntheticRunView(snapshot.view)) return
    if (snapshot.busy) return
    const timeLabel = formatTimeStamp(nowFn())
    const hydrated = hydrateStepsFromView(fallbackView, timeLabel)
    emit({
      loadingInitial: false,
      notStarted: false,
      view: fallbackView,
      steps: hydrated,
      errorDetail: null,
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
    stopWatching,
    dispose,
  }
}

export type OrchestrationRunner = ReturnType<typeof createOrchestrationRunner>
