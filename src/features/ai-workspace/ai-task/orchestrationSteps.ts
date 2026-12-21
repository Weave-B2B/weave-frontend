import { isPendingQuestion } from './questionAnswer'
import { isSyntheticRunView } from './syntheticView'
import type { OrchestrationView } from '../api/workflow'
import type { ExecutionStepItem, OrchestrationErrorDetail, OrchestrationScreenVariant } from './orchestrationTypes'

export function formatTimeStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatShortTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function runShortLabelOf(runId: string | null | undefined): string {
  if (!runId) return '미생성'
  return `작업 ${runId.slice(0, 8)}`
}

export function countScopeEvidence(view: OrchestrationView): { assessmentCount: number; evidenceCount: number } {
  const assessments = view.latestScopeAnalysis?.assessments ?? []
  const evidenceCount = assessments.reduce((sum, item) => sum + (item.evidence?.length ?? 0), 0)
  return { assessmentCount: assessments.length, evidenceCount }
}

export function isEstimateUnnecessary(view: OrchestrationView): boolean {
  const assessments = view.latestScopeAnalysis?.assessments ?? []
  return (view.status === 'waiting_final_review' || view.status === 'completed')
    && !hasOpenQuestions(view)
    && assessments.length > 0
    && assessments.every(({ label }) => label === 'in_scope' || label === 'approved_change')
}

export function summarizeEstimateImpact(view: OrchestrationView): string {
  const pricing = view.estimateSummary?.pricing
  const estimates = view.estimateSummary?.estimates ?? []
  const parsedMd = pricing?.total_md != null && String(pricing.total_md).trim() !== '' ? Number(pricing.total_md) : null
  const groupMd = estimates.reduce((sum, group) => sum + (group.totals?.md ?? 0), 0)
  const totalMd = parsedMd !== null && Number.isFinite(parsedMd) ? parsedMd : groupMd
  const supplyAmount = pricing?.supply_amount ?? estimates.reduce((sum, group) => sum + (group.totals?.price ?? 0), 0)

  const hasLines = estimates.some((g) => (g.lines?.length ?? 0) > 0) || (pricing?.lines?.length ?? 0) > 0
  if (!hasLines && totalMd === 0) {
    return isEstimateUnnecessary(view) ? '추가 공수 산정 불필요 (기존 계약 범위 내)' : '추가 확인 필요'
  }
  const mdText = Number.isFinite(totalMd) ? totalMd.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) : '0'
  const priceText = Number.isFinite(supplyAmount) ? `${supplyAmount.toLocaleString('ko-KR')}원` : '산정 확인'
  return `총 ${mdText} MD · 공급가액 ${priceText} 산정`
}

export function summarizeDocuments(view: OrchestrationView, withoutEstimate: boolean): string {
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
        summary: assessmentCount > 0 && evidenceCount === 0
          ? `항목 ${assessmentCount}건 범위 판정 · 연결된 계약 근거 없음 (판정 근거를 직접 확인해 주세요)`
          : `항목 ${assessmentCount}건 범위 판정 · 인용 근거 ${evidenceCount}건 확인`,
        tone: partial || (assessmentCount > 0 && evidenceCount === 0) ? 'warning' : 'completed',
        badgeLabel: partial ? '일부 완료' : assessmentCount > 0 && evidenceCount === 0 ? '근거 없음' : '완료',
        badgeVariant: partial || (assessmentCount > 0 && evidenceCount === 0) ? 'warning' : 'success',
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
          summary: summarizeEstimateImpact(view),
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

export const isActiveTone = (tone: ExecutionStepItem['tone']) => tone === 'running' || tone === 'delayed'

export const hasOpenQuestions = (view: OrchestrationView | null | undefined): boolean =>
  Boolean(view?.questions?.some((q) => isPendingQuestion(q) && q.blocking !== false))

const hasDraftDocuments = (view: OrchestrationView | null | undefined): boolean =>
  Object.keys(view?.documents ?? {}).some((k) => Boolean(view?.documents?.[k]?.body?.trim()))

/**
 * 모든 에이전트(A1·A2·A3)가 끝나고 초안까지 생성됐는데도 서버 status가 'running'(action=null)으로 남은 상태.
 * (예: 질문 답변 대기 또는 Agent 3 still requires input으로 final-review-requests가 보류된 경우)
 */
export function isCompletedPipelineStillRunning(view: OrchestrationView | null | undefined): boolean {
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
  // Terminal notices reflect the current server state; execution history remains in logs.
  let steps = base.filter((s) => !TERMINAL_STEP_KEYS.has(s.key))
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
    const openCount = (view.questions ?? []).filter(isPendingQuestion).length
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
  // 서버 실행이 없는 임시 실행은 접수·진행 중으로 보지 않는다 (#108)
  if (state.view?.status === 'ready' && isSyntheticRunView(state.view)) return 'idle'
  if (state.view?.status === 'waiting_input' || state.view?.status === 'waiting' || waitingInputFallback) return 'needs_info'
  if (hasPartialEvidenceWarning(state.view)) return 'partial_failure'
  if (state.view?.status === 'waiting_final_review' || state.view?.status === 'completed') return 'completed'
  if (state.view?.status === 'ready') return 'accepted'
  return 'idle'
}
