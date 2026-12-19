import type { OrchestrationView, ProgressEventDto } from '../api/workflow'
import type { OrchestrationApiAdapter, OrchestrationRunnerSnapshot } from './orchestrationTypes'
import {
  formatTimeStamp,
  hasOpenQuestions,
  isCompletedPipelineStillRunning,
  reconcileStepsWithView,
} from './orchestrationSteps'
import { markStepsDelayed, type StepTransitionSource } from './orchestrationTransitions'

export interface OrchestrationPollerDeps {
  projectId: string
  requestId: string
  adapter: OrchestrationApiAdapter
  pollIntervalMs: number
  delayThresholdMs: number
  stallThresholdMs: number
  autoStartWatchMs: number
  nowFn: () => Date
  isStaleEpoch: (runEpoch: number) => boolean
  getSnapshot: () => OrchestrationRunnerSnapshot
  getSignal: () => AbortSignal | undefined
  emit: (patch: Partial<OrchestrationRunnerSnapshot>) => void
  onStepResponse: (view: OrchestrationView, source: StepTransitionSource) => void
  onProgressEvents?: (runId: string, events: ProgressEventDto[], lastSeq: number) => void
  getLastProgressSeq?: (runId: string) => number
  recoverContinuation: (view: OrchestrationView, runEpoch: number) => Promise<OrchestrationView | null>
  onAutoStartDetected: () => void
}

export function createOrchestrationPoller(deps: OrchestrationPollerDeps) {
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let stepStartedAtMs: number | null = null
  let progressPollInFlight = false

  const pollProgressDelta = (runId: string | null | undefined, runEpoch: number) => {
    if (!runId || !deps.adapter.getProgress || !deps.onProgressEvents || progressPollInFlight) return
    progressPollInFlight = true
    const afterSeq = deps.getLastProgressSeq?.(runId) ?? 0
    void deps.adapter
      .getProgress(deps.projectId, deps.requestId, afterSeq, deps.getSignal())
      .then((res) => {
        if (deps.isStaleEpoch(runEpoch) || res?.runId !== runId || !res.events?.length) return
        deps.onProgressEvents?.(runId, res.events, res.lastSeq)
      })
      .catch(() => {
        /* 상세 진행 이벤트 폴링 실패는 본 상태 폴링을 막지 않는다 */
      })
      .finally(() => {
        progressPollInFlight = false
      })
  }

  // 서버 상태가 완료된 직후에도 워커의 버퍼 이벤트가 늦게 저장될 수 있다.
  const catchFinalProgress = (runId: string, runEpoch: number) => {
    pollProgressDelta(runId, runEpoch)
    setTimeout(() => {
      if (!deps.isStaleEpoch(runEpoch)) pollProgressDelta(runId, runEpoch)
    }, 1500)
  }

  const stopPolling = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
    stepStartedAtMs = null
  }

  const applyPolledStatus = (view: OrchestrationView) => {
    const snap = deps.getSnapshot()
    if (snap.cancelledByUser) return
    const steps = reconcileStepsWithView(snap.steps, view, formatTimeStamp(deps.nowFn()))
    deps.emit({ view, notStarted: false, steps })
  }

  const startStepMonitor = (runEpoch: number) => {
    stopPolling()
    stepStartedAtMs = deps.nowFn().getTime()
    deps.emit({ elapsedSec: 0, delayDismissed: false })

    pollTimer = setInterval(() => {
      if (deps.isStaleEpoch(runEpoch)) {
        stopPolling()
        return
      }
      const snap = deps.getSnapshot()
      const elapsedSec = stepStartedAtMs ? Math.floor((deps.nowFn().getTime() - stepStartedAtMs) / 1000) : 0
      const steps =
        elapsedSec * 1000 >= deps.delayThresholdMs && !snap.delayDismissed
          ? markStepsDelayed(snap.steps, elapsedSec)
          : snap.steps
      deps.emit({ elapsedSec, steps })

      void deps.adapter
        .getStatus(deps.projectId, deps.requestId, deps.getSignal())
        .then((polled) => {
          if (deps.isStaleEpoch(runEpoch)) return
          applyPolledStatus(polled)
          pollProgressDelta(polled.runId, runEpoch)
        })
        .catch(() => {
          /* 아직 Run 레코드가 커밋되기 전(404)이거나 일시적 폴링 오류는 무시하고 본 요청을 계속 기다린다 */
        })
    }, deps.pollIntervalMs)
  }

  const startBackgroundRunningWatch = (runEpoch: number) => {
    stopPolling()
    stepStartedAtMs = deps.nowFn().getTime()
    // 서버(AI 워커)가 실행을 이끈다. 화면을 닫아도 실행은 계속되고, 다시 열면 이 감시가 이어서 상태를 보여 준다.
    // 큐 지연·서버 재시작으로 리비전이 오래 그대로면 이어 실행을 한 번 다시 요청한다.
    let lastRevision = deps.getSnapshot().view?.stateRevision ?? -1
    let lastChangeAtMs = deps.nowFn().getTime()
    let pollInFlight = false

    pollTimer = setInterval(() => {
      if (deps.isStaleEpoch(runEpoch) || deps.getSnapshot().cancelledByUser) {
        stopPolling()
        return
      }
      if (pollInFlight) return
      pollInFlight = true
      void deps.adapter
        .getStatus(deps.projectId, deps.requestId, deps.getSignal())
        .then(async (latest) => {
          if (deps.isStaleEpoch(runEpoch)) return
          const snap = deps.getSnapshot()
          if (latest.runId !== snap.view?.runId) { stopPolling(); return }
          if (latest.stateRevision < snap.view.stateRevision) return
          const settledPipeline = isCompletedPipelineStillRunning(latest)
          // Elapsed polls are not evidence of a question or a PM decision.
          // Optional draft confirmations must not stop watching server execution.
          const awaitingInputFallback = settledPipeline && hasOpenQuestions(latest)
          if (awaitingInputFallback) {
            catchFinalProgress(latest.runId, runEpoch)
            stopPolling()
            const timeLabel = formatTimeStamp(deps.nowFn())
            const steps = reconcileStepsWithView(snap.steps, latest, timeLabel, true)
            deps.emit({ view: latest, notStarted: false, steps, endedAt: timeLabel })
            return
          }
          applyPolledStatus(latest)
          pollProgressDelta(latest.runId, runEpoch)
          if (latest.status === 'ready' && !latest.reason && !hasOpenQuestions(latest) && !snap.cancelledByUser) {
            const continued = await deps.recoverContinuation(latest, runEpoch)
            if (deps.isStaleEpoch(runEpoch)) return
            if (continued) {
              deps.onStepResponse(continued, 'step')
              if (!['running', 'ready'].includes(continued.status)) stopPolling()
            }
            return
          }
          if (latest.status !== 'running') {
            catchFinalProgress(latest.runId, runEpoch)
            stopPolling()
            deps.onStepResponse(latest, 'step')
            return
          }
          const nowMs = deps.nowFn().getTime()
          if (latest.stateRevision !== lastRevision) {
            lastRevision = latest.stateRevision
            lastChangeAtMs = nowMs
          } else if (nowMs - lastChangeAtMs >= deps.stallThresholdMs) {
            lastChangeAtMs = nowMs
            const continued = await deps.recoverContinuation(latest, runEpoch)
            if (continued && !deps.isStaleEpoch(runEpoch)) {
              deps.onStepResponse(continued, 'step')
              if (!['running', 'ready'].includes(continued.status)) stopPolling()
            }
          }
        })
        .catch(() => {
          /* 일시적 조회 오류 시 다음 주기에 재확인 */
        })
        .finally(() => { pollInFlight = false })
    }, deps.pollIntervalMs)
  }

  /**
   * 변경 요청을 등록하면 서버가 AI 분석을 자동으로 시작하지만, 등록 직후 화면을 열면 실행이 아직 없을 수 있다.
   * 그때 '분석 전'에 멈추지 않도록 잠시 상태를 다시 조회하고, 실행이 생기면 진행 화면으로 이어서 보여 준다.
   */
  const watchForAutoStart = (loadEpoch: number) => {
    stopPolling()
    const deadline = deps.nowFn().getTime() + deps.autoStartWatchMs
    const timer = setInterval(() => {
      const snap = deps.getSnapshot()
      if (deps.isStaleEpoch(loadEpoch) || snap.busy || !snap.notStarted || deps.nowFn().getTime() > deadline) {
        clearInterval(timer)
        if (pollTimer === timer) pollTimer = null
        return
      }
      void deps.adapter
        .getStatus(deps.projectId, deps.requestId, deps.getSignal())
        .then(() => {
          if (deps.isStaleEpoch(loadEpoch) || !deps.getSnapshot().notStarted) return
          clearInterval(timer)
          if (pollTimer === timer) pollTimer = null
          deps.onAutoStartDetected()
        })
        .catch(() => {
          /* 아직 실행이 없으면(404) 다음 주기에 다시 확인한다 */
        })
    }, deps.pollIntervalMs)
    pollTimer = timer
  }

  return {
    stopPolling,
    startStepMonitor,
    startBackgroundRunningWatch,
    watchForAutoStart,
  }
}
