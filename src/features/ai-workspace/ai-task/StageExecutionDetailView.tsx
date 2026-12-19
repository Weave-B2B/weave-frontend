import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { getOrchestrationProgress, type ProgressEventDto } from '../api/workflow'
import type { ExecutionStepItem } from './orchestrationTypes'
import { WorkTypeIcon } from './WorkTypeIcon'
import { formatProgressMessage } from './progressDisplay'

export interface StageExecutionDetailViewProps {
  projectId: string
  requestId: string
  runId: string | null | undefined
  stateRevision?: number
  isRunActive: boolean
  step: ExecutionStepItem
  initialEvents?: ProgressEventDto[]
  className?: string
  onBack: () => void
}

export interface TimelineLogEntry {
  key: string
  seq: number
  occurredAt: string
  status: 'running' | 'completed' | 'failed' | 'retrying' | string
  iconType: string
  message: string
  durationMs?: number | null
  metaBadges: Array<{ label: string; value: string }>
}

function stageAgentSubtitle(stepKey: string): string {
  if (stepKey === 'analyze_request') return '요청 구조화 에이전트 · Agent 1'
  if (stepKey === 'assess_scope' || stepKey.startsWith('assess_scope_retry')) {
    return '계약 범위 검토 에이전트 · Agent 2'
  }
  if (stepKey === 'estimate_impact') return '영향·공수 산정 에이전트 · Agent 3'
  if (stepKey === 'draft_documents' || stepKey === 'finalize_review') return '안내·합의 초안 에이전트 · Agent 3'
  if (stepKey === 'waiting_input' || stepKey === 'waiting_hold') return '질문·보류 판단 · Clarifier Gate'
  return '오케스트레이션 총괄 · Zipper AI'
}

export function primaryStageIdForStep(stepKey: string): string {
  if (stepKey.startsWith('assess_scope_retry')) return 'assess_scope_retry'
  if (stepKey === 'finalize_review') return 'draft_documents'
  return stepKey
}

function parentStageOf(ev: ProgressEventDto): string | null {
  const fromArgs = ev.argsSummary?.parent_stage_id
  if (typeof fromArgs === 'string' && fromArgs) return fromArgs
  const fromRes = ev.resultSummary?.parent_stage_id
  if (typeof fromRes === 'string' && fromRes) return fromRes
  return null
}

export function filterEventsForStage(
  allEvents: ProgressEventDto[],
  stepKey: string,
  selectedExecutionId?: string | null,
): { events: ProgressEventDto[]; executionIds: string[]; activeExecutionId: string | null } {
  const primary = primaryStageIdForStep(stepKey)
  const isTerminalStep = ['waiting_input', 'waiting_hold', 'waiting_final_review', 'completed', 'run_error'].includes(stepKey)

  const stageMatches = allEvents.filter((ev) => {
    if (isTerminalStep) {
      if (stepKey === 'run_error') return ev.status === 'failed' || ev.stageId === 'clarifier_gate' || ev.stageId === 'supervisor_decision'
      return ev.stageId === 'clarifier_gate' || ev.stageId === 'supervisor_decision'
    }
    if (ev.stageId === primary) return true
    if (ev.stageId === 'clarifier_gate' || ev.stageId === 'supervisor_decision') {
      const parent = parentStageOf(ev)
      if (primary === 'assess_scope_retry') return parent === 'assess_scope_retry'
      return parent === primary
    }
    return false
  })

  const executionIds: string[] = []
  const execBounds = new Map<string, { minSeq: number; maxSeq: number }>()
  for (const ev of stageMatches) {
    if (ev.stageId === primary && ev.agentExecutionId) {
      if (!execBounds.has(ev.agentExecutionId)) {
        executionIds.push(ev.agentExecutionId)
        execBounds.set(ev.agentExecutionId, { minSeq: ev.seq, maxSeq: ev.seq })
      } else {
        const b = execBounds.get(ev.agentExecutionId)!
        b.maxSeq = Math.max(b.maxSeq, ev.seq)
      }
    }
  }

  const retryMatch = /^assess_scope_retry_(\d+)$/.exec(stepKey)
  const retryExecId =
    retryMatch && executionIds.length > 0
      ? executionIds[Math.min(Math.max(0, Number(retryMatch[1]) - 2), executionIds.length - 1)]
      : null

  const activeExecutionId =
    selectedExecutionId && execBounds.has(selectedExecutionId)
      ? selectedExecutionId
      : retryExecId ?? executionIds[executionIds.length - 1] ?? null

  if (!activeExecutionId || executionIds.length <= 1) {
    return { events: stageMatches, executionIds, activeExecutionId }
  }

  const idx = executionIds.indexOf(activeExecutionId)
  const bound = execBounds.get(activeExecutionId)!
  const prevEnd = idx > 0 ? execBounds.get(executionIds[idx - 1])!.maxSeq : -1
  const nextStart = idx < executionIds.length - 1 ? execBounds.get(executionIds[idx + 1])!.minSeq : Number.MAX_SAFE_INTEGER

  const filtered = stageMatches.filter((ev) => {
    if (ev.stageId === primary && ev.agentExecutionId) {
      return ev.agentExecutionId === activeExecutionId
    }
    return ev.seq > prevEnd && ev.seq < nextStart && ev.seq >= bound.minSeq - 5
  })
  return { events: filtered, executionIds, activeExecutionId }
}

function formatClockTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function formatDuration(ms: number | null | undefined): string | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null
  if (ms < 1000) return `${Math.round(ms)}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

function collectMetaBadges(ev: ProgressEventDto): Array<{ label: string; value: string }> {
  const badges: Array<{ label: string; value: string }> = []
  const args = ev.argsSummary ?? {}
  const res = ev.resultSummary ?? {}
  const itemLabel = args.item_label ?? res.item_label
  if (typeof itemLabel === 'string' && itemLabel) {
    badges.push({ label: '항목', value: itemLabel })
  }
  if (typeof args.query === 'string' && args.query) {
    badges.push({ label: '검색어', value: args.query })
  }
  const docName = (res.document_name ?? args.document_name) as string | undefined
  const secName = (res.section_name ?? args.section_name) as string | undefined
  if (docName || secName) {
    badges.push({ label: '문서', value: [docName, secName].filter(Boolean).join(' · ') })
  }
  const issueKey = (res.issue_key ?? args.issue_key) as string | undefined
  if (issueKey) {
    badges.push({ label: 'Jira', value: issueKey })
  }
  const repo = (res.repository ?? args.repository) as string | undefined
  const prNo = (res.pr_number ?? args.pr_number) as number | undefined
  if (repo || prNo != null) {
    const val = [repo, prNo != null ? `PR #${prNo}` : null].filter(Boolean).join(' ')
    badges.push({ label: 'GitHub', value: val })
  }
  if (typeof res.count === 'number') {
    badges.push({ label: '결과', value: `${res.count}건` })
  }
  return badges
}

function resolveTimelinePairKey(ev: ProgressEventDto): string | null {
  if (ev.toolCallId) return `call:${ev.toolCallId}`
  const scope = ev.agentExecutionId || ev.stageId
  if (ev.eventType === 'decision_start' || ev.eventType === 'decision_retry' || ev.eventType === 'decision_done') {
    return `decision:${scope}`
  }
  if (ev.eventType === 'calc_cost_start' || ev.eventType === 'agent3_finalize_done') {
    return `calc_cost:${scope}`
  }
  if (ev.eventType === 'agent1_target_guard') {
    return `a1_guard:${scope}`
  }
  return null
}

export function pairTimelineEvents(
  events: ProgressEventDto[],
  options: { stageClosed?: boolean; stageFailed?: boolean } = {},
): TimelineLogEntry[] {
  const entries: TimelineLogEntry[] = []
  const meta: Array<{ execKey: string; hasToolCallId: boolean; seq: number }> = []
  const byPairKey = new Map<string, number>()
  const pairStartArgs = new Map<string, Record<string, unknown>>()

  for (const ev of events) {
    // agent_start/agent_done 래퍼는 세부 도구·단계 이벤트가 있을 때 중복을 줄이기 위해 주요 완료/실패만 남긴다
    if (ev.eventType === 'agent_start' && events.some((other) => other.seq !== ev.seq && other.stageId === ev.stageId)) {
      continue
    }
    const pairKey = resolveTimelinePairKey(ev)
    if (pairKey && byPairKey.has(pairKey)) {
      const idx = byPairKey.get(pairKey)!
      const prev = entries[idx]
      const mergedBadges = collectMetaBadges({
        ...ev,
        argsSummary: { ...(pairStartArgs.get(pairKey) ?? {}), ...(ev.argsSummary ?? {}) },
      })
      entries[idx] = {
        ...prev,
        status: ev.status,
        iconType: ev.iconType || prev.iconType,
        message: ev.message || prev.message,
        durationMs: ev.durationMs ?? prev.durationMs,
        metaBadges: mergedBadges.length > 0 ? mergedBadges : prev.metaBadges,
      }
      meta[idx] = { ...meta[idx], seq: ev.seq }
      continue
    }

    const entry: TimelineLogEntry = {
      key: ev.eventId || `seq-${ev.seq}`,
      seq: ev.seq,
      occurredAt: formatClockTime(ev.occurredAt),
      status: ev.status,
      iconType: ev.iconType || 'analysis',
      message: ev.message,
      durationMs: ev.durationMs,
      metaBadges: collectMetaBadges(ev),
    }
    if (pairKey) {
      byPairKey.set(pairKey, entries.length)
      if (ev.argsSummary) pairStartArgs.set(pairKey, ev.argsSummary)
    }
    entries.push(entry)
    meta.push({
      execKey: ev.agentExecutionId || ev.stageId,
      hasToolCallId: Boolean(ev.toolCallId),
      seq: ev.seq,
    })
  }

  const maxSeqByExec = new Map<string, number>()
  for (let i = 0; i < entries.length; i++) {
    const m = meta[i]
    maxSeqByExec.set(m.execKey, Math.max(maxSeqByExec.get(m.execKey) ?? -1, m.seq))
  }

  const hasExplicitFailure = entries.some((e) => e.status === 'failed')
  let lastUnclosedIdx = -1
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].status === 'running' || entries[i].status === 'retrying') {
      lastUnclosedIdx = i
    }
  }

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    if (entry.status !== 'running' && entry.status !== 'retrying') continue
    const m = meta[i]
    const supersededInExec = !m.hasToolCallId && (maxSeqByExec.get(m.execKey) ?? m.seq) > m.seq
    if (supersededInExec || options.stageClosed) {
      const markFailed = Boolean(options.stageClosed && options.stageFailed && !hasExplicitFailure && i === lastUnclosedIdx)
      entries[i] = { ...entry, status: markFailed ? 'failed' : 'completed' }
    }
  }

  return entries
}

function TimelineStatusGlyph({ status }: { status: string }) {
  if (status === 'completed') return <span className="wv-aitask__detail-glyph is-done" aria-label="완료">✓</span>
  if (status === 'failed') return <span className="wv-aitask__detail-glyph is-fail" aria-label="실패">!</span>
  if (status === 'retrying') return <span className="wv-aitask__detail-glyph is-retry" aria-label="재검증">↻</span>
  return (
    <span className="wv-aitask__detail-glyph is-running" aria-label="진행 중">
      <span className="wv-aitask__step-spinner" aria-hidden="true" />
    </span>
  )
}

export function StageExecutionDetailView({
  projectId,
  requestId,
  runId,
  stateRevision,
  isRunActive,
  step,
  initialEvents,
  className,
  onBack,
}: StageExecutionDetailViewProps) {
  const matchingInitial = useMemo(
    () => (runId && initialEvents ? initialEvents.filter((ev) => ev.runId === runId) : []),
    [initialEvents, runId],
  )
  const [events, setEvents] = useState<ProgressEventDto[]>(() => matchingInitial)
  const [loading, setLoading] = useState<boolean>(Boolean(runId) && matchingInitial.length === 0)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [selectedExecId, setSelectedExecId] = useState<string | null>(null)
  const lastSeqRef = useRef<number>(matchingInitial.reduce((max, ev) => Math.max(max, ev.seq), 0))
  const seenIdsRef = useRef<Set<string>>(new Set(matchingInitial.map((ev) => ev.eventId)))
  const prevRunIdRef = useRef<string | null | undefined>(runId)

  useEffect(() => {
    if (prevRunIdRef.current === runId) return
    prevRunIdRef.current = runId
    lastSeqRef.current = 0
    seenIdsRef.current = new Set()
    setEvents([])
    setSelectedExecId(null)
    setErrorMsg(null)
  }, [runId])

  useEffect(() => {
    if (!matchingInitial.length) return
    const fresh = matchingInitial.filter((ev) => !seenIdsRef.current.has(ev.eventId))
    if (fresh.length === 0) return
    fresh.forEach((ev) => seenIdsRef.current.add(ev.eventId))
    lastSeqRef.current = Math.max(lastSeqRef.current, ...fresh.map((ev) => ev.seq))
    setEvents((prev) => [...prev, ...fresh].sort((a, b) => a.seq - b.seq))
    setLoading(false)
  }, [matchingInitial])

  useEffect(() => {
    if (!projectId || !requestId || !runId) {
      setLoading(false)
      return
    }
    let cancelled = false
    let inFlight = false

    const fetchDelta = async (initial: boolean) => {
      if (inFlight || cancelled) return
      inFlight = true
      if (initial && events.length === 0) setLoading(true)
      try {
        const res = await getOrchestrationProgress(projectId, requestId, lastSeqRef.current)
        if (cancelled) return
        if (res.events && res.events.length > 0) {
          const fresh = res.events.filter((ev) => !seenIdsRef.current.has(ev.eventId))
          if (fresh.length > 0) {
            fresh.forEach((ev) => seenIdsRef.current.add(ev.eventId))
            setEvents((prev) => [...prev, ...fresh].sort((a, b) => a.seq - b.seq))
          }
          lastSeqRef.current = Math.max(lastSeqRef.current, res.lastSeq)
        }
        setErrorMsg(null)
      } catch {
        if (!cancelled && events.length === 0) {
          setErrorMsg('상세 실행 로그를 불러오지 못했습니다.')
        }
      } finally {
        inFlight = false
        if (!cancelled) setLoading(false)
      }
    }

    void fetchDelta(true)
    if (!isRunActive) {
      return () => {
        cancelled = true
      }
    }
    const timer = setInterval(() => {
      void fetchDelta(false)
    }, 1000)

    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [projectId, requestId, runId, stateRevision, isRunActive])

  const { events: stageEvents, executionIds, activeExecutionId } = useMemo(
    () => filterEventsForStage(events, step.progressStageId ?? step.key, step.progressExecutionId ?? selectedExecId),
    [events, step.key, step.progressStageId, step.progressExecutionId, selectedExecId],
  )
  const stageClosed = !isRunActive || (step.tone !== 'running' && step.tone !== 'delayed')
  const timeline = useMemo(
    () => pairTimelineEvents(stageEvents, { stageClosed, stageFailed: step.tone === 'error' }),
    [stageEvents, stageClosed, step.tone],
  )

  return (
    <section className={`wv-aitask__detail-view${className ? ` ${className}` : ''}`} aria-label={`${step.title} 상세 실행 로그`}>
      <div className="wv-aitask__detail-topbar">
        <button type="button" className="wv-aitask__detail-back" onClick={onBack}>
          <ArrowLeft size={14} aria-hidden="true" />
          <span>전체 실행 과정</span>
        </button>
      </div>

      <header className="wv-aitask__detail-head">
        <div className="wv-aitask__detail-title-row">
          <h3 className="wv-aitask__detail-title">{step.title}</h3>
          <span className={`wv-aitask__badge is-${step.badgeVariant}`}>{step.badgeLabel}</span>
        </div>
        <p className="wv-aitask__detail-subtitle">{stageAgentSubtitle(step.progressStageId ?? step.key)}</p>
        {!step.progressExecutionId && executionIds.length > 1 && (
          <div className="wv-aitask__detail-attempts" role="tablist" aria-label="실행 회차 선택">
            {executionIds.map((execId, idx) => (
              <button
                key={execId}
                type="button"
                role="tab"
                aria-selected={execId === activeExecutionId}
                className={`wv-aitask__detail-attempt-tab${execId === activeExecutionId ? ' is-active' : ''}`}
                onClick={() => setSelectedExecId(execId)}
              >
                {idx + 1}회차 실행
              </button>
            ))}
          </div>
        )}
      </header>

      <div className="wv-aitask__detail-body">
        {loading && timeline.length === 0 ? (
          <p className="wv-aitask__detail-empty" role="status">상세 실행 로그를 불러오고 있어요…</p>
        ) : errorMsg && timeline.length === 0 ? (
          <p className="wv-aitask__detail-empty" role="status">{errorMsg}</p>
        ) : timeline.length === 0 ? (
          <p className="wv-aitask__detail-empty" role="status">
            {step.tone === 'running' || step.tone === 'delayed'
              ? '세부 작업 이벤트를 수집하고 있어요. 잠시 후 표시됩니다.'
              : '이 단계에 기록된 세부 작업 로그가 없습니다.'}
          </p>
        ) : (
          <ol className="wv-aitask__detail-timeline">
            {timeline.map((item) => {
              const dur = formatDuration(item.durationMs)
              return (
                <li key={item.key} className={`wv-aitask__detail-item is-${item.status}`}>
                  <div className="wv-aitask__detail-time-col">
                    <span className="wv-aitask__detail-time">{item.occurredAt}</span>
                    <TimelineStatusGlyph status={item.status} />
                  </div>
                  <div className="wv-aitask__detail-content">
                    <div className="wv-aitask__detail-msg-row">
                      <WorkTypeIcon type={item.iconType} size={14} />
                      <span className="wv-aitask__detail-msg" title={formatProgressMessage(item.message)}>{formatProgressMessage(item.message)}</span>
                      {dur && <span className="wv-aitask__detail-dur">{dur}</span>}
                    </div>
                    {item.metaBadges.length > 0 && (
                      <div className="wv-aitask__detail-meta-row">
                        {item.metaBadges.map((badge, bIdx) => (
                          <span key={`${badge.label}-${bIdx}`} className="wv-aitask__detail-meta-pill">
                            <strong>{badge.label}:</strong> {badge.value}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </section>
  )
}
