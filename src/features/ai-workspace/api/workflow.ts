/* AI 분석 화면(features/ai-workspace) API — 변경 요청 상세·요청 항목·범위 분석(Agent 2)·영향 산정(Agent 3)·문서 옵션.
 * 프로젝트·문서·기준선 목록과 업로드는 api/projects.ts·api/documents.ts를 쓴다. */
import { brandDeep } from '../../../shared/lib/brandText'
import { api, jsonBody } from '../../../shared/api/client'
import { track } from '../../../shared/lib/analytics'
/** 서버가 분석 시작을 받아들였을 때만 기록한다 (실패·중복 거절은 기록하지 않음) */
const started = <T,>(kind: string) => (value: T) => { track('analysis_started', { kind }); return value }

export type RequestDto = { changeRequestId: string; projectId: string; title: string; crNumber: string; progressStatus: string; createdAt: string; reviewVersionId: string | null }
export type SourceDto = {
  mailMaskingStatus?: import('../../requests/api/changeRequests').MailMaskingStatus | null
  mailMaskedBody?: string | null
  requestSourceId: string; originalText: string; summary?: string | null; requester: string; channel: string; receivedAt: string
  attachments?: { fileObjectId: string; fileName: string; fileSize: number | null; contentType: string | null }[] }
export type RequestDetailDto = RequestDto & { intake?: import('../../requests/api/changeRequests').ChangeRequestIntake | null; sources: SourceDto[]; aiTitle?: string | null; needsReanalysis?: boolean | null }
export type ReviewQuestionDto = { questionAnswerId: string; requestItemId: string | null; question: string; answer: string | null; questionStatus: string; retired?: boolean }
export type ReviewDto = { reviewVersionId: string; reviewStatus: string; itemRevision: number; reviewVersionNo?: number; questionRevision?: number; questions?: ReviewQuestionDto[]; items: { requestItemId: string; itemType: string; content: string; requestSourceId: string | null; sourceStart: number | null; sourceEnd: number | null; changeKind?: string | null; intent?: string | null }[] }
export type RequestItem = { id: string; content: string; kind: string }
export type RequestModel = { id: string; number: string; projectId: string; title: string; status: string; received: string; requester: string; channel: string; originalText: string; items: RequestItem[]; reviewVersionId?: string }
const date = (value: string | null) => value ? value.slice(0, 10).replace(/-/g, '.') : '미지정'
const base = (id: string) => `/api/v1/projects/${encodeURIComponent(id)}`
export type DocumentVersionChanges = { documentApprovalStatus?: 'DRAFT' | 'APPROVED'; documentEffectiveDate?: string }
const versionPath = (id: string, documentId: string, versionId: string) => `${base(id)}/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}`
/** A-34 승인 상태·적용일 변경. 바뀐 필드만 보낸다 (null·누락 필드는 백엔드가 그대로 둔다) */
export const updateDocumentVersion = (id: string, documentId: string, versionId: string, changes: DocumentVersionChanges) =>
  api(versionPath(id, documentId, versionId), { method: 'PATCH', body: JSON.stringify(changes) })
/** A-21 색인 재시도 */
export const retryDocumentProcessing = (id: string, documentId: string, versionId: string) =>
  api(`${versionPath(id, documentId, versionId)}/processing/retry`, jsonBody({}))
export function requestModel(value: RequestDto): RequestModel {
  return { id: value.changeRequestId, number: value.crNumber, projectId: value.projectId, title: value.title, status: value.progressStatus,
    received: date(value.createdAt), requester: '상세에서 확인', channel: '미지정', originalText: '', items: [], reviewVersionId: value.reviewVersionId || undefined }
}
export async function getRequest(id: string, requestId: string, signal?: AbortSignal) {
  const value = await api<RequestDetailDto>(`${base(id)}/change-requests/${requestId}`, { signal })
  const review = value.reviewVersionId ? await api<ReviewDto>(`${base(id)}/change-requests/${requestId}/review-versions/${value.reviewVersionId}`, { signal }) : null
  const items: RequestItem[] = review?.items.map((item) => ({ id: item.requestItemId, content: item.content, kind: item.itemType })) || []
  return { value, review, model: { ...requestModel(value), requester: value.sources[0]?.requester || '미지정', channel: value.sources[0]?.channel || '미지정', originalText: value.sources.map((source) => source.originalText).join('\n\n'), items } }
}
export const createReview = (id: string, requestId: string) => api<{ reviewVersionId: string }>(`${base(id)}/change-requests/${requestId}/review-versions`, jsonBody({ sourceReviewVersionId: null }))
// Agent1 항목 분리는 비동기다. 요청(202) 후 latest로 진행 상태를 확인하고, 완료되면 서버가 항목을 저장해 둔다
const reviewPath = (id: string, requestId: string, reviewId: string) => `${base(id)}/change-requests/${requestId}/review-versions/${reviewId}`
export type DecompositionStatusDto = { reviewVersionId: string; aiAnalysisId: string | null; status: string | null; errorCode: string | null; retryable: boolean | null; requestedAt: string | null; completedAt: string | null }
export const requestDecomposition = (id: string, requestId: string, reviewId: string) => api<{ aiAnalysisId: string }>(`${reviewPath(id, requestId, reviewId)}/decompositions`, jsonBody({}))
export const getDecomposition = (id: string, requestId: string, reviewId: string) => api<DecompositionStatusDto>(`${reviewPath(id, requestId, reviewId)}/decompositions/latest`)
export const saveItems = (id: string, requestId: string, reviewId: string, payload: unknown) => api<ReviewDto>(`${base(id)}/change-requests/${requestId}/review-versions/${reviewId}/items`, { method: 'PUT', body: JSON.stringify(payload) })
export type ReviewQuestionInput = Pick<ReviewQuestionDto, 'requestItemId' | 'question' | 'answer'> & { questionAnswerId: string | null }
export const saveReviewQuestions = (id: string, requestId: string, reviewId: string, payload: {
  expectedItemRevision: number; expectedQuestionRevision: number; reason: string; questions: ReviewQuestionInput[]
}) => api<ReviewDto>(`${reviewPath(id, requestId, reviewId)}/questions`, { method: 'PUT', body: JSON.stringify(payload) })
export const saveJudgment = (id: string, itemId: string, scopeStatus: string, judgmentReason: string | null, evidenceIds: string[] = []) => api(`${base(id)}/request-items/${itemId}/judgments`, jsonBody({ scopeStatus, judgmentReason, evidenceIds }))

/* C-01·C-04 범위 분석(Agent 2) */
export type ScopeLabel = 'IN_SCOPE' | 'OUT_OF_SCOPE' | 'UNCLEAR' | 'APPROVED_CHANGE'
export type EvidenceSourceDto = { documentChunkId: string; documentId: string; documentTitle: string; documentType: string; documentVersionId: string; documentVersionNo: number; pageNumber: number | null; paragraphRef: string | null; startOffset: number | null; endOffset: number | null }
export type ScopeItemDto = { requestItemId: string; label: ScopeLabel | null; rationale: string | null; evidenceLevel: string | null; missingInfo: string[] | null; uncertainties: string[] | null; approvedChangeRef: string | null; evidences: { itemEvidenceId: string; quote: string; locationVerified: boolean | null; excluded: boolean; source: EvidenceSourceDto | null }[] }
export type ScopeAnalysisDto = { changeRequestId: string; reviewVersionId: string | null; latestStatus: string | null; analysis: { aiAnalysisId: string; analysisStatus: string; resultStatus: string | null; requestedAt: string; completedAt: string | null } | null; items: ScopeItemDto[] }
export type JudgmentHistoryDto = { requestItemId: string; judgments: { pmJudgmentId: string; version: number; scopeStatus: 'IN_SCOPE' | 'OUT_OF_SCOPE' | 'UNCLEAR'; judgmentReason: string | null; judgedAt: string }[] }
export const requestScopeAnalysis = (id: string, requestId: string) => api<{ aiAnalysisId: string; reviewVersionId: string; status: string }>(`${base(id)}/change-requests/${requestId}/scope-analysis`, jsonBody({})).then(started('scope'))
export const getScopeAnalysis = (id: string, requestId: string, signal?: AbortSignal) => api<ScopeAnalysisDto>(`${base(id)}/change-requests/${requestId}/scope-analysis`, { signal })
export const getJudgments = (id: string, itemId: string, signal?: AbortSignal) => api<JudgmentHistoryDto>(`${base(id)}/request-items/${itemId}/judgments`, { signal })

/* D 견적 라인 (EST-READ) */
export type EstimateLineDto = { estimateLineId: string; requestItemId: string; jobRoleCode: string; task: string; estimatedMd: number; internalAmount: number; sellingAmount: number; assumptions: string | null; estimateStatus: string; itemIds: string[] | null }
export type EstimateSummaryDto = { totalMd: number | null; mdByRole: Record<string, number> | null; totalCost: number | null; totalPrice: number | null; margin: number | null; currency: string | null; lines: EstimateLineDto[]; supplyAmount?: number | null; pricing?: { input_hash?: string | null } | null }
export const getEstimate = (reviewVersionId: string, signal?: AbortSignal) => api<EstimateSummaryDto>(`/api/v1/estimates/reviews/${reviewVersionId}`, { signal })

/* D 영향 산정(Agent 3) 단독 실행 — 현재 검토 버전의 DB 항목·범위 분석·PM 판단·현재 단가표로 산정한다 */
export type ImpactStatusDto = { changeRequestId: string; reviewVersionId: string | null; aiAnalysisId: string | null; analysisStatus: string | null; resultStatus: string | null; errorCode: string | null; retryable: boolean; requestedAt: string | null; completedAt: string | null; estimateApplicationStatus?: 'APPLIED' | 'PRESERVED_PM_EDIT' | 'PRESERVED_CONFIRMED' | null }
export const requestImpactAnalysis = (id: string, requestId: string) => api<{ aiAnalysisId: string; reviewVersionId: string; status: string }>(`${base(id)}/change-requests/${requestId}/impact-analysis`, jsonBody({})).then(started('impact'))
export const getImpactAnalysis = (id: string, requestId: string, signal?: AbortSignal) => api<ImpactStatusDto>(`${base(id)}/change-requests/${requestId}/impact-analysis`, { signal })

export type EvidenceRefDto = {
  source_type: 'request' | 'contract' | 'activity' | string
  system?: 'doc' | 'jira' | 'github' | 'workbook' | string
  ref: string
  title?: string | null
  url?: string | null
}

export type AssumptionDto = {
  gap_ids?: string[]
  slot?: string
  item_ids?: string[]
  stage?: string
  kind?: 'unasked' | 'resolved' | string
  text: string
  evidence?: EvidenceRefDto[]
  policy?: ClarificationPolicyDto | null
}

export type ClarificationPolicyDto = {
  version: 'clarification-policy/1'
  action?: 'ASK' | 'RESOLVE' | 'INVESTIGATE' | 'ASSUME' | 'IGNORE' | 'DEFER'
  block_level: 'none' | 'item' | 'final_review' | 'run'
  answer_owner: 'pm' | 'client' | 'technical_owner' | 'agent' | 'tool'
  information_need: string
  affected_outputs: ('scope' | 'effort' | 'pricing' | 'schedule' | 'feasibility')[]
  affected_stages: ('agent1' | 'agent2' | 'agent3')[]
  assumption_allowed: boolean
  priority: number
}

export type WorkActivitySnapshotDto = {
  issues?: {
    key: string
    title: string
    status: string
    status_category?: string
    assignee?: string | null
    remaining_estimate_hours?: number | null
    url?: string | null
  }[]
  pull_requests?: {
    repo: string
    number: number
    title: string
    state: string
    author?: string | null
    merged_at?: string | null
    issue_keys?: string[]
    changed_files?: string[]
    url?: string | null
  }[]
  unavailable_reason?: string | null
  fetched_at?: string | null
}

export type OrchestrationQuestionDto = {
  question_id: string
  text: string
  status: string
  choices?: string[]
  stage?: string
  field?: string
  item_ids?: string[]
  allow_other?: boolean
  blocking?: boolean
  answer?: string | null
  disposition?: 'provided' | 'unknown' | null
  answer_history?: { answer: string; disposition: 'provided' | 'unknown'; answer_id?: string | null; answered_at?: string | null; actor_member_id?: string | null }[] | null
  choice_evidence?: Record<string, EvidenceRefDto[]>
  assumption_if_unknown?: string | null
  gap_ids?: string[]
  slot?: string | null
  reason?: string | null
  target?: 'pm' | 'client'
  policy?: ClarificationPolicyDto | null
}

export type OrchestrationItemDto = {
  item_id: string
  /** 서버가 짝지은 현재 검토 버전 요청 항목 ID (유형·내용 1:1). 없으면 판단 저장 불가 */
  request_item_id?: string | null
  case_id?: string
  display_no?: string
  item_type?: string
  change_kind?: string | null
  intent?: string
  conditional_followup?: boolean
  text: string
  spans?: { start: number; end: number; quote?: string }[]
}

export type OrchestrationEvidenceDto = {
  doc_id: string
  doc_version: string
  section_id: string
  page?: number | null
  locator?: string | null
  quote: string
  verified: boolean
}

export type OrchestrationAssessmentDto = {
  item_id: string
  label: 'in_scope' | 'out_of_scope' | 'unclear' | 'approved_change' | string
  rationale: string
  evidence_level?: string | null
  evidence?: OrchestrationEvidenceDto[]
  missing_info?: string[]
  uncertainties?: string[]
  approved_change_ref?: string | null
}

export type OrchestrationScopeAnalysisDto = {
  context?: Record<string, unknown>
  status?: 'READY_FOR_REVIEW' | 'NEEDS_INPUT' | 'ERROR' | string
  assessments?: OrchestrationAssessmentDto[]
  questions?: Record<string, unknown>[]
  input_item_hashes?: Record<string, string>
  meta?: Record<string, unknown>
}

export type OrchestrationEstimateGroupDto = {
  item_ids: string[]
  status: string
  rate_card_id?: string
  lines: {
    task: string
    role: string
    md: number
    assumption: string
    shared_work_key?: string | null
    item_ids: string[]
  }[]
  totals?: {
    md: number
    md_by_role?: Record<string, number>
    cost: number
    price: number
    margin?: number | null
  } | null
  schedule?: {
    business_days?: number | null
    basis?: string[]
    reason?: string | null
  }
}

export type OrchestrationPricingDto = {
  input_hash?: string
  formula_version?: string
  currency?: string
  vat_included?: boolean
  rate_card_id?: string
  hours_per_md?: string
  policy_status?: string
  expenses_state?: string
  provisional?: boolean
  provisional_reasons?: string[]
  lines?: { key: string; role: string; md: string; hours: string; sell_rate: number; cost_rate: number; amount: number; cost_amount: number }[]
  total_md?: string
  total_hours?: string
  md_by_role?: Record<string, string>
  labor_price?: number
  labor_cost?: number
  expense_cost?: number
  expense_billable?: number
  separate_amount?: number
  separate_cost?: number
  direct_cost?: number | null
  subtotal?: number
  discount_amount?: number
  discounted_amount?: number
  contingency_amount?: number
  supply_amount?: number
  vat_ratio?: string
  vat_amount?: number
  total_with_vat?: number
  profit?: number | null
  profit_ratio?: string | null
  markup_ratio?: string | null
  md_delta?: string | null
  supply_delta?: number | null
  policy_hash?: string
  inputs?: Record<string, unknown>
}

/** 오케스트레이션 할 일 (#208). AI가 Run 상태로 계산해 조회 응답에 넣는다 */
export type RunTodoDto = {
  todo_id: string
  kind: string
  title: string
  item_ids: string[]
  owner: 'ai' | 'pm' | 'client'
  /** rechecking: 이전 결과로는 끝났지만 답변 등으로 다시 확인 중 (끝나지 않은 할 일로 센다) */
  status: 'done' | 'pending' | 'blocked' | 'rechecking'
}

export type ProgressIconType =
  | 'search'
  | 'document'
  | 'compare'
  | 'jira'
  | 'github'
  | 'analysis'
  | 'calculator'
  | 'pen'

export type ProgressEventDto = {
  seq: number
  eventId: string
  runId: string
  stageId: string
  agentId: string
  agentExecutionId?: string | null
  attempt?: number
  toolCallId?: string | null
  eventType: string
  iconType: ProgressIconType | string
  toolName?: string | null
  status: 'running' | 'completed' | 'failed' | 'retrying' | string
  message: string
  argsSummary?: Record<string, unknown> | null
  resultSummary?: Record<string, unknown> | null
  durationMs?: number | null
  occurredAt: string
}

export type RunProgressResponse = {
  runId: string | null
  lastSeq: number
  events: ProgressEventDto[]

}

export type OrchestrationView = {
  runId: string; status: string; action: string | null; reason: string | null; stateRevision: number
  runCreatedAt?: string | null
  runRequestedBy?: string | null
  runRequesterName?: string | null
  failureCode?: string | null
  latestProgressByStage?: Record<string, ProgressEventDto>
  questions?: OrchestrationQuestionDto[]
  agentStates: Record<string, { masking?: import('../../protection/Protection').Report; status: string; currentResultId: string | null; resultRevision: number | null; stale: boolean }>
  documents?: Record<string, { body?: string | null; subject?: string | null; status?: string; result_id?: string; model?: string }>
  items?: OrchestrationItemDto[]
  latestScopeAnalysis?: OrchestrationScopeAnalysisDto
  assumptions?: AssumptionDto[]
  /** 오케스트레이션 할 일 (#208) */
  todos?: RunTodoDto[]
  estimateSummary: {
    estimates?: OrchestrationEstimateGroupDto[]
    pricing?: OrchestrationPricingDto
    work_activity?: WorkActivitySnapshotDto
    plan_detail?: {
      formula_version?: string
      unavailable_reason?: string
      unassigned?: string[]
      plan?: {
        formula_version?: string
        change_start_date?: string | null
        estimated_end_date?: string | null
        planned_end?: string | null
        impact_business_days?: number | null
        impact_vs_baseline_business_days?: number | null
        change_hours?: number
      } | null
    }
    impact_workbook?: {
      source?: { title?: string; version?: number; documentVersionId?: string; sha256?: string }
    }
    resultStatus?: string | null
    conditional_item_ids?: string[]
  }
}
const ORCHESTRATION_STEP_TIMEOUT_MS = 70_000
const orchestrationPath = (id: string, requestId: string) => `${base(id)}/change-requests/${encodeURIComponent(requestId)}/orchestrations`
export type RunDiagnosticNeed = {
  kind: string
  topic: string
  source: string
  blocking: boolean
  target?: string | null
  questionId?: string | null
  itemIds?: string[]
}

export type RunDiagnostics = {
  runId: string | null
  holdReason?: string | null
  a3Needs?: RunDiagnosticNeed[]
  failures: {
  resultId: string; stage: string; resultRevision: number; occurredAt: string; code: string;
  diagnostic: null | { schemaVersion: number; diagnosticId: string; occurredAt: string;
    provider: string; model: string; exceptionType: string; rootCauseType: string; message: string;
    httpStatus: number | null; exceptionChain: string[];
    validationErrors: { type: string; location: (string | number)[] }[];
    frames: { file: string; function: string; line: number }[]; messagePolicy: string }
}[] }
export const getRunDiagnostics = (id: string, requestId: string, signal?: AbortSignal) =>
  api<RunDiagnostics>(`${orchestrationPath(id, requestId)}/diagnostics`, { signal, cache: 'no-store' })
export const getOrchestrationStatus = (id: string, requestId: string, signal?: AbortSignal) =>
  api<OrchestrationView>(`${orchestrationPath(id, requestId)}/status`, { signal })
export const getOrchestrationProgress = (id: string, requestId: string, afterSeq = 0, signal?: AbortSignal) =>
  api<RunProgressResponse>(`${orchestrationPath(id, requestId)}/progress?afterSeq=${Math.max(0, Math.floor(afterSeq))}`, {
    signal,
    cache: 'no-store',
  }).then(brandDeep)
export const startOrchestration = (id: string, requestId: string) =>
  api<OrchestrationView>(`${orchestrationPath(id, requestId)}/start`, jsonBody({ autoExecute: true })).then(started('orchestration'))
export const startOrchestrationStepMode = (id: string, requestId: string, rateCardId?: string | null, signal?: AbortSignal) =>
  api<OrchestrationView>(`${orchestrationPath(id, requestId)}/start`, {
    ...jsonBody({ autoExecute: false, ...(rateCardId !== undefined ? { rateCardId } : {}) }),
    timeoutMs: ORCHESTRATION_STEP_TIMEOUT_MS,
    signal,
  }).then(started('orchestration_step'))
export const recalculateOrchestration = (id: string, requestId: string) =>
  api<OrchestrationView>(`${orchestrationPath(id, requestId)}/recalculate`, jsonBody({ autoExecute: true, reason: '영향·견적 산정 규칙 재계산' }))
export const recalculateOrchestrationStepMode = (id: string, requestId: string, reason = 'AI 작업 산정 규칙 재계산', rateCardId?: string | null, signal?: AbortSignal, expectedStateRevision?: number) =>
  api<OrchestrationView>(`${orchestrationPath(id, requestId)}/recalculate`, {
    ...jsonBody({ autoExecute: false, reason, ...(rateCardId !== undefined ? { rateCardId } : {}),
      ...(expectedStateRevision !== undefined ? { preserveRateCard: true, expectedStateRevision } : {}) }),
    timeoutMs: ORCHESTRATION_STEP_TIMEOUT_MS,
    signal,
  })
export const stepOrchestration = (id: string, requestId: string, expectedStateRevision: number, signal?: AbortSignal) =>
  api<OrchestrationView>(`${orchestrationPath(id, requestId)}/step`, {
    ...jsonBody({ expectedStateRevision }),
    timeoutMs: ORCHESTRATION_STEP_TIMEOUT_MS,
    signal,
  })
export type ReanalyzeOrchestrationOptions = {
  conditionalItemIds?: string[]
  signal?: AbortSignal
}

/** PM의 'AI 재분석': 1차 결과(항목·범위 판단)는 두고 PM이 바꾼 내용을 반영해 영향 산정·문서 초안부터 다시 만든다 */
export const reanalyzeOrchestration = (
  id: string,
  requestId: string,
  signalOrOptions?: AbortSignal | ReanalyzeOrchestrationOptions,
) => {
  const isSignal = signalOrOptions != null && (signalOrOptions instanceof AbortSignal || 'aborted' in signalOrOptions)
  const options: ReanalyzeOrchestrationOptions = isSignal ? { signal: signalOrOptions as AbortSignal } : (signalOrOptions ?? {})
  if (options.conditionalItemIds !== undefined) {
    return api<OrchestrationView>(`${orchestrationPath(id, requestId)}/reanalyze`, {
      ...jsonBody({ conditionalItemIds: options.conditionalItemIds }),
      signal: options.signal,
    }).then(started('reanalyze'))
  }
  return api<OrchestrationView>(`${orchestrationPath(id, requestId)}/reanalyze`, { method: 'POST', signal: options.signal }).then(started('reanalyze'))
}

/** 범위 확인(confirmation) 중 계약 범위 외(out_of_scope) + 검증된 근거가 있는 항목을 별도 유상 공수·비용 산정으로 전환 실행 */
export const runConditionalImpactEstimate = (
  id: string,
  requestId: string,
  conditionalItemIds: string[],
  signal?: AbortSignal,
) => reanalyzeOrchestration(id, requestId, { conditionalItemIds, signal })

export function findConditionalOutOfScopeItemIds(view: OrchestrationView | null | undefined): string[] {
  const items = view?.items ?? []
  const assessments = view?.latestScopeAnalysis?.assessments ?? []
  if (items.length === 0 || assessments.length === 0) return []
  const byItemId = new Map(assessments.map((assessment) => [assessment.item_id, assessment]))
  const matched = new Set<string>()
  for (const item of items) {
    if (item.intent !== 'confirmation' || !item.item_id) continue
    const assessment = byItemId.get(item.item_id)
    if (!assessment || assessment.label?.toLowerCase() !== 'out_of_scope') continue
    if (assessment.evidence?.some((ev) => ev.verified === true)) {
      matched.add(item.item_id)
    }
  }
  return Array.from(matched)
}

export type NotRequiredEstimateReason =
  | 'conditional_out_of_scope'
  | 'unverified_confirmation'
  | 'in_scope'
  | 'approved_change'
  | 'non_change'
  | 'other'

export const NOT_REQUIRED_ESTIMATE_MESSAGES: Record<NotRequiredEstimateReason, string> = {
  conditional_out_of_scope:
    '계약 범위 밖 항목이지만 ‘확인 요청’으로 접수되어 자동 산정하지 않았습니다. 유상 견적이 필요하면 아래에서 산정을 실행해 주세요.',
  unverified_confirmation:
    '확인 요청으로 분류되어 자동 산정되지 않았습니다. 범위 판단과 계약 근거를 먼저 확인해 주세요.',
  in_scope:
    '기존 계약 범위에 포함된 요청으로 추가 공수·비용이 발생하지 않습니다.',
  approved_change:
    '이미 승인된 변경 합의에 포함된 항목으로 추가 산정 대상이 없습니다.',
  non_change:
    '기능 추가·변경 요청이 아닌 일반 문의로 영향 산정이 필요하지 않습니다.',
  other:
    '추가 개발이나 유상 변경 요청으로 분류된 항목이 없어 영향 산정을 진행하지 않았습니다.',
}

const NON_SCOPE_ITEM_TYPES = new Set(['constraint', 'deadline', 'dependency'])
const NON_CHANGE_INTENTS = new Set(['inform', 'status_check', 'defect', 'issue_report', 'estimate_only', 'constraint'])

export function notRequiredEstimateMessage(
  reason: NotRequiredEstimateReason,
  options?: { actionAvailable?: boolean },
): string {
  if (reason === 'conditional_out_of_scope' && options?.actionAvailable === false) {
    return '계약 범위 밖 항목이지만 ‘확인 요청’으로 접수되어 자동 산정하지 않았습니다.'
  }
  return NOT_REQUIRED_ESTIMATE_MESSAGES[reason]
}

export function resolveNotRequiredEstimateReason(
  orchestration: OrchestrationView | null | undefined,
  options?: {
    hasConditionalSwitch?: boolean
    reviewItems?: Array<{ requestItemId: string; itemType?: string | null; intent?: string | null }>
    scopeItems?: Array<{ requestItemId: string; label: ScopeLabel | null }>
  },
): NotRequiredEstimateReason {
  const conditionalItemIds = findConditionalOutOfScopeItemIds(orchestration)
  if (options?.hasConditionalSwitch === true || (options?.hasConditionalSwitch !== false && conditionalItemIds.length > 0)) {
    return 'conditional_out_of_scope'
  }

  const normalizedItems = (orchestration?.items?.length
    ? orchestration.items.map((item) => ({
        id: item.item_id,
        type: (item.item_type ?? '').toLowerCase(),
        intent: (item.intent ?? '').toLowerCase(),
      }))
    : (options?.reviewItems ?? []).map((item) => ({
        id: item.requestItemId,
        type: (item.itemType ?? '').toLowerCase(),
        intent: (item.intent ?? '').toLowerCase(),
      })))

  const activeItems = normalizedItems.filter((item) => !NON_SCOPE_ITEM_TYPES.has(item.type) && item.intent !== 'constraint')
  if (activeItems.length === 0) return 'other'

  const labelById = new Map<string, string>()
  for (const assessment of orchestration?.latestScopeAnalysis?.assessments ?? []) {
    if (assessment.item_id && assessment.label) {
      labelById.set(assessment.item_id, assessment.label.toLowerCase())
    }
  }
  if (labelById.size === 0) {
    for (const scopeItem of options?.scopeItems ?? []) {
      if (scopeItem.requestItemId && scopeItem.label) {
        labelById.set(scopeItem.requestItemId, scopeItem.label.toLowerCase())
      }
    }
  }

  const confirmationItems = activeItems.filter((item) => item.intent === 'confirmation')
  if (confirmationItems.some((item) => {
    const label = labelById.get(item.id)
    return !label || label === 'out_of_scope' || label === 'unclear'
  })) {
    return 'unverified_confirmation'
  }

  if (activeItems.every((item) => item.intent !== '' && NON_CHANGE_INTENTS.has(item.intent))) {
    return 'non_change'
  }

  const labels = activeItems
    .map((item) => labelById.get(item.id))
    .filter((label): label is string => Boolean(label))

  if (labels.length > 0) {
    if (labels.every((label) => label === 'approved_change')) {
      return 'approved_change'
    }
    if (labels.every((label) => label === 'in_scope' || label === 'approved_change')) {
      return 'in_scope'
    }
  }

  return 'other'
}

export function resolveEffectiveImpactResultStatus(
  impact: ImpactStatusDto | null | undefined,
  orchestration: OrchestrationView | null | undefined,
): string | null {
  const agent3 = orchestration?.agentStates?.agent3
  const supervisorDone = Boolean(
    agent3 && agent3.currentResultId && !agent3.stale && agent3.status?.toUpperCase() === 'COMPLETED',
  )
  const supervisorStatus = supervisorDone ? (orchestration?.estimateSummary?.resultStatus ?? null) : null
  if (supervisorStatus) return supervisorStatus
  if (supervisorDone && (orchestration?.estimateSummary?.estimates?.length ?? 0) > 0) {
    return 'IMPACT_DRAFT_READY'
  }
  return impact?.resultStatus ?? null
}
/** 서버가 실행을 이끄는 모드에서 진행이 멈춘 것처럼 보일 때 이어 실행을 다시 요청한다 (사람이 할 일이 남았으면 서버가 무시) */
export const continueOrchestration = (id: string, requestId: string, signal?: AbortSignal) =>
  api<OrchestrationView>(`${orchestrationPath(id, requestId)}/continue`, { method: 'POST', signal })
export const resumeOrchestration = (id: string, requestId: string, payload: {
  expectedStateRevision: number; operationId: string
}, signal?: AbortSignal) => api<OrchestrationView>(`${orchestrationPath(id, requestId)}/resume`, {
  ...jsonBody(payload),
  timeoutMs: ORCHESTRATION_STEP_TIMEOUT_MS,
  signal,
})
export const reviewOrchestration = (id: string, requestId: string, payload: {
  expectedStateRevision: number; operationId: string; decision: 'approve' | 'hold' | 'reject'
}) => api<OrchestrationView>(`${orchestrationPath(id, requestId)}/final-review`, jsonBody(payload))

export const answerOrchestration = (id: string, requestId: string, payload: { expectedStateRevision: number; operationId: string; questionId: string; answer: string; disposition: 'provided' | 'unknown'; runId?: string; supplement?: boolean }) => api<OrchestrationView>(`${orchestrationPath(id, requestId)}/answers`, { ...jsonBody(payload), timeoutMs: ORCHESTRATION_STEP_TIMEOUT_MS })

export type DocumentVersionSummaryDto = {
  documentVersionId: string
  documentVersionNo: number
  fileObjectId: string | null
  originalFilename: string | null
  documentApprovalStatus: string
  documentEffectiveDate: string | null
  processingStatus: string
}
export type DocumentChunkDto = {
  documentChunkId: string
  chunkText: string
  pageNumber: number | null
  paragraphRef: string | null
  startOffset: number | null
  endOffset: number | null
  chunkOrigin: string | null
}
export type FileDownloadUrlDto = {
  downloadUrl: string
  originalFilename: string
  mimeType: string
  expiresAt: string
}
export const listDocumentVersions = (projectId: string, documentId: string, signal?: AbortSignal) =>
  api<{ content: DocumentVersionSummaryDto[]; totalPages: number }>(`${base(projectId)}/documents/${encodeURIComponent(documentId)}/versions?page=0&size=50`, { signal })
export const listDocumentChunks = (projectId: string, documentId: string, documentVersionId: string, pageNumber?: number | null, signal?: AbortSignal) =>
  api<{ content: DocumentChunkDto[]; totalPages: number }>(
    `${base(projectId)}/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(documentVersionId)}/chunks?page=0&size=50${pageNumber != null ? `&pageNumber=${encodeURIComponent(String(pageNumber))}` : ''}`,
    { signal },
  )
export const getFileDownloadUrl = (projectId: string, fileObjectId: string, disposition: 'inline' | 'attachment' = 'inline', signal?: AbortSignal) =>
  api<FileDownloadUrlDto>(`${base(projectId)}/files/${encodeURIComponent(fileObjectId)}/download-url?disposition=${disposition}`, { signal })
