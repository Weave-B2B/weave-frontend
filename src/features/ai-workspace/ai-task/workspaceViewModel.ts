import type { EstimateSummaryResponse } from '../../agreements/api/estimateAgreement'
import type { BaselineDetail, DocumentSummary } from '../../documents/api/documents'
import type {
  OrchestrationQuestionDto,
  OrchestrationView,
  ReviewDto,
  ScopeAnalysisDto,
} from '../api/workflow'
import { canMemberViewCosts, resolveContractEvidences } from './contractEvidence'
import { isPendingQuestion } from './questionAnswer'
import { hasOpenQuestions, isEstimateUnnecessary } from './orchestrationSteps'
import { formatMoney, normalizeScopeLabel, type MergedWorkspaceItem } from './workspaceItem'

export interface ImpactDisplaySummary {
  totalHoursText: string
  groupLinesSummary: string[]
  scheduleText: string
  scheduleSubText: string
  canViewCosts: boolean
  costText: string
  supplyText: string
}

export function buildMergedWorkspaceItems(params: {
  view: OrchestrationView | null
  reviewDetail: ReviewDto | null
  scopeAnalysis: ScopeAnalysisDto | null
  baseline: BaselineDetail | null
  documents: DocumentSummary[]
}): MergedWorkspaceItem[] {
  const { view, reviewDetail, scopeAnalysis, baseline, documents } = params
  const orchItems = view?.items ?? []
  const dbItems = reviewDetail?.items ?? []
  const orchAssessments = view?.latestScopeAnalysis?.assessments ?? []
  const dbScopeItems = scopeAnalysis?.items ?? []

  if (orchItems.length > 0) {
    return orchItems.map((orch, idx) => {
      // 요청 항목 ID는 서버가 짝지은 값만 쓴다 (화면에서 문장·순서로 다시 짝지으면 한 항목에 둘이 연결될 수 있다)
      const requestItemId = orch.request_item_id ?? null
      const matchedDb = requestItemId ? dbItems.find((d) => d.requestItemId === requestItemId) : undefined
      const orchAssessment = orchAssessments.find((a) => a.item_id === orch.item_id)
      const dbAssessment = requestItemId ? dbScopeItems.find((s) => s.requestItemId === requestItemId) : undefined

      const evidences = resolveContractEvidences({
        itemId: requestItemId || orch.item_id,
        orchestrationItemId: orch.item_id,
        view,
        scopeAnalysis,
        baseline,
        documents,
      })

      return {
        key: orch.item_id,
        displayNo: orch.display_no || `R${idx + 1}`,
        text: orch.text,
        itemType: orch.item_type || matchedDb?.itemType || 'function',
        // 판정 대상 규칙은 서버 저장 값을 따른다 (#142)
        intent: matchedDb ? matchedDb.intent ?? null : orch.intent || null,
        legacy: matchedDb ? !matchedDb.intent : false,
        requestItemId,
        orchestrationItemId: orch.item_id,
        aiLabel: normalizeScopeLabel(orchAssessment?.label ?? dbAssessment?.label),
        rationale: orchAssessment?.rationale ?? dbAssessment?.rationale ?? null,
        evidenceLevel: orchAssessment?.evidence_level ?? dbAssessment?.evidenceLevel ?? null,
        missingInfo: orchAssessment?.missing_info ?? dbAssessment?.missingInfo ?? [],
        uncertainties: orchAssessment?.uncertainties ?? dbAssessment?.uncertainties ?? [],
        evidences,
      }
    })
  }

  return dbItems.map((db, idx) => {
    const dbAssessment = dbScopeItems.find((s) => s.requestItemId === db.requestItemId)
    const evidences = resolveContractEvidences({
      itemId: db.requestItemId,
      orchestrationItemId: null,
      view,
      scopeAnalysis,
      baseline,
      documents,
    })
    return {
      key: db.requestItemId,
      displayNo: `R${idx + 1}`,
      text: db.content,
      itemType: db.itemType,
      intent: db.intent ?? null,
      legacy: !db.intent,
      requestItemId: db.requestItemId,
      orchestrationItemId: null,
      aiLabel: normalizeScopeLabel(dbAssessment?.label),
      rationale: dbAssessment?.rationale ?? null,
      evidenceLevel: dbAssessment?.evidenceLevel ?? null,
      missingInfo: dbAssessment?.missingInfo ?? [],
      uncertainties: dbAssessment?.uncertainties ?? [],
      evidences,
    }
  })
}

export function buildImpactDisplaySummary(params: {
  view: OrchestrationView | null
  estimateSummary: EstimateSummaryResponse | null
  canApprove: boolean
  companyRole: string
  projectRole: string | null
}): ImpactDisplaySummary {
  const { view, estimateSummary, canApprove, companyRole, projectRole } = params
  const canViewCosts = canMemberViewCosts({ canApprove, companyRole, projectRole })

  // 서버 공식 계산 결과만 표시 (프런트엔드 임의 수식 계산 금지)
  const agent3State = view?.agentStates?.agent3
  const agent3Current = Boolean(view && agent3State?.status === 'COMPLETED' && !agent3State?.stale)
  const agent3Failed = Boolean(
    view && (agent3State?.status === 'FAILED' || (view.status === 'error' && !agent3Current)),
  )
  const hasSavedEstimateLines = (estimateSummary?.lines?.length ?? 0) > 0
  const orchPricing = agent3Current ? view?.estimateSummary?.pricing : undefined
  const orchPlan = agent3Current ? view?.estimateSummary?.plan_detail : undefined
  const orchGroups = agent3Current ? view?.estimateSummary?.estimates ?? [] : []

  const needsEstimateInput = Boolean(view && (
    view.status === 'waiting_input' || view.status === 'waiting' || hasOpenQuestions(view)
    || orchGroups.some((group) => group.status === 'not_estimable')
    || (agent3Current && orchGroups.length === 0 && !isEstimateUnnecessary(view))
  ))

  const totalHoursText = agent3Failed && !hasSavedEstimateLines
    ? '산정 실패'
    : orchPricing?.total_hours
      ? `${orchPricing.total_hours}h (${orchPricing.total_md ?? '0'} MD)`
      : hasSavedEstimateLines && estimateSummary?.pricing?.total_hours
        ? `${estimateSummary.pricing.total_hours}h (${estimateSummary.totalMd} MD)`
        : hasSavedEstimateLines && estimateSummary?.totalMd != null
          ? `${estimateSummary.totalMd} MD`
          : needsEstimateInput
            ? '추가 확인 필요'
            : view && agent3Current && orchGroups.length === 0 && isEstimateUnnecessary(view)
              ? '추가 공수 없음 (범위 내)'
              : '산정 전'

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  const ROLE_LABELS: Record<string, string> = {
    PM: '기획·PM',
    PLAN: '기획',
    UX: '디자인',
    DESIGN: '디자인',
    FE: '프론트엔드',
    FRONTEND: '프론트엔드',
    BE: '백엔드',
    BACKEND: '백엔드',
    QA: 'QA',
    DEV: '개발',
  }
  const toReadableRole = (rawRole: string | null | undefined): string | null => {
    const trimmed = rawRole?.trim() || ''
    if (!trimmed || UUID_RE.test(trimmed)) return null
    return ROLE_LABELS[trimmed.toUpperCase()] || trimmed
  }
  const formatMd = (value: unknown) => {
    const num = Number(value)
    return Number.isFinite(num) ? `${Number(num.toFixed(2))} MD` : null
  }

  const orchGroupLines = orchGroups.flatMap((g) => (Array.isArray(g.lines) ? g.lines : [])).filter(Boolean)
  const savedLines = estimateSummary?.lines ?? []
  const roleMapSource: Record<string, unknown> | null | undefined =
    orchPricing?.md_by_role && Object.keys(orchPricing.md_by_role).length > 0
      ? orchPricing.md_by_role
      : estimateSummary?.mdByRole && Object.keys(estimateSummary.mdByRole).length > 0
        ? estimateSummary.mdByRole
        : null

  let groupLinesSummary: string[] = []
  if (roleMapSource) {
    const aggregated = new Map<string, number>()
    for (const [rawKey, rawVal] of Object.entries(roleMapSource)) {
      const label = toReadableRole(rawKey)
      const num = Number(rawVal)
      if (!label || !Number.isFinite(num) || num <= 0) continue
      aggregated.set(label, (aggregated.get(label) ?? 0) + num)
    }
    groupLinesSummary = [...aggregated.entries()].map(([label, md]) => `${label}: ${formatMd(md)}`)
  } else {
    const sourceLines =
      orchGroupLines.length > 0
        ? orchGroupLines.map((l) => ({ role: l.role, md: l.md }))
        : savedLines.map((l) => ({ role: l.jobRoleCode, md: l.estimatedMd }))
    const aggregated = new Map<string, number>()
    for (const line of sourceLines) {
      const label = toReadableRole(line.role)
      const num = Number(line.md)
      if (!label || !Number.isFinite(num) || num <= 0) continue
      aggregated.set(label, (aggregated.get(label) ?? 0) + num)
    }
    groupLinesSummary = [...aggregated.entries()].map(([label, md]) => `${label}: ${formatMd(md)}`)
  }

  const totalLineCount = orchGroupLines.length > 0 ? orchGroupLines.length : savedLines.length
  if (groupLinesSummary.length === 0 && totalLineCount > 0) {
    groupLinesSummary = [`총 ${totalLineCount}개 작업 · 상세는 영향·견적에서 확인`]
  }

  const impactDays = orchPlan?.plan?.impact_business_days ?? estimateSummary?.scheduleDays ?? null
  const completionDate = orchPlan?.plan?.estimated_end_date ?? estimateSummary?.estimatedCompletionDate ?? null
  const scheduleText =
    impactDays != null
      ? `${impactDays > 0 ? `+${impactDays}` : impactDays} 영업일`
      : completionDate
        ? `${completionDate} 예정`
        : '미산정'
  const unassignedReasons = [...new Set((orchPlan?.unassigned ?? []).filter((reason) => reason.trim()).map((entry) => {
    const reason = entry.replace(/^.*?\([^)]*\):\s*/, '').trim()
    if (reason === '담당자 미지정') return '담당자 미지정'
    if (reason.startsWith('엑셀에 없는 담당자:')) return '담당자 정보 불일치'
    if (reason.startsWith('엑셀에 없는 기존 작업:')) return '기존 작업 정보 불일치'
    if (reason.startsWith('엑셀에 없는 선행·후속 작업:')) return '선후행 작업 정보 불일치'
    if (reason.startsWith('기존 작업 증가 행에는')) return '작업 배정 정보 충돌'
    if (reason.startsWith('엑셀의 1 MD 기준 시간')) return 'MD 기준 시간 불일치'
    return '일정 정보 확인 필요'
  }))]
  const unassignedSummary = unassignedReasons.length > 0
    ? `${unassignedReasons.join('·')} 사유로 납기 영향을 산정할 수 없습니다.`
    : undefined
  const scheduleSubText =
    completionDate && impactDays != null
      ? `예상 완료일 ${completionDate}`
      : (impactDays == null && !completionDate ? unassignedSummary : undefined) ||
        orchPlan?.unavailable_reason || '승인된 일정 자료 기준'

  const currency = orchPricing?.currency || estimateSummary?.currency || 'KRW'
  const rawCost =
    orchPricing?.direct_cost ?? orchPricing?.labor_cost ?? (hasSavedEstimateLines ? estimateSummary?.totalCost : null) ?? null
  const rawSupply =
    orchPricing?.supply_amount ??
    (hasSavedEstimateLines ? (estimateSummary?.supplyAmount ?? estimateSummary?.totalPrice) : null) ??
    null

  return {
    totalHoursText,
    groupLinesSummary,
    scheduleText,
    scheduleSubText,
    canViewCosts,
    costText: !canViewCosts ? '권한 없음' : formatMoney(rawCost, currency),
    supplyText: formatMoney(rawSupply, currency),
  }
}

export function buildDisplayQuestions(params: {
  view: OrchestrationView | null
  reviewDetail: ReviewDto | null
}): {
  openOrchQuestions: OrchestrationQuestionDto[]
  displayQuestions: Array<{ id: string; text: string }>
} {
  const { view, reviewDetail } = params
  // Run 질문이 있으면 해당 상태를 기준으로 표시한다. 도메인 질문은 이전 실행의 보조 표시다.
  const openOrchQuestions = view?.status === 'completed' ? [] : (view?.questions ?? []).filter(isPendingQuestion)
  const openReviewQuestions = (reviewDetail?.questions ?? []).filter((q) => !q.retired && q.questionStatus === 'OPEN')
  const displayQuestions = [
    ...openOrchQuestions.map((q) => ({ id: `orch-${q.question_id}`, text: q.text })),
    ...(!view || view.runId.startsWith('legacy-') ? openReviewQuestions : []).map((q) => ({
      id: `rev-${q.questionAnswerId}`,
      text: q.question,
    })),
  ]
  return { openOrchQuestions, displayQuestions }
}

export function deriveOverallScopeStatus(mergedItems: MergedWorkspaceItem[]): string {
  if (!mergedItems.length) return '검토 항목 분석 전'
  if (mergedItems.some((i) => i.aiLabel === 'OUT_OF_SCOPE')) return '범위 밖 가능성 · 담당자 검토 필요'
  if (mergedItems.some((i) => i.aiLabel === 'UNCLEAR')) return '추가 확인 필요 · 판단 보류'
  if (mergedItems.every((i) => i.aiLabel === 'IN_SCOPE' || i.aiLabel === 'APPROVED_CHANGE')) {
    return '기존 계약 범위 내 가능성'
  }
  return 'AI 범위 검토 대기'
}
