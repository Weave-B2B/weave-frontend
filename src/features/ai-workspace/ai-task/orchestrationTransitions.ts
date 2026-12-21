import { ApiError, errorMessage } from '../../../shared/api/client'
import type { OrchestrationView } from '../api/workflow'
import type {
  ExecutionLogEvent,
  ExecutionStepItem,
  OrchestrationErrorDetail,
} from './orchestrationTypes'
import {
  countScopeEvidence,
  formatShortTime,
  formatTimeStamp,
  isActiveTone,
  reconcileStepsWithView,
  runShortLabelOf,
  summarizeDocuments,
  summarizeEstimateImpact,
} from './orchestrationSteps'
import { isPendingQuestion } from './questionAnswer'

export type StepTransitionSource = 'start' | 'step' | 'resume' | 'recalculate' | 'review'
export type NewLogInput = Omit<ExecutionLogEvent, 'id' | 'occurredAt'>

const REANALYSIS_KEEP = new Set(['accepted', 'analyze_request', 'assess_scope', 'link_quote'])

export function upsertStep(steps: ExecutionStepItem[], item: ExecutionStepItem): ExecutionStepItem[] {
  const next = [...steps]
  const idx = next.findIndex((s) => s.key === item.key)
  if (idx >= 0) next[idx] = item
  else next.push(item)
  return next
}

export function createLogEvent(
  entry: NewLogInput,
  now: Date,
  existingCount: number,
): ExecutionLogEvent {
  return {
    ...entry,
    id: `${now.getTime()}-${existingCount + 1}`,
    occurredAt: formatShortTime(now),
  }
}

export function prependLogs(
  existingLogs: ExecutionLogEvent[],
  entries: NewLogInput[],
  now: Date,
): ExecutionLogEvent[] {
  let logs = existingLogs
  for (const entry of entries) {
    logs = [createLogEvent(entry, now, logs.length), ...logs]
  }
  return logs
}

export function filterReanalysisSteps(steps: ExecutionStepItem[], now: Date): ExecutionStepItem[] {
  const kept = steps.filter((s) => REANALYSIS_KEEP.has(s.key) || s.key.startsWith('assess_scope'))
  const rest = steps.filter((s) => ['estimate_impact', 'draft_documents', 'finalize_review'].includes(s.key))
  const runningAt = rest.findIndex((s) => isActiveTone(s.tone))
  if (runningAt >= 0) return [...kept, ...rest.slice(0, runningAt + 1)]
  const label = formatTimeStamp(now)
  return [
    ...kept,
    {
      key: 'estimate_impact',
      title: '영향·공수·일정 재산정',
      summary: '바뀐 판단·답변을 반영해 공수·금액·일정을 다시 계산하고 있습니다',
      tone: 'running',
      badgeLabel: '진행 중',
      badgeVariant: 'info',
      updatedAt: label,
    },
  ]
}

export function buildErrorDetailFromView(
  view: OrchestrationView,
  steps: ExecutionStepItem[],
  fallbackTitle = 'Supervisor 실행 단계',
): OrchestrationErrorDetail | null {
  if (view.status !== 'error') return null
  return {
    stageTitle: steps.find((s) => s.tone === 'error')?.title || fallbackTitle,
    message: view.reason || '실행 중 오류가 발생했습니다.',
    code: view.failureCode || 'RUN_FAILED',
    status: 0,
    retryable: true,
  }
}

export function applyStepResponseTransition(params: {
  steps: ExecutionStepItem[]
  endedAt: string | null
  view: OrchestrationView
  source: StepTransitionSource
  now: Date
}): {
  steps: ExecutionStepItem[]
  newLogs: NewLogInput[]
  errorDetail: OrchestrationErrorDetail | null
  endedAt: string | null
} {
  const { view, source, now } = params
  const timeLabel = formatTimeStamp(now)
  const newLogs: NewLogInput[] = []
  let steps = [...params.steps]

  steps = upsertStep(steps, {
    key: 'accepted',
    title: '작업 요청 접수',
    summary: `실행 ID ${view.runId.slice(0, 8)} 접수`,
    tone: 'completed',
    badgeLabel: '완료',
    badgeVariant: 'success',
    updatedAt: timeLabel,
  })

  const action = view.action

  if (
    action === 'analyze_request' ||
    (view.agentStates?.agent1?.status === 'COMPLETED' &&
      !steps.some((s) => s.key === 'analyze_request' && s.tone === 'completed'))
  ) {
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
      newLogs.push({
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
    const runningRetry = steps.find(
      (s) => s.key.startsWith('assess_scope_retry_') && (s.tone === 'running' || s.tone === 'delayed'),
    )
    const hadFirstScopeDone = steps.some((s) => s.key === 'assess_scope' && s.tone === 'completed')
    const key = runningRetry
      ? runningRetry.key
      : hadFirstScopeDone
        ? `assess_scope_retry_${view.agentStates?.agent2?.resultRevision ?? 2}`
        : 'assess_scope'
    const title = key === 'assess_scope' ? '관련 문서·계약 근거 검토' : '추가 계약 근거 재검토'
    const partial = view.latestScopeAnalysis?.status === 'ERROR'
    const doneItem: ExecutionStepItem = {
      key,
      title,
      summary: assessmentCount > 0 && evidenceCount === 0
        ? `항목 ${assessmentCount}건 범위 판정 · 연결된 계약 근거 없음 (판정 근거를 직접 확인해 주세요)`
        : `항목 ${assessmentCount}건 범위 판정 · 인용 근거 ${evidenceCount}건 확인`,
      tone: partial || (assessmentCount > 0 && evidenceCount === 0) ? 'warning' : 'completed',
      badgeLabel: partial ? '일부 완료' : assessmentCount > 0 && evidenceCount === 0 ? '근거 없음' : '완료',
      badgeVariant: partial || (assessmentCount > 0 && evidenceCount === 0) ? 'warning' : 'success',
      updatedAt: timeLabel,
    }
    steps = upsertStep(steps, doneItem)
    newLogs.push({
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
    newLogs.push({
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
    newLogs.push({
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
    const pendingImpactIdx = steps.findIndex(
      (s) => s.key === 'estimate_impact' && (s.tone === 'running' || s.tone === 'delayed'),
    )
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
    newLogs.push({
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

  const errorDetail = buildErrorDetailFromView(view, steps)

  if (view.status === 'waiting_final_review' && source !== 'review') {
    newLogs.push({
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
    newLogs.push({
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
    newLogs.push({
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

  return {
    steps,
    newLogs,
    errorDetail,
    endedAt: isTerminal ? timeLabel : params.endedAt,
  }
}

export function buildFailureTransition(params: {
  steps: ExecutionStepItem[]
  runId: string | undefined
  attemptCount: number
  error: unknown
  now: Date
}): {
  steps: ExecutionStepItem[]
  errorDetail: OrchestrationErrorDetail
  logEntry: NewLogInput
  endedAt: string
} {
  const timeLabel = formatTimeStamp(params.now)
  const apiErr = params.error instanceof ApiError ? params.error : null
  const message = apiErr ? apiErr.message : errorMessage(params.error)
  const code = apiErr ? apiErr.code : 'EXECUTION_ERROR'
  const status = apiErr ? apiErr.status : 0
  const retryable = apiErr ? apiErr.retryable !== false : true

  let failingTitle = 'AI 작업 실행'
  const activeIdx = params.steps.findIndex((s) => s.tone === 'running' || s.tone === 'delayed')
  let steps = [...params.steps]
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

  const logEntry: NewLogInput = {
    runLabel: runShortLabelOf(params.runId),
    stageTitle: failingTitle,
    eventTitle: `${failingTitle} 실패 · ${message}`,
    badgeLabel: '실패',
    badgeVariant: 'error',
    targetLabel: code,
    isError: true,
    isRetry: params.attemptCount > 1,
    detail: {
      userMessage: message,
      retryInfo: retryable ? '가능 · 완료된 이전 단계 결과는 서버에서 유지됩니다' : '설정을 확인한 뒤 다시 시도해 주세요',
      diagnosticCode: `${code}${status ? ` (HTTP ${status})` : ''}`,
    },
  }

  return { steps, errorDetail, logEntry, endedAt: timeLabel }
}

export function markStepsDelayed(steps: ExecutionStepItem[], elapsedSec: number): ExecutionStepItem[] {
  return steps.map((step) =>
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

export function dismissDelayedSteps(steps: ExecutionStepItem[]): ExecutionStepItem[] {
  return steps.map((step) =>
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
}

export function markStepsCancelled(steps: ExecutionStepItem[], now: Date): ExecutionStepItem[] {
  const timeLabel = formatTimeStamp(now)
  return steps.map((step) =>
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
}

export function prepareResumeSteps(steps: ExecutionStepItem[], now: Date): ExecutionStepItem[] {
  const timeLabel = formatTimeStamp(now)
  return steps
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
}

export function prepareRecalculateSteps(steps: ExecutionStepItem[], now: Date): ExecutionStepItem[] {
  const timeLabel = formatTimeStamp(now)
  const preserved = steps.filter(
    (s) => !['estimate_impact', 'draft_documents', 'waiting_final_review', 'completed'].includes(s.key),
  )
  return upsertStep(preserved, {
    key: 'estimate_impact',
    title: '영향·공수·일정 산정',
    summary: '최신 단가표 및 기준선으로 공수·금액을 재계산하고 있습니다',
    tone: 'running',
    badgeLabel: '진행 중',
    badgeVariant: 'info',
    updatedAt: timeLabel,
  })
}
