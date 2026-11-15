/* 변경 요청 탭 (실제 API 연동) — design/ai.tsx(#/ai-analysis)의 레이아웃·스타일을 따른다 */
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Plus } from 'lucide-react'
import { type ChangeRequest } from './WorkflowApp'
import { errorMessage } from './api/client'
import * as workflow from './api/workflow'
import { ScopeEvidenceCard, ScopeTag } from './ScopeEvidenceCard'
import { ImpactCard } from './ImpactCard'
import './design/design.css'
import './live-request.css'

type EditItem = { id: string | null; content: string; kind: string; changeKind: string | null; sourceId: string | null; sourceStart: number | null; sourceEnd: number | null }
type ReviewItem = { requestItemId: string; itemType: string; changeKind?: string | null; content: string; requestSourceId: string | null; sourceStart: number | null; sourceEnd: number | null }
const toEdit = (item: ReviewItem): EditItem => ({ id: item.requestItemId, kind: item.itemType, changeKind: item.changeKind ?? null, content: item.content, sourceId: item.requestSourceId, sourceStart: item.sourceStart, sourceEnd: item.sourceEnd })
const itemTypes: Record<string, string> = { function: '기능', constraint: '제약', deadline: '일정', dependency: '의존성', question: '질문' }
const changeKinds: Record<string, string> = { feature_add: '기능 추가', feature_change: '기능 변경', ui_content: '화면·콘텐츠', non_functional: '비기능' }
const isFunction = (kind: string) => kind.trim().toLowerCase() === 'function'
const itemTypeName = (kind: string, changeKind?: string | null) => (isFunction(kind) && changeKind && changeKinds[changeKind]) || itemTypes[kind.trim().toLowerCase()] || kind
const scopeRunning = (status: string | null | undefined) => status != null && status !== 'COMPLETED' && status !== 'FAILED'
const formatDate = (value: string) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }) }

/* ───────── 목록 ───────── */
export function LiveRequestList({ projectName, requests, onOpen, onCreate }: { projectName: string; requests: ChangeRequest[]; onOpen: (id: string) => void; onCreate: () => void }) {
  return <div className="wv-app wv-live">
    <main className="wv-ai-page wv-live-page">
      <div className="wv-ai-crumb"><strong>{projectName}</strong><span>변경 요청</span></div>
      <section className="wv-ai-card">
        <div className="wv-live-heading"><h2>변경 요청 <span>{requests.length}</span></h2><button type="button" className="wv-black wv-live-small" onClick={onCreate}><Plus size={14} />요청 등록</button></div>
        {requests.length ? <ul className="wv-item-list wv-live-requests">{requests.map((request) => <li key={request.id}><button type="button" onClick={() => onOpen(request.id)}>
          <small>{request.number}</small><strong>{request.title}</strong><small>{request.status} · {request.received}</small>
        </button></li>)}</ul> : <p className="wv-live-empty">등록된 변경 요청이 없어요. 요청을 등록하면 AI가 항목을 나눠 드려요.</p>}
      </section>
    </main>
  </div>
}

/* ───────── 상세 ───────── */
export function LiveRequestDetail({ projectId, projectName, requestId, onBack }: { projectId: string; projectName: string; requestId: string; onBack: () => void }) {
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
  const [impactReload, setImpactReload] = useState(0)
  const [stage, setStage] = useState<'items' | 'scope' | 'impact' | null>(null)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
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
    if (!reviewId) { setImpact(null); setEstimate(null); return }
    const controller = new AbortController()
    let timer = 0
    Promise.all([workflow.getImpactAnalysis(projectId, requestId, controller.signal), workflow.getEstimate(reviewId, controller.signal)]).then(([status, lines]) => {
      if (controller.signal.aborted) return
      setImpact(status); setEstimate(lines)
      if (scopeRunning(status.analysisStatus)) timer = window.setTimeout(() => setImpactReload((count) => count + 1), 3000)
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
      if (!alive.current) throw new Error('화면을 나가 분석 진행 표시를 멈췄어요. 분석은 서버에서 계속돼요.')
      onValue(value)
      if (!scopeRunning(status(value))) return value
      await new Promise((resolve) => window.setTimeout(resolve, 3000))
    }
  }
  const analyzeAll = (extractItems: boolean) => void run(async () => {
    try {
      if (extractItems) {
        setStage('items')
        const reviewVersionId = detail?.review?.reviewVersionId || (await workflow.createReview(projectId, requestId)).reviewVersionId
        await workflow.decomposeReview(projectId, requestId, reviewVersionId)
        const value = await workflow.getRequest(projectId, requestId)
        setDetail(value); setRevision(value.review?.itemRevision || 0); setItems(value.review?.items.map(toEdit) || [])
        if (!value.review?.items.some((item) => isFunction(item.itemType))) { setMessage('기능 항목이 없어 범위 분석과 영향 산정은 하지 않았어요.'); return }
      }
      setStage('scope'); setSelectedId(null)
      await workflow.requestScopeAnalysis(projectId, requestId)
      const scoped = await waitUntilDone(() => workflow.getScopeAnalysis(projectId, requestId), (value) => value.latestStatus, setScope)
      if (scoped.latestStatus === 'FAILED') throw new Error('범위 분석에 실패했어요. 다시 시도해 주세요.')
      setStage('impact')
      await requestImpact()
    } finally { if (alive.current) setStage(null) }
  })
  const requestImpact = async () => {
    await workflow.requestImpactAnalysis(projectId, requestId)
    const done = await waitUntilDone(() => workflow.getImpactAnalysis(projectId, requestId), (value) => value.analysisStatus, setImpact)
    setImpactReload((count) => count + 1)
    if (done.analysisStatus === 'FAILED') throw new Error(`영향 산정에 실패했어요 (${done.errorCode || '원인 미상'}).`)
  }
  const reestimate = () => void run(async () => { setStage('impact'); try { await requestImpact() } finally { if (alive.current) setStage(null) } })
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

  return <div className="wv-app wv-live">
    <main className="wv-ai-page wv-live-page">
      <button type="button" className="wv-text wv-live-back" onClick={onBack}><ArrowLeft size={14} />변경 요청 목록</button>
      <div className="wv-ai-crumb"><strong>{projectName}</strong><span>{detail ? `${detail.model.number} · ${detail.model.status}` : '변경 요청'}</span></div>
      {loading && <p className="wv-live-state" role="status">변경 요청을 불러오는 중이에요.</p>}
      {error && <div className="wv-live-error" role="alert"><span>{error}</span><button type="button" className="wv-outline wv-live-small" disabled={busy} onClick={() => setReload((value) => value + 1)}>다시 조회</button></div>}
      {message && <p className="wv-live-state" role="status">{message}</p>}
      {detail && <div className="wv-ai-layout">
        <div className="wv-ai-content">
          <section className="wv-ai-card wv-request-detail">
            <h2>{detail.model.title}</h2>
            <p className="wv-quote">{source?.originalText || '요청 원문이 없어요.'}</p>
            <dl>
              <div><dt>채널</dt><dd>{source?.channel || '-'}</dd></div>
              <div><dt>요청자</dt><dd>{source?.requester || '요청자 미지정'}</dd></div>
              <div><dt>접수일</dt><dd>{source ? formatDate(source.receivedAt) : '-'}</dd></div>
            </dl>
          </section>

          {review && <div className="wv-live-stack">
          <section className="wv-ai-card">
            <h2>요청 항목 <span>{items.length}</span></h2>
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
                    <select aria-label="유형" value={kind in itemTypes ? kind : item.kind} disabled={busy} onChange={(event) => update(index, { kind: event.target.value })}>{!(kind in itemTypes) && <option value={item.kind}>{item.kind}</option>}{Object.entries(itemTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
                    {isFunction(item.kind) && <select aria-label="세부 유형" value={item.changeKind || ''} disabled={busy} onChange={(event) => update(index, { changeKind: event.target.value || null })}><option value="">미분류</option>{Object.entries(changeKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}
                  </span> : <span className="wv-live-tags"><small className="wv-live-tag">{itemTypeName(item.kind, item.changeKind)}</small>{hasResults && isFunction(item.kind) && <ScopeTag label={result?.label} />}</span>}
                  <span className="wv-live-row-actions">
                    {!isEditing && <button type="button" className="wv-text" aria-expanded={isOpen} onClick={() => setOpened((list) => isOpen ? list.filter((value) => value !== index) : [...list, index])}>{isOpen ? '접기' : '원문 보기'}</button>}
                    {editable && !isEditing && <button type="button" className="wv-text" disabled={busy || editing !== null} onClick={() => startEdit(index)}>편집</button>}
                  </span>
                </div>
                {isEditing && <form className="wv-live-row-save" onSubmit={(event) => { event.preventDefault(); if (item.content.trim()) save(items, `R ${index + 1} 항목을 저장했어요.`) }}>
                  <input aria-label="변경 사유" placeholder="변경 사유 (필수)" required value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} />
                  <button type="button" className="wv-outline wv-live-small" disabled={busy} onClick={cancelEdit}>취소</button>
                  {item.id && <button type="button" className="wv-outline wv-live-small wv-live-remove" disabled={busy || !reason.trim()} onClick={() => save(items.filter((_, position) => position !== index), `R ${index + 1} 항목을 삭제했어요.`)}>삭제</button>}
                  <button type="submit" className="wv-black wv-live-small" disabled={busy || !reason.trim() || !item.content.trim()}>저장</button>
                </form>}
                {isOpen && !isEditing && <div className="wv-live-row-detail">
                  <p className="wv-quote small">{quote ? `“ ${quote} ”` : '원문에서 연결된 위치가 없는 항목이에요.'}</p>
                </div>}
              </li>
            })}</ul> : <p className="wv-live-empty">추출된 항목이 없어요. 직접 추가하거나 다시 분석해 보세요.</p>}
            {editable && <button type="button" className="wv-text wv-center" disabled={busy || editing !== null} onClick={() => { const list = (detail?.review?.items || []).map(toEdit); setItems([...list, { id: null, content: '', kind: 'function', changeKind: 'feature_add', sourceId: source?.requestSourceId || null, sourceStart: null, sourceEnd: null }]); setEditing(list.length); setReason('') }}>+ 항목 추가</button>}
          </section>
          {hasResults && (shown && shown.id ? <ScopeEvidenceCard key={shown.id} projectId={projectId} itemNo={shownIndex + 1} itemText={shown.content} result={results.get(shown.id)!} onSaved={setMessage} />
            : <section className="wv-ai-card"><h2>계약 근거</h2><p className="wv-live-empty">분석 결과가 있는 항목을 선택하세요.</p></section>)}
          {(hasResults || impact?.analysisStatus) && <ImpactCard status={impact} estimate={estimate} running={stage === 'impact' || impactBusy} canRun={editable && !busy && !dirty && hasResults} onRun={reestimate} itemNumbers={new Map(savedItems.map((value, position) => [value.requestItemId, position + 1]))} />}
          </div>}

          {review && !editable && <p className="wv-live-state">이 검토 버전은 {review.reviewStatus} 상태라 수정할 수 없어요.</p>}
        </div>

        <aside className="wv-ai-panel" aria-label="AI 도우미">
          <div className="wv-ai-panel-main">
            <div className="wv-greeting"><h2>요청 분석</h2><small>Agent 1 → 2 → 3</small></div>
            <div className="wv-ai-center">
              <span className={`wv-orb${working || scopeBusy || impactBusy ? ' wv-live-pulse' : ''}`} aria-hidden="true" />
              <strong>{stage === 'items' ? '원문에서 요청 항목을 나누고 있어요' : stage === 'scope' || scopeBusy ? '기준선 문서에서 근거를 찾고 있어요'
                : stage === 'impact' || impactBusy ? '추가 작업 공수와 비용을 산정하고 있어요' : !review ? '요청을 분석할까요?' : impactDone ? '분석이 끝났어요' : '분석을 이어서 진행할까요?'}</strong>
              <small>{working || scopeBusy || impactBusy ? '이 화면을 나가도 분석은 서버에서 계속돼요.' : dirty ? '편집 중인 항목을 저장하거나 취소한 뒤 분석하세요.'
                : !review ? '항목 추출 → 범위 분석 → 영향 산정을 차례로 실행해요.' : '항목을 고친 뒤 분석하면 범위 분석과 영향 산정을 다시 해요.'}</small>
              <ol className="wv-ai-progress" aria-live="polite">
                <li className={stepClass(savedItems.length > 0 && stage !== 'items', stage === 'items')}>① 요청 항목 추출 {savedItems.length > 0 && <b>{savedItems.length}개</b>}</li>
                <li className={stepClass(hasResults && stage !== 'scope', stage === 'scope' || scopeBusy)}>② 범위 분석 {scopeStatus === 'FAILED' ? '실패' : hasResults && <b>{results.size}개</b>}</li>
                <li className={stepClass(impactDone && stage !== 'impact', stage === 'impact' || impactBusy)}>③ 영향 산정 {impact?.analysisStatus === 'FAILED' ? '실패' : impactDone && <b>{estimate?.lines.length || 0}건</b>}</li>
              </ol>
              <div className="wv-ai-buttons">
                {!review ? <button type="button" className="wv-black" disabled={busy} onClick={() => analyzeAll(true)}>분석</button> : editable && <>
                  <button type="button" className="wv-gray" disabled={busy || dirty} onClick={() => analyzeAll(true)}>처음부터 다시</button>
                  <button type="button" className="wv-black" disabled={busy || dirty || !savedItems.length || scopeBusy || impactBusy} onClick={() => analyzeAll(false)}>{hasResults ? '범위·산정 다시 분석' : '분석'}</button>
                </>}
              </div>
            </div>
          </div>
        </aside>
      </div>}
    </main>
    {busy && !working && <div className="live-busy" role="status">서버에 저장 중입니다…</div>}
  </div>
}
