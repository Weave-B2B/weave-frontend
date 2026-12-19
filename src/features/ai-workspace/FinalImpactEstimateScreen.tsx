import { rateCardIssueText, rateCardNeedsAttention } from '../billing/rateCardIssue'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { listChangeRequests } from '../requests/api/changeRequests'
import { pmJudgmentBlockReason, useItemJudgments } from './pmJudgmentGate'
import { ProjectMarginMetric } from '../billing/ProjectMarginMetric'
import { EstimateBasisEvidence, extractAssumptionSummary } from './EstimateBasisEvidence'
import { Plus, ChevronRight, Clock3, Bell, Search, Share2, Link2, Star, MoreHorizontal, Users, Info } from 'lucide-react'
import { addEstimateLine, updateEstimateLine } from '../agreements/api/estimateAgreement'
import { Modal } from '../../components/Modal'
import type { EstimateLineResponse, EstimateSummaryResponse } from '../agreements/api/estimateAgreement'
import type { EstimateRoleRate, RoleRateGrade } from '../projects/api/projects'
import {
  findConditionalOutOfScopeItemIds,
  notRequiredEstimateMessage,
  resolveEffectiveImpactResultStatus,
  resolveNotRequiredEstimateReason,
  type NotRequiredEstimateReason,
  type ReviewQuestionDto,
} from './api/workflow'
import { ImpactCommercialTerms, ImpactProposalDraft, ImpactQuestionDraft, ProjectFinancialView, SupervisorReview } from './FinalImpactEstimatePanels'
import { isSupervisorRunning, useFinalImpactEstimate, type FinalImpactData } from './useFinalImpactEstimate'
import { AppFrame } from '../../layouts/AppLayout'
import backIcon from '../../shared/assets/icons/navigate-back.svg'
import { amount, numeric } from './impactFormat'
import { ImpactMetric } from './ImpactMetric'

export type FinalImpactEstimateProps = {
  projectId: string
  requestId: string
  memberName: string
  companyRole: string
  projectRole: string | null
  canApprove: boolean
  initialView?: 'estimate' | 'proposal' | 'budget' | 'settlement'
  initialGuide?: string | null
  onHome: () => void
  onSettings: () => void
  onBack: () => void
  onRequestInbox: () => void
  onRequestWorkspace: () => void
  onRequestReview: () => void
  /** 고객 회신 메일 화면으로 (Gmail 임시저장 패널의 전송하기) */
  onOpenReplyMail?: () => void
  onDocuments: () => void
  onRequestAnalysis: () => void
}

type View = 'estimate' | 'proposal' | 'budget' | 'settlement'
const roles: Record<string, string> = { BE: '백엔드', FE: '프런트엔드', UX: 'UX', QA: 'QA', PM: 'PM' }
const gradeLabels: Record<RoleRateGrade, string> = { UNSPECIFIED: '등급 미구분', JUNIOR: '초급', MID: '중급', SENIOR: '고급' }
const rateLabel = (rate: EstimateRoleRate) => `${rate.jobRoleName} · ${gradeLabels[rate.grade ?? 'UNSPECIFIED']}`
const matchesAppliedRate = (line: EstimateLineResponse, rate: EstimateRoleRate) =>
  rate.jobRoleId === line.jobRoleId && (!line.roleRateId || line.roleRateId === rate.roleRateId)
const effort = (value?: number | string | null) => numeric(value) === null ? '—' : `${Number(value).toLocaleString('ko-KR')} MD`

interface ParsedEffortItem {
  name: string
  baseHours: string
  rangeText: string | null
  basisText: string | null
}

interface ParsedEffortBreakdown {
  totalLabel: string | null
  items: ParsedEffortItem[]
  overlapNote: string | null
}

function parseEffortBreakdown(assumptions: string | null | undefined): ParsedEffortBreakdown | null {
  if (!assumptions) return null
  const idx = assumptions.indexOf('[공수 내역]')
  if (idx < 0) return null
  const block = assumptions.slice(idx).trim()
  const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (lines.length === 0) return null

  const headerMatch = lines[0].match(/합계\s*([0-9]+(?:\.[0-9]+)?h)/)
  const totalLabel = headerMatch ? headerMatch[1] : null
  const items: ParsedEffortItem[] = []
  let overlapNote: string | null = null

  for (const line of lines.slice(1)) {
    if (!line.startsWith('-')) continue
    const body = line.slice(1).trim()
    if (!body) continue
    if (body.startsWith('중복 제외:')) {
      overlapNote = body.replace(/^중복 제외:\s*/, '').trim()
      continue
    }
    const m = body.match(/^(.+?)\s+(\d+(?:\.\d+)?h)(\([^)]*\))?(?:\s*·\s*(.*))?$/)
    if (m) {
      items.push({
        name: m[1].trim(),
        baseHours: m[2].trim(),
        rangeText: m[3]?.trim() || null,
        basisText: m[4]?.trim() || null,
      })
    } else {
      items.push({ name: body, baseHours: '', rangeText: null, basisText: null })
    }
  }

  if (items.length === 0 && !overlapNote) return null
  return { totalLabel, items, overlapNote }
}

type LineDraft = {
  roleRateId: string
  jobRoleId: string
  hoursText: string
  billable: boolean
}

function EstimatesTable({ data, showCosts, canEdit, snapshot, canViewCosts }: { data: FinalImpactData; showCosts: boolean; canViewCosts: boolean; canEdit: boolean; snapshot: EstimateSummaryResponse | null }) {
  const { state, rateCard } = data
  const lines = state.lines ?? []
  const items = state.request?.review?.items ?? []
  const currency = snapshot?.currency ?? 'KRW'
  const totalHours = snapshot?.pricing?.total_hours
  const rateOptions = rateCard.data?.rateCardVersionId === data.rateCardId ? rateCard.data?.roleRates ?? [] : []
  const scope = data.scope.data
  const excluded = scope?.reviewVersionId === state.reviewId && scope?.latestStatus === 'COMPLETED' && state.request?.value?.progressStatus !== 'NEEDS_REANALYSIS'
    ? scope.items.filter((item) => item.label === 'APPROVED_CHANGE') : []
  const hasMissingRate = rateCard.data?.rateCardVersionId === data.rateCardId && lines.some(line => !rateOptions.some(rate => matchesAppliedRate(line, rate)))
  const columnCount = 8
  const [adding, setAdding] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, LineDraft> | null>(null)
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({})
  const [hoveredTask, setHoveredTask] = useState<{ text: string | null; assumption: string | null; top: number; left: number } | null>(null)
  const [hoveredEffort, setHoveredEffort] = useState<{
    title: string
    totalLabel: string | null
    appliedLabel: string | null
    items: ParsedEffortItem[]
    overlapNote: string | null
    top: number
    left: number
  } | null>(null)
  const hoursPerMd = numeric(snapshot?.pricing?.hours_per_md) || rateCard.data?.hoursPerMd || 8
  const costLabel = showCosts ? null : canViewCosts ? '비공개' : '권한 없음'
  const editableLines = lines.filter((line) => canEdit && line.estimateStatus !== 'CONFIRMED')
  const editing = drafts !== null && editableLines.length > 0

  const startEdit = () => {
    if (!editableLines.length || data.busy) return
    const next: Record<string, LineDraft> = {}
    for (const line of editableLines) {
      const currentRate = line.roleRateId ? rateOptions.find((rate) => matchesAppliedRate(line, rate)) : undefined
      next[line.estimateLineId] = {
        roleRateId: currentRate?.roleRateId ?? (line.roleRateId ?? ''),
        jobRoleId: currentRate?.jobRoleId ?? line.jobRoleId,
        hoursText: String(line.estimatedMd * hoursPerMd),
        billable: line.billable !== false,
      }
    }
    setLineErrors({})
    setDrafts(next)
  }

  const cancelEdit = () => {
    if (data.busy) return
    setLineErrors({})
    setDrafts(null)
  }

  const updateDraft = (lineId: string, patch: Partial<LineDraft>) => {
    setDrafts((prev) => (prev && prev[lineId] ? { ...prev, [lineId]: { ...prev[lineId], ...patch } } : prev))
    setLineErrors((prev) => {
      if (!prev[lineId]) return prev
      const next = { ...prev }
      delete next[lineId]
      return next
    })
  }

  const submitEdits = () => {
    if (!drafts || data.busy) return
    const errors: Record<string, string> = {}
    const changes: Array<{
      line: EstimateLineResponse
      jobRoleId: string
      roleRateId?: string
      estimatedMd: number
      billable: boolean
      reason: string
    }> = []

    for (const line of editableLines) {
      const draft = drafts[line.estimateLineId]
      if (!draft) continue
      const nextHours = draft.hoursText.trim() ? Number(draft.hoursText) : NaN
      if (!Number.isFinite(nextHours) || nextHours < 0 || (nextHours / hoursPerMd) * 4 % 1 !== 0) {
        errors[line.estimateLineId] = `0 이상, ${hoursPerMd / 4}시간 단위로 입력해 주세요.`
        continue
      }
      const nextMd = nextHours / hoursPerMd
      const currentRate = line.roleRateId ? rateOptions.find((rate) => matchesAppliedRate(line, rate)) : undefined
      const roleChanged = Boolean(draft.roleRateId && draft.roleRateId !== (currentRate?.roleRateId ?? line.roleRateId ?? ''))
      const mdChanged = nextMd !== line.estimatedMd
      const billableChanged = draft.billable !== (line.billable !== false)
      if (!roleChanged && !mdChanged && !billableChanged) continue

      const reasons: string[] = []
      if (roleChanged) reasons.push('투입 직군·등급')
      if (mdChanged) reasons.push('공수')
      if (billableChanged) reasons.push('청구 처리 방식')
      changes.push({
        line,
        jobRoleId: draft.jobRoleId,
        roleRateId: draft.roleRateId || (line.roleRateId ?? undefined),
        estimatedMd: nextMd,
        billable: draft.billable,
        reason: `PM ${reasons.join('·')} 일괄 수정`,
      })
    }

    if (Object.keys(errors).length > 0) {
      setLineErrors(errors)
      return
    }
    if (changes.length === 0) {
      setDrafts(null)
      return
    }

    void data.act('견적 변경 저장', async () => {
      for (const change of changes) {
        await updateEstimateLine(change.line.estimateLineId, {
          task: change.line.task,
          jobRoleId: change.jobRoleId,
          roleRateId: change.roleRateId,
          estimatedMd: change.estimatedMd,
          assumptions: change.line.assumptions,
          estimateEditReason: change.reason,
          billable: change.billable,
        })
      }
      return '수정한 공수·직군·처리 방식을 저장하고 금액·일정·문안을 갱신했습니다.'
    }).then((ok) => {
      if (ok) {
        setLineErrors({})
        setDrafts(null)
      }
    })
  }

  return <section className="wv-final-impact__table-section" aria-labelledby="wv-final-impact-estimates">
    <div className="wv-final-impact__section-head"><div><h2 id="wv-final-impact-estimates">항목별 · 직군별 공수 및 단가</h2><p>수정 버튼을 눌러 직군·공수·처리 방식을 바꾼 뒤 저장하면 금액·일정·문안이 함께 갱신됩니다.</p></div>
      <div className="wv-final-impact__actions">
        {editing ? (
          <>
            <button type="button" disabled={data.busy} onClick={cancelEdit}>취소</button>
            <button type="button" className="is-primary" disabled={data.busy} onClick={submitEdits}>저장</button>
          </>
        ) : (
          <>
            <button type="button" disabled={!editableLines.length || data.busy} onClick={startEdit}>수정</button>
            <button type="button" disabled={!canEdit || !rateOptions.length} onClick={() => setAdding(true)}><Plus size={16} />과업 행 추가</button>
          </>
        )}
      </div>
    </div>
    <div className="wv-final-impact__table-scroll">
      {excluded.length > 0 && <p className="wv-final-impact__excluded"><strong>범위 내 · 변경합의 (견적 제외)</strong>
        {excluded.map((item) => [items.find(value => value.requestItemId === item.requestItemId)?.content, item.approvedChangeRef, item.rationale].filter(Boolean).join(' · ')).join(' / ')}</p>}
      <table aria-label="항목별 견적" className="wv-final-impact__table">
        <thead><tr><th scope="col">세부 과업 (항목)</th><th scope="col">투입 직군·등급</th><th scope="col" className="is-ai-effort">예상 공수 <span className="wv-final-impact__ai-col-tag">AI 추론</span></th>
          <th scope="col">내부 단가</th><th scope="col">원가 소계</th>
          <th scope="col">청구 단가</th><th scope="col">청구 소계</th><th scope="col">처리 방식</th></tr></thead>
        <tbody>{lines.map((line) => {
          const currentRate = line.roleRateId ? rateOptions.find(rate => matchesAppliedRate(line, rate)) : undefined
          const roleName = rateOptions.find(rate => rate.jobRoleId === line.jobRoleId)?.jobRoleName || roles[line.jobRoleCode] || line.jobRoleCode || '—'
          const fallbackLabel = `${roleName} · ${line.roleRateId ? '등급 미확인' : gradeLabels.UNSPECIFIED}`
          const missingRate = rateCard.data?.rateCardVersionId === data.rateCardId && !rateOptions.some(rate => matchesAppliedRate(line, rate))
          const editable = canEdit && line.estimateStatus !== 'CONFIRMED'
          const draft = editing && editable ? drafts?.[line.estimateLineId] : undefined
          const lineError = lineErrors[line.estimateLineId] ?? ''
          const linkedItems = items.filter((item) => (line.itemIds?.length ? line.itemIds : [line.requestItemId]).includes(item.requestItemId))
          const linkedSummary = linkedItems
            .map((item) => item.content.split(/\s+[—–]\s+/)[0].trim())
            .filter(Boolean)
            .join(' · ')
          const breakdown = parseEffortBreakdown(line.assumptions)
          const assumptionSummary = extractAssumptionSummary(line.assumptions)
          const hasTaskTooltip = Boolean(linkedSummary || assumptionSummary)
          const showTooltip = (el: HTMLElement) => {
            if (!hasTaskTooltip) return
            const rect = el.getBoundingClientRect()
            setHoveredTask({ text: linkedSummary || null, assumption: assumptionSummary, top: rect.top, left: rect.left })
          }
          const appliedHoursLabel = `${line.estimatedMd * hoursPerMd}h`
          const showEffortTooltip = (el: HTMLElement) => {
            if (!breakdown) return
            const rect = el.getBoundingClientRect()
            setHoveredEffort({
              title: '세부 과업별 공수',
              totalLabel: breakdown.totalLabel,
              appliedLabel: breakdown.totalLabel && breakdown.totalLabel !== appliedHoursLabel ? appliedHoursLabel : null,
              items: breakdown.items,
              overlapNote: breakdown.overlapNote,
              top: rect.top,
              left: rect.left + rect.width / 2,
            })
          }
          return <tr key={line.estimateLineId} className={missingRate ? 'has-rate-error' : undefined}>
            <th scope="row">
              <span
                className={`wv-final-impact__task-name${hasTaskTooltip ? ' has-linked' : ''}`}
                tabIndex={hasTaskTooltip ? 0 : undefined}
                onMouseEnter={(e) => showTooltip(e.currentTarget)}
                onMouseLeave={() => setHoveredTask(null)}
                onFocus={(e) => showTooltip(e.currentTarget)}
                onBlur={() => setHoveredTask(null)}
              >
                {line.task}
              </span>
            </th>
            <td>{draft && rateOptions.length ? <select aria-label={`${line.task} 투입 직군·등급`} value={draft.roleRateId} disabled={data.busy}
              onChange={(event) => {
                const rate = rateOptions.find((option) => option.roleRateId === event.target.value)
                if (rate) updateDraft(line.estimateLineId, { roleRateId: rate.roleRateId, jobRoleId: rate.jobRoleId })
              }}>
              {!currentRate && <option value="" disabled>{fallbackLabel}</option>}
              {rateOptions.map(rate => <option key={rate.roleRateId} value={rate.roleRateId}>{rateLabel(rate)}</option>)}</select>
              : currentRate ? rateLabel(currentRate) : fallbackLabel}</td>
            <td
              className={`is-ai-effort${breakdown ? ' has-breakdown' : ''}`}
              onMouseEnter={(e) => showEffortTooltip(e.currentTarget)}
              onMouseLeave={() => setHoveredEffort(null)}
            >
              <div className="wv-final-impact__effort-cell">
                {draft ? (
                  <div className="wv-final-impact__effort">
                    <label><input type="number" step={hoursPerMd / 4} min="0" aria-label={`${line.task} 공수`} aria-invalid={!!lineError}
                      disabled={data.busy} value={draft.hoursText}
                      onChange={(event) => updateDraft(line.estimateLineId, { hoursText: event.target.value })} /> <span>h</span></label>
                    {lineError && <small role="alert">{lineError}</small>}
                  </div>
                ) : (
                  <span>{appliedHoursLabel}</span>
                )}
                {breakdown && <Info size={14} className="wv-final-impact__effort-info" aria-label="세부 과업별 공수 내역 보기" />}
              </div>
            </td>
            <td>{costLabel || amount(line.internalRateSnapshot / hoursPerMd, currency)}</td><td>{costLabel || amount(line.internalAmount, currency)}</td>
            <td>{missingRate ? <span className="wv-final-impact__missing-rate">단가 없음</span> : amount(line.sellingRateSnapshot / hoursPerMd, currency)}</td><td><strong>{line.billable === false ? '청구 제외' : missingRate ? '—' : amount(line.sellingAmount, currency)}</strong></td>
            <td>{draft ? <select aria-label={`${line.task} 처리 방식`} value={draft.billable ? 'BILLABLE' : 'FREE'} disabled={data.busy}
              onChange={(event) => updateDraft(line.estimateLineId, { billable: event.target.value === 'BILLABLE' })}><option value="BILLABLE">유상 청구</option><option value="FREE">비청구</option></select>
              : (line.billable === false ? '비청구' : '유상 청구')}</td>
          </tr>
        })}</tbody>
        {lines.length === 0 && <tbody><tr><td colSpan={columnCount} className="wv-final-impact__empty">
          {state.loading ? '견적을 불러오는 중입니다…' : state.loadError && state.lines === null ? '견적을 조회하지 못했습니다.' : '산정 초안이 없습니다. 과업 행을 추가해 직접 검토할 수 있습니다.'}
          {!state.loading && canEdit && rateOptions.length > 0 && <div><button type="button" onClick={() => setAdding(true)}>과업 행 추가</button></div>}
        </td></tr></tbody>}
      </table>
      {lines.length > 0 && (
        <div className="wv-final-impact__totals">
          <strong
            className="wv-final-impact__total-effort"
            onMouseEnter={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              const totalText = numeric(totalHours) !== null ? `${totalHours}h` : effort(snapshot?.totalMd)
              setHoveredEffort({
                title: '합계 공수 구성 (과업별)',
                totalLabel: totalText,
                appliedLabel: null,
                items: lines.map((line) => {
                  const rawHours = line.estimatedMd * hoursPerMd
                  const parsed = parseEffortBreakdown(line.assumptions)
                  const rawTotal = parsed?.totalLabel
                  return {
                    name: line.task,
                    baseHours: `${rawHours}h`,
                    rangeText: rawTotal && rawTotal !== `${rawHours}h` ? `(추정 ${rawTotal} → 0.25 MD 단위 반영)` : null,
                    basisText: null,
                  }
                }),
                overlapNote: null,
                top: rect.top,
                left: rect.left + rect.width / 2,
              })
            }}
            onMouseLeave={() => setHoveredEffort(null)}
          >
            합계 {numeric(totalHours) !== null ? `${totalHours}h (${effort(snapshot?.totalMd)})` : effort(snapshot?.totalMd)}
            <Info size={14} className="wv-final-impact__effort-info" aria-hidden="true" />
          </strong>
          <span>원가 {costLabel || amount(snapshot?.totalCost, currency)}</span>
          <strong>청구 대상 {hasMissingRate ? '— (단가 확인 필요)' : amount(snapshot?.totalPrice, currency)}</strong>
        </div>
      )}
    </div>
    {hoveredTask && (
      <div
        className="wv-final-impact__task-tooltip"
        role="tooltip"
        style={{
          top: `${Math.max(12, hoveredTask.top - 8)}px`,
          left: `${Math.max(12, hoveredTask.left)}px`,
        }}
      >
        {hoveredTask.text && (
          <div className="wv-final-impact__task-tooltip-section">
            <small>연결된 요청 항목</small>
            <strong>{hoveredTask.text}</strong>
          </div>
        )}
        {hoveredTask.assumption && (
          <div className="wv-final-impact__task-tooltip-section is-assumption">
            <small>가정</small>
            <p>{hoveredTask.assumption}</p>
          </div>
        )}
      </div>
    )}
    {hoveredEffort && (
      <div
        className="wv-final-impact__effort-tooltip"
        role="tooltip"
        style={{
          top: `${Math.max(12, hoveredEffort.top - 10)}px`,
          left: `${Math.max(236, Math.min(typeof window !== 'undefined' ? window.innerWidth - 236 : 1000, hoveredEffort.left))}px`,
        }}
      >
        <div className="wv-final-impact__effort-tooltip-head">
          <span>{hoveredEffort.title}</span>
          {hoveredEffort.totalLabel && (
            <strong>합계 {hoveredEffort.totalLabel}</strong>
          )}
        </div>
        {hoveredEffort.appliedLabel && (
          <div className="wv-final-impact__effort-tooltip-overlap" style={{ borderTop: 0, paddingTop: 0, color: '#93c5fd' }}>
            표 반영 공수 {hoveredEffort.appliedLabel} (0.25 MD · {hoursPerMd * 0.25}h 단위 반올림)
          </div>
        )}
        <ul className="wv-final-impact__effort-tooltip-list">
          {hoveredEffort.items.map((item, idx) => (
            <li key={idx}>
              <div className="wv-final-impact__effort-tooltip-row">
                <span className="wv-final-impact__effort-tooltip-name">{item.name}</span>
                {item.baseHours && (
                  <span className="wv-final-impact__effort-tooltip-hours">
                    <strong>{item.baseHours}</strong>
                    {item.rangeText && <small>{item.rangeText}</small>}
                  </span>
                )}
              </div>
              {item.basisText && <p>{item.basisText}</p>}
            </li>
          ))}
        </ul>
        {hoveredEffort.overlapNote && (
          <div className="wv-final-impact__effort-tooltip-overlap">
            중복 제외: {hoveredEffort.overlapNote}
          </div>
        )}
      </div>
    )}
    {adding && <AddTaskDialog data={data} rateOptions={rateOptions} hoursPerMd={hoursPerMd} onClose={() => setAdding(false)} />}
  </section>
}

export function ConditionalEstimateNotice({
  visible,
  showSwitch,
  disabled,
  reason,
  onConvert,
}: {
  visible: boolean
  showSwitch: boolean
  disabled: boolean
  reason?: NotRequiredEstimateReason
  onConvert: () => void
}) {
  if (!visible) return null
  const effectiveReason = reason ?? (showSwitch ? 'conditional_out_of_scope' : 'other')
  return (
    <div className="wv-final-impact__banner is-info" role="status">
      <p>{notRequiredEstimateMessage(effectiveReason, { actionAvailable: showSwitch })}</p>
      {showSwitch && (
        <button
          type="button"
          className="is-primary"
          disabled={disabled}
          onClick={onConvert}
        >
          별도 유상 건으로 공수·비용 산정 실행
        </button>
      )}
    </div>
  )
}

function ImpactEstimateContent({ props }: { props: FinalImpactEstimateProps }) {
  const data = useFinalImpactEstimate(props.projectId, props.requestId)
  const { state, project, supervisor, rateCard, proposal } = data
  const [view, setView] = useState<View>(props.initialView ?? 'estimate')
  const [showCosts, setShowCosts] = useState(false)
  const [questionsOpen, setQuestionsOpen] = useState(false)
  const review = state.request?.review
  const request = state.request?.value
  // AI 변경 요청 제목은 목록 응답에만 있어 따로 받는다 (AI 작업 및 판단 화면 제목과 같은 출처)
  const [listAiTitle, setListAiTitle] = useState<string | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    listChangeRequests(props.projectId, controller.signal)
      .then((rows) => setListAiTitle(rows.find((r) => r.changeRequestId === props.requestId)?.aiTitle ?? null))
      .catch(() => {})
    return () => controller.abort()
  }, [props.projectId, props.requestId])
  const title = listAiTitle || request?.aiTitle || request?.title || '영향·견적'
  const questions = review?.questions?.filter((item) => !item.retired)
  const unanswered = [...(questions?.filter((item: ReviewQuestionDto) => item.questionStatus === 'OPEN') ?? []), ...(supervisor.data?.questions?.filter(q => q.status === 'open') ?? [])]
  const canAnalyze = props.projectRole === 'PM' || ['OWNER', 'ADMIN'].includes(props.companyRole)
  const hasLines = !!state.lines?.length
  const snapshot = hasLines ? state.summary : null
  const pricing = snapshot?.pricing
  const calcHash = pricing?.rate_card_id && pricing.inputs?.project_id === props.projectId ? pricing.input_hash : null
  const supervisorRunning = isSupervisorRunning(supervisor.data)
  const agent3 = supervisor.data?.agentStates?.agent3
  const supervisorStale = agent3?.stale === true
  const serverStale = request?.progressStatus === 'NEEDS_REANALYSIS'
  const needRate = rateCardNeedsAttention(project.data?.rateCardIssue, project.data?.currentRateCard === null || /ROLE_RATE_NOT_FOUND|RATE_CARD_NOT_FOUND/.test(state.impact?.errorCode || '') || (rateCard.data?.rateCardVersionId === data.rateCardId && state.lines?.some(line => !rateCard.data?.roleRates.some(rate => matchesAppliedRate(line, rate))) === true))
  const needInput = state.impact?.resultStatus === 'NEEDS_INPUT' || supervisor.data?.status === 'waiting_input'
  const supervisorFailed = supervisor.data?.status === 'error'
  const failedStages = supervisorFailed ? Object.entries(supervisor.data?.agentStates ?? {})
    .filter(([, agent]) => agent.status?.toUpperCase() === 'FAILED' && !agent.stale)
    .map(([stage]) => stage) : []
  const failedStage = failedStages.length === 1 ? failedStages[0] : null
  const failureTitle = supervisorFailed
    ? ({ agent1: '요청 분석을 완료하지 못했습니다', agent2: '계약 근거 검색·범위 판단을 완료하지 못했습니다', agent3: '영향 산정을 완료하지 못했습니다' } as Record<string, string>)[failedStage ?? ''] ?? 'AI 분석 실행을 완료하지 못했습니다'
    : '영향 산정을 완료하지 못했습니다'
  const previous = data.running || supervisorRunning || !!data.mutation || serverStale || supervisorStale || Boolean(state.loadError) || supervisorFailed
  const disabled = data.busy || supervisorRunning || state.loading || !!state.loadError || !!supervisor.error
  const canEstimate = canAnalyze && !disabled && state.reviewStatus === 'DRAFT' && !needRate
  const canEdit = canAnalyze && !disabled && !serverStale && state.reviewStatus === 'DRAFT'
  const canUseCurrent = !disabled && !previous && !needInput && !!calcHash
  const currentSupervisor = !supervisor.loading && !supervisorStale && !!agent3?.currentResultId && agent3.status?.toUpperCase() === 'COMPLETED'
    && calcHash && calcHash === supervisor.data?.estimateSummary?.pricing?.input_hash ? supervisor.data : null
  const canViewCosts = props.canApprove
  const canShowCosts = canViewCosts && (snapshot?.totalCost != null || state.lines?.some((line) => line.internalAmount != null) === true)
  const visibleCosts = showCosts && canShowCosts
  const canToggleCosts = canViewCosts
  // 최종 승인 전(최종 검토 대기)에 제안·합의서 생성을 누르면 이동 대신 최종 검토 창을 연다
  const [finalReviewRequested, setFinalReviewRequested] = useState(false)
  // 최종 승인 = 협의안 생성이라 서버가 항목별 담당자 판단을 요구한다. 미리 확인해 버튼을 막는다
  const itemJudgments = useItemJudgments(props.projectId, review?.items, review?.reviewVersionId)
  const approvalBlockedReason = itemJudgments ? pmJudgmentBlockReason(review?.items ?? [], itemJudgments) : null
  const consumeFinalReviewRequest = useCallback(() => setFinalReviewRequested(false), [])
  const canOpenFinalReview = currentSupervisor?.status === 'waiting_final_review' && Object.values(currentSupervisor.documents ?? {}).some((document) => document.body?.trim())
  const needsFinalApproval = state.reviewStatus !== 'FROZEN' && !!canOpenFinalReview
  const planDetail = !previous ? currentSupervisor?.estimateSummary?.plan_detail : null
  const days = planDetail?.plan?.impact_business_days ?? (!previous ? snapshot?.scheduleDays : null)
  const completion = planDetail?.plan?.estimated_end_date ?? (!previous ? snapshot?.estimatedCompletionDate : null)
  const schedule = days != null ? `${days > 0 ? '+' : ''}${days}영업일${completion ? ` · ${completion} 예정` : ''}` : completion ? `${completion} 완료 예정` : planDetail?.unavailable_reason || '일정 결과 없음'
  const currency = snapshot?.currency ?? 'KRW'
  const recalculate = () => data.runSupervisor(!!supervisor.data)
  const effectiveResultStatus = resolveEffectiveImpactResultStatus(state.impact, supervisor.data)
  const conditionalItemIds = useMemo(() => findConditionalOutOfScopeItemIds(supervisor.data), [supervisor.data])
  const showConditionalSwitch = !hasLines
    && !supervisorRunning
    && !data.running
    && !supervisorStale
    && effectiveResultStatus === 'NOT_REQUIRED'
    && conditionalItemIds.length > 0
  const notRequiredReason = useMemo(
    () => resolveNotRequiredEstimateReason(supervisor.data, {
      hasConditionalSwitch: showConditionalSwitch,
      reviewItems: review?.items,
      scopeItems: data.scope.data?.items,
    }),
    [supervisor.data, showConditionalSwitch, review?.items, data.scope.data?.items],
  )
  const reviewSource = review?.reviewVersionNo ? `검토 v${review.reviewVersionNo}` : ''
  const existingProposal = proposal.data?.reviewId === state.reviewId && !!proposal.data.proposal
  const denied = state.accessDenied || project.errorStatus === 401 || project.errorStatus === 403

  if (denied) return <main className="wv-page">
    <h1>영향·견적</h1><p className="wv-notice" role="alert">이 프로젝트의 견적을 조회할 권한이 없습니다.</p>
    <button type="button" className="wv-text" onClick={props.onHome}>프로젝트 홈으로 →</button>
  </main>

  return <AppFrame sidebar={{ active: view === 'proposal' ? '제안 합의' : view === 'settlement' ? '청구' : '변경 요청', favorite: project.data?.projectName ?? '현재 프로젝트', onFavorite: props.onBack, onRequests: props.onRequestWorkspace,
    onAgreement: () => setView('proposal'), onInvoice: () => setView('settlement') }}><div className="wv-final-impact">
    <div className="wv-final-impact__body">
      <div className="wv-final-impact__toolbar"><div className="wv-final-impact__actions"><button type="button" aria-label="변경 요청 목록으로" onClick={props.onBack}><img src={backIcon} alt="" /></button>
        <button type="button" aria-label="앞으로" onClick={() => history.forward()}><ChevronRight size={18} /></button></div><div className="wv-final-impact__actions"><button type="button" className="wv-final-impact__ai" aria-label="AI Workspace 질문 보기" onClick={() => setQuestionsOpen(true)}>AI</button><button type="button" onClick={() => setQuestionsOpen(true)}><Plus size={14} />빠른 생성</button>
        <button type="button" aria-label="실행 이력" onClick={props.onRequestAnalysis}><Clock3 size={17} /></button>
        <button type="button" aria-label="확인 질문 알림" onClick={() => setQuestionsOpen(true)}><Bell size={17} /></button>
        <button type="button" aria-label="변경 요청 검색" onClick={props.onBack}><Search size={17} /></button></div></div>
      <div className="wv-final-impact__project-bar"><span><span className="wv-final-impact__project-avatar" aria-hidden="true">W</span>{project.data?.projectName ?? '프로젝트'}{project.data?.customerName && ` · ${project.data.customerName}`}</span>
        <div className="wv-final-impact__actions"><Users size={18} /><button type="button" className="is-plain" onClick={() => { void navigator.clipboard.writeText(location.href) }}><Share2 size={16} />공유</button>
        <button type="button" aria-label="링크 복사" onClick={() => { void navigator.clipboard.writeText(location.href) }}><Link2 size={16} /></button>
        <Star size={16} /><button type="button" aria-label="프로젝트 예산·정산" onClick={() => setView('budget')}><MoreHorizontal size={16} /></button></div></div>
      <main className="wv-final-impact__page">
        <div className="wv-final-impact__back-row"><button type="button" className="is-plain" onClick={view === 'estimate' ? props.onRequestReview : () => setView('estimate')}>
          <img src={backIcon} alt="" /> {view === 'estimate' ? '이전' : '영향 산정 및 견적'}</button>
          {view === 'estimate' && <label className="wv-final-impact__switch" title="화면에 표시할 원가 정보를 선택합니다.">
            <input type="checkbox" checked={showCosts} disabled={!canToggleCosts} onChange={(event) => setShowCosts(event.target.checked)} /><span /> 내부 원가 표시
          </label>}
        </div>
        {(state.loadError || project.error) && <div className="wv-final-impact__banner is-error" role="alert">
          {state.loadError && <p>{state.loadError}{hasLines ? ' · 마지막으로 조회한 견적을 표시합니다.' : ''}</p>}
          {project.error && <p>프로젝트 조회 실패 · {project.error}</p>}
          <button type="button" disabled={data.busy} onClick={data.reload}>다시 조회</button>
        </div>}
        {view === 'estimate' && <>
          <header className="wv-final-impact__header">
            <div><div className="wv-final-impact__heading"><h1>{request?.crNumber ? `${request.crNumber} · ${title}` : title}</h1>
              {(unanswered.length > 0 || previous || pricing?.provisional) && <span className="wv-final-impact__badge is-warning">{previous ? '최신 상태 확인 필요' : pricing?.provisional ? '정책 확인 후 확정 필요' : '질문 확인 필요'}</span>}</div>
              <p>{[request?.createdAt && `접수 ${request.createdAt.slice(0, 10)}`, review?.items && `항목 ${review.items.length}개`, reviewSource].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="wv-final-impact__actions">
              {unanswered.length > 0 && <span className="wv-final-impact__badge is-warning">미답변 질문 {unanswered.length}건</span>}
              {existingProposal ? <button type="button" onClick={() => setView('proposal')}>저장된 협의안 보기</button>
                : <button type="button" className="is-primary" disabled={disabled || previous || needRate || needInput || !hasLines} onClick={() => needsFinalApproval ? setFinalReviewRequested(true) : setView('proposal')}>제안·합의서 생성</button>}
            </div>
          </header>
          {unanswered.length > 0 && <div className="wv-final-impact__banner is-dark"><strong>확인할 미답변 질문이 {unanswered.length}건 있습니다</strong>
            <p>답변을 받으면 영향을 받는 항목만 다시 검토해 주세요.</p><button type="button" onClick={() => setQuestionsOpen(true)}>질문 보기</button></div>}
          {state.loading && <div className="wv-final-impact__banner" role="status">영향·견적 데이터를 불러오는 중입니다…</div>}
          {!canViewCosts && <div className="wv-final-impact__banner is-dark" role="status"><strong>내부 원가 열람 권한이 없습니다</strong><p>공수와 청구 금액은 계속 검토할 수 있습니다. 원가·마진은 권한이 있는 담당자만 볼 수 있습니다.</p></div>}
          {needRate && <div className="wv-final-impact__banner is-warning" role="status"><strong>{project.data?.rateCardIssue ? '단가표를 적용할 수 없습니다' : '단가표에 없는 직군이 있거나 유효한 단가표가 없습니다'}</strong><p>{project.data?.rateCardIssue ? rateCardIssueText(project.data.rateCardIssue) : '누락된 직군의 단가를 등록한 뒤 재계산해 주세요. 미등록 단가를 임의의 금액으로 대체하지 않습니다.'}</p><button type="button" onClick={props.onBack}>단가표 확인</button></div>}
          {needInput && !needRate && <div className="wv-final-impact__banner is-warning" role="status"><strong>Agent 3 산정에 필요한 정보가 있습니다</strong><p>요청 항목과 범위 판단, 단가표를 확인해 주세요.</p><button type="button" onClick={() => setQuestionsOpen(true)}>질문 보기</button></div>}
          {(data.running || supervisorRunning || data.mutation) && <div className="wv-final-impact__banner is-info" role="status"><strong>{data.mutation || '영향 산정 중…'}</strong>
            {(data.running || supervisorRunning) && hasLines && <p>이전 산정 값을 표시합니다.</p>}</div>}
          {(state.impact?.analysisStatus === 'FAILED' || supervisorFailed) && <div className="wv-final-impact__banner is-error" role="alert"><strong>{failureTitle}</strong>
            {(supervisorFailed ? supervisor.data?.reason : state.impact?.errorCode) && <p>{supervisorFailed ? supervisor.data?.reason : state.impact?.errorCode}</p>}
            <button type="button" disabled={!canEstimate || (!supervisorFailed && state.impact?.retryable === false)} onClick={() => { void recalculate() }}>다시 시도</button>
          </div>}
          {!questionsOpen && (state.actionError || data.actionError) && <div className="wv-final-impact__banner is-error" role="alert">{state.actionError || data.actionError}</div>}
          {!questionsOpen && (state.notice || data.actionNotice) && <div className="wv-final-impact__banner is-info" role="status">{data.actionNotice || state.notice}</div>}
          {serverStale && <div className="wv-final-impact__banner is-warning" role="status">검토 데이터가 변경되었습니다. 요청 분석을 최신 상태로 갱신해 주세요.</div>}
          {state.impact?.estimateApplicationStatus?.startsWith('PRESERVED_') && <p role="status">새 AI 산정 후보를 보관했습니다. 아래 견적은 기존 PM 수정 또는 확정 결과입니다.</p>}
          <ConditionalEstimateNotice
            visible={effectiveResultStatus === 'NOT_REQUIRED' && !supervisorRunning && !data.running}
            showSwitch={showConditionalSwitch}
            disabled={!canEstimate}
            reason={notRequiredReason}
            onConvert={() => { void data.convertConditionalToEstimate(conditionalItemIds) }}
          />
          <dl className="wv-final-impact__metrics">
            <ImpactMetric title="추가 공수 · 납기 영향" value={numeric(snapshot?.pricing?.total_hours) !== null ? `+${snapshot?.pricing?.total_hours} h` : effort(snapshot?.totalMd)} detail={snapshot ? `${effort(snapshot.totalMd)} · ${schedule}` : '산정 결과 없음'} />
            <ImpactMetric title="예상 내부 원가" value={visibleCosts ? amount(snapshot?.totalCost, currency) : canViewCosts ? '비공개' : '권한 없음'} detail={visibleCosts ? '저장된 견적 라인 기준' : canShowCosts ? '원가 비공개' : '원가 결과 없음'} />
            <ImpactMetric title="최종 제안 금액" value={amount(needRate ? null : snapshot?.supplyAmount, currency)} detail={snapshot?.supplyAmount != null ? '서버 공급가액 기준' : '계산 결과 없음'} />
            <ProjectMarginMetric projectId={props.projectId} requestId={props.requestId} canView={canViewCosts}
              show={showCosts} hash={previous || disabled ? null : calcHash ?? null} refreshVersion={data.refreshVersion} />
          </dl>
          <EstimatesTable data={data} showCosts={visibleCosts} canEdit={canEdit} snapshot={snapshot} canViewCosts={canViewCosts} />
          <div className="wv-final-impact__detail-grid">
            <section className="wv-final-impact__panel"><div className="wv-final-impact__section-head">
              <div className="wv-final-impact__actions"><h2>Agent 3 산정 근거</h2>
                {(hasLines || state.impact?.analysisStatus === 'FAILED' || supervisorFailed) && <span className="wv-final-impact__badge is-basis">
                  {supervisorFailed ? (failedStage === 'agent3' ? '산정 실패' : hasLines ? '이전 견적' : '분석 실패') : state.impact?.analysisStatus === 'FAILED' ? '산정 실패' : previous ? '이전 견적' : state.lines?.every((line) => line.estimateStatus === 'CONFIRMED') ? '확정 견적'
                    : state.lines?.some((line) => line.estimateEditReason) ? 'PM 수정 반영' : 'AI 제안 · 잠정'}
                </span>}
              </div>
              <button type="button" onClick={() => { void recalculate() }} disabled={!canEstimate || supervisor.loading}>{supervisorRunning ? '재계산 중…' : '산정 규칙 재계산'}</button></div>
              <EstimateBasisEvidence key={state.reviewId ?? 'loading'} basis={snapshot?.estimationBasis} lines={state.lines} loading={state.loading}
                requestNumber={request?.crNumber} reviewVersionNo={review?.reviewVersionNo}
                legacyRateVersionNo={rateCard.data?.rateCardVersionId === data.rateCardId ? rateCard.data?.rateCardVersionNo : undefined}
                workActivity={currentSupervisor?.estimateSummary?.work_activity}
                hoursPerMd={numeric(pricing?.hours_per_md) ?? 8} />
              {rateCard.error && <p role="alert">단가표 조회 실패 · {rateCard.error}</p>}
              {supervisor.error && <p role="alert">Supervisor 상태 조회 실패 · {supervisor.error} <button type="button" disabled={data.busy} onClick={data.reload}>다시 조회</button></p>}
              {supervisorStale && <p role="status">Supervisor의 이전 산정 결과는 현재 요청과 일치하지 않습니다.</p>}
              {canOpenFinalReview && currentSupervisor &&
                <SupervisorReview data={data} supervisor={currentSupervisor} disabled={!canUseCurrent || !props.canApprove} autoOpen={finalReviewRequested} onAutoOpened={consumeFinalReviewRequest} approvalBlockedReason={approvalBlockedReason} />}
              {!canAnalyze && <p className="wv-final-impact__muted">AI 실행과 질문 초안 수정은 프로젝트 PM 또는 워크스페이스 관리자 권한이 필요합니다.</p>}
            </section>
            <ImpactCommercialTerms data={data} snapshot={needRate && snapshot ? {...snapshot, subtotal: null, discount: null, supplyAmount: null, vat: null, grandTotal: null, pricing: pricing ? {...pricing, profit: null, profit_ratio: null} : null} : snapshot} showCosts={visibleCosts} canViewCosts={canViewCosts} canEditPricing={!needRate && canUseCurrent && props.canApprove && !state.lines?.some((line) => line.estimateStatus === 'CONFIRMED')} />
          </div>
        </>}
        {view === 'proposal' && <ImpactProposalDraft key={state.reviewId ?? 'pending'} onOpenReplyMail={props.onOpenReplyMail} data={data} title={title} schedule={schedule} canApprove={props.canApprove}
          supervisor={currentSupervisor} canUseCurrent={canUseCurrent && !needRate && !needInput} showImpact={() => setView('estimate')} initialGuide={props.initialGuide} />}
        {(view === 'budget' || view === 'settlement') && <ProjectFinancialView projectId={props.projectId} requestId={props.requestId} project={project} view={view} setView={setView}
          onProjectBack={props.onBack} onRequestInbox={props.onRequestInbox} onDocuments={props.onDocuments} />}
        {questionsOpen && <ImpactQuestionDraft data={data} projectId={props.projectId} requestId={props.requestId} questions={questions}
          canAnswer={canAnalyze && !disabled} canEdit={canAnalyze && !disabled && state.reviewStatus === 'DRAFT'} onClose={() => setQuestionsOpen(false)} />}
      </main>
    </div>
  </div></AppFrame>
}

export function FinalImpactEstimateScreen(props: FinalImpactEstimateProps) {
  if (!props.projectId || !props.requestId) return <main className="wv-page"><p>프로젝트와 변경 요청을 먼저 선택해 주세요.</p></main>
  return <ImpactEstimateContent key={`${props.projectId}:${props.requestId}`} props={props} />
}

function AddTaskDialog({ data, rateOptions, hoursPerMd, onClose }: { data: FinalImpactData; rateOptions: EstimateRoleRate[]; hoursPerMd: number; onClose: () => void }) {
  const items = data.state.request?.review?.items ?? []
  const [item, setItem] = useState(items[0]?.requestItemId ?? '')
  const [roleRateId, setRoleRateId] = useState(() => {
    const distinctRoles = new Set(rateOptions.map(option => option.jobRoleId))
    return distinctRoles.size === rateOptions.length ? rateOptions[0]?.roleRateId ?? '' : ''
  })
  const rate = rateOptions.find(option => option.roleRateId === roleRateId)
  const [task, setTask] = useState('')
  const [hours, setHours] = useState('')
  const [billable, setBillable] = useState(true)
  const [error, setError] = useState('')
  return <Modal label="과업 행 추가" className="wv-final-impact-dialog" onClose={() => { if (!data.busy) onClose() }}>
    <h2>과업 행 추가</h2><form onSubmit={(event) => {
      event.preventDefault()
      const h = Number(hours), hash = data.state.summary?.pricing?.input_hash
      if (!rate) { setError('단가표에서 직군·등급을 선택해 주세요.'); return }
      if (!task.trim() || !hours.trim() || !Number.isFinite(h) || h < 0 || (h / hoursPerMd) * 4 % 1 || !data.state.reviewId) { setError('작업명과 유효한 시간을 입력해 주세요.'); return }
      void data.act('과업 추가', async () => { await addEstimateLine(data.state.reviewId!, { requestItemId: item, expectedInputHash: hash ?? null, task: task.trim(), jobRoleId: rate.jobRoleId, roleRateId: rate.roleRateId, estimatedMd: h / hoursPerMd, billable, reason: 'PM 과업 수동 추가' }); return '과업을 저장했습니다.' }).then(saved => { if (saved) onClose() })
    }}>
      <label>요청 항목<select value={item} onChange={e => setItem(e.target.value)}>{items.map(i => <option key={i.requestItemId} value={i.requestItemId}>{i.content}</option>)}</select></label>
      <label>세부 과업<input required value={task} onChange={e => setTask(e.target.value)} /></label>
      <label>투입 직군·등급<select required value={rate?.roleRateId ?? ''} onChange={e => setRoleRateId(e.target.value)}>
        {!rate && <option value="" disabled>직군·등급 선택</option>}
        {rateOptions.map(option => <option key={option.roleRateId} value={option.roleRateId}>{rateLabel(option)}</option>)}
      </select></label>
      <label>예상 공수 (시간)<input type="number" required min="0" step={hoursPerMd / 4} value={hours} onChange={e => setHours(e.target.value)} /></label>
      <label>처리 방식<select value={billable ? 'BILLABLE' : 'FREE'} onChange={e => setBillable(e.target.value === 'BILLABLE')}><option value="BILLABLE">유상 청구</option><option value="FREE">비청구</option></select></label>
      {(error || data.actionError) && <p role="alert">{error || data.actionError}</p>}
      <div className="wv-final-impact-dialog__actions"><button type="button" disabled={data.busy} onClick={onClose}>취소</button><button disabled={data.busy || !rate}>추가</button></div>
    </form></Modal>
}
