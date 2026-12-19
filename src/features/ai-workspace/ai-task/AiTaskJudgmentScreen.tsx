import { answerQuestionSafely } from './questionAnswer'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ApiError, errorMessage } from '../../../shared/api/client'
import { getChangeRequest, listChangeRequests, type ChangeRequestListItem } from '../../requests/api/changeRequests'
import { getCurrentBaseline, listDocuments, type BaselineDetail, type DocumentSummary } from '../../documents/api/documents'
import { getEstimateSummary, updateEstimateLine, type EstimateSummaryResponse } from '../../agreements/api/estimateAgreement'
import { getProjectDetail, type ProjectDetailData } from '../../projects/api/projects'
import {
  getJudgments,
  getOrchestrationStatus,
  getRequest,
  getScopeAnalysis,
  saveJudgment,
  type JudgmentHistoryDto,
  type OrchestrationView,
  type RequestDetailDto,
  type ReviewDto,
  type ScopeAnalysisDto,
} from '../api/workflow'
import { AiOrchestrationView } from './AiOrchestrationView'
import { canReadDiagnostics } from './RunDiagnosticsPanel'
import { AiChatView, AiExecutionLogsView, AiRunListView } from './AiSubViews'
import {
  AiActivityDrawer,
  CancelConfirmModal,
  EvidencePreviewOverlay,
  PM_SCOPE_LABELS,
  StrategyComparisonOverlay,
  type PmScopeChoice,
  type ProjectRunSummaryRow,
  type StrategyId,
} from './AiTaskOverlays'
import { AiTaskSharedShell, type AiTaskToastState } from './AiTaskSharedShell'
import { type AiTaskSubview } from './aiTaskStatus'
import { AiWorkspaceView } from './AiWorkspaceView'
import type { MergedWorkspaceItem } from './workspaceItem'
import { DynamicExecutionSteps } from './DynamicExecutionSteps'
import { buildSyntheticViewFromDomain } from './syntheticView'
import { analysisCommand, createOrchestrationRunner } from './orchestrationRunner'
import { resolveContractEvidences, type ResolvedContractEvidence } from './contractEvidence'
import type { ContextCitationSelection } from './ChatEvidenceCard'
import { SpotlightOverlay, type SpotlightConfig } from './SpotlightOverlay'
import { isFavorite, toggleFavorite, useFavoriteOverrides } from '../../requests/requestFavorites'

export { DynamicExecutionSteps, createOrchestrationRunner }

/** 등록 후 서버가 AI 분석을 자동 시작하는 데 걸리는 여유. 이보다 오래된 요청은 실행이 없어도(404) 다시 조회하지 않는다 */
const AUTO_START_WINDOW_MS = 120_000
export type { AiTaskSubview }

export interface AiTaskJudgmentScreenProps {
  projectId: string
  requestId: string
  initialSubview?: AiTaskSubview
  memberName: string
  companyName?: string
  companyRole: string
  projectRole: string | null
  canApprove: boolean
  onHome: () => void
  onSettings: () => void
  onOpenRateCardSettings: () => void
  onBack: () => void
  onSelectRequest?: (projectId: string, requestId: string, subview: AiTaskSubview) => void
  onOpenImpactEstimate?: (projectId: string, requestId: string) => void
  onOpenReplyMail?: (projectId: string, requestId: string, draftKind?: string) => void
}

function contractTypeKorean(raw: string | null | undefined): string {
  if (!raw) return '계약 유형 미지정'
  switch (raw.toUpperCase()) {
    case 'FIXED_PRICE':
      return '도급 계약'
    case 'TIME_AND_MATERIAL':
      return '투입 공수(T&M) 계약'
    case 'MAINTENANCE':
      return '유지보수 계약'
    default:
      return raw
  }
}

export function AiTaskJudgmentScreen(props: AiTaskJudgmentScreenProps) {
  const {
    projectId,
    requestId,
    initialSubview = 'workspace',
    memberName,
    companyRole,
    projectRole,
    canApprove,
    onHome,
    onSettings,
    onBack,
    onSelectRequest,
    onOpenImpactEstimate,
    onOpenReplyMail,
  } = props

  const [subview, setSubview] = useState<AiTaskSubview>(initialSubview)
  const [selectedRequestId, setSelectedRequestId] = useState<string>(requestId)
  const [selectErrorLogOnOpen, setSelectErrorLogOnOpen] = useState(false)
  const [expandOriginalSignal, setExpandOriginalSignal] = useState(0)
  const [openHistorySignal, setOpenHistorySignal] = useState(0)
  const [spotlight, setSpotlight] = useState<SpotlightConfig | null>(null)

  const handleFocusPendingJudgment = useCallback(() => {
    setSpotlight({
      targetSelector: '[data-spotlight-target="items"]',
      title: '담당자 범위 판단 필요',
      itemLabel: null,
      description: '요청 항목 오른쪽 ⋮ 메뉴에서 범위 내·범위 밖·불명확 판단을 저장하면 판단 확정을 진행할 수 있어요.',
    })
  }, [])

  const handleInspectContextCitation = useCallback(
    (selection: ContextCitationSelection) => {
      const targetSelector =
        selection.target === 'estimate'
          ? '[data-spotlight-target="estimate"]'
          : '[data-spotlight-target="items"]'
      if (subview !== 'workspace') {
        setSubview('workspace')
      }
      setSpotlight({
        targetSelector,
        title: selection.typeLabel,
        itemLabel: selection.itemLabel,
        description: selection.description,
      })
    },
    [subview],
  )

  useEffect(() => {
    setSelectedRequestId(requestId)
  }, [requestId])

  useEffect(() => {
    setSubview(initialSubview)
  }, [initialSubview])

  const canAnalyze = useMemo(() => {
    const cRole = (companyRole || '').toUpperCase()
    return projectRole === 'PM' || cRole === 'OWNER' || cRole === 'ADMIN' || cRole === 'PM'
  }, [companyRole, projectRole])

  // 선택된 (projectId, selectedRequestId) 전용 오케스트레이션 러너 인스턴스
  const runner = useMemo(
    () => createOrchestrationRunner(projectId, selectedRequestId, {
      shouldWatchAutoStart: async () =>
        Date.now() - Date.parse((await getChangeRequest(projectId, selectedRequestId)).createdAt) < AUTO_START_WINDOW_MS,
    }),
    [projectId, selectedRequestId],
  )
  const runnerSnapshot = useSyncExternalStore(runner.subscribe, runner.getSnapshot, runner.getSnapshot)

  useEffect(() => {
    void runner.loadInitialStatus()
    return () => {
      runner.dispose()
    }
  }, [runner])

  // 프로젝트 공통 컨텍스트 (상세, 기준선, 문서, 변경 요청 목록, 요청별 Run 요약)
  const [projectDetail, setProjectDetail] = useState<ProjectDetailData | null>(null)
  const [requests, setRequests] = useState<ChangeRequestListItem[]>([])
  const [baseline, setBaseline] = useState<BaselineDetail | null>(null)
  const [documents, setDocuments] = useState<DocumentSummary[]>([])
  const [runMap, setRunMap] = useState<Record<string, OrchestrationView | null>>({})
  const [accessDenied, setAccessDenied] = useState(false)

  // 선택된 요청 상세 컨텍스트
  const [requestDetail, setRequestDetail] = useState<RequestDetailDto | null>(null)
  const [reviewDetail, setReviewDetail] = useState<ReviewDto | null>(null)
  const [scopeAnalysis, setScopeAnalysis] = useState<ScopeAnalysisDto | null>(null)
  const [estimateSummary, setEstimateSummary] = useState<EstimateSummaryResponse | null>(null)
  const [judgmentsByItem, setJudgmentsByItem] = useState<Record<string, JudgmentHistoryDto['judgments']>>({})

  // 오버레이 / 모달 / Drawer / 토스트 상태
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [cancelModalOpen, setCancelModalOpen] = useState(false)
  const [evidenceOverlay, setEvidenceOverlay] = useState<ResolvedContractEvidence | null>(null)
  const [strategyOverlayOpen, setStrategyOverlayOpen] = useState(false)
  const [draftChoices, setDraftChoices] = useState<Record<string, PmScopeChoice>>({})
  const [savingItemId, setSavingItemId] = useState<string | null>(null)
  const [reviewSubmitting, setReviewSubmitting] = useState(false)
  const [toast, setToast] = useState<AiTaskToastState>(null)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearToastTimer = () => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current)
      toastTimerRef.current = null
    }
  }

  useEffect(() => () => clearToastTimer(), [])

  // 프로젝트 레벨 데이터 조회
  const refreshProjectRuns = useCallback(
    async (crList: ChangeRequestListItem[], signal?: AbortSignal) => {
      const entries = await Promise.all(
        crList.map(async (cr) => {
          // 목록의 실행 상태가 null이면 실행이 없다 (status는 404). 값이 없으면(구 백엔드) 조회한다
          if (cr.analysisRunStatus === null) return [cr.changeRequestId, null] as const
          try {
            const status = await getOrchestrationStatus(projectId, cr.changeRequestId, signal)
            return [cr.changeRequestId, status] as const
          } catch {
            return [cr.changeRequestId, null] as const
          }
        }),
      )
      if (signal?.aborted) return
      setRunMap(Object.fromEntries(entries))
    },
    [projectId],
  )

  useEffect(() => {
    if (!projectId) return
    const controller = new AbortController()
    setAccessDenied(false)

    const handleAuthError = (error: unknown) => {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        setAccessDenied(true)
      }
    }

    // 4개 프로젝트 조회를 분리해 먼저 도착하는 요청 목록·프로젝트명부터 즉시 렌더링한다
    void getProjectDetail(projectId, controller.signal)
      .then((proj) => {
        if (!controller.signal.aborted) setProjectDetail(proj)
      })
      .catch(handleAuthError)

    void listChangeRequests(projectId)
      .then((crs) => {
        if (!controller.signal.aborted) setRequests(crs)
      })
      .catch(handleAuthError)

    void getCurrentBaseline(projectId)
      .then((baseResp) => {
        if (!controller.signal.aborted) setBaseline(baseResp.currentBaseline)
      })
      .catch(() => {
        if (!controller.signal.aborted) setBaseline(null)
      })

    void listDocuments(projectId)
      .then((docs) => {
        if (!controller.signal.aborted) setDocuments(docs)
      })
      .catch(() => {
        if (!controller.signal.aborted) setDocuments([])
      })

    return () => controller.abort()
  }, [projectId])

  // 전체 요청 실행 상태는 '실행 목록' 화면에 들어왔을 때만 조회해 초기 진입 병목을 막는다 (드로어는 onOpenDrawer에서 조회)
  useEffect(() => {
    if (!projectId || subview !== 'runs' || requests.length === 0) return
    const controller = new AbortController()
    void refreshProjectRuns(requests, controller.signal)
    return () => controller.abort()
  }, [projectId, subview, requests, refreshProjectRuns])

  // 왼쪽 요청 목록의 '항목 N건 · 미확정 M건' 요약은 판단·승인·분석 결과에 따라 바뀌므로 그때마다 다시 불러온다
  const refreshRequestList = useCallback(async () => {
    if (!projectId) return
    try {
      setRequests(await listChangeRequests(projectId))
    } catch {
      /* 목록 갱신 실패는 화면 작업을 막지 않는다. 다음 갱신 때 다시 시도한다 */
    }
  }, [projectId])

  const runStatus = runnerSnapshot.view?.status
  useEffect(() => {
    if (runStatus && ['waiting_final_review', 'completed', 'waiting', 'waiting_input', 'error'].includes(runStatus)) {
      void refreshRequestList()
    }
  }, [runStatus, refreshRequestList])

  // 현재 러너 상태가 바뀔 때 runMap에도 즉시 동기화
  useEffect(() => {
    if (!selectedRequestId) return
    setRunMap((prev) => ({ ...prev, [selectedRequestId]: runnerSnapshot.view }))
  }, [selectedRequestId, runnerSnapshot.view])

  // 선택된 변경 요청 도메인 상세 조회 (stateRevision 갱신 시 함께 최신화)
  const loadSelectedRequestData = useCallback(
    async (signal?: AbortSignal) => {
      if (!projectId || !selectedRequestId) return
      const reqBundle = await getRequest(projectId, selectedRequestId, signal)
      if (signal?.aborted) return
      setRequestDetail(reqBundle.value)
      setReviewDetail(reqBundle.review)

      const [scopeResp, estResp] = await Promise.all([
        getScopeAnalysis(projectId, selectedRequestId, signal).catch(() => null),
        reqBundle.value.reviewVersionId
          ? getEstimateSummary(reqBundle.value.reviewVersionId, signal).catch(() => null)
          : Promise.resolve(null),
      ])
      if (signal?.aborted) return
      setScopeAnalysis(scopeResp)
      setEstimateSummary(estResp)

      const synthView = buildSyntheticViewFromDomain(
        selectedRequestId,
        reqBundle.review,
        scopeResp,
        estResp,
      )
      if (synthView) {
        runner.syncDomainFallback(synthView)
      }

      const reviewItems = reqBundle.review?.items ?? []
      if (reviewItems.length > 0) {
        const jEntries = await Promise.all(
          reviewItems.map(async (it) => {
            try {
              const j = await getJudgments(projectId, it.requestItemId, signal)
              return [it.requestItemId, j.judgments] as const
            } catch {
              return [it.requestItemId, []] as const
            }
          }),
        )
        if (!signal?.aborted) {
          setJudgmentsByItem(Object.fromEntries(jEntries))
        }
      } else {
        setJudgmentsByItem({})
      }
    },
    [projectId, selectedRequestId],
  )

  useEffect(() => {
    const controller = new AbortController()
    setDraftChoices({})
    void loadSelectedRequestData(controller.signal).catch((error) => {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        setAccessDenied(true)
      }
    })
    return () => controller.abort()
  }, [loadSelectedRequestData, runnerSnapshot.view?.stateRevision])

  const navigateSubview = useCallback(
    (
      nextSubview: AiTaskSubview,
      options?: { selectErrorLog?: boolean; expandOriginal?: boolean; openHistory?: boolean },
    ) => {
      setSubview(nextSubview)
      setSelectErrorLogOnOpen(Boolean(options?.selectErrorLog))
      if (options?.expandOriginal) setExpandOriginalSignal((n) => n + 1)
      if (options?.openHistory) setOpenHistorySignal((n) => n + 1)
      onSelectRequest?.(projectId, selectedRequestId, nextSubview)
    },
    [onSelectRequest, projectId, selectedRequestId],
  )

  const handleSelectRequest = useCallback(
    (nextRequestId: string, nextSubview: AiTaskSubview = subview) => {
      setSelectedRequestId(nextRequestId)
      setSubview(nextSubview)
      onSelectRequest?.(projectId, nextRequestId, nextSubview)
    },
    [onSelectRequest, projectId, subview],
  )

  const handleStartOrOpenOrchestration = useCallback(
    (autoStart: boolean) => {
      navigateSubview('orchestration')
      if (autoStart && canAnalyze && !runnerSnapshot.busy) {
        // 서버 실행이 있으면 'AI 재분석'(PM 수정 반영, 영향 산정부터 다시), 없거나 임시 실행이면 처음 시작 (#108)
        void (analysisCommand(runnerSnapshot.view) === 'reanalyze' ? runner.reanalyze() : runner.start())
      }
    },
    [canAnalyze, navigateSubview, runner, runnerSnapshot.busy, runnerSnapshot.view],
  )

  const handleConfirmItemJudgment = useCallback(
    async (item: MergedWorkspaceItem, choice: PmScopeChoice) => {
      if (!item.requestItemId || savingItemId) return
      clearToastTimer()
      setSavingItemId(item.requestItemId)
      setToast({ kind: 'saving', message: '담당자 판단을 저장하고 있습니다…' })

      try {
        const evidenceIds = item.evidences
          .map((e) => e.id)
          .filter((id) => !id.startsWith('orch-'))
        await saveJudgment(
          projectId,
          item.requestItemId,
          choice,
          `AI Workspace 담당자 판단 확정 (${PM_SCOPE_LABELS[choice]})`,
          evidenceIds,
        )
        const refreshed = await getJudgments(projectId, item.requestItemId)
        setJudgmentsByItem((prev) => ({ ...prev, [item.requestItemId!]: refreshed.judgments }))
        setDraftChoices((prev) => {
          const next = { ...prev }
          delete next[item.key]
          return next
        })
        void refreshRequestList()
        setToast({ kind: 'notice', message: `${item.displayNo} 항목의 담당자 판단을 저장했습니다.` })
        toastTimerRef.current = setTimeout(() => setToast(null), 2200)
      } catch (error) {
        setToast({
          kind: 'notice',
          isError: true,
          message: errorMessage(error),
          onRetry: () => void handleConfirmItemJudgment(item, choice),
        })
      } finally {
        setSavingItemId(null)
      }
    },
    [projectId, refreshRequestList, savingItemId],
  )

  const handleAnswerQuestion = useCallback(
    async (questionId: string, answer: string, disposition: 'provided' | 'unknown') => {
      const currentView = runnerSnapshot.view
      if (!currentView) return
      // 초안 모드의 확인 필요 사항(비차단)은 답만 저장하고, 'AI 재분석'을 누를 때 영향 산정에 반영된다
      const answeredQuestion = currentView.questions?.find((q) => q.question_id === questionId)
      const draftQuestion = answeredQuestion?.blocking === false && !answeredQuestion.policy
      try {
        const updated = await answerQuestionSafely(projectId, selectedRequestId, currentView, questionId, answer, disposition)
        setToast({
          kind: 'notice',
          message: draftQuestion
            ? '답변을 저장했습니다. AI 재분석을 누르면 영향 산정에 반영됩니다.'
            : updated.status === 'waiting'
              ? '답변이 저장되었습니다. 추가 확인이 필요하여 분석이 보류되었습니다.'
              : '답변이 저장되었습니다. 분석을 재개합니다.',
          isError: false,
        })
        void runner.continueAfterAnswer(updated)
      } catch (err) {
        setToast({
          kind: 'notice',
          message: err instanceof Error ? err.message : '답변을 저장하지 못했습니다.',
          isError: true,
        })
        throw err // 질문 카드에도 실패를 표시하고 입력을 보존한다
      }
    },
    [projectId, runner, runnerSnapshot.view, selectedRequestId],
  )

  const handleSubmitFinalReview = useCallback(
    async (decision: 'approve' | 'hold' | 'reject', latest = false) => {
      if (reviewSubmitting) return
      clearToastTimer()
      setReviewSubmitting(true)
      setToast({ kind: 'saving', message: 'Supervisor 최종 검토 결정을 저장하고 있습니다…' })
      try {
        await runner.submitFinalReview(decision, { latest })
        await loadSelectedRequestData()
        void refreshRequestList()
        setToast({
          kind: 'notice',
          message: decision === 'approve' ? '최종 검토 승인을 확정했습니다.' : '검토 결정을 저장했습니다.',
        })
        toastTimerRef.current = setTimeout(() => setToast(null), 2200)
      } catch (error) {
        setToast({
          kind: 'notice',
          isError: true,
          message: errorMessage(error),
          onRetry: () => void handleSubmitFinalReview(decision, latest),
        })
      } finally {
        setReviewSubmitting(false)
      }
    },
    [loadSelectedRequestData, refreshRequestList, reviewSubmitting, runner],
  )

  /** 대응 전략 확정. 무상 지원은 산정 줄을 모두 비청구로 바꾼 뒤(영향 산정 화면과 같은 API) 승인한다. 유상·맞교환은 기존 승인 그대로 */
  const handleConfirmStrategy = async (strategy: StrategyId) => {
    if (strategy === 'absorb_free') {
      const reviewVersionId = requestDetail?.reviewVersionId
      try {
        setToast({ kind: 'saving', message: '산정 항목을 비청구로 바꾸고 있습니다…' })
        const summary = reviewVersionId ? await getEstimateSummary(reviewVersionId) : null
        for (const line of summary?.lines ?? []) {
          if (line.billable === false) continue
          await updateEstimateLine(line.estimateLineId, {
            task: line.task, jobRoleId: line.jobRoleId, roleRateId: line.roleRateId, estimatedMd: line.estimatedMd,
            assumptions: line.assumptions, estimateEditReason: '대응 전략 무상 지원', billable: false,
          })
        }
      } catch (error) {
        setToast({ kind: 'notice', isError: true, message: errorMessage(error), onRetry: () => void handleConfirmStrategy(strategy) })
        return
      }
    }
    await handleSubmitFinalReview('approve', strategy === 'absorb_free')
  }

  const runSummaryRows: ProjectRunSummaryRow[] = useMemo(
    () =>
      requests.map((req) => ({
        request: req,
        view: req.changeRequestId === selectedRequestId ? runnerSnapshot.view : runMap[req.changeRequestId] ?? null,
        loading: false,
      })),
    [requests, runMap, selectedRequestId, runnerSnapshot.view],
  )

  const runningCount = runSummaryRows.filter(
    (r) => r.view?.status === 'running' || r.view?.status === 'ready' || (r.request.changeRequestId === selectedRequestId && runnerSnapshot.busy),
  ).length
  const needsCheckCount = runSummaryRows.filter(
    (r) => r.view?.status === 'waiting_input' || r.view?.status === 'waiting' || r.view?.status === 'waiting_final_review',
  ).length

  const activeCr = requests.find((r) => r.changeRequestId === selectedRequestId)
  const favoriteOverrides = useFavoriteOverrides()
  const activeFavoriteTarget = activeCr ? { id: activeCr.changeRequestId, favorite: activeCr.favorite } : null
  const activeFavorite = activeFavoriteTarget ? isFavorite(favoriteOverrides, projectId, activeFavoriteTarget) : false
  const crNumber = requestDetail?.crNumber || activeCr?.crNumber || 'CR'
  const crTitle = activeCr?.aiTitle || requestDetail?.aiTitle || requestDetail?.title || activeCr?.title || '변경 요청'
  const projectName = projectDetail?.projectName || '프로젝트'
  const customerName = projectDetail?.customerName || ''
  const contractTypeLabel = contractTypeKorean(projectDetail?.contractType)

  // AI 대화 우측 맥락용 대표 계약 근거
  const chatPrimaryEvidence = useMemo(() => {
    const firstOrchId = runnerSnapshot.view?.items?.[0]?.item_id
    const firstDbId = reviewDetail?.items?.[0]?.requestItemId
    if (!firstOrchId && !firstDbId) return null
    const list = resolveContractEvidences({
      itemId: firstDbId || firstOrchId || '',
      orchestrationItemId: firstOrchId,
      view: runnerSnapshot.view,
      scopeAnalysis,
      baseline,
      documents,
    })
    return list[0] ?? null
  }, [runnerSnapshot.view, reviewDetail, scopeAnalysis, baseline, documents])

  if (accessDenied) {
    return (
      <main className="wv-page">
        <h1>AI 작업 및 판단</h1>
        <p className="wv-notice" role="alert">
          이 프로젝트의 변경 요청 및 AI 분석 결과를 조회할 권한이 없습니다.
        </p>
        <button type="button" className="wv-text" onClick={onHome}>
          프로젝트 홈으로 →
        </button>
      </main>
    )
  }

  return (
    <AiTaskSharedShell
      subview={subview}
      projectName={projectName}
      customerName={customerName}
      contractTypeLabel={contractTypeLabel}
      crNumber={crNumber}
      projectId={projectId}
      favorite={activeFavorite}
      onToggleFavorite={activeFavoriteTarget ? () => toggleFavorite(projectId, activeFavoriteTarget, activeFavorite, true) : undefined}
      memberName={memberName}
      companyRole={companyRole}
      runningCount={runningCount}
      needsCheckCount={needsCheckCount}
      onHome={onHome}
      onBackToProject={onBack}
      onSettings={onSettings}
      onNavigateSubview={(next) => navigateSubview(next)}
      onOpenDrawer={() => {
        // 화면을 연 뒤 다른 요청의 실행이 시작됐을 수 있어, 목록(실행 상태 포함)을 새로 받아 조회한다
        void listChangeRequests(projectId)
          .then((crs) => { setRequests(crs); return refreshProjectRuns(crs) })
          .catch(() => refreshProjectRuns(requests))
        setDrawerOpen(true)
      }}
      onOpenImpactEstimate={
        onOpenImpactEstimate ? () => onOpenImpactEstimate(projectId, selectedRequestId) : undefined
      }
      toast={toast}
      onCloseToast={() => setToast(null)}
    >
      {subview === 'workspace' && (
        <AiWorkspaceView
          projectId={projectId}
          customerName={customerName}
          requests={requests}
          selectedRequestId={selectedRequestId}
          requestDetail={requestDetail}
          reviewDetail={reviewDetail}
          scopeAnalysis={scopeAnalysis}
          estimateSummary={estimateSummary}
          baseline={baseline}
          documents={documents}
          judgmentsByItem={judgmentsByItem}
          runnerSnapshot={runnerSnapshot}
          canAnalyze={canAnalyze}
          canApprove={canApprove}
          companyRole={companyRole}
          projectRole={projectRole}
          expandOriginalSignal={expandOriginalSignal}
          openHistorySignal={openHistorySignal}
          onSelectRequest={(nextId) => handleSelectRequest(nextId, 'workspace')}
          onStartOrOpenOrchestration={handleStartOrOpenOrchestration}
          onNavigateSubview={navigateSubview}
          onOpenImpactEstimate={
            onOpenImpactEstimate ? () => onOpenImpactEstimate(projectId, selectedRequestId) : undefined
          }
          onOpenReplyMail={onOpenReplyMail ? () => onOpenReplyMail(projectId, selectedRequestId, 'email') : undefined}
          onOpenEvidenceOverlay={(ev) => setEvidenceOverlay(ev)}
          onInspectContextCitation={handleInspectContextCitation}
          onFocusPendingJudgment={handleFocusPendingJudgment}
          draftChoices={draftChoices}
          savingItemId={savingItemId}
          onConfirmItemJudgment={(item, choice) => void handleConfirmItemJudgment(item, choice)}
          onSubmitFinalReview={(decision) => decision === 'approve' ? setStrategyOverlayOpen(true) : void handleSubmitFinalReview(decision)}
          reviewSubmitting={reviewSubmitting}
          onAnswerQuestion={handleAnswerQuestion}
        />
      )}

      {subview === 'orchestration' && (
        <AiOrchestrationView
          crNumber={crNumber}
          crTitle={crTitle}
          projectName={projectName}
          baseline={baseline}
          projectDetail={projectDetail}
          snapshot={runnerSnapshot}
          canAnalyze={canAnalyze}
          diagnosticsTarget={{ projectId, requestId: selectedRequestId }}
          canViewDiagnostics={canReadDiagnostics(companyRole)}
          onBack={() => navigateSubview('workspace')}
          onOpenBaseline={() => {
            window.location.hash = `/baseline-docs?project=${encodeURIComponent(projectId)}`
            window.scrollTo(0, 0)
          }}
          onOpenRateCardSettings={props.onOpenRateCardSettings}
          onNavigateSubview={navigateSubview}
          onStartAnalysis={() => void runner.start()}
          onResumeAnalysis={() => void runner.resume()}
          onRecalculateAnalysis={(preserveRateCard) => void runner.recalculate(
            preserveRateCard ? '변경된 일정·공수 자료 반영' : undefined, undefined, preserveRateCard)}
          onDismissDelay={() => runner.dismissDelay()}
          onRequestCancelModal={() => setCancelModalOpen(true)}
          onAnswerQuestion={handleAnswerQuestion}
        />
      )}

      {subview === 'runs' && (
        <AiRunListView
          projectName={projectName}
          rows={runSummaryRows}
          onOpenRequestSubview={(reqId, targetView) => handleSelectRequest(reqId, targetView)}
        />
      )}

      {subview === 'logs' && (
        <AiExecutionLogsView
          crNumber={crNumber}
          crTitle={crTitle}
          requests={requests}
          selectedRequestId={selectedRequestId}
          snapshot={runnerSnapshot}
          initialSelectError={selectErrorLogOnOpen}
          canViewDiagnostics={canReadDiagnostics(companyRole)}
          onSelectRequest={(reqId) => handleSelectRequest(reqId, 'logs')}
          onNavigateSubview={(next) => navigateSubview(next)}
        />
      )}

      {subview === 'chat' && (
        <AiChatView
          projectId={projectId}
          projectName={projectName}
          crNumber={crNumber}
          crTitle={crTitle}
          requests={requests}
          selectedRequestId={selectedRequestId}
          baseline={baseline}
          primaryEvidence={chatPrimaryEvidence}
          onSelectRequest={(reqId) => handleSelectRequest(reqId, 'chat')}
          onNavigateSubview={navigateSubview}
          onOpenEvidenceOverlay={(ev) => setEvidenceOverlay(ev)}
          onInspectContextCitation={handleInspectContextCitation}
        />
      )}

      {/* 오버레이 & 모달 & Drawer */}
      {strategyOverlayOpen && (
        <StrategyComparisonOverlay
          confirming={reviewSubmitting}
          onConfirm={(strategy) => { setStrategyOverlayOpen(false); void handleConfirmStrategy(strategy) }}
          onClose={() => setStrategyOverlayOpen(false)}
        />
      )}

      {evidenceOverlay && (
        <EvidencePreviewOverlay
          projectId={projectId}
          requestHeader={`${crNumber} · ${customerName || projectName}`}
          evidence={evidenceOverlay}
          onClose={() => setEvidenceOverlay(null)}
        />
      )}

      {cancelModalOpen && (
        <CancelConfirmModal
          runLabel={runnerSnapshot.view ? `작업 ${runnerSnapshot.view.runId.slice(0, 8)}` : '현재 작업'}
          crNumber={crNumber}
          onContinue={() => setCancelModalOpen(false)}
          onConfirmCancel={() => {
            setCancelModalOpen(false)
            runner.confirmCancel()
          }}
        />
      )}

      {spotlight && (
        <SpotlightOverlay spotlight={spotlight} onClose={() => setSpotlight(null)} />
      )}

      <AiActivityDrawer
        open={drawerOpen}
        projectName={projectName}
        rows={runSummaryRows}
        onClose={() => setDrawerOpen(false)}
        onOpenRequestSubview={(reqId, targetView) => handleSelectRequest(reqId, targetView)}
        onOpenAllRuns={() => navigateSubview('runs')}
      />
    </AiTaskSharedShell>
  )
}
