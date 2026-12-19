import type { OrchestrationView, ProgressEventDto } from '../api/workflow'
import type { ExecutionStepItem } from './orchestrationTypes'

export interface LiveStepDisplay {
  iconType: string
  message: string
  seq: number
}

export interface ProgressDisplayControllerOptions {
  now?: () => number
  minDisplayMs?: number
  longDisplayMs?: number
  maxQueueDepth?: number
  onChange?: () => void
}

type StageChannelState = {
  lastSeenSeq: number
  current: LiveStepDisplay | null
  displayedAtMs: number
  queue: ProgressEventDto[]
  timer: ReturnType<typeof setTimeout> | null
}

function isActiveStep(tone: ExecutionStepItem['tone']): boolean {
  return tone === 'running' || tone === 'delayed'
}

export function resolveStageKeyForEvent(stepKey: string): string[] {
  if (stepKey === 'assess_scope' || stepKey.startsWith('assess_scope_retry')) {
    return stepKey.startsWith('assess_scope_retry')
      ? ['assess_scope_retry', 'assess_scope']
      : ['assess_scope']
  }
  if (stepKey === 'finalize_review') {
    return ['draft_documents', 'estimate_impact']
  }
  return [stepKey]
}

export function pickLatestProgressForStep(
  stepKey: string,
  byStage: Record<string, ProgressEventDto> | undefined,
  isPrimaryActiveStep: boolean,
): ProgressEventDto | null {
  if (!byStage) return null
  const candidates: ProgressEventDto[] = []
  for (const key of resolveStageKeyForEvent(stepKey)) {
    const ev = byStage[key]
    if (ev) candidates.push(ev)
  }
  let best = candidates.sort((a, b) => b.seq - a.seq)[0] ?? null

  if (isPrimaryActiveStep) {
    const supervisor = byStage['supervisor_decision']
    const clarifier = byStage['clarifier_gate']
    for (const overlay of [supervisor, clarifier]) {
      if (!overlay) continue
      const activeOverlay = overlay.status === 'running' || overlay.status === 'retrying'
      if (activeOverlay && (!best || overlay.seq > best.seq)) {
        best = overlay
      }
    }
  }
  return best
}

export function createProgressDisplayController(options: ProgressDisplayControllerOptions = {}) {
  const nowFn = options.now ?? (() => Date.now())
  const minDisplayMs = options.minDisplayMs ?? 500
  const longDisplayMs = Math.min(1500, options.longDisplayMs ?? 950)
  const maxQueueDepth = options.maxQueueDepth ?? 2
  const channels = new Map<string, StageChannelState>()
  let lastRunId: string | null = null
  let disposed = false

  const clearTimer = (ch: StageChannelState) => {
    if (ch.timer !== null) {
      clearTimeout(ch.timer)
      ch.timer = null
    }
  }

  const resetChannel = (key: string) => {
    const ch = channels.get(key)
    if (!ch) return
    clearTimer(ch)
    ch.queue = []
    ch.current = null
  }

  const minHoldFor = (message: string) => (message.length >= 55 ? longDisplayMs : minDisplayMs)

  const trimQueue = (ch: StageChannelState) => {
    if (ch.queue.length <= maxQueueDepth) return
    // 중간 완료(completed) 이벤트는 건너뛰고 최신 진행 중 / 최신 이벤트 중심으로 유지한다
    const nonCompleted = ch.queue.filter((ev) => ev.status !== 'completed')
    const pool = nonCompleted.length > 0 ? nonCompleted : ch.queue
    ch.queue = pool.slice(-maxQueueDepth)
  }

  const scheduleNext = (key: string, ch: StageChannelState) => {
    if (disposed || ch.timer !== null || ch.queue.length === 0) return
    const now = nowFn()
    const hold = ch.current ? minHoldFor(ch.current.message) : 0
    const remaining = Math.max(0, ch.displayedAtMs + hold - now)

    const flush = () => {
      ch.timer = null
      if (disposed) return
      const next = ch.queue.shift()
      if (!next) return
      ch.current = { iconType: next.iconType || 'analysis', message: next.message, seq: next.seq }
      ch.displayedAtMs = nowFn()
      options.onChange?.()
      if (ch.queue.length > 0) {
        scheduleNext(key, ch)
      }
    }

    if (remaining <= 0) {
      flush()
    } else {
      ch.timer = setTimeout(flush, remaining)
    }
  }

  const enqueueEventForStep = (stepKey: string, ev: ProgressEventDto) => {
    let ch = channels.get(stepKey)
    if (!ch) {
      ch = { lastSeenSeq: 0, current: null, displayedAtMs: 0, queue: [], timer: null }
      channels.set(stepKey, ch)
    }
    if (ev.seq <= ch.lastSeenSeq) return
    ch.lastSeenSeq = ev.seq

    if (ev.status === 'failed') {
      clearTimer(ch)
      ch.queue = []
      ch.current = { iconType: ev.iconType || 'analysis', message: ev.message, seq: ev.seq }
      ch.displayedAtMs = nowFn()
      return
    }

    if (!ch.current) {
      ch.current = { iconType: ev.iconType || 'analysis', message: ev.message, seq: ev.seq }
      ch.displayedAtMs = nowFn()
      return
    }

    ch.queue.push(ev)
    trimQueue(ch)
    scheduleNext(stepKey, ch)
  }

  const ingestEvents = (
    view: OrchestrationView | null,
    events: ProgressEventDto[],
    steps: ExecutionStepItem[],
  ) => {
    if (disposed || !events.length) return
    if (!view || (lastRunId && view.runId !== lastRunId)) {
      channels.forEach((_, key) => resetChannel(key))
      channels.clear()
      lastRunId = view?.runId ?? null
    } else if (view?.runId) {
      lastRunId = view.runId
    }

    const activeSteps = steps.filter((s) => isActiveStep(s.tone))
    const primaryActiveKey = activeSteps.length > 0 ? activeSteps[activeSteps.length - 1].key : null

    for (const ev of events) {
      let targetKey: string | null = null
      for (const step of activeSteps) {
        if (resolveStageKeyForEvent(step.key).includes(ev.stageId)) {
          targetKey = step.key
          break
        }
      }
      if (!targetKey && primaryActiveKey && (ev.stageId === 'supervisor_decision' || ev.stageId === 'clarifier_gate')) {
        targetKey = primaryActiveKey
      }
      if (targetKey) {
        enqueueEventForStep(targetKey, ev)
      }
    }
  }

  const ingest = (view: OrchestrationView | null, steps: ExecutionStepItem[]) => {
    if (disposed) return
    if (!view || (lastRunId && view.runId !== lastRunId)) {
      channels.forEach((_, key) => resetChannel(key))
      channels.clear()
      lastRunId = view?.runId ?? null
    } else if (view?.runId) {
      lastRunId = view.runId
    }

    const activeKeys = new Set(steps.filter((s) => isActiveStep(s.tone)).map((s) => s.key))
    const activeArr = Array.from(activeKeys)
    const primaryActiveKey = activeArr[activeArr.length - 1] ?? null

    for (const key of Array.from(channels.keys())) {
      if (!activeKeys.has(key)) {
        resetChannel(key)
      }
    }

    if (!view?.latestProgressByStage) return

    for (const step of steps) {
      if (!isActiveStep(step.tone)) continue
      const ev = pickLatestProgressForStep(
        step.key,
        view.latestProgressByStage,
        step.key === primaryActiveKey,
      )
      if (!ev) continue
      enqueueEventForStep(step.key, ev)
    }
  }

  const applyToSteps = (steps: ExecutionStepItem[]): ExecutionStepItem[] => {
    let changed = false
    const next = steps.map((step) => {
      if (!isActiveStep(step.tone)) {
        if (step.liveMessage || step.liveIconType) {
          changed = true
          const { liveMessage: _m, liveIconType: _i, ...rest } = step
          return rest
        }
        return step
      }
      const live = channels.get(step.key)?.current
      if (!live) return step
      if (step.liveMessage === live.message && step.liveIconType === live.iconType) return step
      changed = true
      return { ...step, liveIconType: live.iconType, liveMessage: live.message }
    })
    return changed ? next : steps
  }

  const dispose = () => {
    disposed = true
    channels.forEach((ch) => clearTimer(ch))
    channels.clear()
  }

  return { ingest, ingestEvents, applyToSteps, dispose }
}

/** 실행 ID별 이벤트를 실행 순서대로 표시한다. 상태 API는 같은 에이전트의 최신 결과만 보유한다. */
export function stepsFromProgressEvents(steps: ExecutionStepItem[], events: ProgressEventDto[], runId?: string | null): ExecutionStepItem[] {
  const titles: Record<string, string> = {
    analyze_request: '요청 내용 및 항목 분석', assess_scope: '관련 문서·계약 근거 검토',
    assess_scope_retry: '추가 계약 근거 재검토', estimate_impact: '영향·공수·일정 산정',
    draft_documents: '검토 결과 및 안내 초안 정리',
  }
  const executions = new Map<string, { start: ProgressEventDto; latest: ProgressEventDto; end?: ProgressEventDto }>()
  for (const ev of events) {
    if (ev.runId !== runId || !ev.agentExecutionId || !titles[ev.stageId]) continue
    const id = `${ev.stageId}:${ev.agentExecutionId}`
    const current = executions.get(id)
    if (ev.eventType === 'agent_start' && !current) executions.set(id, { start: ev, latest: ev })
    else if (current) {
      current.latest = ev
      if (ev.eventType === 'agent_done' || ev.eventType === 'agent_error') current.end = ev
    }
  }
  if (!executions.size) return steps
  const groups = Array.from(executions.values()).sort((a, b) => a.start.seq - b.start.seq)
  const represented = new Set(groups.map(({ start }) => start.stageId === 'assess_scope_retry' ? 'assess_scope_retry' : start.stageId))
  const isRepresented = (key: string) => represented.has(key.startsWith('assess_scope_retry') ? 'assess_scope_retry' : key)
  const existing = steps.filter((s) => !isRepresented(s.key))
  const terminal = new Set(['waiting_input', 'waiting_hold', 'waiting_final_review', 'completed', 'run_error'])
  const insertion = existing.findIndex((s) => s.key !== 'accepted')
  const position = insertion < 0 ? existing.length : insertion
  const projected: ExecutionStepItem[] = groups.map(({ start, latest, end }, index) => {
    const fallback = steps.find((s) => start.stageId === 'assess_scope_retry' ? s.key.startsWith('assess_scope_retry') : s.key === start.stageId)
    const closed = Boolean(end) || index < groups.length - 1
    const failed = end?.status === 'failed'
    const tone = failed ? 'error' : closed ? 'completed' : fallback?.tone === 'delayed' ? 'delayed' : 'running'
    return {
      key: `${start.stageId}__${start.agentExecutionId}`, progressStageId: start.stageId,
      progressExecutionId: start.agentExecutionId!, title: titles[start.stageId],
      summary: latest.message, liveMessage: latest.message, liveIconType: latest.iconType,
      tone, badgeLabel: failed ? '실패' : closed ? '완료' : tone === 'delayed' ? '지연' : '진행 중',
      badgeVariant: failed ? 'error' : closed ? 'success' : tone === 'delayed' ? 'warning' : 'info',
      updatedAt: fallback?.updatedAt ?? '',
    }
  })
  // 아직 진행 이벤트가 도착하지 않은 서버 상태와 종료 안내는 유지한다.
  return [...existing.slice(0, position), ...projected, ...existing.slice(position).filter((s) => !terminal.has(s.key)), ...existing.slice(position).filter((s) => terminal.has(s.key))]
}

/** 이전에 저장된 로그에서도 소요 시간 안내만 숨긴다. */
export function formatProgressMessage(message: string): string {
  const legacyScheduleMessages: Record<string, string> = {
    '운영 일정(WBS)과 담당자 가용성을 대조해 예상 개발 일정을 계산하고 있어요.': '계약 시작일·종료일과 변경 이력을 확인하고 있어요.',
    '운영 일정 및 마일스톤 대조를 완료했어요.': '계약 일정과 변경 이력 확인을 완료했어요.',
    'get_schedule 조회·처리 중 오류가 발생했어요.': '계약 일정을 확인하지 못했어요. 프로젝트 일정 정보와 연결 상태를 확인해 주세요.',
  }
  return (legacyScheduleMessages[message] ?? message).replace(/\s*\([^)]*(?:초|분|시간)[^)]*소요[^)]*\)/g, '').trim()
}
