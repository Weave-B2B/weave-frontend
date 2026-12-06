import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { RequestAttachments } from '../../../features/requests/requestAttachments'
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, ExternalLink, Filter, ArrowUpDown, Check, Star } from 'lucide-react'
import type { ChangeRequestListItem } from '../../../features/requests/api/changeRequests'
import type { BaselineDetail, DocumentSummary } from '../../../features/documents/api/documents'
import type { EstimateSummaryResponse } from '../../../features/agreements/api/estimateAgreement'
import type {
  JudgmentHistoryDto,
  OrchestrationQuestionDto,
  RequestDetailDto,
  ReviewDto,
  ScopeAnalysisDto,
} from '../../../api/workflow'
import { AiStatusBadge, AiTaskLnbContext, type AiTaskSubview } from './AiTaskSharedShell'
import { favoritesFirst, isFavorite, toggleFavorite, useFavoriteOverrides } from '../../../features/requests/requestFavorites'
import { PM_SCOPE_LABELS, type PmScopeChoice } from './AiTaskOverlays'
import {
  canMemberViewCosts,
  resolveContractEvidences,
  type OrchestrationRunnerSnapshot,
  type ResolvedContractEvidence,
} from './orchestrationRunner'

export interface MergedWorkspaceItem {
  key: string
  displayNo: string
  text: string
  itemType: string
  intent: string | null
  requestItemId: string | null
  orchestrationItemId: string | null
  aiLabel: 'IN_SCOPE' | 'OUT_OF_SCOPE' | 'UNCLEAR' | 'APPROVED_CHANGE' | null
  rationale: string | null
  evidenceLevel: string | null
  missingInfo: string[]
  uncertainties: string[]
  evidences: ResolvedContractEvidence[]
}

function normalizeScopeLabel(raw: string | null | undefined): MergedWorkspaceItem['aiLabel'] {
  if (!raw) return null
  const upper = raw.toUpperCase()
  if (upper === 'IN_SCOPE' || upper === 'OUT_OF_SCOPE' || upper === 'UNCLEAR' || upper === 'APPROVED_CHANGE') {
    return upper
  }
  return null
}

export function aiScopeText(label: MergedWorkspaceItem['aiLabel']): { main: string; sub: string } {
  switch (label) {
    case 'IN_SCOPE':
      return { main: '기존 범위 내', sub: '신규 견적 불필요' }
    case 'OUT_OF_SCOPE':
      return { main: '범위 밖 가능성', sub: '추가 공수·협의 검토' }
    case 'APPROVED_CHANGE':
      return { main: '기승인 변경', sub: '신규 견적 제외' }
    case 'UNCLEAR':
      return { main: '산정 보류', sub: '추가 확인 필요' }
    default:
      return { main: '분석 전', sub: 'AI 검토 대기' }
  }
}

function channelKorean(code: string | null | undefined): string {
  switch ((code || '').toUpperCase()) {
    case 'EMAIL':
      return '이메일'
    case 'GMAIL_AUTO':
      return '이메일(자동)'
    case 'MEETING':
      return '회의'
    case 'MESSENGER':
      return '메신저'
    case 'PHONE':
      return '전화'
    default:
      return code || '기타'
  }
}

function formatMoney(value: number | null | undefined, currency = 'KRW'): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return `${value.toLocaleString('ko-KR')}${currency === 'KRW' ? '원' : ` ${currency}`}`
}

export interface AiWorkspaceViewProps {
  projectId: string
  projectName: string
  customerName: string
  requests: ChangeRequestListItem[]
  selectedRequestId: string
  requestDetail: RequestDetailDto | null
  reviewDetail: ReviewDto | null
  scopeAnalysis: ScopeAnalysisDto | null
  estimateSummary: EstimateSummaryResponse | null
  baseline: BaselineDetail | null
  documents: DocumentSummary[]
  judgmentsByItem: Record<string, JudgmentHistoryDto['judgments']>
  runnerSnapshot: OrchestrationRunnerSnapshot
  canAnalyze: boolean
  canApprove: boolean
  companyRole: string
  projectRole: string | null
  expandOriginalSignal: number
  openHistorySignal: number
  onSelectRequest: (requestId: string) => void
  onStartOrOpenOrchestration: (autoStart: boolean) => void
  onNavigateSubview: (subview: AiTaskSubview, options?: { selectErrorLog?: boolean }) => void
  onOpenImpactEstimate?: () => void
  onOpenEvidenceOverlay: (evidence: ResolvedContractEvidence) => void
  onOpenItemJudgmentOverlay: (item: MergedWorkspaceItem, currentDraft: PmScopeChoice | null) => void
  onOpenStrategyOverlay: () => void
  draftChoices: Record<string, PmScopeChoice>
  savingItemId: string | null
  onConfirmItemJudgment: (item: MergedWorkspaceItem, choice: PmScopeChoice) => void
  onSubmitFinalReview: (decision: 'approve' | 'hold' | 'reject') => void
  reviewSubmitting: boolean
  onAnswerQuestion?: (questionId: string, answer: string, disposition: 'provided' | 'unknown') => Promise<void>
}

export function AiWorkspaceView({
  projectId,
  projectName,
  customerName,
  requests,
  selectedRequestId,
  requestDetail,
  reviewDetail,
  scopeAnalysis,
  estimateSummary,
  baseline,
  documents,
  judgmentsByItem,
  runnerSnapshot,
  canAnalyze,
  canApprove,
  companyRole,
  projectRole,
  expandOriginalSignal,
  openHistorySignal,
  onSelectRequest,
  onStartOrOpenOrchestration,
  onNavigateSubview,
  onOpenImpactEstimate,
  onOpenEvidenceOverlay,
  onOpenItemJudgmentOverlay,
  onOpenStrategyOverlay,
  draftChoices,
  savingItemId,
  onSubmitFinalReview,
  reviewSubmitting,
  onAnswerQuestion,
}: AiWorkspaceViewProps) {
  const [sortBy, setSortBy] = useState<'latest' | 'number'>('latest')
  const [filterNeedsReview, setFilterNeedsReview] = useState(false)
  const [originalExpanded, setOriginalExpanded] = useState(false)
  const lnb = useContext(AiTaskLnbContext)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [selectedItemKey, setSelectedItemKey] = useState<string>('')
  const judgmentSectionRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (expandOriginalSignal > 0) setOriginalExpanded(true)
  }, [expandOriginalSignal])

  useEffect(() => {
    if (openHistorySignal > 0) setHistoryOpen(true)
  }, [openHistorySignal])

  const favoriteOverrides = useFavoriteOverrides()
  const filteredRequests = useMemo(() => {
    const base = filterNeedsReview
      ? requests.filter((r) => r.needsReanalysis || (r.scopeSummary?.pm?.unjudged ?? 0) > 0 || !r.scopeSummary)
      : [...requests]
    const sorted = base.sort((a, b) => {
      if (sortBy === 'number') return a.crNumber.localeCompare(b.crNumber, 'ko')
      return (b.createdAt || '').localeCompare(a.createdAt || '')
    })
    // 즐겨찾기는 수신함과 같은 값으로 맨 위에 올린다 (그룹 안에서는 정렬 유지)
    return favoritesFirst(sorted, (r) => isFavorite(favoriteOverrides, projectId, { id: r.changeRequestId, favorite: r.favorite }))
  }, [requests, filterNeedsReview, sortBy, favoriteOverrides, projectId])

  const activeIdx = filteredRequests.findIndex((r) => r.changeRequestId === selectedRequestId)

  const mergedItems: MergedWorkspaceItem[] = useMemo(() => {
    const view = runnerSnapshot.view
    const orchItems = view?.items ?? []
    const dbItems = reviewDetail?.items ?? []
    const orchAssessments = view?.latestScopeAnalysis?.assessments ?? []
    const dbScopeItems = scopeAnalysis?.items ?? []

    if (orchItems.length > 0) {
      return orchItems.map((orch, idx) => {
        const normalizedText = orch.text.trim()
        const matchedDb =
          dbItems.find((d) => d.content.trim() === normalizedText) ||
          (dbItems.length === orchItems.length ? dbItems[idx] : undefined)
        const requestItemId = matchedDb?.requestItemId ?? null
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
          key: requestItemId || orch.item_id,
          displayNo: orch.display_no || `R${idx + 1}`,
          text: orch.text,
          itemType: orch.item_type || matchedDb?.itemType || 'function',
          intent: orch.intent || null,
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
        intent: null,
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
  }, [runnerSnapshot.view, reviewDetail, scopeAnalysis, baseline, documents])

  useEffect(() => {
    if (!mergedItems.length) {
      setSelectedItemKey('')
      return
    }
    if (!mergedItems.some((item) => item.key === selectedItemKey)) {
      setSelectedItemKey(mergedItems[0].key)
    }
  }, [mergedItems, selectedItemKey])

  const selectedItem = mergedItems.find((item) => item.key === selectedItemKey) || mergedItems[0] || null

  const view = runnerSnapshot.view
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

  const totalHoursText = agent3Failed && !hasSavedEstimateLines
    ? '산정 실패'
    : orchPricing?.total_hours
      ? `${orchPricing.total_hours}h (${orchPricing.total_md ?? '0'} MD)`
      : hasSavedEstimateLines && estimateSummary?.pricing?.total_hours
        ? `${estimateSummary.pricing.total_hours}h (${estimateSummary.totalMd} MD)`
        : hasSavedEstimateLines && estimateSummary?.totalMd != null
          ? `${estimateSummary.totalMd} MD`
          : agent3Current && orchGroups.length === 0
            ? '추가 공수 없음 (범위 내)'
            : agent3Current && estimateSummary?.totalMd != null
              ? `${estimateSummary.totalMd} MD`
              : '산정 전'

  const orchGroupLines = orchGroups.flatMap((g) => (Array.isArray(g.lines) ? g.lines : [])).filter(Boolean)
  const groupLinesSummary =
    orchGroupLines.length > 0
      ? orchGroupLines
          .slice(0, 4)
          .map((l) => `${l.role} · ${l.task}: ${l.md} MD`)
      : (estimateSummary?.lines ?? []).slice(0, 4).map((l) => `${l.jobRoleCode} · ${l.task}: ${l.estimatedMd} MD`)

  const impactDays = orchPlan?.plan?.impact_business_days ?? estimateSummary?.scheduleDays ?? null
  const completionDate = orchPlan?.plan?.estimated_end_date ?? estimateSummary?.estimatedCompletionDate ?? null
  const scheduleText =
    impactDays != null
      ? `${impactDays > 0 ? `+${impactDays}` : impactDays} 영업일`
      : completionDate
        ? `${completionDate} 예정`
        : '미산정'
  const scheduleSubText =
    completionDate && impactDays != null
      ? `예상 완료일 ${completionDate}`
      : orchPlan?.unavailable_reason || '승인된 일정 자료 기준'

  const currency = orchPricing?.currency || estimateSummary?.currency || 'KRW'
  const rawCost = orchPricing?.direct_cost ?? orchPricing?.labor_cost ?? (hasSavedEstimateLines ? estimateSummary?.totalCost : null) ?? null
  const rawSupply = orchPricing?.supply_amount ?? (hasSavedEstimateLines ? (estimateSummary?.supplyAmount ?? estimateSummary?.totalPrice) : null) ?? null
  const costText = !canViewCosts ? '권한 없음' : formatMoney(rawCost, currency)
  const supplyText = formatMoney(rawSupply, currency)

  // 확인 질문 목록 (읽기 전용 표시, 답변 입력 모달/창 금지)
  const openOrchQuestions = (view?.questions ?? []).filter((q) => q.status === 'open')
  const openReviewQuestions = (reviewDetail?.questions ?? []).filter((q) => !q.retired && q.questionStatus === 'OPEN')
  const displayQuestions = [
    ...openOrchQuestions.map((q) => ({ id: `orch-${q.question_id}`, text: q.text })),
    ...openReviewQuestions.map((q) => ({ id: `rev-${q.questionAnswerId}`, text: q.question })),
  ]

  const activeCrItem = requests.find((r) => r.changeRequestId === selectedRequestId)
  const crNumber = requestDetail?.crNumber || activeCrItem?.crNumber || 'CR'
  const crTitle = activeCrItem?.aiTitle || requestDetail?.aiTitle || requestDetail?.title || activeCrItem?.title || '변경 요청'
  const primarySource = requestDetail?.sources?.[0]
  // 가독성: 문장 끝(. ! ? 뒤 공백)마다 줄바꿈. 저장된 요약은 그대로 둔다
  const sourceSummary = (primarySource?.summary || activeCrItem?.summary || '').replace(/([.!?])[ \t]+/g, '$1\n').trim()
  const fullOriginalText = (requestDetail?.sources ?? []).map((s) => s.originalText).join('\n\n')
  // 원문은 5줄까지 보이고, 넘칠 때만 '원문 전체 보기'를 보인다
  const originalRef = useRef<HTMLParagraphElement>(null)
  const [originalOverflow, setOriginalOverflow] = useState(false)
  useEffect(() => {
    const el = originalRef.current
    if (!el || originalExpanded) return
    const check = () => setOriginalOverflow(el.scrollHeight > el.clientHeight + 1)
    check()
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [fullOriginalText, originalExpanded])

  const overallScopeStatus = useMemo(() => {
    if (!mergedItems.length) return '검토 항목 분석 전'
    if (mergedItems.some((i) => i.aiLabel === 'OUT_OF_SCOPE')) return '범위 밖 가능성 · 담당자 검토 필요'
    if (mergedItems.some((i) => i.aiLabel === 'UNCLEAR')) return '추가 확인 필요 · 판단 보류'
    if (mergedItems.every((i) => i.aiLabel === 'IN_SCOPE' || i.aiLabel === 'APPROVED_CHANGE')) return '기존 계약 범위 내 가능성'
    return 'AI 범위 검토 대기'
  }, [mergedItems])

  const renderAnalysisBanner = () => {
    const v = runnerSnapshot.variant
    const activeStep = runnerSnapshot.steps[runnerSnapshot.steps.length - 1]
    if (v === 'running' || v === 'accepted' || v === 'delayed' || v === 'retrying') {
      return (
        <div className="wv-aitask-ws__status-row">
          <AiStatusBadge label={v === 'delayed' ? '처리 지연' : v === 'retrying' ? '재시도 중' : '진행 중'} variant={v === 'delayed' ? 'warning' : 'info'} />
          <span className="wv-aitask-ws__status-label">현재 단계</span>
          <span className="wv-aitask-ws__status-desc">
            {activeStep ? `${activeStep.title} · ${activeStep.summary}` : 'Supervisor 분석이 진행 중입니다'}
          </span>
          <div className="wv-aitask-ws__status-actions">
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('orchestration')}>
              실행 상세
            </button>
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('logs')}>
              실행 기록
            </button>
          </div>
        </div>
      )
    }
    if (v === 'needs_info') {
      return (
        <div className="wv-aitask-ws__status-row">
          <AiStatusBadge label="추가 정보 필요" variant="warning" />
          <span className="wv-aitask-ws__status-label">사유</span>
          <span className="wv-aitask-ws__status-desc">
            {view?.reason ||
              (openOrchQuestions.length > 0
                ? `담당자 확인 질문 ${openOrchQuestions.length}건 대기 중`
                : '추가 계약 근거 또는 담당자 확인이 필요합니다')}
          </span>
          <div className="wv-aitask-ws__status-actions">
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('orchestration')}>
              작업 상세
            </button>
          </div>
        </div>
      )
    }
    if (v === 'failed') {
      return (
        <div className="wv-aitask-ws__status-row">
          <AiStatusBadge label="실행 실패" variant="error" />
          <span className="wv-aitask-ws__status-label">오류</span>
          <span className="wv-aitask-ws__status-desc">
            {runnerSnapshot.errorDetail?.message || view?.reason || 'AI 분석 중 오류가 발생했습니다. 원문은 계속 확인할 수 있습니다.'}
          </span>
          <div className="wv-aitask-ws__status-actions">
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('orchestration')}>
              작업 상세
            </button>
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('logs', { selectErrorLog: true })}>
              실행 기록
            </button>
          </div>
        </div>
      )
    }
    if (v === 'completed' || v === 'partial_failure') {
      const doneText =
        view?.status === 'completed'
          ? `항목 ${mergedItems.length}건 최종 검토 승인 완료`
          : `항목 ${mergedItems.length}건 분석 완료 · 담당자 검토 대기`
      return (
        <div className="wv-aitask-ws__status-row">
          <AiStatusBadge
            label={v === 'partial_failure' ? '일부 결과만 생성' : '분석 완료'}
            variant={v === 'partial_failure' ? 'warning' : 'success'}
          />
          <span className="wv-aitask-ws__status-label">결과</span>
          <span className="wv-aitask-ws__status-desc">{doneText}</span>
          <div className="wv-aitask-ws__status-actions">
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('orchestration')}>
              작업 상세
            </button>
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('logs')}>
              실행 기록
            </button>
          </div>
        </div>
      )
    }
    return (
      <div className="wv-aitask-ws__status-row">
        <AiStatusBadge label={mergedItems.length > 0 ? '검토 버전 조회됨' : '분석 전'} variant="neutral" />
        <span className="wv-aitask-ws__status-label">상태</span>
        <span className="wv-aitask-ws__status-desc">
          {mergedItems.length > 0
            ? `등록된 항목 ${mergedItems.length}건 · 상단 'AI 분석 시작'으로 통합 오케스트레이션을 실행할 수 있습니다`
            : '아직 실행된 Supervisor 분석 기록이 없습니다. AI 분석 시작으로 단계별 분석을 실행하세요.'}
        </span>
        <div className="wv-aitask-ws__status-actions">
          <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('orchestration')}>
            작업 상세
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="wv-aitask-ws">
      {/* Col 2: 좌측 요청 대기열 사이드바 (320px) */}
      <aside className="wv-aitask-ws__queue" aria-label="변경 요청 대기열">
        <div className="wv-aitask-ws__queue-head">
          <div className="wv-aitask-ws__queue-nav">
            <strong>요청 목록</strong>
            <button
              type="button"
              className="wv-aitask__icon-btn is-small"
              aria-label="이전 요청"
              disabled={activeIdx <= 0}
              onClick={() => {
                if (activeIdx > 0) onSelectRequest(filteredRequests[activeIdx - 1].changeRequestId)
              }}
            >
              <ArrowUp size={15} />
            </button>
            <button
              type="button"
              className="wv-aitask__icon-btn is-small"
              aria-label="다음 요청"
              disabled={activeIdx < 0 || activeIdx >= filteredRequests.length - 1}
              onClick={() => {
                if (activeIdx >= 0 && activeIdx < filteredRequests.length - 1) {
                  onSelectRequest(filteredRequests[activeIdx + 1].changeRequestId)
                }
              }}
            >
              <ArrowDown size={15} />
            </button>
            <span className="wv-aitask-ws__queue-count">
              {filteredRequests.length > 0 ? `${Math.max(activeIdx + 1, 1)} / ${filteredRequests.length}` : '0 / 0'}
            </span>
          </div>
          <div className="wv-aitask-ws__queue-tools">
            <button
              type="button"
              className="wv-aitask__icon-btn is-small"
              aria-label="정렬 변경"
              title={sortBy === 'latest' ? '정렬: 최신 접수순' : '정렬: 요청 번호순'}
              onClick={() => setSortBy((prev) => (prev === 'latest' ? 'number' : 'latest'))}
            >
              <ArrowUpDown size={15} />
            </button>
            <button
              type="button"
              className={`wv-aitask__icon-btn is-small${filterNeedsReview ? ' is-selected' : ''}`}
              aria-label="미검토 요청만 보기"
              title={filterNeedsReview ? '필터 해제 (전체 보기)' : '검토 필요 요청만 보기'}
              onClick={() => setFilterNeedsReview((prev) => !prev)}
            >
              <Filter size={15} />
            </button>
          </div>
        </div>

        {filteredRequests.length === 0 ? (
          <div className="wv-aitask-ws__queue-empty">
            <p>검토할 요청이 없습니다.</p>
            {filterNeedsReview && (
              <button type="button" className="wv-aitask__btn is-secondary" onClick={() => setFilterNeedsReview(false)}>
                전체 요청 보기
              </button>
            )}
          </div>
        ) : (
          <ul className="wv-aitask-ws__queue-list">
            {filteredRequests.map((req) => {
              const selected = req.changeRequestId === selectedRequestId
              const total = req.scopeSummary?.totalItems ?? 0
              const unjudged = req.scopeSummary?.pm?.unjudged ?? 0
              const summaryLine =
                total > 0
                  ? `항목 ${total}건 · ${unjudged > 0 ? `미확정 ${unjudged}건` : '판단 확인됨'}`
                  : req.needsReanalysis
                    ? '재분석 권장'
                    : '원문 검토 대기'
              const progress = req.needsReanalysis ? 'is-warning' : total > 0 && unjudged === 0 ? 'is-done' : 'is-info'
              const favoriteTarget = { id: req.changeRequestId, favorite: req.favorite }
              const favorite = isFavorite(favoriteOverrides, projectId, favoriteTarget)
              return (
                <li key={req.changeRequestId} className="wv-aitask-ws__req-item">
                  <button
                    type="button"
                    className={`wv-aitask-ws__req-card${selected ? ' is-selected' : ''}`}
                    onClick={() => onSelectRequest(req.changeRequestId)}
                  >
                    {/* 오른쪽 열: 즐겨찾기(겹쳐 둔 버튼) · 날짜 · 진행 상태 */}
                    <div className="wv-aitask-ws__req-row1">
                      <span className="wv-aitask-ws__req-title">{req.aiTitle || req.title}</span>
                    </div>
                    <div className="wv-aitask-ws__req-row2">
                      <span>{req.crNumber}</span>
                      <span className="wv-aitask-ws__req-date">{(req.createdAt || '').slice(5, 10).replace('-', '.')}</span>
                    </div>
                    <div className="wv-aitask-ws__req-row3">
                      <span>{summaryLine}</span>
                      <span className={`wv-aitask-ws__req-dot ${progress}`} aria-hidden="true">
                        {progress === 'is-done' && <Check size={10} strokeWidth={3} />}
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    className={`wv-aitask__icon-btn is-small wv-aitask__star wv-aitask-ws__req-star${favorite ? ' is-on' : ''}`}
                    aria-label={`${req.crNumber} 즐겨찾기`}
                    aria-pressed={favorite}
                    onClick={() => toggleFavorite(projectId, favoriteTarget, favorite, true)}
                  >
                    <Star size={14} fill={favorite ? 'currentColor' : 'none'} />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </aside>

      {/* Col 3: 중앙 메인 검토 영역 */}
      <div className="wv-aitask-ws__center-col">
      {lnb}
      <main className="wv-aitask-ws__center">
        {!canAnalyze && (
          <div className="wv-aitask-ws__readonly-bar" role="status">
            <strong>읽기 전용 안내</strong> · 요청 원문·근거·AI 결과·판단 이력은 열람할 수 있습니다. 분석 실행·판단 저장·확정은 프로젝트 PM 또는 워크스페이스 관리자 권한 확인 후 사용할 수 있습니다.
          </div>
        )}

        <div className="wv-aitask-ws__title-row">
          <div>
            <h1 className="wv-aitask__section-title">요청 원문</h1>
            <p className="wv-aitask__muted-caption">
              {crNumber} · {crTitle}
            </p>
          </div>
          {(() => {
            const isAnalysisActive =
              runnerSnapshot.busy ||
              ['accepted', 'running', 'delayed', 'retrying'].includes(runnerSnapshot.variant)
            return (
              <button
                type="button"
                className="wv-aitask__btn is-primary"
                disabled={!canAnalyze || isAnalysisActive}
                title={!canAnalyze ? '쓰기 권한 필요 (PM 또는 관리자)' : isAnalysisActive
                  ? 'AI 분석이 진행 중입니다. 끝난 뒤 다시 누르면 그 사이 바꾼 판단·답변이 반영됩니다'
                  : 'Supervisor 단계별 AI 분석을 실행합니다'}
                onClick={() => onStartOrOpenOrchestration(true)}
              >
                {!canAnalyze
                  ? '쓰기 권한 필요'
                  : isAnalysisActive
                    ? '분석 진행 중…'
                    : view
                      ? 'AI 재분석 시작'
                      : 'AI 분석 시작'}
              </button>
            )
          })()}
        </div>

        {/* AI 분석 상태 배너 카드 (2184:22172) */}
        <section className="wv-aitask-ws__ai-banner" aria-label="AI 분석 상태">
          <div className="wv-aitask-ws__ai-banner-top">
            <strong>AI 분석</strong>
            <span>AI 결과는 제안이며, 담당자가 판단하기 전까지 확정되지 않습니다.</span>
          </div>
          {renderAnalysisBanner()}
        </section>

        {/* 요청 원문 카드 (2184:22198) */}
        <section className="wv-aitask__card wv-aitask-ws__source-card" aria-label="고객 요청 원문">
          <div className="wv-aitask-ws__source-main">
            <span className="wv-aitask-ws__avatar" aria-hidden="true">
              {(primarySource?.requester || customerName || '고객').slice(0, 1)}
            </span>
            <div className="wv-aitask-ws__source-box">
              <strong>{requestDetail?.title || crTitle}</strong>
              {sourceSummary && (
                <div className="wv-aitask-ws__source-summary">
                  <span>AI 요약</span>
                  <div>{sourceSummary}</div>
                </div>
              )}
              <p ref={originalRef} className={originalExpanded ? undefined : 'is-clamped'}>
                {fullOriginalText || '원문을 불러오는 중이거나 등록된 원문이 없습니다.'}
              </p>
              {projectId && <RequestAttachments projectId={projectId} files={(requestDetail?.sources ?? []).flatMap((s) => s.attachments ?? [])} />}

              {(originalExpanded || !originalOverflow) && (
                <div className="wv-aitask-ws__source-expanded">
                  <dl className="wv-aitask-ws__meta-grid">
                    <div>
                      <dt>채널 · 발신자</dt>
                      <dd>
                        {channelKorean(primarySource?.channel)} · {primarySource?.requester || '미지정'}
                      </dd>
                    </div>
                    <div>
                      <dt>접수일</dt>
                      <dd>{(primarySource?.receivedAt || requestDetail?.createdAt || '').slice(0, 10) || '미지정'}</dd>
                    </div>
                  </dl>
                </div>
              )}
            </div>
          </div>

          {(originalOverflow || originalExpanded) && (
            <button
              type="button"
              className="wv-aitask-ws__expand-btn"
              aria-expanded={originalExpanded}
              onClick={() => setOriginalExpanded((prev) => !prev)}
            >
              <span>{originalExpanded ? '원문 상세 접기' : '원문 전체 보기'}</span>
              {originalExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
          )}
        </section>

        {/* Agent 1 (요청 항목) + Agent 2 (계약 근거) 2단 분할 카드 (2184:22221) */}
        <section className="wv-aitask__card wv-aitask-ws__split-card" aria-label="요청 항목 및 계약 근거">
          <div className="wv-aitask-ws__split-col">
            <header className="wv-aitask-ws__split-head">
              <h2>요청 항목</h2>
              <span className="wv-aitask-ws__count">{mergedItems.length}</span>
            </header>

            {mergedItems.length === 0 ? (
              <p className="wv-aitask__empty-box">
                분해된 요청 항목이 아직 없습니다. 상단 &apos;AI 분석 시작&apos;을 실행하면 요청 원문에서 항목을 추출합니다.
              </p>
            ) : (
              <ul className="wv-aitask-ws__item-list">
                {mergedItems.map((item) => {
                  const selected = selectedItem?.key === item.key
                  const scopeInfo = aiScopeText(item.aiLabel)
                  return (
                    <li key={item.key}>
                      <button
                        type="button"
                        className={`wv-aitask-ws__item-row${selected ? ' is-selected' : ''}`}
                        onClick={() => setSelectedItemKey(item.key)}
                      >
                        <div className="wv-aitask-ws__item-left">
                          <span className="wv-aitask-ws__item-no">{item.displayNo}</span>
                          <span className="wv-aitask-ws__item-text">{item.text}</span>
                        </div>
                        <div className="wv-aitask-ws__item-right">
                          <strong>{scopeInfo.main}</strong>
                          <small>{scopeInfo.sub}</small>
                        </div>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <div className="wv-aitask-ws__split-col">
            <header className="wv-aitask-ws__split-head">
              <h2>계약 근거</h2>
              <span className="wv-aitask__muted-caption">
                {baseline ? `기준선 v${baseline.baselineVersionNo}.0` : '기준선 미설정'}
              </span>
            </header>

            {!selectedItem ? (
              <p className="wv-aitask__empty-box">좌측에서 요청 항목을 선택하면 관련 계약 근거와 AI 검토 사유를 표시합니다.</p>
            ) : (
              <div className="wv-aitask-ws__evidence-pane">
                <div className="wv-aitask-ws__rationale-box">
                  <span className="wv-aitask-ws__rationale-meta">
                    {selectedItem.displayNo} · AI 제안: {aiScopeText(selectedItem.aiLabel).main}
                    {selectedItem.evidenceLevel ? ` · 근거 수준 ${selectedItem.evidenceLevel}` : ''}
                  </span>
                  <p>{selectedItem.rationale || '아직 범위 검토 사유가 생성되지 않았습니다.'}</p>
                </div>

                {selectedItem.evidences.length === 0 ? (
                  <p className="wv-aitask__empty-box">
                    연결된 계약 조항 인용문이 없습니다. 기준선 문서를 확인하거나 AI 분석을 실행해 주세요.
                  </p>
                ) : (
                  <div className="wv-aitask-ws__clause-list">
                    <strong className="wv-aitask-ws__clause-head">관련 계약 조항 ({selectedItem.evidences.length})</strong>
                    {selectedItem.evidences.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        className="wv-aitask-ws__clause-card"
                        onClick={() => onOpenEvidenceOverlay(ev)}
                      >
                        <div className="wv-aitask-ws__clause-meta">
                          <span>
                            {ev.documentLabel}
                            {ev.pageNumber != null ? ` · ${ev.pageNumber}p` : ''}
                            {ev.sectionLabel ? ` · ${ev.sectionLabel}` : ''}
                          </span>
                          <AiStatusBadge
                            label={ev.verified ? '검증됨' : '발췌'}
                            variant={ev.verified ? 'success' : 'neutral'}
                          />
                        </div>
                        <p>{ev.quote}</p>
                      </button>
                    ))}
                  </div>
                )}

                {(selectedItem.missingInfo.length > 0 || selectedItem.uncertainties.length > 0) && (
                  <div className="wv-aitask-ws__missing-box">
                    <strong>추가 확인 포인트</strong>
                    <ul>
                      {[...selectedItem.missingInfo, ...selectedItem.uncertainties].map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* 항목별 담당자 판단 테이블 (2184:22257) */}
        <section
          ref={judgmentSectionRef}
          className="wv-aitask__card wv-aitask-ws__judgment-section"
          aria-label="항목별 담당자 판단"
        >
          <header className="wv-aitask-ws__judgment-head">
            <div>
              <h2>항목별 담당자 판단</h2>
              <p>&apos;판단 선택&apos;에서 판단을 고르고 확인 창에서 &apos;확정&apos;을 눌러야 저장됩니다. 담당자 판단은 내부 승인이나 고객 합의와 다릅니다.</p>
            </div>
            <div className="wv-aitask-ws__judgment-head-actions">
              <button
                type="button"
                className="wv-aitask__btn is-secondary"
                onClick={() => setHistoryOpen((prev) => !prev)}
              >
                {historyOpen ? '판단 이력 접기' : '판단 이력 보기'}
              </button>
              <button
                type="button"
                className="wv-aitask__btn is-secondary"
                onClick={onOpenStrategyOverlay}
              >
                대응 전략 비교
              </button>
            </div>
          </header>

          {mergedItems.length === 0 ? (
            <p className="wv-aitask__empty-box">판단할 요청 항목이 없습니다.</p>
          ) : (
            <div className="wv-aitask-ws__judgment-rows">
              {mergedItems.map((item) => {
                const history = item.requestItemId ? judgmentsByItem[item.requestItemId] ?? [] : []
                const latestSaved = history[0] ?? null
                const draftChoice = draftChoices[item.key] ?? null
                const firstEv = item.evidences[0] ?? null

                return (
                  <div key={item.key} className="wv-aitask-ws__judgment-row">
                    <div className="wv-aitask-ws__jcol-item">
                      <strong>
                        <em className="wv-aitask-ws__jno">{item.displayNo}</em>
                        {item.text}
                      </strong>
                      <span>
                        AI 제안: {aiScopeText(item.aiLabel).main} ·{' '}
                        {firstEv
                          ? `근거 ${firstEv.documentLabel}${firstEv.pageNumber != null ? ` ${firstEv.pageNumber}p` : ''}`
                          : '추가 근거 확인 필요'}
                      </span>
                    </div>

                    <div className={`wv-aitask-ws__jcol-state${latestSaved ? ' is-saved' : ''}`}>
                      <span className="wv-aitask__muted-caption">담당자 판단</span>
                      <strong>
                        {latestSaved
                          ? `확정 · ${PM_SCOPE_LABELS[latestSaved.scopeStatus]}`
                          : '담당자 판단 · 미확정'}
                      </strong>
                      <small>
                        {draftChoice
                          ? `임시 선택: ${PM_SCOPE_LABELS[draftChoice]} (확정 전)`
                          : !item.requestItemId
                            ? '검토 버전 항목 등록 전 (Supervisor 전용 항목)'
                            : '선택 대기'}
                      </small>
                    </div>

                    <div className="wv-aitask-ws__jcol-actions">
                      <button
                        type="button"
                        className="wv-aitask__btn is-secondary"
                        disabled={!firstEv}
                        onClick={() => {
                          if (firstEv) onOpenEvidenceOverlay(firstEv)
                        }}
                      >
                        근거 보기
                      </button>
                      <button
                        type="button"
                        className="wv-aitask__btn is-secondary"
                        disabled={!canAnalyze || (Boolean(item.requestItemId) && savingItemId === item.requestItemId)}
                        onClick={() => onOpenItemJudgmentOverlay(item, draftChoice ?? latestSaved?.scopeStatus ?? null)}
                      >
                        {item.requestItemId && savingItemId === item.requestItemId ? '저장 중…' : '판단 선택'}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* 담당자 판단 이력 패널 (2184:22312) */}
        {historyOpen && (
          <section className="wv-aitask__card wv-aitask-ws__history-panel" aria-label="담당자 판단 이력">
            <div className="wv-aitask-ws__row-between">
              <div>
                <h2>담당자 판단 이력</h2>
                <p className="wv-aitask__muted-caption">서버에 확정 저장된 담당자 판단 기록을 최신 버전 순으로 표시합니다.</p>
              </div>
              <button type="button" className="wv-aitask__btn is-secondary" onClick={() => setHistoryOpen(false)}>
                판단 영역 닫기
              </button>
            </div>

            <ul className="wv-aitask-ws__history-list">
              {mergedItems.map((item) => {
                const list = item.requestItemId ? judgmentsByItem[item.requestItemId] ?? [] : []
                const latest = list[0]
                return (
                  <li key={item.key} className="wv-aitask-ws__history-item">
                    <strong>
                      {item.displayNo} · {item.text}
                    </strong>
                    <span>
                      {latest
                        ? `v${latest.version} · ${PM_SCOPE_LABELS[latest.scopeStatus]} (${latest.judgedAt.slice(0, 16).replace('T', ' ')})`
                        : '미검토 · 최초 상태'}
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {/* 요청 단위 판단·전략 비교 진입 카드 (2184:22332) */}
        <section className="wv-aitask__card wv-aitask-ws__req-judgment-bar" aria-label="요청 단위 판단 및 전략 비교">
          <div>
            <h2 className="wv-aitask-ws__strategy-title">
              {crNumber} · 대응 전략 비교
              <span className="wv-aitask-ws__preview-tag">준비 중</span>
            </h2>
            <p className="wv-aitask__muted-caption">참고용 시안이며 영향 산정에는 아직 반영되지 않습니다.</p>
          </div>
          <button type="button" className="wv-aitask__btn is-secondary" onClick={onOpenStrategyOverlay}>
            전략 비교 열기
          </button>
        </section>
      </main>
      </div>

      {/* Col 4: 우측 영향·공수·일정 요약 및 확정 사이드바 (360px) */}
      <aside className="wv-aitask-ws__right" aria-label="영향 요약 및 최종 확정">
        <header className="wv-aitask-ws__right-head">
          <span>
            {crNumber} · {customerName || projectName}
          </span>
          {onOpenImpactEstimate && (
            <button
              type="button"
              className="wv-aitask__icon-btn is-small"
              aria-label="영향·견적 상세 화면 열기"
              title="영향·견적 · 최종 디자인 화면으로 이동"
              onClick={onOpenImpactEstimate}
            >
              <ExternalLink size={15} />
            </button>
          )}
        </header>

        <section className="wv-aitask-ws__right-block">
          <dl className="wv-aitask-ws__impact-dl">
            <div>
              <dt>상태</dt>
              <dd>
                <strong>{overallScopeStatus}</strong>
                <small>{view?.reason || '원문 및 계약 근거 대조 기준'}</small>
              </dd>
            </div>
            <div>
              <dt>공수 계산</dt>
              <dd>
                <strong>{totalHoursText}</strong>
                {groupLinesSummary.length > 0 ? (
                  <ul className="wv-aitask-ws__sublines">
                    {groupLinesSummary.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                ) : (
                  <small>서버 공식 단가·공수 산정 값</small>
                )}
              </dd>
            </div>
            <div>
              <dt>납기 영향</dt>
              <dd>
                <strong>{scheduleText}</strong>
                <small>{scheduleSubText}</small>
              </dd>
            </div>
            <div>
              <dt>원가 영향</dt>
              <dd>
                <strong>{costText}</strong>
                <small>{canViewCosts ? `제안 공급가액 ${supplyText}` : 'PM·승인권자만 내부 원가 열람 가능'}</small>
              </dd>
            </div>
          </dl>
        </section>

        {/* 확인 질문 필요 블록 (고도화된 Clarifier 질문 인라인 답변 폼) */}
        <section className="wv-aitask-ws__right-block" aria-label="확인 질문 필요">
          <h3 className="wv-aitask-ws__right-subtitle">
            확인 질문 필요 {openOrchQuestions.length > 0 ? `(${openOrchQuestions.length})` : displayQuestions.length > 0 ? `(${displayQuestions.length})` : ''}
          </h3>
          {openOrchQuestions.length === 0 && displayQuestions.length === 0 ? (
            <p className="wv-aitask__muted-caption">현재 미해결 확인 질문이 없습니다.</p>
          ) : openOrchQuestions.length > 0 && onAnswerQuestion ? (
            <div className="wv-aitask-ws__question-cards" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {openOrchQuestions.map((q) => (
                <WorkspaceQuestionCard
                  key={q.question_id}
                  question={q}
                  canAnswer={canAnalyze && !runnerSnapshot.busy}
                  onAnswer={(answer, disposition) => onAnswerQuestion(q.question_id, answer, disposition)}
                />
              ))}
            </div>
          ) : (
            <ul className="wv-aitask-ws__question-list">
              {displayQuestions.map((q) => (
                <li key={q.id}>
                  <input type="checkbox" disabled aria-label={q.text} />
                  <span>{q.text}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 생성된 문서 초안 요약 (존재할 때만 열람 제공) */}
        {Object.entries(view?.documents ?? {}).some(([, d]) => Boolean(d.body?.trim())) && (
          <section className="wv-aitask-ws__right-block">
            <h3 className="wv-aitask-ws__right-subtitle">AI 안내·합의 초안 (미합의 제안)</h3>
            <div className="wv-aitask-ws__doc-drafts">
              {Object.entries(view?.documents ?? {})
                .filter(([, doc]) => Boolean(doc.body?.trim()))
                .map(([kind, doc]) => (
                  <details key={kind} className="wv-aitask-ws__doc-detail">
                    <summary>
                      {doc.subject ||
                        (kind === 'agreement' ? '변경 합의서 초안' : kind === 'scope_reply' ? '범위 확인 회신 초안' : '고객 안내 초안')}
                    </summary>
                    <pre>{doc.body}</pre>
                  </details>
                ))}
            </div>
          </section>
        )}

        {/* 최종 담당자 판단 확정 블록 (Human confirmation) */}
        <section className="wv-aitask-ws__right-block is-last">
          <div className="wv-aitask-ws__confirm-copy">
            <strong>
              {view?.status === 'completed'
                ? 'Supervisor 최종 검토 승인 완료'
                : view?.status === 'waiting_final_review'
                  ? 'AI 검토 완료 · 담당자 최종 검토 대기'
                  : 'AI 검토 제안 · 최종 판단 전'}
            </strong>
            <p>원문과 계약 근거를 확인한 뒤 검토자가 판단을 확정합니다.</p>
          </div>

          {view?.status === 'waiting_final_review' ? (
            <div className="wv-aitask-ws__right-btn-pair">
              <button
                type="button"
                className="wv-aitask__btn is-secondary"
                disabled={!canApprove || reviewSubmitting}
                title={!canApprove ? '승인 권한이 있는 담당자만 결정할 수 있습니다' : '최종 검토를 보류합니다'}
                onClick={() => onSubmitFinalReview('hold')}
              >
                검토 보류
              </button>
              <button
                type="button"
                className="wv-aitask__btn is-primary"
                disabled={!canApprove || reviewSubmitting}
                title={!canApprove ? '승인 권한이 있는 담당자만 확정할 수 있습니다' : 'Supervisor 최종 검토를 승인 확정합니다'}
                onClick={() => onSubmitFinalReview('approve')}
              >
                {reviewSubmitting ? '처리 중…' : '판단 확정'}
              </button>
            </div>
          ) : (
            <div className="wv-aitask-ws__right-btn-pair">
              <button
                type="button"
                className="wv-aitask__btn is-secondary"
                onClick={() => judgmentSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              >
                판단 수정
              </button>
              <button
                type="button"
                className="wv-aitask__btn is-primary"
                disabled={!canAnalyze}
                onClick={() => onStartOrOpenOrchestration(false)}
              >
                작업 상세
              </button>
            </div>
          )}
        </section>
      </aside>
    </div>
  )
}

export function WorkspaceQuestionCard({
  question,
  canAnswer,
  onAnswer,
}: {
  question: OrchestrationQuestionDto
  canAnswer: boolean
  onAnswer: (answer: string, disposition: 'provided' | 'unknown') => Promise<void>
}) {
  const [choice, setChoice] = useState('')
  const [other, setOther] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const isOther = choice === 'other'
  const value = isOther || !(question.choices?.length) ? other.trim() : choice
  const disabled = !canAnswer || submitting

  // 선택지(최대 3개)나 '기타 · 직접 입력'으로만 답한다. 답을 모르면 답하지 않고 두면 분석이 대기한다.
  const handleSubmit = async () => {
    if (disabled || !value) return
    setSubmitting(true)
    try {
      await onAnswer(value, 'provided')
    } finally {
      setSubmitting(false)
    }
  }

  const choices = question.choices ?? []

  return (
    <div
      className="wv-aitask-ws__question-card"
      role="group"
      aria-label={`질문: ${question.text}`}
      style={{
        padding: '12px',
        border: '1px solid var(--wv-color-border-default, #e5e7eb)',
        borderRadius: 8,
        background: 'var(--wv-color-bg-card, #fff)',
      }}
    >
      <p style={{ margin: '0 0 4px', fontSize: '13px', lineHeight: 1.4 }}>
        <strong>Q. {question.text}</strong>
      </p>
      {question.reason && (
        <p style={{ margin: '0 0 6px', fontSize: '12px', color: 'var(--wv-color-text-secondary, #666)' }}>
          사유: {question.reason}
        </p>
      )}
      {question.assumption_if_unknown && (
        <div
          style={{
            padding: '6px 10px',
            background: 'var(--wv-color-bg-subtle, #f8f9fa)',
            borderRadius: 4,
            margin: '6px 0',
            fontSize: '12px',
            color: 'var(--wv-color-text-body, #333)',
          }}
        >
          <span>ℹ️ 미확인 시 가정: <strong>{question.assumption_if_unknown}</strong></span>
        </div>
      )}

      {choices.length > 0 && (
        <fieldset style={{ border: 'none', padding: 0, margin: '8px 0' }}>
          <legend style={{ fontSize: '12px', color: 'var(--wv-color-text-secondary, #666)', marginBottom: 4 }}>
            답변 선택
          </legend>
          {choices.map((c) => {
            const evList = question.choice_evidence?.[c] ?? []
            return (
              <label key={c} style={{ display: 'block', margin: '6px 0', cursor: disabled ? 'default' : 'pointer' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start' }}>
                  <input
                    type="radio"
                    name={`q-${question.question_id}`}
                    value={c}
                    checked={choice === c}
                    disabled={disabled}
                    onChange={() => setChoice(c)}
                    style={{ marginTop: 2 }}
                  />
                  <div style={{ marginLeft: 6 }}>
                    <span style={{ fontSize: '13px' }}>{c}</span>
                    {evList.length > 0 && (
                      <div style={{ fontSize: '11px', color: 'var(--wv-color-text-tertiary, #888)', marginTop: 2 }}>
                        근거: {evList.map((e) => `${e.source_type === 'contract' ? '계약문서' : e.source_type === 'activity' ? '진행자료' : '원문'} ${e.title || e.ref}`).join(' / ')}
                      </div>
                    )}
                  </div>
                </div>
              </label>
            )
          })}
          {question.allow_other !== false && (
            <label style={{ display: 'block', margin: '6px 0', cursor: disabled ? 'default' : 'pointer' }}>
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <input
                  type="radio"
                  name={`q-${question.question_id}`}
                  value="other"
                  checked={isOther}
                  disabled={disabled}
                  onChange={() => setChoice('other')}
                />
                <span style={{ marginLeft: 6, fontSize: '13px' }}>기타 내용 직접 입력</span>
              </div>
            </label>
          )}
        </fieldset>
      )}

      {(isOther || choices.length === 0) && (
        <div style={{ margin: '6px 0' }}>
          <textarea
            rows={2}
            placeholder="확인한 내용을 입력해 주세요."
            value={other}
            disabled={disabled}
            onChange={(e) => setOther(e.target.value)}
            style={{
              width: '100%',
              padding: '6px',
              fontSize: '12px',
              borderRadius: 4,
              border: '1px solid var(--wv-color-border-default, #ccc)',
              boxSizing: 'border-box',
            }}
          />
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="wv-aitask__btn is-primary"
          disabled={disabled || !value}
          onClick={() => void handleSubmit()}
        >
          {submitting ? '저장 중...' : '답변하고 계속'}
        </button>
      </div>
    </div>
  )
}
