import type { OrchestrationView, ProgressEventDto, RunProgressResponse } from '../api/workflow'

export type BadgeVariant = 'info' | 'success' | 'warning' | 'error' | 'neutral'
export type ExecutionStepTone = 'running' | 'completed' | 'delayed' | 'warning' | 'error' | 'cancelled'

export interface ExecutionStepItem {
  key: string
  title: string
  summary: string
  tone: ExecutionStepTone
  badgeLabel: string
  badgeVariant: BadgeVariant
  updatedAt: string
  progressStageId?: string
  progressExecutionId?: string
  liveIconType?: string
  liveMessage?: string
}

export type OrchestrationScreenVariant =
  | 'idle'
  | 'accepted'
  | 'running'
  | 'delayed'
  | 'partial_failure'
  | 'failed'
  | 'retrying'
  | 'needs_info'
  | 'cancelled'
  | 'completed'

export interface OrchestrationErrorDetail {
  stageTitle: string
  message: string
  code: string
  status: number
  retryable: boolean
}

export interface ExecutionLogEvent {
  id: string
  occurredAt: string
  runLabel: string
  stageTitle: string
  eventTitle: string
  badgeLabel: string
  badgeVariant: BadgeVariant
  targetLabel: string
  isError: boolean
  isRetry: boolean
  detail?: {
    userMessage: string
    retryInfo: string
    diagnosticCode: string
  }
}

export interface OrchestrationRunnerSnapshot {
  projectId: string
  requestId: string
  loadingInitial: boolean
  notStarted: boolean
  busy: boolean
  view: OrchestrationView | null
  steps: ExecutionStepItem[]
  variant: OrchestrationScreenVariant
  attemptCount: number
  endedAt: string | null
  elapsedSec: number
  delayDismissed: boolean
  cancelledByUser: boolean
  errorDetail: OrchestrationErrorDetail | null
  logs: ExecutionLogEvent[]
  progressEvents?: ProgressEventDto[]
}

export interface OrchestrationApiAdapter {
  getStatus: (projectId: string, requestId: string, signal?: AbortSignal) => Promise<OrchestrationView>
  getProgress?: (projectId: string, requestId: string, afterSeq?: number, signal?: AbortSignal) => Promise<RunProgressResponse>
  startStepMode: (projectId: string, requestId: string, rateCardId?: string | null, signal?: AbortSignal) => Promise<OrchestrationView>
  recalculateStepMode: (projectId: string, requestId: string, reason?: string, rateCardId?: string | null, signal?: AbortSignal, expectedStateRevision?: number) => Promise<OrchestrationView>
  step: (projectId: string, requestId: string, expectedStateRevision: number, signal?: AbortSignal) => Promise<OrchestrationView>
  resume: (projectId: string, requestId: string, payload: { expectedStateRevision: number; operationId: string }, signal?: AbortSignal) => Promise<OrchestrationView>
  review: (projectId: string, requestId: string, payload: { expectedStateRevision: number; operationId: string; decision: 'approve' | 'hold' | 'reject' }) => Promise<OrchestrationView>
  /** 서버(AI 워커)가 실행을 이끄는데 진행이 멈춘 것처럼 보일 때 이어 실행을 다시 요청한다 */
  continueRun: (projectId: string, requestId: string, signal?: AbortSignal) => Promise<OrchestrationView>
  /** PM 수정 사항을 반영해 영향 산정부터 다시 실행한다 */
  reanalyze: (projectId: string, requestId: string, signal?: AbortSignal) => Promise<OrchestrationView>
}

export interface OrchestrationRunnerOptions {
  api?: Partial<OrchestrationApiAdapter>
  pollIntervalMs?: number
  delayThresholdMs?: number
  /** 서버 실행 중 상태 리비전이 이 시간 동안 바뀌지 않으면 이어 실행을 다시 요청한다 */
  stallThresholdMs?: number
  /** 화면을 열었을 때 실행이 아직 없으면(등록 직후 자동 시작 중) 이 시간 동안 상태를 다시 조회한다 */
  autoStartWatchMs?: number
  /** 실행이 없을 때 위 감시를 할지 정한다 (예: 등록한 지 오래된 요청이면 false). 없거나 실패하면 감시한다 */
  shouldWatchAutoStart?: () => Promise<boolean>
  maxLoopSteps?: number
  now?: () => Date
  makeOperationId?: () => string
  useSessionCache?: boolean
}
