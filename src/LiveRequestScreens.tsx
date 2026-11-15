/* 변경 요청 탭 (실제 API 연동) — design/ai.tsx(#/ai-analysis)의 레이아웃·스타일을 따른다 */
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Plus } from 'lucide-react'
import { type ChangeRequest } from './WorkflowApp'
import { errorMessage } from './api/client'
import * as workflow from './api/workflow'
import { ScopeEvidenceCard, ScopeTag } from './ScopeEvidenceCard'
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
  const [analyzing, setAnalyzing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  const [scope, setScope] = useState<workflow.ScopeAnalysisDto | null>(null)
  const [scopeReload, setScopeReload] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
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

  const run = async (action: () => Promise<void>) => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(''); setMessage('')
    try { await action() } catch (reason) { setError(errorMessage(reason)) } finally { lock.current = false; setBusy(false) }
  }
  const analyze = () => void run(async () => {
    setAnalyzing(true)
    try {
      const reviewId = detail?.review?.reviewVersionId || (await workflow.createReview(projectId, requestId)).reviewVersionId
      await workflow.decomposeReview(projectId, requestId, reviewId)
      setReload((value) => value + 1)
    } finally { setAnalyzing(false) }
  })
  const analyzeScope = () => void run(async () => {
    await workflow.requestScopeAnalysis(projectId, requestId)
    setSelectedId(null); setScopeReload((count) => count + 1)
  })
  const update = (index: number, patch: Partial<EditItem>) => setItems((list) => list.map((value, position) => position === index ? { ...value, ...patch } : value))
  const save = () => void run(async () => {
    const review = detail!.review!
    const saved = await workflow.saveItems(projectId, requestId, review.reviewVersionId, { expectedItemRevision: revision, reason: reason.trim(), items: items.map((item) => ({ requestItemId: item.id, itemType: item.kind, changeKind: isFunction(item.kind) ? item.changeKind : null, content: item.content.trim(), requestSourceId: item.sourceId, sourceStart: item.sourceStart, sourceEnd: item.sourceEnd, predecessorItemIds: [] })) })
    setDetail((value) => value ? { ...value, review: saved } : value); setRevision(saved.itemRevision); setItems(saved.items.map(toEdit)); setEditing(null); setOpened([]); setReason(''); setMessage('요청 항목을 저장했어요.')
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
  const dirty = JSON.stringify(items.map((item) => [item.id, item.kind, item.changeKind, item.content])) !== JSON.stringify(savedItems.map((item) => [item.requestItemId, item.itemType, item.changeKind ?? null, item.content]))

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

          {review && <div className={hasResults ? 'wv-ai-split wv-live-split' : ''}>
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
                    {isEditing && <button type="button" className="wv-text wv-live-remove" disabled={busy} onClick={() => { setItems((list) => list.filter((_, position) => position !== index)); setOpened([]); setEditing(null) }}>삭제</button>}
                    {editable && <button type="button" className="wv-text" disabled={busy} onClick={() => setEditing(isEditing ? null : index)}>{isEditing ? '완료' : '편집'}</button>}
                  </span>
                </div>
                {isOpen && !isEditing && <div className="wv-live-row-detail">
                  <p className="wv-quote small">{quote ? `“ ${quote} ”` : '원문에서 연결된 위치가 없는 항목이에요.'}</p>
                </div>}
              </li>
            })}</ul> : <p className="wv-live-empty">추출된 항목이 없어요. 직접 추가하거나 다시 분석해 보세요.</p>}
            {editable && <button type="button" className="wv-text wv-center" disabled={busy} onClick={() => { setItems((list) => [...list, { id: null, content: '', kind: 'function', changeKind: 'feature_add', sourceId: source?.requestSourceId || null, sourceStart: null, sourceEnd: null }]); setEditing(items.length) }}>+ 항목 추가</button>}
          </section>
          {hasResults && (shown && shown.id ? <ScopeEvidenceCard key={shown.id} projectId={projectId} itemNo={shownIndex + 1} itemText={shown.content} result={results.get(shown.id)!} onSaved={setMessage} />
            : <section className="wv-ai-card"><h2>계약 근거</h2><p className="wv-live-empty">분석 결과가 있는 항목을 선택하세요.</p></section>)}
          </div>}

          {review && editable && <section className="wv-ai-card wv-proposal">
            <h2>변경 저장</h2>
            <p>항목을 수정했다면 사유를 남기고 저장하세요. 저장하면 새 항목 버전이 만들어져요.</p>
            <form className="wv-live-save" onSubmit={(event) => { event.preventDefault(); save() }}>
              <input aria-label="변경 사유" placeholder="변경 사유" required value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} />
              <button type="submit" className="wv-black wv-live-small" disabled={busy || !items.length}>항목 저장</button>
            </form>
          </section>}
          {review && !editable && <p className="wv-live-state">이 검토 버전은 {review.reviewStatus} 상태라 수정할 수 없어요.</p>}
        </div>

        <aside className="wv-ai-panel" aria-label="AI 도우미">
          <div className="wv-ai-panel-main">
            <div className="wv-greeting"><h2>요청 분석</h2><small>{hasResults || scopeStatus ? 'Agent 2 · 범위 분석' : 'Agent 1 · 요청 항목화'}</small></div>
            <div className="wv-ai-center">
              <span className={`wv-orb${analyzing || scopeBusy ? ' wv-live-pulse' : ''}`} aria-hidden="true" />
              {analyzing ? <><strong>원문에서 요청 항목을 나누고 있어요</strong><small>잠시만 기다려 주세요.</small></>
                : !review ? <><strong>요청 원문을 분석할까요?</strong><small>AI가 원문을 요청 단위 항목으로 나눠요.</small><div className="wv-ai-buttons"><button type="button" className="wv-black" disabled={busy} onClick={analyze}>분석</button></div></>
                  : scopeBusy ? <><strong>기준선 문서에서 근거를 찾고 있어요</strong><small>이 화면을 나가도 분석은 계속 진행돼요.</small>
                    <ol className="wv-ai-progress"><li className="done">요청 항목 추출 완료 <b>{savedItems.length}개</b></li><li className="active">범위 분석 중</li></ol></>
                  : <><strong>{hasResults ? '범위 분석 결과를 확인하세요' : `${savedItems.length}개의 요청 항목을 찾았어요`}</strong>
                    <small>{scopeStatus === 'FAILED' ? '범위 분석에 실패했어요. 다시 시도해 주세요.' : dirty ? '저장하지 않은 변경이 있어요. 항목을 저장한 뒤 범위 분석을 실행하세요.' : hasResults ? '항목을 고르면 판정 이유와 계약 근거를 볼 수 있어요.' : '항목을 확인한 뒤 기준선과 비교해 범위를 분석하세요.'}</small>
                    <ol className="wv-ai-progress"><li className="done">요청 항목 추출 완료 <b>{savedItems.length}개</b></li><li className={hasResults ? 'done' : 'active'}>범위 분석 {hasResults ? <>완료 <b>{results.size}개</b></> : '전'}</li></ol>
                    <div className="wv-ai-buttons">
                      {editable && <button type="button" className="wv-gray" disabled={busy} onClick={analyze}>항목 다시 추출</button>}
                      {editable && <button type="button" className="wv-black" disabled={busy || dirty || !savedItems.length} onClick={analyzeScope}>{hasResults || scopeStatus === 'FAILED' ? '범위 다시 분석' : '범위 분석'}</button>}
                    </div></>}
            </div>
          </div>
        </aside>
      </div>}
    </main>
    {busy && !analyzing && <div className="live-busy" role="status">서버에 저장 중입니다…</div>}
  </div>
}
