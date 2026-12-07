import type { OrchestrationView } from '../api/workflow'
import { hasOpenQuestions } from './orchestrationSteps'

/** Recover a wake-up only; answers and PM resume operations are never replayed. */
export function createContinuationRecovery(options: {
  request: (signal?: AbortSignal) => Promise<OrchestrationView>
  signal: () => AbortSignal | undefined
  isCurrent: (view: OrchestrationView, epoch: number) => boolean
  now: () => number
}) {
  let inFlight = false
  let retryAt = 0
  let failures = 0
  return async (view: OrchestrationView, epoch: number): Promise<OrchestrationView | null> => {
    if (inFlight || options.now() < retryAt || !options.isCurrent(view, epoch)
      || !['ready', 'running'].includes(view.status) || hasOpenQuestions(view) || view.reason) return null
    inFlight = true
    retryAt = options.now() + 1000
    try {
      const latest = await options.request(options.signal())
      if (!options.isCurrent(view, epoch) || latest.runId !== view.runId || latest.stateRevision < view.stateRevision) return null
      failures = 0
      retryAt = options.now() + 1000
      return latest
    } catch {
      if (!options.isCurrent(view, epoch)) return null
      failures++
      retryAt = options.now() + Math.min(30_000, 1000 * 2 ** Math.min(failures - 1, 5))
      return null
    } finally {
      inFlight = false
    }
  }
}
