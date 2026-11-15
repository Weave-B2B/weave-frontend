/* 변경 요청 탭 (실제 API 연동) — design/ai.tsx(#/ai-analysis)의 레이아웃·스타일을 따른다 */
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Plus } from 'lucide-react'
import { Dialog, Field, type ChangeRequest } from './WorkflowApp'
import { errorMessage } from './api/client'
import * as workflow from './api/workflow'
import './design/design.css'
import './live-request.css'

type EditItem = { id: string | null; content: string; kind: string; changeKind: string | null; sourceId: string | null; sourceStart: number | null; sourceEnd: number | null }
type ReviewItem = { requestItemId: string; itemType: string; changeKind?: string | null; content: string; requestSourceId: string | null; sourceStart: number | null; sourceEnd: number | null }
const toEdit = (item: ReviewItem): EditItem => ({ id: item.requestItemId, kind: item.itemType, changeKind: item.changeKind ?? null, content: item.content, sourceId: item.requestSourceId, sourceStart: item.sourceStart, sourceEnd: item.sourceEnd })
const itemTypes: Record<string, string> = { function: '기능', constraint: '제약', deadline: '일정', dependency: '의존성', question: '질문' }
const changeKinds: Record<string, string> = { feature_add: '기능 추가', feature_change: '기능 변경', ui_content: '화면·콘텐츠', non_functional: '비기능' }
const isFunction = (kind: string) => kind.trim().toLowerCase() === 'function'
const itemTypeName = (kind: string, changeKind?: string | null) => (isFunction(kind) && changeKind && changeKinds[changeKind]) || itemTypes[kind.trim().toLowerCase()] || kind
const scopes = [{ value: 'IN_SCOPE', label: '범위 안' }, { value: 'UNCLEAR', label: '판단 보류' }, { value: 'OUT_OF_SCOPE', label: '범위 밖' }]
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
  const [current, setCurrent] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [reason, setReason] = useState('')
  const [judgment, setJudgment] = useState<{ itemId: string; scope: string; label: string } | null>(null)
  const [judged, setJudged] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  const lock = useRef(false)

  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError(''); setDetail(null)
    workflow.getRequest(projectId, requestId, controller.signal).then((value) => {
      if (controller.signal.aborted) return
      setDetail(value); setRevision(value.review?.itemRevision || 0)
      setItems(value.review?.items.map(toEdit) || [])
      setLoading(false)
    }).catch((reason) => { if (!controller.signal.aborted) { setError(errorMessage(reason)); setLoading(false) } })
    return () => controller.abort()
  }, [projectId, requestId, reload])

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
  const update = (index: number, patch: Partial<EditItem>) => setItems((list) => list.map((value, position) => position === index ? { ...value, ...patch } : value))
  const save = () => void run(async () => {
    const review = detail!.review!
    const saved = await workflow.saveItems(projectId, requestId, review.reviewVersionId, { expectedItemRevision: revision, reason: reason.trim(), items: items.map((item) => ({ requestItemId: item.id, itemType: item.kind, changeKind: isFunction(item.kind) ? item.changeKind : null, content: item.content.trim(), requestSourceId: item.sourceId, sourceStart: item.sourceStart, sourceEnd: item.sourceEnd, predecessorItemIds: [] })) })
    setDetail((value) => value ? { ...value, review: saved } : value); setRevision(saved.itemRevision); setItems(saved.items.map(toEdit)); setReason(''); setMessage('요청 항목을 저장했어요.')
  })

  const review = detail?.review
  const editable = review?.reviewStatus === 'DRAFT'
  const source = detail?.value.sources[detail.value.sources.length - 1]
  const savedItems = review?.items || []
  const selected = items[current]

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

          {review && <div className="wv-ai-split">
            <section className="wv-ai-card">
              <h2>요청 항목 <span>{items.length}</span></h2>
              {items.length ? <ul className="wv-item-list wv-live-items">{items.map((item, index) => <li key={item.id || `new-${index}`} className={index === current ? 'current' : ''}><button type="button" onClick={() => setCurrent(index)}>
                <small>R {index + 1}</small><strong>{item.content || '새 항목'}</strong><small>{judged[item.id || ''] || itemTypeName(item.kind, item.changeKind)}</small>
              </button></li>)}</ul> : <p className="wv-live-empty">추출된 항목이 없어요. 직접 추가하거나 다시 분석해 보세요.</p>}
              {editable && <button type="button" className="wv-text wv-center" onClick={() => { setItems((list) => [...list, { id: null, content: '', kind: 'function', changeKind: 'feature_add', sourceId: source?.requestSourceId || null, sourceStart: null, sourceEnd: null }]); setCurrent(items.length) }}>+ 항목 추가</button>}
            </section>

            <section className="wv-ai-card">
              <h2>항목 상세</h2>
              {selected ? <fieldset className="wv-live-edit" disabled={busy || !editable}>
                <label>유형<select required value={selected.kind.trim().toLowerCase() in itemTypes ? selected.kind.trim().toLowerCase() : selected.kind} onChange={(event) => update(current, { kind: event.target.value })}>{!(selected.kind.trim().toLowerCase() in itemTypes) && <option value={selected.kind}>{selected.kind}</option>}{Object.entries(itemTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                {isFunction(selected.kind) && <label>세부 유형<select value={selected.changeKind || ''} onChange={(event) => update(current, { changeKind: event.target.value || null })}><option value="">미분류</option>{Object.entries(changeKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
                <label>내용<textarea rows={4} required value={selected.content} onChange={(event) => update(current, { content: event.target.value })} /></label>
                {selected.sourceStart != null && selected.sourceEnd != null && source && <><h3>원문 근거</h3><p className="wv-quote small">“ {[...source.originalText].slice(selected.sourceStart, selected.sourceEnd).join('')} ”</p></>}
                <button type="button" className="wv-text wv-live-remove" onClick={() => { setItems((list) => list.filter((_, position) => position !== current)); setCurrent((value) => Math.max(0, value - 1)) }}>항목 삭제</button>
                {selected.id && savedItems.some((item) => item.requestItemId === selected.id) && <><h3>범위 판단</h3><div className="wv-proposal-actions wv-live-scopes">{scopes.map((scope) => <button key={scope.value} type="button" className={judged[selected.id!] === scope.label ? 'wv-black on' : 'wv-outline'} onClick={() => setJudgment({ itemId: selected.id!, scope: scope.value, label: scope.label })}>{scope.label}</button>)}</div></>}
              </fieldset> : <p className="wv-live-empty">왼쪽에서 항목을 선택하세요.</p>}
            </section>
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
            <div className="wv-greeting"><h2>요청 분석</h2><small>Agent 1 · 요청 항목화</small></div>
            <div className="wv-ai-center">
              <span className={`wv-orb${analyzing ? ' wv-live-pulse' : ''}`} aria-hidden="true" />
              {analyzing ? <><strong>원문에서 요청 항목을 나누고 있어요</strong><small>잠시만 기다려 주세요.</small></>
                : !review ? <><strong>요청 원문을 분석할까요?</strong><small>AI가 원문을 요청 단위 항목으로 나눠요.</small><div className="wv-ai-buttons"><button type="button" className="wv-black" disabled={busy} onClick={analyze}>분석</button></div></>
                  : <><strong>{savedItems.length}개의 요청 항목을 찾았어요</strong><small>항목을 확인하고 필요하면 수정하세요.</small>
                    <ol className="wv-ai-progress"><li className="done">요청 항목 추출 완료 <b>{savedItems.length}개</b></li><li className={Object.keys(judged).length ? 'done' : 'active'}>범위 판단 {Object.keys(judged).length}/{savedItems.length}</li></ol>
                    {editable && <div className="wv-ai-buttons"><button type="button" className="wv-gray" disabled={busy} onClick={analyze}>다시 분석</button></div>}</>}
            </div>
          </div>
        </aside>
      </div>}
    </main>
    {judgment && <Dialog title="범위 판단 저장" kicker={judgment.label} onClose={() => !busy && setJudgment(null)} submitLabel="판단 저장" onSubmit={(event) => {
      event.preventDefault(); const data = new FormData(event.currentTarget)
      void run(async () => { await workflow.saveJudgment(projectId, judgment.itemId, judgment.scope, String(data.get('reason')).trim()); setJudged((value) => ({ ...value, [judgment.itemId]: judgment.label })); setJudgment(null); setMessage('범위 판단을 저장했어요.') })
    }}><Field label="판단 사유"><textarea name="reason" required rows={4} /></Field></Dialog>}
    {busy && !analyzing && <div className="live-busy" role="status">서버에 저장 중입니다…</div>}
  </div>
}
