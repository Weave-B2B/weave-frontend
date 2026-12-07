import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ApiError, errorMessage } from '../../../shared/api/client'
import { getChangeRequest, listChangeRequests, type ChangeRequestListItem } from '../../requests/api/changeRequests'
import { getCurrentBaseline, listDocuments, type BaselineDetail, type DocumentSummary } from '../../documents/api/documents'
import { getEstimateSummary, type EstimateSummaryResponse } from '../../agreements/api/estimateAgreement'
import { getProjectDetail, type ProjectDetailData } from '../../projects/api/projects'
import {
  answerOrchestration,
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
import { AiChatView, AiExecutionLogsView, AiRunListView } from './AiSubViews'
import {
  AiActivityDrawer,
  CancelConfirmModal,
  EvidencePreviewOverlay,
  ItemJudgmentOverlay,
  PM_SCOPE_LABELS,
  StrategyComparisonOverlay,
  type PmScopeChoice,
  type ProjectRunSummaryRow,
} from './AiTaskOverlays'
import { AiTaskSharedShell, type AiTaskToastState } from './AiTaskSharedShell'
import { type AiTaskSubview } from './aiTaskStatus'
import { AiWorkspaceView } from './AiWorkspaceView'
import type { MergedWorkspaceItem } from './workspaceItem'
import { DynamicExecutionSteps } from './DynamicExecutionSteps'
import { buildSyntheticViewFromDomain } from './syntheticView'
import { createOrchestrationRunner } from './orchestrationRunner'
import { resolveContractEvidences, type ResolvedContractEvidence } from './contractEvidence'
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
  onBack: () => void
  onSelectRequest?: (projectId: string, requestId: string, subview: AiTaskSubview) => void
  onOpenImpactEstimate?: (projectId: string, requestId: string) => void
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
  } = props

  const [subview, setSubview] = useState<AiTaskSubview>(initialSubview)
  const [selectedRequestId, setSelectedRequestId] = useState<string>(requestId)
  const [selectErrorLogOnOpen, setSelectErrorLogOnOpen] = useState(false)
  const [expandOriginalSignal, setExpandOriginalSignal] = useState(0)
  const [openHistorySignal, setOpenHistorySignal] = useState(0)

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
  const [itemOverlayTarget, setItemOverlayTarget] = useState<{
    item: MergedWorkspaceItem
    currentChoice: PmScopeChoice | null
  } | null>(null)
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

    Promise.all([
      getProjectDetail(projectId, controller.signal),
      listChangeRequests(projectId),
      getCurrentBaseline(projectId).catch(() => ({ currentBaseline: null, excludedDocuments: [] })),
      listDocuments(projectId).catch(() => []),
    ])
      .then(([proj, crs, baseResp, docs]) => {
        if (controller.signal.aborted) return
        setProjectDetail(proj)
        setRequests(crs)
        setBaseline(baseResp.currentBaseline)
        setDocuments(docs)
        void refreshProjectRuns(crs, controller.signal)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          setAccessDenied(true)
        }
      })

    return () => controller.abort()
  }, [projectId, refreshProjectRuns])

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
        // 이미 1차 분석이 있으면 'AI 재분석'(PM 수정 반영, 영향 산정부터 다시), 없으면 처음 시작
        void (runnerSnapshot.view ? runner.reanalyze() : runner.start())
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
      const draftQuestion = currentView.questions?.find((q) => q.question_id === questionId)?.blocking === false
      const submit = (revision: number) => answerOrchestration(projectId, selectedRequestId, {
        expectedStateRevision: revision,
        operationId: crypto.randomUUID(),
        questionId,
        answer,
        disposition,
      })
      try {
        let updated
        try {
          updated = await submit(currentView.stateRevision)
        } catch (err) {
          // AI가 뒤에서 진행하는 사이 상태가 바뀌었으면(409) 최신 상태로 한 번 다시 보낸다
          if (!(err instanceof ApiError) || err.status !== 409) throw err
          const latest = await getOrchestrationStatus(projectId, selectedRequestId)
          if (latest.questions?.find((q) => q.question_id === questionId)?.status !== 'open') throw err
          updated = await submit(latest.stateRevision)
        }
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
        // 답변 저장 후 서버의 후속 분석 요청이 실패했을 수 있다. 중복 제출 전에 서버 상태를 확인한다.
        const latest = await getOrchestrationStatus(projectId, selectedRequestId).catch(() => null)
        const savedQuestion = latest?.questions?.find((q) => q.question_id === questionId)
        if (latest && latest.stateRevision > currentView.stateRevision && savedQuestion && savedQuestion.status !== 'open') {
          void runner.continueAfterAnswer(latest)
          return
        }
        setToast({
          kind: 'notice',
          message: err instanceof Error ? err.message : '답변을 저장하지 못했습니다.',
          isError: true,
        })
      }
    },
    [projectId, runner, runnerSnapshot.view, selectedRequestId],
  )

  const handleSubmitFinalReview = useCallback(
    async (decision: 'approve' | 'hold' | 'reject') => {
      if (reviewSubmitting) return
      clearToastTimer()
      setReviewSubmitting(true)
      setToast({ kind: 'saving', message: 'Supervisor 최종 검토 결정을 저장하고 있습니다…' })
      try {
        await runner.submitFinalReview(decision)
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
          onRetry: () => void handleSubmitFinalReview(decision),
        })
      } finally {
        setReviewSubmitting(false)
      }
    },
    [loadSelectedRequestData, refreshRequestList, reviewSubmitting, runner],
  )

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
          projectName={projectName}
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
          onOpenEvidenceOverlay={(ev) => setEvidenceOverlay(ev)}
          onOpenItemJudgmentOverlay={(item, currentChoice) => setItemOverlayTarget({ item, currentChoice })}
          onOpenStrategyOverlay={() => setStrategyOverlayOpen(true)}
          draftChoices={draftChoices}
          savingItemId={savingItemId}
          onConfirmItemJudgment={(item, choice) => void handleConfirmItemJudgment(item, choice)}
          onSubmitFinalReview={(decision) => void handleSubmitFinalReview(decision)}
          reviewSubmitting={reviewSubmitting}
          onAnswerQuestion={handleAnswerQuestion}
        />
      )}

      {subview === 'orchestration' && (
        <AiOrchestrationView
          crNumber={crNumber}
          crTitle={crTitle}
          projectName={projectName}
          memberName={memberName}
          baseline={baseline}
          projectDetail={projectDetail}
          snapshot={runnerSnapshot}
          canAnalyze={canAnalyze}
          onBack={() => navigateSubview('workspace')}
          onNavigateSubview={navigateSubview}
          onStartAnalysis={() => void runner.start()}
          onResumeAnalysis={() => void runner.resume()}
          onRecalculateAnalysis={() => void runner.recalculate()}
          onDismissDelay={() => runner.dismissDelay()}
          onRequestCancelModal={() => setCancelModalOpen(true)}
          onAnswerQuestion={handleAnswerQuestion}
        />
      )}

      {subview === 'runs' && (
        <AiRunListView
          projectName={projectName}
          memberName={memberName}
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
          onSelectRequest={(reqId) => handleSelectRequest(reqId, 'logs')}
          onNavigateSubview={(next) => navigateSubview(next)}
        />
      )}

      {subview === 'chat' && (
        <AiChatView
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
        />
      )}

      {/* 오버레이 & 모달 & Drawer */}
      {itemOverlayTarget && (
        <ItemJudgmentOverlay
          itemLabel={`${itemOverlayTarget.item.displayNo} · ${itemOverlayTarget.item.text}`}
          currentChoice={itemOverlayTarget.currentChoice}
          canConfirm={Boolean(canAnalyze && itemOverlayTarget.item.requestItemId && !savingItemId)}
          disabledReason={
            !canAnalyze
              ? '쓰기 권한(PM 또는 관리자)이 있어야 판단을 확정할 수 있습니다.'
              : !itemOverlayTarget.item.requestItemId
                ? '검토 버전에 등록된 요청 항목이 있을 때 판단을 저장할 수 있습니다.'
                : undefined
          }
          onConfirm={(choice) => void handleConfirmItemJudgment(itemOverlayTarget.item, choice)}
          onClose={() => setItemOverlayTarget(null)}
        />
      )}

      {strategyOverlayOpen && (
        <StrategyComparisonOverlay
          requestHeader={`${crNumber} · ${customerName || projectName}`}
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
