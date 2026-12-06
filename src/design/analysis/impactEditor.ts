import { ApiError, errorMessage } from '../../shared/api/client'
import type { ImpactStatusDto, RequestDetailDto, ReviewDto } from '../../api/workflow'
import type { EstimateLineResponse, EstimateLineUpdateRequest, EstimateSummaryResponse } from '../../features/agreements/api/estimateAgreement'

type EditorRequest = {
  review: (Pick<ReviewDto, 'reviewVersionId' | 'reviewStatus'> & Partial<ReviewDto>) | null
  value?: RequestDetailDto
}

type Dependencies = {
  getRequest: (signal: AbortSignal) => Promise<EditorRequest>
  getSummary: (reviewId: string, signal: AbortSignal) => Promise<EstimateSummaryResponse>
  getStatus: (signal: AbortSignal) => Promise<ImpactStatusDto>
  run: () => Promise<{ aiAnalysisId: string; reviewVersionId: string; status: string }>
  save: (lineId: string, payload: EstimateLineUpdateRequest) => Promise<EstimateLineResponse>
  schedule?: (callback: () => void) => () => void
}

export type ImpactEditorState = {
  lines: EstimateLineResponse[] | null
  summary: EstimateSummaryResponse | null
  request: EditorRequest | null
  reviewId: string | null
  reviewStatus: string | null
  impact: ImpactStatusDto | null
  loading: boolean
  refreshing: boolean
  requesting: boolean
  savingLineId: string | null
  loadError: string
  accessDenied: boolean
  actionError: string
  notice: string
}

export const isImpactRunning = (status?: string | null) => Boolean(status && status !== 'COMPLETED' && status !== 'FAILED')
const transient = (error: unknown) => error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500 || error.retryable)
const denied = (error: unknown) => error instanceof ApiError && (error.status === 401 || error.status === 403)

/** One scoped editor owns reads, polling and writes; no optimistic whole-list rollback. */
export function createImpactEditor(deps: Dependencies) {
  let state: ImpactEditorState = { lines: null, summary: null, request: null, reviewId: null, reviewStatus: null, impact: null,
    loading: true, refreshing: false, requesting: false, savingLineId: null, loadError: '', accessDenied: false, actionError: '', notice: '' }
  const listeners = new Set<() => void>()
  let active = false
  let epoch = 0
  let readSequence = 0
  let reader: AbortController | null = null
  let cancelTimer: (() => void) | undefined
  const schedule = deps.schedule || ((callback) => { const timer = setTimeout(callback, 3000); return () => clearTimeout(timer) })
  const update = (patch: Partial<ImpactEditorState>) => { state = { ...state, ...patch }; listeners.forEach((listener) => listener()) }
  const busy = () => state.requesting || state.savingLineId !== null
  const cancelRead = () => { readSequence++; reader?.abort(); cancelTimer?.(); cancelTimer = undefined }

  async function refresh() {
    if (!active || busy()) return
    cancelRead()
    const sequence = readSequence
    const currentEpoch = epoch
    const controller = new AbortController()
    reader = controller
    const current = () => active && epoch === currentEpoch && sequence === readSequence && !controller.signal.aborted
    let retry = false
    let pollRunning = false
    update({ refreshing: true })
    try {
      const request = await deps.getRequest(controller.signal)
      if (!current()) return
      update({ request })
      if (!request.review) {
        update({ reviewId: null, reviewStatus: null, lines: null, summary: null, impact: null })
        throw new Error('검토 버전이 아직 생성되지 않았습니다.')
      }
      const reviewId = request.review.reviewVersionId
      if (state.reviewId !== reviewId) update({ lines: null, summary: null, impact: null })
      update({ reviewId, reviewStatus: request.review.reviewStatus })
      const [summary, status] = await Promise.allSettled([deps.getSummary(reviewId, controller.signal), deps.getStatus(controller.signal)])
      if (!current()) return
      const errors: string[] = []
      let accessDenied = false
      if (summary.status === 'fulfilled') update({ lines: summary.value.lines, summary: summary.value })
      else { errors.push(`견적 조회 실패: ${errorMessage(summary.reason)}`); retry ||= transient(summary.reason); accessDenied ||= denied(summary.reason) }
      if (status.status === 'fulfilled') {
        if (status.value.reviewVersionId && status.value.reviewVersionId !== reviewId) {
          update({ impact: null }); errors.push('검토 버전이 변경되었습니다. 최신 견적을 다시 조회합니다.'); retry = true
        } else { update({ impact: status.value }); pollRunning = isImpactRunning(status.value.analysisStatus) }
      }
      else { errors.push(`산정 상태 조회 실패: ${errorMessage(status.reason)}`); retry ||= transient(status.reason); accessDenied ||= denied(status.reason) }
      update({ loadError: errors.join(' · '), accessDenied })
    } catch (error) {
      if (!current()) return
      update({ loadError: errorMessage(error), accessDenied: denied(error) })
      retry = transient(error)
    } finally {
      if (current()) {
        update({ loading: false, refreshing: false })
        if (retry || pollRunning) cancelTimer = schedule(() => { void refresh() })
      }
    }
  }

  async function run() {
    if (!active || busy() || !state.reviewId || state.reviewStatus !== 'DRAFT' || isImpactRunning(state.impact?.analysisStatus)) return false
    cancelRead()
    const currentEpoch = epoch
    const current = () => active && epoch === currentEpoch
    update({ requesting: true, refreshing: false, actionError: '', notice: '' })
    try {
      const result = await deps.run()
      if (!current()) return false
      update({ impact: { changeRequestId: state.impact?.changeRequestId || '', reviewVersionId: result.reviewVersionId,
        aiAnalysisId: result.aiAnalysisId, analysisStatus: result.status, resultStatus: null, errorCode: null,
        retryable: false, requestedAt: null, completedAt: null, estimateApplicationStatus: null },
      notice: '영향 산정을 요청했습니다. 완료 후 기존 견적의 변경 여부를 확인해 주세요.' })
      return true
    } catch (error) {
      if (current()) update({ actionError: errorMessage(error) })
      return false
    } finally {
      if (current()) { update({ requesting: false }); await refresh() }
    }
  }

  async function saveLine(lineId: string, md: number, role?: { jobRoleId: string; roleRateId: string }): Promise<boolean> {
    if (!active || busy() || isImpactRunning(state.impact?.analysisStatus) || state.loadError) return false
    const line = state.lines?.find((value) => value.estimateLineId === lineId)
    if (!line || line.estimateStatus === 'CONFIRMED') return false
    if (!Number.isFinite(md) || md < 0 || md * 4 % 1 !== 0) {
      update({ actionError: '공수는 0 이상, 0.25 MD 단위로 입력해 주세요.' }); return false
    }
    cancelRead()
    const currentEpoch = epoch
    const current = () => active && epoch === currentEpoch
    update({ savingLineId: lineId, refreshing: false, actionError: '', notice: '' })
    let saved = false
    try {
      const result = await deps.save(lineId, { task: line.task, jobRoleId: role?.jobRoleId ?? line.jobRoleId, roleRateId: role?.roleRateId ?? line.roleRateId ?? undefined, estimatedMd: md,
        assumptions: line.assumptions, estimateEditReason: role ? 'PM 투입 직군·등급 수동 조정' : 'PM 공수 수동 조정' })
      if (!current()) return false
      update({ lines: state.lines!.map((value) => value.estimateLineId === lineId ? result : value), notice: role ? '투입 직군·등급을 저장했습니다.' : '공수 수정을 저장했습니다.' })
      saved = true
    } catch (error) {
      if (current()) update({ actionError: `${role ? '투입 직군·등급' : '공수'} 저장 실패: ${errorMessage(error)}. 서버의 저장 상태를 다시 확인합니다.` })
    } finally {
      if (current()) { update({ savingLineId: null }); await refresh() }
    }
    return saved
  }

  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    start: () => {
      active = true; epoch++
      update({ savingLineId: null, requesting: false })
      void refresh()
      return () => { active = false; epoch++; cancelRead() }
    },
    refresh, run, saveLine,
  }
}
