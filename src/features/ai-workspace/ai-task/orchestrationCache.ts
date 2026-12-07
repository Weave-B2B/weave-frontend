import type { OrchestrationView } from '../api/workflow'
import type {
  ExecutionLogEvent,
  ExecutionStepItem,
  OrchestrationErrorDetail,
} from './orchestrationTypes'

export interface SessionRunRecord {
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

export function getOrchestrationSessionCache(cacheKey: string): SessionRunRecord | undefined {
  return sessionRegistry.get(cacheKey)
}

export function setOrchestrationSessionCache(cacheKey: string, record: SessionRunRecord) {
  sessionRegistry.set(cacheKey, record)
}
