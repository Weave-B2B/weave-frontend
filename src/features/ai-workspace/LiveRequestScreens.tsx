/* AI 분석 화면(#/ai-analysis, 로그인 상태) — 요청 항목 분류 → 근거 검색 및 판단 → 영향 산정. 데모 화면 demo/legacyAi.tsx의 레이아웃·스타일을 따른다 */
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { ApiError, errorMessage } from '../../shared/api/client'
import * as workflow from './api/workflow'
import { channelLabel } from '../requests/api/changeRequests'
import { ScopeEvidenceCard, ScopeTag } from './ScopeEvidenceCard'
import { ImpactCard } from './ImpactCard'
import { ITEM_TYPE_LABELS } from './itemScope'

type EditItem = { id: string | null; content: string; kind: string; changeKind: string | null; sourceId: string | null; sourceStart: number | null; sourceEnd: number | null }
type ReviewItem = { requestItemId: string; itemType: string; changeKind?: string | null; content: string; requestSourceId: string | null; sourceStart: number | null; sourceEnd: number | null }
const toEdit = (item: ReviewItem): EditItem => ({ id: item.requestItemId, kind: item.itemType, changeKind: item.changeKind ?? null, content: item.content, sourceId: item.requestSourceId, sourceStart: item.sourceStart, sourceEnd: item.sourceEnd })
const itemTypes = ITEM_TYPE_LABELS
const changeKinds: Record<string, string> = { feature_add: '기능 추가', feature_change: '기능 변경', ui_content: '화면·콘텐츠', non_functional: '비기능' }
const isFunction = (kind: string) => kind.trim().toLowerCase() === 'function'
const itemTypeName = (kind: string, changeKind?: string | null) => (isFunction(kind) && changeKind && changeKinds[changeKind]) || itemTypes[kind.trim().toLowerCase()] || ''
const scopeRunning = (status: string | null | undefined) => status != null && status !== 'COMPLETED' && status !== 'FAILED'
const formatDate = (value: string) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }) }

/* ───────── 상세 ───────── */
export function LiveRequestDetail({ projectId, projectName, requestId, onBack, onOpenImpact }: { projectId: string; projectName: string; requestId: string; onBack: () => void; onOpenImpact?: () => void }) {
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof workflow.getRequest>> | null>(null)
  const [items, setItems] = useState<EditItem[]>([])
  const [editing, setEditing] = useState<number | null>(null)
  const [opened, setOpened] = useState<number[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  const [scope, setScope] = useState<workflow.ScopeAnalysisDto | null>(null)
  const [scopeReload, setScopeReload] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [impact, setImpact] = useState<workflow.ImpactStatusDto | null>(null)
  const [estimate, setEstimate] = useState<workflow.EstimateSummaryDto | null>(null)
  const [orchestration, setOrchestration] = useState<workflow.OrchestrationView | null>(null)
  const [impactReload, setImpactReload] = useState(0)
  const [convertingConditional, setConvertingConditional] = useState(false)
  const [stage, setStage] = useState<'items' | 'scope' | 'impact' | null>(null)
  const [confirmItems, setConfirmItems] = useState(false)
  const alive = useRef(true)
  // StrictMode(개발)는 마운트→해제→재마운트를 하므로 마운트 때마다 다시 켠다
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const lock = useRef(false)

  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError(''); setDetail(null)
    workflow.getRequest(projectId, requestId, controller.signal).then((value) => {
      if (controller.signal.aborted) return
      setDetail(value); setRevision(value.review?.itemRevision || 0)
      setItems(value.review?.items.map(toEdit) || []); setEditing(null); setOpened([])
      setLoading(false)
    }).catch((reason) => { if (!controller.signal.aborted) { setError(errorMessage(reason)); setLoading(false) } })
    return () => controller.abort()
  }, [projectId, requestId, reload])

  // 범위 분석 결과 조회. 진행 중이면 3초마다 다시 조회한다
  const hasReview = Boolean(detail?.review)
  useEffect(() => {
    if (!hasReview) { setScope(null); return }
    const controller = new AbortController()
    let timer = 0
    workflow.getScopeAnalysis(projectId, requestId, controller.signal).then((value) => {
      if (controller.signal.aborted) return
      setScope(value)
      if (scopeRunning(value.latestStatus)) timer = window.setTimeout(() => setScopeReload((count) => count + 1), 3000)
    }).catch((reason) => { if (!controller.signal.aborted) setError(errorMessage(reason)) })
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [projectId, requestId, hasReview, reload, scopeReload])

  // 영향 산정 상태·견적 라인 조회. 진행 중이면 3초마다 다시 조회한다
  const reviewId = detail?.review?.reviewVersionId
  useEffect(() => {
    if (!reviewId) { setImpact(null); setEstimate(null); setOrchestration(null); return }
    const controller = new AbortController()
    let timer = 0
    Promise.all([
      workflow.getImpactAnalysis(projectId, requestId, controller.signal).catch(() => null),
      workflow.getEstimate(reviewId, controller.signal).catch(() => null),
      workflow.getOrchestrationStatus(projectId, requestId, controller.signal).catch(() => null),
    ]).then(([status, lines, orch]) => {
      if (controller.signal.aborted) return
      setImpact(status); setEstimate(lines); setOrchestration(orch)
      const orchRunning = orch?.status === 'running' || Object.values(orch?.agentStates ?? {}).some((agent) =>
        ['RUNNING', 'QUEUED', 'IN_PROGRESS'].includes(agent.status?.toUpperCase()),
      )
      if (scopeRunning(status?.analysisStatus) || orchRunning) timer = window.setTimeout(() => setImpactReload((count) => count + 1), 3000)
    }).catch((reason) => { if (!controller.signal.aborted) setError(errorMessage(reason)) })
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [projectId, requestId, reviewId, reload, impactReload])

  const run = async (action: () => Promise<void>) => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(''); setMessage('')
    try { await action() } catch (reason) { setError(errorMessage(reason)) } finally { lock.current = false; setBusy(false) }
  }
  // 분석 버튼 하나로 항목 추출(①) → 범위 분석(②) → 영향 산정(③)을 차례로 실행한다. 단계가 끝날 때마다 왼쪽 영역이 채워진다
  const waitUntilDone = async <T,>(load: () => Promise<T>, status: (value: T) => string | null | undefined, onValue: (value: T) => void) => {
    for (;;) {
      const value = await load()
      if (!alive.current) throw new Error('화면을 벗어나 진행 상태 확인을 중단했습니다. 분석은 서버에서 계속 진행됩니다.')
      onValue(value)
      if (!scopeRunning(status(value))) return value
      await new Promise((resolve) => window.setTimeout(resolve, 3000))
    }
  }
  // 단계별 실행. 카드 버튼은 해당 단계만, 패널의 분석 버튼은 필요한 단계만 차례로 실행한다
  const stepItems = async () => {
    const reviewVersionId = detail?.review?.reviewVersionId || (await workflow.createReview(projectId, requestId)).reviewVersionId
    // 이미 진행 중이면(409) 새로 요청하지 않고 그 결과를 기다린다
    await workflow.requestDecomposition(projectId, requestId, reviewVersionId).catch((reason) => { if (!(reason instanceof ApiError && reason.status === 409)) throw reason })
    const done = await waitUntilDone(() => workflow.getDecomposition(projectId, requestId, reviewVersionId), (value) => value.status, () => undefined)
    if (done.status === 'FAILED') throw new Error('요청 항목 추출에 실패했습니다. 다시 시도해 주십시오.')
    const value = await workflow.getRequest(projectId, requestId)
    setDetail(value); setRevision(value.review?.itemRevision || 0); setItems(value.review?.items.map(toEdit) || []); setEditing(null); setOpened([])
    return value.review?.items.some((item) => isFunction(item.itemType)) ?? false
  }
  const stepScope = async () => {
    setSelectedId(null)
    await workflow.requestScopeAnalysis(projectId, requestId)
    const scoped = await waitUntilDone(() => workflow.getScopeAnalysis(projectId, requestId), (value) => value.latestStatus, setScope)
    if (scoped.latestStatus === 'FAILED') throw new Error('근거 검색 및 판단에 실패했습니다. 다시 시도해 주십시오.')
  }
  const stepImpact = async () => {
    await workflow.requestImpactAnalysis(projectId, requestId)
    const done = await waitUntilDone(() => workflow.getImpactAnalysis(projectId, requestId), (value) => value.analysisStatus, setImpact)
    setImpactReload((count) => count + 1)
    if (done.analysisStatus === 'FAILED') throw new Error('영향 산정에 실패했습니다. 다시 시도해 주십시오.')
  }
  const convertConditional = (itemIds: string[]) => void run(async () => {
    setConvertingConditional(true)
    try {
      const started = await workflow.runConditionalImpactEstimate(projectId, requestId, itemIds)
      setOrchestration(started)
      const isOrchRunning = (view: workflow.OrchestrationView | null) => Boolean(
        view && (view.status === 'running' || Object.values(view.agentStates ?? {}).some((agent) =>
          ['RUNNING', 'QUEUED', 'IN_PROGRESS'].includes(agent.status?.toUpperCase()),
        )),
      )
      let current = started
      while (isOrchRunning(current)) {
        await new Promise((resolve) => window.setTimeout(resolve, 3000))
        if (!alive.current) throw new Error('화면을 벗어나 진행 상태 확인을 중단했습니다. 분석은 서버에서 계속 진행됩니다.')
        current = await workflow.getOrchestrationStatus(projectId, requestId)
        setOrchestration(current)
      }
      setImpactReload((count) => count + 1)
      if (current?.status === 'error') {
        throw new Error(current.reason || '영향 산정에 실패했습니다. 다시 시도해 주십시오.')
      }
      setMessage('별도 유상 건 공수·비용 산정이 완료되었습니다.')
    } finally {
      if (alive.current) setConvertingConditional(false)
    }
  })
  const runStep = (name: 'items' | 'scope' | 'impact', step: () => Promise<unknown>) => void run(async () => {
    setStage(name)
    try { await step() } finally { if (alive.current) setStage(null) }
  })
  const analyzeAll = () => void run(async () => {
    try {
      if (needItems) {
        setStage('items')
        if (!(await stepItems())) { setMessage('기능 항목이 없어 근거 검색 및 판단, 영향 산정을 생략했습니다.'); return }
      }
      if (needItems || needScope) { setStage('scope'); await stepScope() }
      setStage('impact'); await stepImpact()
    } finally { if (alive.current) setStage(null) }
  })
  const update = (index: number, patch: Partial<EditItem>) => setItems((list) => list.map((value, position) => position === index ? { ...value, ...patch } : value))
  // 편집은 한 번에 한 행만 한다. 저장·삭제는 바로 서버에 반영한다 (서버는 변경 사유가 필수)
  const cancelEdit = () => { setItems((detail?.review?.items || []).map(toEdit)); setEditing(null); setReason('') }
  const startEdit = (index: number) => { setItems((detail?.review?.items || []).map(toEdit)); setEditing(index); setReason('') }
  const save = (list: EditItem[], done: string) => void run(async () => {
    const review = detail!.review!
    const saved = await workflow.saveItems(projectId, requestId, review.reviewVersionId, { expectedItemRevision: revision, reason: reason.trim(), items: list.map((item) => ({ requestItemId: item.id, itemType: item.kind, changeKind: isFunction(item.kind) ? item.changeKind : null, content: item.content.trim(), requestSourceId: item.sourceId, sourceStart: item.sourceStart, sourceEnd: item.sourceEnd, predecessorItemIds: [] })) })
    setDetail((value) => value ? { ...value, review: saved } : value); setRevision(saved.itemRevision); setItems(saved.items.map(toEdit)); setEditing(null); setOpened([]); setReason(''); setMessage(done)
  })

  const review = detail?.review
  const editable = review?.reviewStatus === 'DRAFT'
  const source = detail?.value.sources[detail.value.sources.length - 1]
  const savedItems = review?.items || []
  const results = new Map((scope?.items || []).map((value) => [value.requestItemId, value]))
  const hasResults = results.size > 0
  const scopeStatus = scope?.latestStatus
  const scopeBusy = scopeRunning(scopeStatus)
  const selectedIndex = items.findIndex((item) => item.id != null && item.id === selectedId && results.has(item.id))
  const fallbackIndex = items.findIndex((item) => item.id != null && results.has(item.id))
  const shownIndex = selectedIndex >= 0 ? selectedIndex : fallbackIndex
  const shown = shownIndex >= 0 ? items[shownIndex] : null
  const dirty = editing !== null
  const impactBusy = scopeRunning(impact?.analysisStatus)
  const impactDone = impact?.analysisStatus === 'COMPLETED'
  const working = stage !== null
  const stepClass = (done: boolean, active: boolean) => done ? 'done' : active ? 'active' : ''
  // 앞 단계가 바뀌면 뒤 단계 결과는 이전 결과다
  const functionIds = savedItems.filter((item) => isFunction(item.itemType)).map((item) => item.requestItemId)
  const scopeStale = hasResults && (functionIds.some((id) => !results.has(id)) || results.size !== functionIds.length)
  const scopeCompletedAt = scope?.analysis?.completedAt ? Date.parse(scope.analysis.completedAt) : 0
  const impactStale = impactDone && (scopeStale || (impact?.requestedAt ? Date.parse(impact.requestedAt) < scopeCompletedAt : false))
  const needItems = !review || savedItems.length === 0
  const needScope = !hasResults || scopeStale || scopeStatus === 'FAILED'
  const upToDate = !needItems && !needScope && impactDone && !impactStale
  const canRunStep = editable && !busy && !dirty && !scopeBusy && !impactBusy
  // AI 분석 실행(Run)으로 끝난 요청은 범위 결과가 단계별 분석 결과에 없어도 다시 분석하라고 안내하지 않는다
  const runDone = orchestration?.status === 'completed' && !hasResults
  // 요청 분석 패널 안내 — 진행 중 단계, 편집 상태, DB의 단계별 분석 상태 순으로 판단한다
  const panelText: [string, string] =
    stage === 'items' ? ['요청 원문을 항목별로 분류하고 있습니다', '화면을 벗어나도 분석은 계속 진행됩니다.']
    : stage === 'scope' || scopeBusy ? ['기준선 문서에서 근거를 검색하고 판단하고 있습니다', '화면을 벗어나도 분석은 계속 진행됩니다.']
    : stage === 'impact' || impactBusy ? ['영향 산정을 진행하고 있습니다', '화면을 벗어나도 분석은 계속 진행됩니다.']
    : runDone && !dirty ? ['AI 분석이 끝난 요청입니다', '분석 결과는 AI 작업 및 판단 화면에서 확인해 주십시오.']
    : dirty ? ['항목을 편집하고 있습니다', '편집 중인 항목을 저장하거나 취소한 후 분석해 주십시오.']
    : needItems ? ['요청 분석을 시작하시겠습니까?', '요청 항목 분류, 근거 검색 및 판단, 영향 산정을 순서대로 진행합니다.']
    : !functionIds.length ? ['요청 항목 분류가 완료되었습니다', '기능 항목이 없어 근거 검색 및 판단, 영향 산정 대상이 없습니다.']
    : scopeStatus === 'FAILED' ? ['근거 검색 및 판단에 실패했습니다', '분석을 다시 진행해 주십시오.']
    : scopeStale ? ['요청 항목이 변경되었습니다', '근거 검색 및 판단부터 다시 진행합니다.']
    : !hasResults ? ['요청 항목 분류가 완료되었습니다', '근거 검색 및 판단, 영향 산정을 진행하시겠습니까?']
    : impact?.analysisStatus === 'FAILED' ? ['영향 산정에 실패했습니다', '분석을 다시 진행해 주십시오.']
    : impactStale ? ['근거 검색 및 판단 결과가 변경되었습니다', '영향 산정을 다시 진행합니다.']
    : !impactDone ? ['근거 검색 및 판단이 완료되었습니다', '영향 산정을 진행하시겠습니까?']
    : ['분석이 완료되었습니다', '단계별 재실행은 각 영역의 버튼을 사용해 주십시오.']

  return <div className="wv-app wv-live">
    <main className="wv-ai-page wv-live-page">
      <button type="button" className="wv-text wv-live-back" onClick={onBack}><ArrowLeft size={14} />프로젝트로 돌아가기</button>
      <div className="wv-ai-crumb"><strong>{projectName}</strong><span>{detail ? `${detail.model.number} · ${detail.model.status}` : '변경 요청'}</span></div>
      {loading && <p className="wv-live-state" role="status">변경 요청을 불러오는 중입니다.</p>}
      {error && <div className="wv-live-error" role="alert"><span>{error}</span><button type="button" className="wv-outline wv-live-small" disabled={busy} onClick={() => setReload((value) => value + 1)}>다시 조회</button></div>}
      {message && <p className="wv-live-state" role="status">{message}</p>}
      {detail && <div className="wv-ai-layout">
        <div className="wv-ai-content">
          <section className="wv-ai-card wv-request-detail">
            <h2>{detail.model.title}</h2>
            <p className="wv-quote">{source?.originalText || '요청 원문이 없습니다.'}</p>
            {source?.summary && <div className="wv-request-summary"><h3>요약</h3><p>{source.summary}</p></div>}
            <dl>
              <div><dt>채널</dt><dd>{channelLabel(source?.channel)}</dd></div>
              <div><dt>요청자</dt><dd>{source?.requester || '요청자 미지정'}</dd></div>
              <div><dt>접수일</dt><dd>{source ? formatDate(source.receivedAt) : '-'}</dd></div>
            </dl>
          </section>

          {review && <div className="wv-live-stack">
          <section className="wv-ai-card">
            <div className="wv-live-heading"><h2>요청 항목 <span>{items.length}</span></h2>
              {editable && <button type="button" className="wv-outline wv-live-small" disabled={!canRunStep || confirmItems} onClick={() => setConfirmItems(true)}>{stage === 'items' ? '분류 중…' : '재분류'}</button>}</div>
            {confirmItems && <div className="wv-live-confirm" role="alertdialog" aria-label="재분류 확인">
              <span>요청 원문을 다시 분류합니다. 직접 수정하거나 추가한 항목은 새 분류 결과로 대체되며, 근거 검색 및 판단과 영향 산정은 다시 실행해야 합니다.</span>
              <button type="button" className="wv-outline wv-live-small" onClick={() => setConfirmItems(false)}>취소</button>
              <button type="button" className="wv-black wv-live-small" onClick={() => { setConfirmItems(false); runStep('items', stepItems) }}>재분류</button>
            </div>}
            {items.length ? <ul className="wv-live-rows">{items.map((item, index) => {
              const isEditing = editing === index
              const isOpen = opened.includes(index)
              const quote = item.sourceStart != null && item.sourceEnd != null && source ? [...source.originalText].slice(item.sourceStart, item.sourceEnd).join('') : ''
              const kind = item.kind.trim().toLowerCase()
              const result = item.id ? results.get(item.id) : undefined
              return <li key={item.id || `new-${index}`} className={isEditing || isOpen || (hasResults && index === shownIndex) ? 'current' : ''}>
                <div className="wv-live-row">
                  <small>R {index + 1}</small>
                  {isEditing ? <textarea aria-label={`요청 항목 ${index + 1} 내용`} rows={2} required value={item.content} disabled={busy} onChange={(event) => update(index, { content: event.target.value })} />
                    : hasResults && result ? <button type="button" className="wv-live-row-title" aria-pressed={index === shownIndex} onClick={() => setSelectedId(item.id)}>{item.content}</button>
                      : <strong>{item.content || '새 항목'}</strong>}
                  {isEditing ? <span className="wv-live-row-selects">
                    <select aria-label="유형" value={kind in itemTypes ? kind : item.kind} disabled={busy} onChange={(event) => update(index, { kind: event.target.value })}>{!(kind in itemTypes) && <option value={item.kind} hidden />}{Object.entries(itemTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
                    {isFunction(item.kind) && <select aria-label="세부 유형" value={item.changeKind || ''} disabled={busy} onChange={(event) => update(index, { changeKind: event.target.value || null })}><option value="">미분류</option>{Object.entries(changeKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}
                  </span> : <span className="wv-live-tags">{itemTypeName(item.kind, item.changeKind) && <small className="wv-live-tag">{itemTypeName(item.kind, item.changeKind)}</small>}{hasResults && isFunction(item.kind) && <ScopeTag label={result?.label} />}</span>}
                  <span className="wv-live-row-actions">
                    {!isEditing && <button type="button" className="wv-text" aria-expanded={isOpen} onClick={() => setOpened((list) => isOpen ? list.filter((value) => value !== index) : [...list, index])}>{isOpen ? '접기' : '원문 보기'}</button>}
                    {editable && !isEditing && <button type="button" className="wv-text" disabled={busy || editing !== null} onClick={() => startEdit(index)}>편집</button>}
                  </span>
                </div>
                {isEditing && <form className="wv-live-row-save" onSubmit={(event) => { event.preventDefault(); if (item.content.trim()) save(items, `R ${index + 1} 항목을 저장했습니다.`) }}>
                  <input aria-label="변경 사유" placeholder="변경 사유 (필수)" required value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} />
                  <button type="button" className="wv-outline wv-live-small" disabled={busy} onClick={cancelEdit}>취소</button>
                  {item.id && <button type="button" className="wv-outline wv-live-small wv-live-remove" disabled={busy || !reason.trim()} onClick={() => save(items.filter((_, position) => position !== index), `R ${index + 1} 항목을 삭제했습니다.`)}>삭제</button>}
                  <button type="submit" className="wv-black wv-live-small" disabled={busy || !reason.trim() || !item.content.trim()}>저장</button>
                </form>}
                {isOpen && !isEditing && <div className="wv-live-row-detail">
                  <p className="wv-quote small">{quote ? `“ ${quote} ”` : '원문과 연결된 위치가 없는 항목입니다.'}</p>
                </div>}
              </li>
            })}</ul> : <p className="wv-live-empty">추출된 항목이 없습니다. 항목을 직접 추가하거나 다시 분석해 주십시오.</p>}
            {editable && <button type="button" className="wv-text wv-center" disabled={busy || editing !== null} onClick={() => { const list = (detail?.review?.items || []).map(toEdit); setItems([...list, { id: null, content: '', kind: 'function', changeKind: 'feature_add', sourceId: source?.requestSourceId || null, sourceStart: null, sourceEnd: null }]); setEditing(list.length); setReason('') }}>+ 항목 추가</button>}
          </section>
          {hasResults && (shown && shown.id ? <ScopeEvidenceCard key={shown.id} projectId={projectId} itemNo={shownIndex + 1} itemText={shown.content} result={results.get(shown.id)!} onSaved={setMessage}
              stale={scopeStale} running={stage === 'scope' || scopeBusy} canRun={canRunStep} onRun={() => runStep('scope', stepScope)} />
            : <section className="wv-ai-card"><div className="wv-live-heading"><h2>근거 검색 및 판단</h2>
                {editable && <button type="button" className="wv-outline wv-live-small" disabled={!canRunStep} onClick={() => runStep('scope', stepScope)}>{stage === 'scope' || scopeBusy ? '검색 중…' : '재검색'}</button>}</div>
              {scopeStale && <p className="wv-live-stale">항목이 변경되어 이전 결과입니다. 재검색이 필요합니다.</p>}
              <p className="wv-live-empty">분석 결과가 있는 항목을 선택해 주십시오.</p></section>)}
          {(hasResults || impact?.analysisStatus || orchestration?.agentStates?.agent3?.currentResultId) && <ImpactCard status={impact} estimate={estimate} stale={impactStale} running={stage === 'impact' || impactBusy || convertingConditional} canRun={canRunStep && hasResults && !scopeStale} onRun={() => runStep('impact', stepImpact)} onEdit={onOpenImpact} itemNumbers={new Map(savedItems.map((value, position) => [value.requestItemId, position + 1]))} orchestration={orchestration} converting={convertingConditional} onConvertConditional={editable ? convertConditional : undefined} />}
          </div>}

          {review && !editable && <p className="wv-live-state">이 검토 버전은 {review.reviewStatus} 상태이므로 수정할 수 없습니다.</p>}
        </div>

        <aside className="wv-ai-panel" aria-label="AI 도우미">
          <div className="wv-ai-panel-main">
            <div className="wv-greeting"><h2>요청 분석</h2></div>
            <div className="wv-ai-center">
              <span className={`wv-orb${working || scopeBusy || impactBusy ? ' wv-live-pulse' : ''}`} aria-hidden="true" />
              <strong>{panelText[0]}</strong>
              <small>{panelText[1]}</small>
              <ol className="wv-ai-progress" aria-live="polite">
                <li className={stepClass(savedItems.length > 0 && stage !== 'items', stage === 'items')}> 요청 항목 분류 {savedItems.length > 0 && <b>{savedItems.length}개</b>}</li>
                <li className={stepClass(hasResults && !scopeStale && stage !== 'scope', stage === 'scope' || scopeBusy)}> 근거 검색 및 판단 {scopeStatus === 'FAILED' ? '실패' : scopeStale ? '(이전 결과)' : hasResults && <b>{results.size}개</b>}</li>
                <li className={stepClass(impactDone && !impactStale && stage !== 'impact', stage === 'impact' || impactBusy)}> 영향 산정 {impact?.analysisStatus === 'FAILED' ? '실패' : impactStale ? '(이전 결과)' : impactDone && <b>{estimate?.lines.length || 0}건</b>}</li>
              </ol>
              <div className="wv-ai-buttons">
                {(!review || editable) && !(runDone && !dirty) && <button type="button" className="wv-black" disabled={busy || dirty || scopeBusy || impactBusy || upToDate || (!needItems && !functionIds.length)} onClick={analyzeAll}>{upToDate ? '최신 상태' : '분석'}</button>}
              </div>
            </div>
          </div>
        </aside>
      </div>}
    </main>
    {busy && !working && <div className="live-busy" role="status">서버에 저장 중입니다…</div>}
  </div>
}
