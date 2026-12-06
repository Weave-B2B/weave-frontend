import { ApiError, errorMessage } from '../../../shared/api/client'
import type { EstimateSummaryResponse } from '../../../features/agreements/api/estimateAgreement'
import {
  getOrchestrationStatus,
  recalculateOrchestrationStepMode,
  resumeOrchestration,
  continueOrchestration,
  reanalyzeOrchestration,
  reviewOrchestration,
  startOrchestrationStepMode,
  stepOrchestration,
  type OrchestrationItemDto,
  type OrchestrationView,
} from '../../../api/workflow'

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
  startedAt: string | null
  endedAt: string | null
  elapsedSec: number
  delayDismissed: boolean
  cancelledByUser: boolean
  errorDetail: OrchestrationErrorDetail | null
  logs: ExecutionLogEvent[]
}

export interface OrchestrationApiAdapter {
  getStatus: (projectId: string, requestId: string, signal?: AbortSignal) => Promise<OrchestrationView>
  startStepMode: (projectId: string, requestId: string, rateCardId?: string | null, signal?: AbortSignal) => Promise<OrchestrationView>
  recalculateStepMode: (projectId: string, requestId: string, reason?: string, rateCardId?: string | null, signal?: AbortSignal) => Promise<OrchestrationView>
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
  maxLoopSteps?: number
  now?: () => Date
  makeOperationId?: () => string
  useSessionCache?: boolean
}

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

export function formatTimeStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatShortTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function runShortLabelOf(runId: string | null | undefined): string {
  if (!runId) return '미생성'
  return `작업 ${runId.slice(0, 8)}`
}

function countScopeEvidence(view: OrchestrationView): { assessmentCount: number; evidenceCount: number } {
  const assessments = view.latestScopeAnalysis?.assessments ?? []
  const evidenceCount = assessments.reduce((sum, item) => sum + (item.evidence?.length ?? 0), 0)
  return { assessmentCount: assessments.length, evidenceCount }
}

function summarizeEstimateImpact(view: OrchestrationView): string {
  const pricing = view.estimateSummary?.pricing
  const estimates = view.estimateSummary?.estimates ?? []
  const parsedMd = pricing?.total_md != null && String(pricing.total_md).trim() !== '' ? Number(pricing.total_md) : null
  const groupMd = estimates.reduce((sum, group) => sum + (group.totals?.md ?? 0), 0)
  const totalMd = parsedMd !== null && Number.isFinite(parsedMd) ? parsedMd : groupMd
  const supplyAmount = pricing?.supply_amount ?? estimates.reduce((sum, group) => sum + (group.totals?.price ?? 0), 0)

  const hasLines = estimates.some((g) => (g.lines?.length ?? 0) > 0) || (pricing?.lines?.length ?? 0) > 0
  if (!hasLines && totalMd === 0) {
    return '추가 공수 산정 불필요 (기존 계약 범위 내)'
  }
  const mdText = Number.isFinite(totalMd) ? totalMd.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) : '0'
  const priceText = Number.isFinite(supplyAmount) ? `${supplyAmount.toLocaleString('ko-KR')}원` : '산정 확인'
  return `총 ${mdText} MD · 공급가액 ${priceText} 산정`
}

function summarizeDocuments(view: OrchestrationView, withoutEstimate: boolean): string {
  const keys = Object.keys(view.documents ?? {}).filter((k) => Boolean(view.documents?.[k]?.body?.trim()))
  const labels = keys.map((key) => {
    if (key === 'agreement') return '변경 합의서 초안'
    if (key === 'scope_reply') return '범위 확인 회신 초안'
    if (key === 'email') return '고객 안내 초안'
    return `${key} 초안`
  })
  if (withoutEstimate) {
    return labels.length > 0
      ? `추가 공수 산정 대상 없음 · ${labels.join(', ')} 생성 완료`
      : '추가 공수 산정 대상 없음 · 범위 확인 회신 초안 생성 완료'
  }
  return labels.length > 0 ? `${labels.join(', ')} 생성 완료` : '검토 결과 및 안내 초안 정리 완료'
}

function hasPartialEvidenceWarning(view: OrchestrationView | null): boolean {
  if (!view) return false
  if (view.latestScopeAnalysis?.status === 'ERROR') return true
  const assessments = view.latestScopeAnalysis?.assessments ?? []
  if (!assessments.length) return false
  const hasUnverified = assessments.some((a) => (a.evidence ?? []).some((ev) => ev.verified === false))
  return hasUnverified && (view.status === 'waiting_final_review' || view.status === 'completed')
}

/** 콜드 진입(GET /status) 시 실제 실행된 단계만 복원한다. NOT_STARTED / SKIPPED 단계는 절대 미리 추가하지 않는다. */
export function hydrateStepsFromView(
  view: OrchestrationView,
  nowLabel = '방금',
  awaitingInputFallback = false,
): ExecutionStepItem[] {
  const steps: ExecutionStepItem[] = [
    {
      key: 'accepted',
      title: '작업 요청 접수',
      summary: `실행 ID ${view.runId.slice(0, 8)} 접수`,
      tone: 'completed',
      badgeLabel: '완료',
      badgeVariant: 'success',
      updatedAt: nowLabel,
    },
  ]

  const a1 = view.agentStates?.agent1
  const a2 = view.agentStates?.agent2
  const a3 = view.agentStates?.agent3

  if (a1 && a1.status !== 'NOT_STARTED' && a1.status !== 'SKIPPED') {
    if (a1.status === 'RUNNING') {
      steps.push({
        key: 'analyze_request',
        title: '요청 내용 및 항목 분석',
        summary: '요청 원문에서 검토 대상 항목을 추출하고 있습니다',
        tone: 'running',
        badgeLabel: '진행 중',
        badgeVariant: 'info',
        updatedAt: nowLabel,
      })
    } else if (a1.status === 'FAILED') {
      steps.push({
        key: 'analyze_request',
        title: '요청 내용 및 항목 분석',
        summary: view.reason || '요청 항목 분석 중 오류가 발생했습니다',
        tone: 'error',
        badgeLabel: '실패',
        badgeVariant: 'error',
        updatedAt: nowLabel,
      })
    } else if (a1.status === 'COMPLETED') {
      steps.push({
        key: 'analyze_request',
        title: '요청 내용 및 항목 분석',
        summary: `요청 항목 ${(view.items ?? []).length}건 추출 완료`,
        tone: 'completed',
        badgeLabel: '완료',
        badgeVariant: 'success',
        updatedAt: nowLabel,
      })
    }
  }

  if (a2 && a2.status !== 'NOT_STARTED' && a2.status !== 'SKIPPED') {
    const { assessmentCount, evidenceCount } = countScopeEvidence(view)
    if (a2.status === 'RUNNING') {
      steps.push({
        key: (a2.resultRevision ?? 0) > 1 ? `assess_scope_retry_${a2.resultRevision}` : 'assess_scope',
        title: (a2.resultRevision ?? 0) > 1 ? '추가 계약 근거 재검토' : '관련 문서·계약 근거 검토',
        summary: '참조 기준선 문서 및 조항 근거를 검색·검증하고 있습니다',
        tone: 'running',
        badgeLabel: '진행 중',
        badgeVariant: 'info',
        updatedAt: nowLabel,
      })
    } else if (a2.status === 'FAILED') {
      steps.push({
        key: 'assess_scope',
        title: '관련 문서·계약 근거 검토',
        summary: view.reason || '관련 문서·계약 근거 검토 중 오류가 발생했습니다',
        tone: 'error',
        badgeLabel: '실패',
        badgeVariant: 'error',
        updatedAt: nowLabel,
      })
    } else if (a2.status === 'COMPLETED') {
      const partial = view.latestScopeAnalysis?.status === 'ERROR'
      steps.push({
        key: 'assess_scope',
        title: '관련 문서·계약 근거 검토',
        summary: `항목 ${assessmentCount}건 범위 판정 · 인용 근거 ${evidenceCount}건 확인`,
        tone: partial ? 'warning' : 'completed',
        badgeLabel: partial ? '일부 완료' : '완료',
        badgeVariant: partial ? 'warning' : 'success',
        updatedAt: nowLabel,
      })
    }
  }

  if (a3 && a3.status !== 'NOT_STARTED' && a3.status !== 'SKIPPED') {
    const hasEstimates = (view.estimateSummary?.estimates?.length ?? 0) > 0 || view.estimateSummary?.pricing?.total_md != null
    const hasDocs = Object.keys(view.documents ?? {}).some((k) => Boolean(view.documents?.[k]?.body?.trim()))
    if (a3.status === 'RUNNING') {
      if (hasEstimates && !a3.stale) {
        steps.push({
          key: 'estimate_impact',
          title: '영향·공수·일정 산정',
          summary: summarizeEstimateImpact(view),
          tone: 'completed',
          badgeLabel: '완료',
          badgeVariant: 'success',
          updatedAt: nowLabel,
        })
        steps.push({
          key: 'draft_documents',
          title: '검토 결과 및 안내 초안 정리',
          summary: '고객 안내 및 협의 문서 초안을 정리하고 있습니다',
          tone: 'running',
          badgeLabel: '진행 중',
          badgeVariant: 'info',
          updatedAt: nowLabel,
        })
      } else {
        steps.push({
          key: 'estimate_impact',
          title: '영향·공수·일정 산정',
          summary: '단가표 및 일정 기준에 따라 공수·금액·일정을 계산하고 있습니다',
          tone: 'running',
          badgeLabel: '진행 중',
          badgeVariant: 'info',
          updatedAt: nowLabel,
        })
      }
    } else if (a3.status === 'FAILED') {
      steps.push({
        key: 'estimate_impact',
        title: '영향·공수·일정 산정',
        summary: view.reason || '영향·공수 산정 중 오류가 발생했습니다',
        tone: 'error',
        badgeLabel: '실패',
        badgeVariant: 'error',
        updatedAt: nowLabel,
      })
    } else if (a3.status === 'COMPLETED' && !a3.stale) {
      if (hasEstimates) {
        steps.push({
          key: 'estimate_impact',
          title: '영향·공수·일정 산정',
          summary: summarizeEstimateImpact(view),
          tone: 'completed',
          badgeLabel: '완료',
          badgeVariant: 'success',
          updatedAt: nowLabel,
        })
      } else if (!hasDocs) {
        steps.push({
          key: 'estimate_impact',
          title: '영향·공수·일정 산정',
          summary: '추가 공수 산정 불필요 (기존 계약 범위 내)',
          tone: 'completed',
          badgeLabel: '완료',
          badgeVariant: 'success',
          updatedAt: nowLabel,
        })
      }
      if (hasDocs) {
        steps.push({
          key: 'draft_documents',
          title: hasEstimates ? '검토 결과 및 안내 초안 정리' : '검토 결과 및 회신 초안 정리',
          summary: summarizeDocuments(view, !hasEstimates),
          tone: 'completed',
          badgeLabel: '완료',
          badgeVariant: 'success',
          updatedAt: nowLabel,
        })
      }
    }
  }

  appendNextPendingStep(steps, view, nowLabel, awaitingInputFallback)
  appendTerminalStepFromView(steps, view, nowLabel, awaitingInputFallback)
  return steps
}

const isActiveTone = (tone: ExecutionStepItem['tone']) => tone === 'running' || tone === 'delayed'

const hasOpenQuestions = (view: OrchestrationView | null | undefined): boolean =>
  Boolean(view?.questions?.some((q) => q.status === 'open'))

const hasDraftDocuments = (view: OrchestrationView | null | undefined): boolean =>
  Object.keys(view?.documents ?? {}).some((k) => Boolean(view?.documents?.[k]?.body?.trim()))

/**
 * 모든 에이전트(A1·A2·A3)가 끝나고 초안까지 생성됐는데도 서버 status가 'running'(action=null)으로 남은 상태.
 * (예: 질문 답변 대기 또는 Agent 3 still requires input으로 final-review-requests가 보류된 경우)
 */
function isCompletedPipelineStillRunning(view: OrchestrationView | null | undefined): boolean {
  if (!view || view.status !== 'running' || view.action !== null) return false
  const a1 = view.agentStates?.agent1?.status
  const a2 = view.agentStates?.agent2?.status
  const a3 = view.agentStates?.agent3
  return (
    a1 === 'COMPLETED' &&
    (a2 === 'COMPLETED' || a2 === 'SKIPPED') &&
    a3?.status === 'COMPLETED' &&
    !a3.stale &&
    hasDraftDocuments(view)
  )
}

function effectiveViewStatus(view: OrchestrationView, awaitingInputFallback = false): string {
  if (view.status === 'running' && isCompletedPipelineStillRunning(view) && (hasOpenQuestions(view) || awaitingInputFallback)) {
    return 'waiting_input'
  }
  return view.status
}

/**
 * 서버는 다음 에이전트를 워커가 집어 RUNNING으로 바꿀 때까지 잠시 비어 있다.
 * 실행이 진행 중인데 진행 중 단계가 없으면 다음 단계를 바로 '진행 중'으로 붙여, 끝난 것처럼 보이지 않게 한다.
 */
function appendNextPendingStep(
  steps: ExecutionStepItem[],
  view: OrchestrationView,
  nowLabel: string,
  awaitingInputFallback = false,
) {
  if (effectiveViewStatus(view, awaitingInputFallback) !== 'running' || steps.some((s) => isActiveTone(s.tone))) return
  const a1 = view.agentStates?.agent1?.status
  const a2 = view.agentStates?.agent2?.status
  const a3 = view.agentStates?.agent3
  const pending = (key: string, title: string, summary: string): ExecutionStepItem => ({
    key, title, summary, tone: 'running', badgeLabel: '진행 중', badgeVariant: 'info', updatedAt: nowLabel,
  })
  if (a1 !== 'COMPLETED' && a1 !== 'FAILED') {
    steps.push(pending('analyze_request', '요청 내용 및 항목 분석', '요청 원문에서 검토 대상 항목을 추출하고 있습니다'))
  } else if (a1 === 'COMPLETED' && (a2 === undefined || a2 === 'NOT_STARTED')) {
    steps.push(pending('assess_scope', '관련 문서·계약 근거 검토', '참조 기준선 문서 및 조항 근거를 검색·검증하고 있습니다'))
  } else if ((a2 === 'COMPLETED' || a2 === 'SKIPPED') && a3 && (a3.status === 'NOT_STARTED' || a3.stale)) {
    steps.push(pending('estimate_impact', '영향·공수·일정 산정', '단가표 및 일정 기준에 따라 공수·금액·일정을 계산하고 있습니다'))
  } else if (a3?.status === 'COMPLETED' && !a3.stale) {
    // 에이전트는 모두 끝났고 서버가 초안·최종 검토를 정리하는 중
    steps.push(hasDraftDocuments(view)
      ? pending('finalize_review', '분석 결과 정리', '최종 검토에 올릴 결과를 정리하고 있습니다')
      : pending('draft_documents', '검토 결과 및 안내 초안 정리', '고객 안내 및 협의 문서 초안을 정리하고 있습니다'))
  }
}

/**
 * 화면 단계를 서버 상태에 맞춘다. 진행 중 표시는 서버가 지금 진행 중이라고 한 단계 하나만 남긴다.
 * (끝난 단계가 진행 중으로 남아 두 개가 동시에 도는 문제 방지)
 */
export function reconcileStepsWithView(
  base: ExecutionStepItem[],
  view: OrchestrationView,
  nowLabel = '방금',
  awaitingInputFallback = false,
): ExecutionStepItem[] {
  const hydrated = hydrateStepsFromView(view, nowLabel, awaitingInputFallback)
  let steps = [...base]
  for (const h of hydrated) {
    let item = h
    const idx = steps.findIndex((s) => s.key === item.key)
    // 한 번 끝난 근거 검토가 다시 돌면 별도 '추가 계약 근거 재검토' 단계로 보여 준다
    if (item.key.startsWith('assess_scope') && item.tone === 'running' && idx >= 0 && steps[idx].tone === 'completed') {
      const retryKey = `assess_scope_retry_${(view.agentStates?.agent2?.resultRevision ?? 1) + 1}`
      item = { ...item, key: retryKey, title: '추가 계약 근거 재검토' }
    }
    const at = steps.findIndex((s) => s.key === item.key)
    if (at < 0) steps.push(item)
    else if (isActiveTone(item.tone) && isActiveTone(steps[at].tone)) continue // 지연 표시·시작 시각 유지
    else if (isActiveTone(item.tone)) {
      // 끝났던 단계가 다시 돌면(예: 근거 보강 뒤 영향 재산정) 제자리가 아니라 맨 아래에서 진행 중으로 보인다
      steps.splice(at, 1)
      steps.push(item)
    } else steps[at] = item
  }
  const activeKeys = new Set(
    steps.filter((s) => isActiveTone(s.tone) && hydrated.some((h) => h.key === s.key && isActiveTone(h.tone))).map((s) => s.key),
  )
  // 진행 중 재검토 단계는 서버 키와 다를 수 있으므로 근거 검토가 진행 중이면 유지한다
  const scopeRunning = view.agentStates?.agent2?.status === 'RUNNING'
  steps = steps.flatMap((s) => {
    if (!isActiveTone(s.tone) || activeKeys.has(s.key)) return [s]
    if (s.key.startsWith('assess_scope_retry_')) {
      if (scopeRunning) return [s]
      if (view.agentStates?.agent2?.status === 'COMPLETED') {
        return [{ ...s, tone: 'completed' as const, badgeLabel: '완료', badgeVariant: 'success' as const, summary: '추가 근거 재검토 완료', updatedAt: nowLabel }]
      }
    }
    return [] // 서버가 진행 중이라고 하지 않는 추정 단계는 지운다
  })
  // 같은 시점에 여러 개가 남았다면 마지막 하나만 진행 중으로 둔다
  const active = steps.filter((s) => isActiveTone(s.tone))
  if (active.length > 1) {
    const keep = active[active.length - 1].key
    steps = steps.filter((s) => !isActiveTone(s.tone) || s.key === keep)
  }
  return sortSteps(steps)
}

const TERMINAL_STEP_KEYS = new Set(['waiting_input', 'waiting_hold', 'waiting_final_review', 'completed', 'run_error'])
/** 단계는 실행된 순서대로 아래에 쌓고, 대기·완료 같은 마무리 단계만 항상 맨 아래에 둔다 */
function sortSteps(steps: ExecutionStepItem[]) {
  return [...steps.filter((s) => !TERMINAL_STEP_KEYS.has(s.key)), ...steps.filter((s) => TERMINAL_STEP_KEYS.has(s.key))]
}

function appendTerminalStepFromView(
  steps: ExecutionStepItem[],
  view: OrchestrationView,
  nowLabel: string,
  awaitingInputFallback = false,
) {
  const upsert = (item: ExecutionStepItem) => {
    const index = steps.findIndex((s) => s.key === item.key)
    if (index >= 0) steps[index] = item
    else steps.push(item)
  }
  const remove = (key: string) => {
    const idx = steps.findIndex((s) => s.key === key)
    if (idx >= 0) steps.splice(idx, 1)
  }

  if (effectiveViewStatus(view, awaitingInputFallback) === 'waiting_input') {
    const openCount = (view.questions ?? []).filter((q) => q.status === 'open').length
    const hasQuestions = openCount > 0 || (view.status === 'waiting_input' && (view.questions?.length ?? 0) > 0)
    upsert({
      key: 'waiting_input',
      title: hasQuestions ? '담당자 확인 질문 대기' : '담당자 확인·판단 대기',
      summary: hasQuestions
        ? `확인 필요 질문 ${openCount || (view.questions?.length ?? 1)}건 · 담당자 답변 대기 중`
        : '항목별 판단·공수 정보를 확정한 뒤 AI 재분석을 실행해 주세요',
      tone: 'warning',
      badgeLabel: hasQuestions ? '정보 필요' : '확인 필요',
      badgeVariant: 'warning',
      updatedAt: nowLabel,
    })
  } else {
    remove('waiting_input')
  }

  if (view.status === 'waiting') {
    upsert({
      key: 'waiting_hold',
      title: '작업 보류 · 담당자 확인 필요',
      summary: view.reason || '담당자 확인이 필요합니다',
      tone: 'warning',
      badgeLabel: '보류',
      badgeVariant: 'warning',
      updatedAt: nowLabel,
    })
  } else {
    remove('waiting_hold')
  }

  if (view.status === 'waiting_final_review' || view.status === 'completed') {
    upsert({
      key: 'waiting_final_review',
      title: '분석 완료 · 담당자 검토 대기',
      summary: '담당자 판단 전 · AI 결과는 제안입니다',
      tone: 'completed',
      badgeLabel: '완료',
      badgeVariant: 'success',
      updatedAt: nowLabel,
    })
  }

  if (view.status === 'completed') {
    upsert({
      key: 'completed',
      title: '담당자 최종 검토 완료',
      summary: '최종 검토 승인이 반영되었습니다',
      tone: 'completed',
      badgeLabel: '완료',
      badgeVariant: 'success',
      updatedAt: nowLabel,
    })
  }

  if (view.status === 'error' && !steps.some((s) => s.tone === 'error')) {
    upsert({
      key: 'run_error',
      title: '실행 중 오류 발생',
      summary: view.reason || '실행 중 오류가 발생했습니다',
      tone: 'error',
      badgeLabel: '실패',
      badgeVariant: 'error',
      updatedAt: nowLabel,
    })
  }
}

export function deriveScreenVariant(state: {
  notStarted: boolean
  busy: boolean
  view: OrchestrationView | null
  steps: ExecutionStepItem[]
  attemptCount: number
  elapsedSec: number
  delayThresholdMs: number
  delayDismissed: boolean
  cancelledByUser: boolean
  errorDetail: OrchestrationErrorDetail | null
}): OrchestrationScreenVariant {
  if (state.cancelledByUser) return 'cancelled'
  if (state.errorDetail || state.view?.status === 'error') return 'failed'
  const waitingInputFallback = Boolean(
    state.view &&
      isCompletedPipelineStillRunning(state.view) &&
      (hasOpenQuestions(state.view) || state.steps.some((s) => s.key === 'waiting_input')),
  )
  const isActivelyRunning = state.busy || (state.view?.status === 'running' && !waitingInputFallback)
  if (isActivelyRunning) {
    if (state.elapsedSec * 1000 >= state.delayThresholdMs && !state.delayDismissed) {
      return 'delayed'
    }
    if (state.attemptCount >= 2) return 'retrying'
    const onlyAccepted = state.steps.length <= 1 && state.steps[0]?.key === 'accepted' && state.steps[0]?.tone === 'running'
    if (!state.view || onlyAccepted) return 'accepted'
    return 'running'
  }
  if (state.notStarted && !state.view) return 'idle'
  if (state.view?.status === 'waiting_input' || state.view?.status === 'waiting' || waitingInputFallback) return 'needs_info'
  if (hasPartialEvidenceWarning(state.view)) return 'partial_failure'
  if (state.view?.status === 'waiting_final_review' || state.view?.status === 'completed') return 'completed'
  if (state.view?.status === 'ready') return 'accepted'
  return 'idle'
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
      const openCount = (view.questions ?? []).filter((q) => q.status === 'open').length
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
    let settledRunningPolls = 0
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
          if (settledPipeline && latest.stateRevision === lastRevision) {
            settledRunningPolls += 1
          } else {
            settledRunningPolls = settledPipeline ? 1 : 0
          }
          const awaitingInputFallback = settledPipeline && (hasOpenQuestions(latest) || settledRunningPolls >= 3)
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
        watchForAutoStart(loadEpoch)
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
    if (snapshot.busy) return snapshot.view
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

export interface ResolvedContractEvidence {
  id: string
  itemId: string
  documentId: string | null
  documentVersionId: string | null
  documentTitle: string
  /** 화면 표시용 쉬운 문서명 (계약서·기능 명세서 등). 실제 파일명/코드는 documentTitle·documentCode */
  documentLabel: string
  documentCode: string | null
  versionLabel: string
  baselineLabel: string
  pageNumber: number | null
  sectionLabel: string | null
  quote: string
  verified: boolean
}

export function canMemberViewCosts(params: {
  canApprove: boolean
  companyRole: string
  projectRole: string | null
}): boolean {
  if (params.canApprove) return true
  if (params.projectRole === 'PM') return true
  const role = (params.companyRole || '').toUpperCase()
  return role === 'OWNER' || role === 'ADMIN'
}

const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  CONTRACT: '계약서',
  SOW: '과업 정의서',
  FUNCTIONAL_SPEC: '기능 명세서',
  QUOTATION: '견적서',
  CHANGE_ORDER: '변경 합의서',
  APPROVAL_EVIDENCE: '승인 근거 자료',
  IMPACT_WORKBOOK: '공수 산정 자료',
  OTHER: '참고 문서',
}

const DOCUMENT_CODE_PREFIX_LABELS: [RegExp, string][] = [
  [/^(CTR|CON)/i, '계약서'],
  [/^SOW/i, '과업 정의서'],
  [/^(FSP|FS|SPEC)/i, '기능 명세서'],
  [/^(QTN|QUO|EST)/i, '견적서'],
  [/^(CHG|CO)/i, '변경 합의서'],
]

/** 파일명·문서 코드 대신 보여줄 쉬운 문서명. 문서 유형 → 코드 접두어 순으로 판단하고, 모르면 '참고 문서' */
export function friendlyDocumentLabel(documentType?: string | null, ...codes: (string | null | undefined)[]): string {
  if (documentType && DOCUMENT_TYPE_LABELS[documentType]) return DOCUMENT_TYPE_LABELS[documentType]
  for (const code of codes) {
    if (!code) continue
    const hit = DOCUMENT_CODE_PREFIX_LABELS.find(([re]) => re.test(code.trim()))
    if (hit) return hit[1]
  }
  return '참고 문서'
}

/** 내부 청크 ID(chunk:uuid)는 화면에 노출하지 않는다 */
function cleanSectionLabel(value: string | null | undefined): string | null {
  const v = (value ?? '').trim()
  if (!v || /^chunk[:\s_-]/i.test(v)) return null
  return v
}

export function resolveContractEvidences(params: {
  itemId: string
  orchestrationItemId?: string | null
  view: OrchestrationView | null
  scopeAnalysis: {
    items?: {
      requestItemId: string
      evidences: {
        itemEvidenceId: string
        quote: string
        locationVerified: boolean | null
        excluded: boolean
        source: {
          documentId: string
          documentTitle: string
          documentVersionId: string
          documentVersionNo: number
          pageNumber: number | null
          paragraphRef: string | null
        } | null
      }[]
    }[]
  } | null
  baseline: {
    baselineVersionNo: number
    documents: {
      documentId: string
      documentTitle: string
      documentCode: string
      documentType?: string
      documentVersionId: string
      documentVersionNo: number
    }[]
  } | null
  documents: {
    documentId: string
    documentTitle: string
    documentCode: string
    documentType?: string
    latestVersion: {
      documentVersionId: string
      documentVersionNo: number
    } | null
  }[]
}): ResolvedContractEvidence[] {
  const baselineLabel = params.baseline ? `기준선 v${params.baseline.baselineVersionNo}.0` : '기준선 미확인'
  const baselineDocs = params.baseline?.documents ?? []
  const allDocs = params.documents ?? []

  const findDocMeta = (rawDocId: string | null | undefined, rawVersionId: string | null | undefined) => {
    const candidates = [rawVersionId, rawDocId].filter((v): v is string => Boolean(v && v.trim()))
    for (const candidate of candidates) {
      const fromBaseline = baselineDocs.find(
        (d) =>
          d.documentVersionId === candidate ||
          d.documentId === candidate ||
          d.documentCode === candidate,
      )
      if (fromBaseline) {
        return {
          documentId: fromBaseline.documentId,
          documentVersionId: fromBaseline.documentVersionId,
          documentTitle: fromBaseline.documentTitle,
          documentType: fromBaseline.documentType ?? null,
          documentCode: fromBaseline.documentCode,
          versionLabel: `v${fromBaseline.documentVersionNo}.0`,
        }
      }
      const fromList = allDocs.find(
        (d) =>
          d.latestVersion?.documentVersionId === candidate ||
          d.documentId === candidate ||
          d.documentCode === candidate,
      )
      if (fromList) {
        return {
          documentId: fromList.documentId,
          documentVersionId: fromList.latestVersion?.documentVersionId ?? null,
          documentTitle: fromList.documentTitle,
          documentType: fromList.documentType ?? null,
          documentCode: fromList.documentCode,
          versionLabel: fromList.latestVersion ? `v${fromList.latestVersion.documentVersionNo}.0` : '버전 미확인',
        }
      }
    }
    return null
  }

  const results: ResolvedContractEvidence[] = []
  const targetOrchId = params.orchestrationItemId || params.itemId
  const orchAssessment = params.view?.latestScopeAnalysis?.assessments?.find((a) => a.item_id === targetOrchId)

  if (orchAssessment?.evidence?.length) {
    orchAssessment.evidence.forEach((ev, index) => {
      const matched = findDocMeta(ev.doc_id, ev.doc_version)
      results.push({
        id: `orch-${targetOrchId}-${index}`,
        itemId: params.itemId,
        documentId: matched?.documentId ?? null,
        documentVersionId: matched?.documentVersionId ?? (ev.doc_version || null),
        documentTitle: matched?.documentTitle ?? (ev.doc_id || '참조 기준 문서'),
        documentLabel: friendlyDocumentLabel(matched?.documentType, matched?.documentCode, matched?.documentTitle, ev.doc_id),
        documentCode: matched?.documentCode ?? null,
        versionLabel: matched?.versionLabel ?? '버전 확인',
        baselineLabel,
        pageNumber: ev.page ?? null,
        sectionLabel: cleanSectionLabel(ev.locator) ?? cleanSectionLabel(ev.section_id),
        quote: ev.quote,
        verified: ev.verified === true,
      })
    })
  }

  if (results.length === 0 && params.scopeAnalysis?.items?.length) {
    const domainItem = params.scopeAnalysis.items.find((item) => item.requestItemId === params.itemId)
    domainItem?.evidences
      .filter((ev) => !ev.excluded)
      .forEach((ev) => {
        const src = ev.source
        const matched = src ? findDocMeta(src.documentId, src.documentVersionId) : null
        results.push({
          id: ev.itemEvidenceId,
          itemId: params.itemId,
          documentId: src?.documentId ?? matched?.documentId ?? null,
          documentVersionId: src?.documentVersionId ?? matched?.documentVersionId ?? null,
          documentTitle: src?.documentTitle ?? matched?.documentTitle ?? '참조 기준 문서',
          documentLabel: friendlyDocumentLabel(matched?.documentType, matched?.documentCode, src?.documentTitle, matched?.documentTitle),
          documentCode: matched?.documentCode ?? null,
          versionLabel: src?.documentVersionNo != null ? `v${src.documentVersionNo}.0` : matched?.versionLabel ?? '버전 미확인',
          baselineLabel,
          pageNumber: src?.pageNumber ?? null,
          sectionLabel: cleanSectionLabel(src?.paragraphRef),
          quote: ev.quote,
          verified: ev.locationVerified === true,
        })
      })
  }

  return results
}

export function buildSyntheticViewFromDomain(
  requestId: string,
  reviewDetail?: {
    reviewStatus?: string | null
    items?: {
      requestItemId: string
      itemType?: string | null
      content?: string | null
      changeKind?: string | null
    }[]
  } | null,
  scopeAnalysis?: {
    scopeAnalysisId?: string
    status?: string
    analyzedAt?: string
    items?: {
      requestItemId: string
      disposition?: string | null
      reason?: string | null
      evidences?: {
        itemEvidenceId: string
        quote?: string | null
      }[]
    }[]
  } | null,
  estimateSummary?: EstimateSummaryResponse | null,
): OrchestrationView | null {
  const hasScope = Boolean(scopeAnalysis && (scopeAnalysis.items?.length ?? 0) > 0)
  const hasEstimate = Boolean(estimateSummary && ((estimateSummary.lines?.length ?? 0) > 0 || estimateSummary.totalMd > 0))
  const hasItems = Boolean(reviewDetail && (reviewDetail.items?.length ?? 0) > 0)

  if (!hasScope && !hasEstimate && !hasItems) return null

  const items: OrchestrationItemDto[] = (reviewDetail?.items && reviewDetail.items.length > 0)
    ? reviewDetail.items.map((it, idx) => ({
        item_id: it.requestItemId,
        display_no: `R${idx + 1}`,
        item_type: it.itemType || 'CHANGE',
        change_kind: it.changeKind || null,
        text: it.content || '요청 항목',
      }))
    : (scopeAnalysis?.items ?? []).map((si, idx) => ({
        item_id: si.requestItemId,
        display_no: `R${idx + 1}`,
        item_type: 'CHANGE',
        change_kind: null,
        text: si.reason || `분석 항목 R${idx + 1}`,
      }))

  const isCompleted = reviewDetail?.reviewStatus === 'APPROVED' || hasScope || hasEstimate

  const estimateLines = (estimateSummary?.lines ?? []).map((line) => ({
    task: line.task || '영향 작업',
    role: line.jobRoleId || 'DEVELOPER',
    md: line.estimatedMd || 0,
    assumption: line.assumptions || '기본 산정',
    item_ids: line.itemIds || [],
  }))

  return {
    runId: `legacy-${requestId.slice(0, 8)}`,
    status: isCompleted ? 'waiting_final_review' : 'ready',
    action: null,
    reason: null,
    stateRevision: 1,
    items,
    latestScopeAnalysis: scopeAnalysis
      ? {
          status: scopeAnalysis.status || 'READY_FOR_REVIEW',
          assessments: (scopeAnalysis.items ?? []).map((si) => ({
            item_id: si.requestItemId,
            label: (si.disposition || 'in_scope').toLowerCase(),
            rationale: si.reason || '',
            evidence: (si.evidences ?? []).map((e) => ({
              doc_id: 'contract',
              doc_version: 'v1.0',
              section_id: e.itemEvidenceId,
              quote: e.quote || '',
              verified: true,
            })),
          })),
        }
      : undefined,
    estimateSummary: {
      estimates: estimateLines.length > 0
        ? [
            {
              item_ids: estimateLines.flatMap((l) => l.item_ids),
              status: 'COMPLETED',
              lines: estimateLines,
              totals: {
                md: estimateSummary?.totalMd || 0,
                cost: estimateSummary?.totalCost || 0,
                price: estimateSummary?.totalPrice || 0,
              },
            },
          ]
        : [],
      pricing: estimateSummary
        ? {
            total_md: String(estimateSummary.totalMd || 0),
            labor_price: estimateSummary.totalPrice || 0,
            currency: estimateSummary.currency || 'KRW',
            vat_included: false,
          }
        : undefined,
    },
    agentStates: {
      agent1: { status: 'COMPLETED', currentResultId: 'legacy-a1', resultRevision: 1, stale: false },
      agent2: { status: hasScope ? 'COMPLETED' : 'SKIPPED', currentResultId: hasScope ? 'legacy-a2' : null, resultRevision: 1, stale: false },
      agent3: { status: hasEstimate || hasScope ? 'COMPLETED' : 'SKIPPED', currentResultId: hasEstimate ? 'legacy-a3' : null, resultRevision: 1, stale: false },
    },
  }
}


