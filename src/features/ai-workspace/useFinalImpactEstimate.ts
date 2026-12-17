import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ApiError, errorMessage } from '../../shared/api/client'
import * as agreement from '../agreements/api/estimateAgreement'
import { getEstimateRateCard, getProjectDetail } from '../projects/api/projects'
import * as workflow from './api/workflow'
import { createImpactEditor, isImpactRunning } from './impactEditor'

type Resource<T> = { data: T | null; loading: boolean; error: string; errorStatus?: number }
const pending = { data: null, loading: true, error: '' }
const empty = { data: null, loading: false, error: '' }
const missing = (error: unknown) => error instanceof ApiError && error.status === 404

function useResource<T>(load: ((signal: AbortSignal) => Promise<T>) | null, refresh: number) {
  const [resource, setResource] = useState<Resource<T>>(load ? pending : empty)
  useEffect(() => {
    if (!load) { setResource(empty); return }
    const controller = new AbortController()
    setResource(pending)
    load(controller.signal).then((data) => {
      if (!controller.signal.aborted) setResource({ data, loading: false, error: '' })
    }).catch((error) => {
      if (!controller.signal.aborted) setResource({ data: null, loading: false, error: errorMessage(error), errorStatus: error instanceof ApiError ? error.status : undefined })
    })
    return () => controller.abort()
  }, [load, refresh])
  return resource
}

export const newestProposal = (proposals: agreement.ProposalResponse[]) =>
  proposals.reduce<agreement.ProposalResponse | null>((latest, value) => !latest || value.versionNo > latest.versionNo ? value : latest, null)

export const isSupervisorRunning = (view: workflow.OrchestrationView | null) => view?.status === 'running' ||
  Object.values(view?.agentStates ?? {}).some((agent) => ['RUNNING', 'QUEUED', 'IN_PROGRESS'].includes(agent.status?.toUpperCase()))

export function useFinalImpactEstimate(projectId: string, requestId: string) {
  const editor = useMemo(() => createImpactEditor({
    getRequest: (signal) => workflow.getRequest(projectId, requestId, signal),
    getSummary: agreement.getEstimateSummary,
    getStatus: (signal) => workflow.getImpactAnalysis(projectId, requestId, signal),
    run: () => workflow.requestImpactAnalysis(projectId, requestId),
    save: agreement.updateEstimateLine,
  }), [projectId, requestId])
  const state = useSyncExternalStore(editor.subscribe, editor.getSnapshot, editor.getSnapshot)
  useEffect(() => editor.start(), [editor])

  const [refresh, setRefresh] = useState(0)
  const [mutation, setMutation] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [actionNotice, setActionNotice] = useState('')
  const active = useRef(false)
  const locked = useRef(false)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])

  const projectLoader = useCallback((signal: AbortSignal) => getProjectDetail(projectId, signal), [projectId])
  const project = useResource(projectLoader, refresh)
  const reviewId = state.reviewId
  const scopeLoader = useMemo(() => reviewId ? (signal: AbortSignal) => workflow.getScopeAnalysis(projectId, requestId, signal) : null,
    [projectId, requestId, reviewId])
  const scope = useResource(scopeLoader, refresh)
  const pricing = state.summary?.pricing
  const basis = state.summary?.estimationBasis
  const rateCardId = basis
    ? (basis.rateCardsComplete && basis.rateCards.length === 1 ? basis.rateCards[0].versionId : null)
    : pricing?.rate_card_id || project.data?.currentRateCard?.rateCardVersionId
  const rateLoader = useMemo(() => rateCardId ? (signal: AbortSignal) => getEstimateRateCard(projectId, rateCardId, signal) : null, [projectId, rateCardId])
  const rateCard = useResource(rateLoader, refresh)

  const [supervisor, setSupervisor] = useState<Resource<workflow.OrchestrationView>>(pending)
  const [supervisorReload, setSupervisorReload] = useState(0)
  const analysisStatus = state.impact?.analysisStatus
  const hash = pricing?.input_hash
  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function fetchStatus() {
      try {
        const data = await workflow.getOrchestrationStatus(projectId, requestId, controller.signal)
        if (controller.signal.aborted) return
        setSupervisor({ data, loading: false, error: '' })
        if (isSupervisorRunning(data)) {
          timer = setTimeout(() => { void fetchStatus() }, 3000)
        }
      } catch (error) {
        if (!controller.signal.aborted) setSupervisor({ data: null, loading: false, error: missing(error) ? '' : errorMessage(error) })
      }
    }
    setSupervisor((current) => ({ ...current, loading: true }))
    void fetchStatus()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [projectId, requestId, supervisorReload, reviewId, analysisStatus, hash, refresh])

  const proposalLoader = useMemo(() => reviewId ? async (signal: AbortSignal) => {
    const proposal = newestProposal(await agreement.listProposals(reviewId, signal))
    const approval = proposal ? await agreement.getInternalApproval(proposal.proposalVersionId, signal).catch((error) => {
      if (missing(error)) return null
      throw error
    }) : null
    return { reviewId, proposal, approval }
  } : null, [reviewId, hash])
  const proposal = useResource(proposalLoader, refresh)

  const observedResult = useRef<string | null>(null)
  useEffect(() => {
    const current = supervisor.data
    if (!current) return
    const version = `${current.runId}:${current.stateRevision}:${current.agentStates?.agent3?.currentResultId ?? ''}`
    if (observedResult.current !== version && !isSupervisorRunning(current)) {
      const previous = observedResult.current
      observedResult.current = version
      if (previous !== null) { void editor.refresh(); setRefresh(n => n + 1) }
    }
  }, [supervisor.data, editor])
  const running = state.requesting || isImpactRunning(analysisStatus)
  const busy = running || isSupervisorRunning(supervisor.data) || !!state.savingLineId || !!mutation || state.refreshing
  const reload = () => { setRefresh((n) => n + 1); void editor.refresh() }
  const act = async (label: string, operation: () => Promise<string | boolean | void>, refreshAfter = true) => {
    if (!active.current || locked.current || busy) return false
    locked.current = true
    setActionError(''); setActionNotice(''); setMutation(label)
    try {
      const notice = await operation()
      if (!active.current || notice === false) return false
      if (typeof notice === 'string') setActionNotice(notice)
      return true
    } catch (error) {
      if (active.current) setActionError(`${label} 실패 · ${errorMessage(error)}`)
      return false
    } finally {
      if (active.current) {
        if (refreshAfter) {
          await editor.refresh()
          if (active.current) setRefresh((n) => n + 1)
        }
        if (active.current) { locked.current = false; setMutation(null) }
      }
    }
  }
  const runStandalone = () => act('Agent 3 단독 산정 요청', editor.run, false)
  const saveLine = (lineId: string, md: number, role?: { jobRoleId: string; roleRateId: string }) =>
    act('견적 행 저장', async () => {
      const saved = await editor.saveLine(lineId, md, role)
      if (active.current) {
        setSupervisorReload((n) => n + 1)
        setRefresh((n) => n + 1)
      }
      return saved
    }, false)
  const runSupervisor = (recalculate: boolean) => act(recalculate ? 'Supervisor 재계산' : 'Supervisor 전체 분석', async () => {
    if (recalculate) await workflow.recalculateOrchestration(projectId, requestId)
    else await workflow.startOrchestration(projectId, requestId)
    return recalculate ? 'Supervisor 재계산 응답을 받았습니다. 최신 산정 상태를 확인해 주세요.' : 'Supervisor 실행 응답을 받았습니다. 최신 분석 상태를 확인해 주세요.'
  })
  /** 금액 확정 직후: 다시 산정하지 않고 멈춘 지점부터 이어간다. 계산 확정 보류는 재개(resume)로 풀고, 보류가 없으면 이어 실행한다. */
  const continueAfterConfirm = async () => {
    const view = await workflow.getOrchestrationStatus(projectId, requestId)
    if (view.status === 'waiting' && view.stateRevision != null) {
      return workflow.resumeOrchestration(projectId, requestId, { expectedStateRevision: view.stateRevision, operationId: `amount-confirm-${crypto.randomUUID()}` })
    }
    return workflow.continueOrchestration(projectId, requestId)
  }
  const regenerateDocuments = (stateRevision: number) => act('Supervisor 문서 작성 단계', async () => {
    const updated = await workflow.stepOrchestration(projectId, requestId, stateRevision)
    return Object.values(updated.documents ?? {}).some((document) => document.body?.trim()) ? '현재 산정의 문서 초안을 조회했습니다.' : 'Supervisor 단계를 실행했습니다. 최신 처리 상태를 확인해 주세요.'
  })
  const convertConditionalToEstimate = (conditionalItemIds: string[]) => act('별도 유상 공수·비용 산정', async () => {
    const updated = await workflow.runConditionalImpactEstimate(projectId, requestId, conditionalItemIds)
    if (active.current) {
      setSupervisor({ data: updated, loading: false, error: '' })
      setSupervisorReload((n) => n + 1)
    }
    return '확인 질문 항목에 대한 별도 유상 공수·비용 산정을 시작했습니다. 최신 산정 상태를 확인해 주세요.'
  })

  return { refreshVersion: refresh, state, project, supervisor, rateCard, rateCardId, proposal, scope, running, busy, mutation, actionError, actionNotice,
    reload, act, runStandalone, runSupervisor, regenerateDocuments, continueAfterConfirm, convertConditionalToEstimate, saveLine, projectId, requestId }
}

export type FinalImpactData = ReturnType<typeof useFinalImpactEstimate>
