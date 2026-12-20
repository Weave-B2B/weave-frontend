/* UT(56) 요청 분석 — 수신함 · 요청 상세(원문·항목·판단 이력) · 하단 처리 바 · AI 어시스턴트.
 * 판단은 사람이 확정한다. AI 응답과 저장 결과는 UT 예시이며 고객에게 아무것도 보내지 않는다 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleAlert, CircleCheck, Info, Inbox as InboxIcon, RefreshCw, Sparkles, TriangleAlert, X } from 'lucide-react'
import { UT_ME, UT_SHELL_RAIL_KEY, utDateTimeLabel, utFlag, utPendingItems, type UtRequest, type UtRequestItem, type UtScreenProps } from '../contract'
import { UtButton, UtModal, UtState } from '../ui'
import { Inbox } from './Inbox'
import { Checkbox } from './Checkbox'
import { AiPanel } from './AiPanel'
import { checkJudgment, cancelHold, loadHistory, newEventId, rerun, runningFor, saveJudgment, type Judgment } from './actions'
import { ImpactMemoDialog, MinimalAgreementDialog, freeRecord } from './free'
import { itemDetail, needsNote, requestSummary, responseHint, responseLabel, responseOrder, singleOnly, type CitationKind, type Response } from './detail'
import { bindLocal, itemKey, patchLocal, useRequestsLocal } from './local'
import { UtEstimate } from './estimate'
import { hasEstimate } from './estimate/mock'
import { isEstimateTab } from './estimate/model'

type SaveState = { status: 'idle' } | { status: 'saving' | 'failed' | 'unknown' | 'checking'; judgment: Judgment }
type MenuState = { itemIds: string[]; from: 'bar' | 'row'; trigger: HTMLElement }
type DialogState = { kind: 'note'; response: Response; itemIds: string[]; text: string } | { kind: 'ask'; itemId: string; text: string } | { kind: 'rerun' }
type CiteState = { kind: CitationKind; itemId: string; trigger: HTMLElement | null }

const statusBadge = (item: UtRequestItem) => item.status === 'decided' ? { tone: 'success', label: `확정 · ${item.judgment?.label || ''}` }
  : item.status === 'held' ? { tone: 'neutral', label: '보류' } : item.status === 'reviewed' ? { tone: 'neutral', label: '검토함' } : { tone: 'warning', label: '판단 필요' }
const isOpen = (item: UtRequestItem) => item.status === 'needs-judgment' || item.status === 'held'
const batchim = (word: string) => /[013678]$/.test(word) || ((word.charCodeAt(word.length - 1) - 0xac00) % 28 > 0 && /[가-힣]$/.test(word))
const josa = (word: string) => batchim(word) ? '은' : '는'

export function UtRequests({ route, snapshot, navigate, dispatch, back }: UtScreenProps) {
  bindLocal(snapshot, dispatch)
  const local = useRequestsLocal()
  const request = route.requestId ? snapshot.requests.find((r) => r.id === route.requestId) : undefined
  const estimateTab = isEstimateTab(route.tab) ? route.tab : undefined

  // 주소에 요청이 없으면 대표 요청을 연다 (뒤로 가기 기록은 늘리지 않는다)
  useEffect(() => {
    if (!route.requestId) {
      const first = snapshot.requests.find((r) => r.id === 'CR-042') || snapshot.requests[0]
      if (first) navigate({ screen: 'requests', requestId: first.id }, { replace: true })
    }
  }, [route.requestId, snapshot.requests, navigate])
  // AI 패널이 열려 있는 동안 사이드바를 레일로 접는다 (사용자 접힘 설정은 바꾸지 않는다)
  useEffect(() => {
    dispatch({ type: 'setLocal', key: UT_SHELL_RAIL_KEY, value: local.aiOpen && !estimateTab })
  }, [local.aiOpen, estimateTab, dispatch])
  useEffect(() => () => dispatch({ type: 'setLocal', key: UT_SHELL_RAIL_KEY, value: false }), [dispatch])
  useEffect(() => { if (request?.unread) dispatch({ type: 'markRead', requestId: request.id }) }, [request?.id, request?.unread, dispatch])

  const openRequest = (requestId: string) => {
    const next = snapshot.requests.find((r) => r.id === requestId)
    const keepFrom = route.from && next && next.projectId === request?.projectId
    navigate({ screen: 'requests', requestId, ...(keepFrom ? { from: route.from, projectId: route.projectId } : {}) })
  }

  if (estimateTab) return <UtEstimate tab={estimateTab} route={route} snapshot={snapshot} navigate={navigate} dispatch={dispatch} back={back} />
  return <>
    {local.inboxOpen && <Inbox requests={snapshot.requests} projects={snapshot.projects} activeId={request?.id} onOpen={openRequest} />}
    {request ? <RequestView key={request.id} request={request} route={route} snapshot={snapshot} navigate={navigate} dispatch={dispatch} back={back} />
      : <section className="ut-workspace">
        {route.requestId && <UtState kind="error" title="요청을 찾을 수 없어요" description={`${route.requestId} 요청이 없거나 볼 수 있는 권한이 없어요. 수신함에서 다른 요청을 열어 주세요.`}
          action={<UtButton variant="secondary" onClick={() => navigate({ screen: 'requests' }, { replace: true })}>대표 요청 열기</UtButton>} />}
      </section>}
  </>
}

function RequestView({ request, route, snapshot, navigate, dispatch, back }: UtScreenProps & { request: UtRequest }) {
  const local = useRequestsLocal()
  const project = snapshot.projects.find((p) => p.id === request.projectId)
  const items = request.items
  const pendingItems = utPendingItems(request)
  const heldItems = items.filter((i) => i.status === 'held')
  const routedItem = items.find((i) => i.id === route.itemId)
  const targetId = routedItem?.id || local.target[request.id] || pendingItems[0]?.id || items[0]?.id
  const target = items.find((i) => i.id === targetId)
  const selection = (local.selection[request.id] || []).filter((id) => items.some((i) => i.id === id))
  const pending = local.pending[request.id]
  const running = local.runs.find((r) => r.requestId === request.id && r.status === 'running')
  const lastRequestRun = local.runs.find((r) => r.requestId === request.id)

  const [save, setSave] = useState<SaveState>({ status: 'idle' })
  const saving = useRef(false)
  const [results, setResults] = useState<string[]>([])
  const [historyFailed, setHistoryFailed] = useState(false)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [freeDialog, setFreeDialog] = useState<'impact' | 'agreement' | null>(null)
  const [dialogError, setDialogError] = useState('')
  const [cite, setCite] = useState<CiteState | null>(null)
  const [ring, setRing] = useState<string | null>(null)
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({})
  const processRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const clauseRefs = useRef<Record<string, HTMLDivElement | null>>({})

  const setTarget = useCallback((itemId: string, focusRow = false) => {
    patchLocal((l) => ({ target: { ...l.target, [request.id]: itemId }, pending: { ...l.pending, [request.id]: undefined } }))
    navigate({ ...route, itemId }, { replace: true })
    if (focusRow) {
      setRing(itemId)
      requestAnimationFrame(() => rowRefs.current[itemId]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
    }
  }, [navigate, request.id, route])
  // 주소로 받은 항목은 바·AI 대상으로 맞추고 펼친다
  useEffect(() => {
    if (routedItem && local.target[request.id] !== routedItem.id) {
      patchLocal((l) => ({ target: { ...l.target, [request.id]: routedItem.id }, expanded: { ...l.expanded, [itemKey(request.id, routedItem.id)]: true } }))
      setRing(routedItem.id)
      requestAnimationFrame(() => rowRefs.current[routedItem.id]?.scrollIntoView({ block: 'nearest' }))
    }
  }, [routedItem?.id])

  const expanded = (key: string) => !!local.expanded[key]
  const toggle = (key: string, open?: boolean) => patchLocal((l) => ({ expanded: { ...l.expanded, [key]: open ?? !l.expanded[key] } }))
  const setSelection = (ids: string[]) => patchLocal((l) => ({ selection: { ...l.selection, [request.id]: ids } }))
  const setPending = (response?: Response) => patchLocal((l) => ({ pending: { ...l.pending, [request.id]: response } }))

  /** 저장 대상은 누른 순간의 ID로 고정한다. 저장 중 두 번째 클릭은 무시한다 */
  const commit = async (judgment: Judgment, fromDialog = false) => {
    if (saving.current) return false
    saving.current = true
    setSave({ status: 'saving', judgment })
    setDialogError('')
    const result = await saveJudgment(judgment, dispatch, utFlag(snapshot, 'facilitator.judgeSaveFail'))
    saving.current = false
    if (result === 'saved') {
      setSave({ status: 'idle' })
      setResults(judgment.itemIds)
      setSelection([])
      setPending(undefined)
      if (fromDialog) setDialog(null)
      setHistoryFailed(!(await loadHistory()))
      return true
    }
    setSave({ status: result, judgment })
    if (fromDialog && result === 'failed') setDialogError('저장하지 못했어요. 적은 내용은 그대로 있어요. 다시 시도해 주세요.')
    if (fromDialog && result === 'unknown') setDialog(null)
    return false
  }
  const retryEvent = (itemIds: string[], response: Response) =>
    save.status === 'failed' && save.judgment.response === response && save.judgment.itemIds.join() === itemIds.join() ? save.judgment.eventId : newEventId()
  const confirm = (itemIds: string[], response: Response, note?: string) =>
    commit({ requestId: request.id, itemIds, response, note, eventId: retryEvent(itemIds, response) })
  const check = async () => {
    if (save.status !== 'unknown') return
    const judgment = save.judgment
    setSave({ status: 'checking', judgment })
    const found = await checkJudgment(judgment.eventId, dispatch)
    if (found) { setSave({ status: 'idle' }); setResults(judgment.itemIds); setSelection([]); setPending(undefined) }
    else setSave({ status: 'failed', judgment })
  }

  const choose = (response: Response, itemIds: string[]) => {
    setMenu(null)
    if (itemIds.length === 1 && local.target[request.id] !== itemIds[0]) setTarget(itemIds[0])
    if (needsNote.includes(response)) { setDialog({ kind: 'note', response, itemIds, text: '' }); return }
    if (response === 'ask') { setDialog({ kind: 'ask', itemId: itemIds[0], text: '' }); return }
    setPending(response)
  }
  const unhold = (itemId: string) => { setMenu(null); cancelHold(request.id, itemId, dispatch); setResults([]) }

  const openCite = (kind: CitationKind, itemId: string, trigger: HTMLElement | null) => setCite({ kind, itemId, trigger })
  const closeCite = () => { const trigger = cite?.trigger; setCite(null); requestAnimationFrame(() => trigger?.focus()) }

  const nextOpen = pendingItems.find((i) => i.id !== targetId)
  const origin = route.from === 'project-requests' ? { back: '프로젝트로 돌아가기', note: `프로젝트 요청 탭에서 열었어요 · ${project?.name}` }
    : route.from === 'opportunities' ? { back: '제안 기회로 돌아가기', note: '제안 기회에서 열었어요' } : null
  const blocked = selection.map((id) => items.find((i) => i.id === id)!).filter((i) => i && !isOpen(i))
  const latestEntry = (itemId: string) => snapshot.history.find((h) => h.requestId === request.id && h.itemIds.includes(itemId))
  const history = snapshot.history.filter((h) => h.requestId === request.id)
  const saveFailedHere = save.status === 'failed'

  return <>
    <section className="ut-workspace utr-workspace" aria-label={`${request.id} 요청 상세`}>
      <div className="ut-scroll">
        <div className="utr-page">
          {origin && <div className="utr-origin">
            <button type="button" className="ut-button ghost sm" onClick={back}><ChevronLeft size={16} strokeWidth={1.5} />{origin.back}</button>
            <span>{origin.note}</span>
          </div>}
          <header className="utr-head">
            {!local.inboxOpen && <button type="button" className="utr-inbox-open" onClick={() => patchLocal(() => ({ inboxOpen: true }))} aria-label={`수신함 열기, 내 확인 필요 ${snapshot.requests.filter((r) => utPendingItems(r).length).length}건`}>
              <InboxIcon size={16} strokeWidth={1.5} />수신함<span className="utr-count">{snapshot.requests.filter((r) => utPendingItems(r).length).length}</span>
            </button>}
            <div className="utr-title">
              <h1>{request.title}</h1>
              <p>{request.id} · {request.customer} · {project?.name}</p>
            </div>
            <button type="button" className={`utr-ai-toggle${local.aiOpen ? ' on' : ''}`} aria-pressed={local.aiOpen} onClick={() => patchLocal((l) => (l.aiOpen ? { aiOpen: false } : { aiOpen: true, inboxOpen: false }))}>
              <Sparkles size={18} strokeWidth={1.5} />AI
            </button>
          </header>

          <section className="utr-original" aria-label="고객 원문">
            <div className="utr-original-head">
              <h2>고객 원문</h2>
              <span className="utr-meta">{request.requester} · {utDateTimeLabel(request.receivedAt)} 수신</span>
              <button type="button" className="ut-button ghost sm" aria-expanded={expanded(`${request.id}/original`)} onClick={() => toggle(`${request.id}/original`)}>
                원문 {expanded(`${request.id}/original`) ? '접기' : '펼치기'}{expanded(`${request.id}/original`) ? <ChevronUp size={16} strokeWidth={1.5} /> : <ChevronDown size={16} strokeWidth={1.5} />}
              </button>
            </div>
            <p className={`utr-original-body${expanded(`${request.id}/original`) ? ' open' : ''}`}>{request.body}</p>
            <div className="utr-summary">
              <p><Info size={16} strokeWidth={1.5} aria-hidden />AI 종합 분석 · {lastRequestRun?.status === 'done' ? `${utDateTimeLabel(lastRequestRun.startedAt)} 다시 분석 · ${lastRequestRun.note}` : requestSummary[request.id] || (request.itemsState === 'counting' ? '원문을 읽고 항목을 나누고 있어요.' : '항목을 나누기 전이에요.')}</p>
              <RerunControl running={!!running} failed={lastRequestRun?.status === 'failed'}
                onStart={() => setDialog({ kind: 'rerun' })} disabled={request.itemsState === 'counting'} />
            </div>
          </section>

          <section className="utr-items" aria-label="요청 항목">
            <div className="utr-section-head">
              <h2>요청 항목 <span>{request.itemsState === 'ready' ? items.length : ''}</span></h2>
              {request.itemsState === 'ready' && <p>판단 필요 {pendingItems.length}{heldItems.length ? ` · 보류 ${heldItems.length}` : ''}</p>}
            </div>
            {saveFailedHere && <div className="utr-alert danger" role="alert">
              <TriangleAlert size={20} strokeWidth={1.5} aria-hidden />
              <div><strong>판단을 저장하지 못했어요</strong><p>선택한 내용은 유지돼요. 상태는 바뀌지 않았어요. 다시 시도해 주세요.</p></div>
              <UtButton variant="ghost" size="sm" onClick={() => confirm(save.judgment.itemIds, save.judgment.response, save.judgment.note)}>다시 시도</UtButton>
            </div>}
            {(save.status === 'unknown' || save.status === 'checking') && <div className="utr-alert warning" role="alert">
              <TriangleAlert size={20} strokeWidth={1.5} aria-hidden />
              <div><strong>저장 결과를 확인하지 못했어요</strong><p>같은 판단이 두 번 남지 않도록 다시 저장하기 전에 상태를 먼저 확인해 주세요.</p></div>
              <UtButton variant="ghost" size="sm" disabled={save.status === 'checking'} onClick={check}>{save.status === 'checking' ? '확인 중' : '상태 확인'}</UtButton>
            </div>}
            {request.itemsState === 'counting' ? <UtState kind="loading" title="AI가 원문을 읽고 항목을 나누고 있어요" description="끝나면 이 자리에 항목이 나와요. 그동안 원문을 먼저 확인할 수 있어요." />
              : request.itemsState === 'none' ? <UtState kind="empty" title="아직 항목을 나누지 않은 요청이에요" description="이 요청은 항목 단위 판단 없이 처리했거나 응답을 기다리고 있어요. 원문을 확인해 주세요." />
              : <table className="utr-table">
                <colgroup><col className="c-check" /><col className="c-expand" /><col className="c-no" /><col /><col className="c-status" /><col className="c-process" /></colgroup>
                <thead><tr>
                  <th><Checkbox checked={selection.length === items.length && items.length > 0} mixed={selection.length > 0 && selection.length < items.length} label="모든 항목 선택"
                    onChange={(on) => setSelection(on ? items.map((i) => i.id) : [])} /></th>
                  <th aria-hidden /><th>번호</th><th>항목</th><th>상태</th><th className="end">처리</th>
                </tr></thead>
                <tbody>
                  {items.map((item) => {
                    const key = itemKey(request.id, item.id)
                    const open = expanded(key)
                    const badge = statusBadge(item)
                    const detail = itemDetail(request, item)
                    const entry = latestEntry(item.id)
                    const checked = selection.includes(item.id)
                    return [
                      <tr key={item.id} ref={(el) => { rowRefs.current[item.id] = el }} className={`${checked ? 'selected' : ''}${ring === item.id ? ' ring' : ''}`} onBlur={() => ring === item.id && setRing(null)}>
                        <td><Checkbox checked={checked} label={`${item.id} 선택`} onChange={(on) => setSelection(on ? [...selection, item.id] : selection.filter((id) => id !== item.id))} /></td>
                        <td><button type="button" className="ut-icon-button" aria-expanded={open} aria-label={`${item.id} 상세 ${open ? '접기' : '펼치기'}`} onClick={() => toggle(key)}>
                          {open ? <ChevronDown size={18} strokeWidth={1.5} /> : <ChevronRight size={18} strokeWidth={1.5} />}</button></td>
                        <td className="utr-no">{item.id}</td>
                        <td><button type="button" className="utr-item-title" aria-expanded={open} onClick={() => toggle(key)}>{item.title}</button></td>
                        <td><span className={`ut-badge ${badge.tone}`}>{badge.label}</span></td>
                        <td className="end"><button type="button" ref={(el) => { processRefs.current[item.id] = el }} className="ut-button ghost sm" aria-haspopup="menu"
                          aria-expanded={menu?.from === 'row' && menu.itemIds[0] === item.id} onClick={(e) => setMenu({ itemIds: [item.id], from: 'row', trigger: e.currentTarget })}>
                          처리<ChevronDown size={16} strokeWidth={1.5} /></button></td>
                      </tr>,
                      results.includes(item.id) && entry && <tr key={`${item.id}-result`} className="utr-result"><td colSpan={6}>
                        {historyFailed ? <div className="utr-inline warning"><TriangleAlert size={16} strokeWidth={1.5} aria-hidden />판단은 저장됐어요. 이력을 다시 불러오세요.
                          <button type="button" className="utr-link" onClick={async () => setHistoryFailed(!(await loadHistory()))}>이력 다시 불러오기</button></div>
                          : <div className="utr-inline positive" role="status"><CircleCheck size={16} strokeWidth={1.5} aria-hidden />
                            {entry.kind === 'hold' ? '보류로 저장했어요' : entry.kind === 'cancel-hold' ? '보류를 취소했어요' : '판단을 확정했어요'}. {entry.kind === 'judge' ? `${entry.label} · ` : ''}담당자 {entry.actor} · {utDateTimeLabel(entry.at)}{entry.kind === 'judge' && item.judgment?.response === 'free' ? ` · 추가 청구 없이 ${item.id}만 지원해요. 요청 전체나 다른 항목은 무상으로 바뀌지 않아요` : ''} · 이력에 남아요</div>}
                      </td></tr>,
                      open && <tr key={`${item.id}-detail`} className="utr-detail-row"><td colSpan={6}>
                        <div className="utr-detail">
                          <div className="utr-ai-block">
                            <div className="utr-ai-label"><span>AI 분석</span>
                            </div>
                            <p>{detail.ai}</p>
                          </div>
                          <div className="utr-impact"><span>영향 산정</span><span className="ut-badge">{detail.impact}</span>
                            {item.judgment?.response === 'extra' && hasEstimate(request.id, item.id) && <button type="button" className="utr-link" onClick={() => navigate({ screen: 'requests', requestId: request.id, itemId: item.id, tab: 'estimate' })}>산정 열기</button>}</div>
                          {item.status === 'held' && item.holdReason && <div className="utr-impact"><span>보류 사유</span><span>{item.holdReason}</span></div>}
                          {item.judgment?.note && <div className="utr-impact"><span>{item.judgment.response === 'ask' ? '고객 질문 초안' : '판단 메모'}</span><span>{item.judgment.note}</span></div>}
                          {item.judgment?.response === 'free' && (() => { const free = freeRecord(snapshot, request.id, item.id); return <>
                            {free.impact && <div className="utr-impact"><span>영향 메모</span><span className="ut-badge">{free.impact.size}</span><span>{free.impact.note} · {utDateTimeLabel(free.impact.at)}</span></div>}
                            {free.agreement && <div className="utr-impact"><span>최소 협의</span><span>{free.agreement.method} · {free.agreement.scope} · {utDateTimeLabel(free.agreement.at)}</span></div>}
                          </> })()}
                          <div className="utr-split">
                            <div>
                              <h3>고객 요구 요약</h3>
                              <p>{detail.requirement}</p>
                              {item.quote && <button type="button" className="utr-link" onClick={(e) => openCite('original', item.id, e.currentTarget)}>원문 위치 보기</button>}
                            </div>
                            <div ref={(el) => { clauseRefs.current[item.id] = el }} tabIndex={-1}>
                              <div className="utr-split-head"><h3>계약 제약</h3>{detail.constraint && <small>{detail.constraint.source} · {detail.constraint.page}</small>}
                                {detail.constraint && <button type="button" className="ut-button ghost sm" aria-expanded={expanded(`${key}/clause`)} onClick={() => toggle(`${key}/clause`)}>
                                  조항 보기{expanded(`${key}/clause`) ? <ChevronUp size={16} strokeWidth={1.5} /> : <ChevronDown size={16} strokeWidth={1.5} />}</button>}
                              </div>
                              <p>{detail.constraint ? (detail.constraint.text.includes('제외') ? `${detail.constraint.text.replace(/\.$/, '')}. 추가하려면 별도 변경 합의로 산정합니다.` : detail.constraint.text) : '연결된 계약 근거가 없어요. 원문과 계약서를 함께 확인해 주세요.'}</p>
                              {detail.constraint && expanded(`${key}/clause`) && <blockquote className="utr-clause">
                                <small>{detail.constraint.source} · {detail.constraint.page} · 판단 당시 버전</small>“{detail.constraint.text}”
                                <span className="utr-clause-links">
                                  <button type="button" className="utr-link" onClick={(e) => openCite('contract', item.id, e.currentTarget)}>당시 버전 전체 보기</button>
                                  <button type="button" className="utr-link" onClick={() => navigate({ screen: 'projects', projectId: request.projectId, tab: 'docs', itemId: 'DOC-SPEC', from: 'requests' })}>문서·기준선에서 보기</button>
                                </span>
                              </blockquote>}
                            </div>
                          </div>
                        </div>
                      </td></tr>,
                    ]
                  })}
                </tbody>
              </table>}
          </section>

          <section className="utr-history" aria-label="판단 이력">
            <div className="utr-section-head"><h2>판단 이력 <span>{historyFailed ? '' : history.length}</span></h2></div>
            {historyFailed ? <UtState kind="error" title="이력을 불러오지 못했어요" description="판단은 저장됐어요. 다시 저장하지 말고 이력만 다시 불러와 주세요."
              action={<UtButton variant="secondary" size="sm" onClick={async () => setHistoryFailed(!(await loadHistory()))}>다시 불러오기</UtButton>} />
              : history.length ? <ol className="utr-history-list">
                {history.map((h) => <li key={h.id}>
                  <span className="utr-meta">{utDateTimeLabel(h.at)}</span>
                  <span><strong>{h.itemIds.join(', ')} · {h.label}</strong>{h.note && <small>{h.kind === 'hold' ? '사유' : '메모'}: {h.note}</small>}</span>
                  <span className="utr-meta">{h.actor}</span>
                </li>)}
              </ol> : <p className="utr-empty-line">아직 이 요청에서 남긴 판단이 없어요.</p>}
          </section>
        </div>
      </div>

      {request.itemsState === 'ready' && <div className="ut-action-bar utr-bar">
        {selection.length ? <>
          <div className="utr-bar-target">
            <Checkbox checked={selection.length === items.length} mixed={selection.length < items.length} label="선택 해제" onChange={() => setSelection([])} />
            <strong>{selection.length}개 선택됨 · {selection.join(', ')}</strong>
            <button type="button" className="utr-link" onClick={() => setSelection([])}>선택 해제</button>
            {blocked.length > 0 && <span className="utr-warn"><TriangleAlert size={16} strokeWidth={1.5} aria-hidden />{blocked.map((i) => i.id).join(', ')}{josa(blocked[blocked.length - 1].id)} 이미 {statusBadge(blocked[0]).label.split(' ·')[0]}{batchim(statusBadge(blocked[0]).label.split(' ·')[0]) ? '이라' : '라'} 함께 처리할 수 없어요.</span>}
          </div>
          <div className="utr-bar-actions">
            {blocked.length > 0 && <UtButton variant="secondary" onClick={() => setSelection(selection.filter((id) => !blocked.some((b) => b.id === id)))}>{blocked.map((i) => i.id).join(', ')} 선택 해제</UtButton>}
            {pending && !blocked.length ? <>
              <UtButton variant="secondary" aria-haspopup="menu" onClick={(e) => setMenu({ itemIds: selection, from: 'bar', trigger: e.currentTarget })}>{responseLabel[pending]}<ChevronDown size={16} strokeWidth={1.5} /></UtButton>
              <UtButton variant="primary" disabled={save.status === 'saving'} aria-busy={save.status === 'saving'} onClick={() => confirm(selection, pending)}>
                {save.status === 'saving' ? <span className="utr-btn-spinner" aria-label="저장 중" /> : saveFailedHere ? '다시 시도' : `${selection.length}개 항목 판단 확정`}</UtButton>
            </> : <UtButton variant="primary" disabled={blocked.length > 0} aria-haspopup="menu" onClick={(e) => setMenu({ itemIds: selection, from: 'bar', trigger: e.currentTarget })}>
              {selection.length}개 항목 처리<ChevronUp size={16} strokeWidth={1.5} /></UtButton>}
          </div>
        </> : <>
          <label className="utr-select">
            <span className="utr-sr-only">처리할 항목</span>
            <select value={targetId} onChange={(e) => setTarget(e.target.value, true)}>
              {items.map((i) => <option key={i.id} value={i.id}>{i.id} {i.title}</option>)}
            </select>
            <ChevronDown size={16} strokeWidth={1.5} aria-hidden />
          </label>
          <div className="utr-bar-actions">
            {target?.status === 'decided' && target.judgment?.response === 'free' && !pending && <>
              <UtButton variant="secondary" aria-haspopup="dialog" onClick={() => setFreeDialog('impact')}>영향 메모</UtButton>
              <UtButton variant="secondary" aria-haspopup="dialog" onClick={() => setFreeDialog('agreement')}>최소 협의 기록</UtButton>
            </>}
            {save.status === 'unknown' || save.status === 'checking' ? <UtButton variant="primary" disabled={save.status === 'checking'} onClick={check}>{save.status === 'checking' ? '확인 중' : '상태 확인'}</UtButton>
              : pending && target ? <>
                <UtButton variant="secondary" aria-haspopup="menu" onClick={(e) => setMenu({ itemIds: [target.id], from: 'bar', trigger: e.currentTarget })}>{responseLabel[pending]}<ChevronDown size={16} strokeWidth={1.5} /></UtButton>
                <UtButton variant="primary" disabled={save.status === 'saving'} aria-busy={save.status === 'saving'} onClick={() => confirm([target.id], pending)}>
                  {save.status === 'saving' ? <span className="utr-btn-spinner" aria-label="저장 중" /> : saveFailedHere ? '다시 시도' : '판단 확정'}</UtButton>
              </> : target && results.includes(target.id) && nextOpen ? <>
                <UtButton variant="secondary" aria-haspopup="menu" onClick={(e) => setMenu({ itemIds: [target.id], from: 'bar', trigger: e.currentTarget })}>처리<ChevronDown size={16} strokeWidth={1.5} /></UtButton>
                <UtButton variant="primary" onClick={() => { setTarget(nextOpen.id, true); patchLocal((l) => ({ expanded: { ...l.expanded, [itemKey(request.id, nextOpen.id)]: true } })) }}>다음 항목 {nextOpen.id}</UtButton>
              </> : target && <UtButton variant="primary" aria-haspopup="menu" onClick={(e) => setMenu({ itemIds: [target.id], from: 'bar', trigger: e.currentTarget })}>처리<ChevronDown size={16} strokeWidth={1.5} /></UtButton>}
          </div>
        </>}
      </div>}
    </section>

    {local.aiOpen && target && <AiPanel request={request} item={target} composerRef={composerRef} onClose={() => patchLocal(() => ({ aiOpen: false }))}
      onCite={(kind, trigger) => openCite(kind, target.id, trigger)}
      onMoveToAsk={(question) => { setTarget(target.id); setDialog({ kind: 'ask', itemId: target.id, text: question }) }} />}

    {freeDialog && target && (freeDialog === 'impact' ? <ImpactMemoDialog request={request} item={target} snapshot={snapshot} dispatch={dispatch} onClose={() => setFreeDialog(null)} />
      : <MinimalAgreementDialog request={request} item={target} snapshot={snapshot} dispatch={dispatch} onClose={() => setFreeDialog(null)} />)}
    {menu && <ProcessMenu menu={menu} items={items} onClose={() => { const t = menu.trigger; setMenu(null); requestAnimationFrame(() => t.focus()) }}
      onChoose={(response) => choose(response, menu.itemIds)} onUnhold={unhold} />}

    {dialog?.kind === 'note' && <UtModal title={dialog.response === 'hold' ? '보류로 저장' : '진행 안 함으로 저장'} width={400}
      onClose={() => { if (save.status !== 'saving') { setDialog(null); setDialogError('') } }}
      footer={<>
        <UtButton variant="secondary" disabled={save.status === 'saving'} onClick={() => { setDialog(null); setDialogError('') }}>취소</UtButton>
        <UtButton variant="primary" disabled={!dialog.text.trim() || save.status === 'saving'} aria-busy={save.status === 'saving'}
          onClick={() => commit({ requestId: request.id, itemIds: dialog.itemIds, response: dialog.response, note: dialog.text, eventId: retryEvent(dialog.itemIds, dialog.response) }, true)}>
          {save.status === 'saving' ? <span className="utr-btn-spinner" aria-label="저장 중" /> : dialogError ? '다시 시도' : dialog.response === 'hold' ? '보류로 저장' : '진행 안 함으로 저장'}</UtButton>
      </>}>
      <p className="utr-dialog-target">대상: {dialog.itemIds.map((id) => `${id} ${items.find((i) => i.id === id)?.title || ''}`).join(', ')}</p>
      <label className="utr-field">
        <span>{dialog.response === 'hold' ? '보류 사유' : '진행하지 않는 사유'} (필수)</span>
        <textarea autoFocus rows={4} value={dialog.text} placeholder={dialog.response === 'hold' ? '지금 판단하지 않는 사유를 적어 주세요' : '진행하지 않는 사유를 적어 주세요'}
          onChange={(e) => setDialog({ ...dialog, text: e.target.value })} />
        <small>사유를 적어야 저장할 수 있어요. 적은 사유는 이력에 남아요.</small>
      </label>
      {dialogError && <p className="utr-dialog-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{dialogError}</p>}
    </UtModal>}

    {dialog?.kind === 'ask' && <UtModal title="고객에게 확인할 질문" width={440}
      onClose={() => { if (save.status !== 'saving') { setDialog(null); setDialogError('') } }}
      footer={<>
        <UtButton variant="secondary" disabled={save.status === 'saving'} onClick={() => { setDialog(null); setDialogError('') }}>취소</UtButton>
        <UtButton variant="primary" disabled={!dialog.text.trim() || save.status === 'saving'} aria-busy={save.status === 'saving'}
          onClick={() => commit({ requestId: request.id, itemIds: [dialog.itemId], response: 'ask', note: dialog.text, eventId: retryEvent([dialog.itemId], 'ask') }, true)}>
          {save.status === 'saving' ? <span className="utr-btn-spinner" aria-label="저장 중" /> : dialogError ? '다시 시도' : '질문 초안 저장'}</UtButton>
      </>}>
      <p className="utr-dialog-target">대상: {dialog.itemId} {items.find((i) => i.id === dialog.itemId)?.title}</p>
      <label className="utr-field">
        <span>질문</span>
        <textarea autoFocus rows={4} value={dialog.text} placeholder="고객에게 확인할 내용을 적어 주세요" onChange={(e) => setDialog({ ...dialog, text: e.target.value })} />
        <small>저장해도 고객에게 자동으로 보내지 않아요. 판단은 ‘고객에게 확인’으로 남아요.</small>
      </label>
      {dialogError && <p className="utr-dialog-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{dialogError}</p>}
    </UtModal>}

    {dialog?.kind === 'rerun' && <UtModal title={`${request.id} 요청 전체를 다시 분석할까요?`} width={480} onClose={() => setDialog(null)}
      footer={<><UtButton variant="secondary" onClick={() => setDialog(null)}>취소</UtButton>
        <UtButton variant="primary" disabled={!!runningFor(request.id)} onClick={() => { void rerun(request.id, utFlag(snapshot, 'facilitator.reanalyzeFail')); setDialog(null) }}>다시 분석</UtButton></>}>
      <p>{request.id}의 기존 범위 판단은 유지하고 영향 산정과 문서 초안을 다시 생성해요. 담당자 판단과 처리 결과는 바뀌지 않아요.</p>
      <div className="utr-alert info"><Info size={18} strokeWidth={1.5} aria-hidden /><div><strong>담당자 범위 판단은 그대로예요</strong><p>새 영향 산정과 문서 초안이 만들어지면 결과를 확인해요. 고객에게는 아무것도 보내지 않아요.</p></div></div>
    </UtModal>}

    {cite && <CitationSheet kind={cite.kind} request={request} item={items.find((i) => i.id === cite.itemId)!} onClose={closeCite} />}
  </>
}

function RerunControl({ running, failed, disabled, onStart }: { running: boolean; failed: boolean; disabled?: boolean; onStart: () => void }) {
  if (running) return <span className="utr-rerun busy" role="status"><span className="utr-btn-spinner dark" aria-hidden />분석 중</span>
  return <span className="utr-rerun">
    {failed && <span className="utr-rerun-failed">분석 실패 · 저장된 범위 판단은 그대로예요</span>}
    <button type="button" className="ut-button ghost sm" disabled={disabled} onClick={onStart}><RefreshCw size={16} strokeWidth={1.5} />{failed ? '다시 시도' : '요청 전체 재분석'}</button>
  </span>
}

function ProcessMenu({ menu, items, onChoose, onUnhold, onClose }: { menu: MenuState; items: UtRequestItem[]; onChoose: (r: Response) => void; onUnhold: (itemId: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [hint, setHint] = useState<Response | null>(null)
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number }>({ right: 0 })
  const multi = menu.itemIds.length > 1
  const held = !multi ? items.find((i) => i.id === menu.itemIds[0] && i.status === 'held') : undefined
  useLayoutEffect(() => {
    const rect = menu.trigger.getBoundingClientRect()
    const right = Math.max(8, window.innerWidth - rect.right)
    setPos(menu.from === 'bar' || rect.bottom > window.innerHeight - 380 ? { bottom: window.innerHeight - rect.top + 8, right } : { top: rect.bottom + 4, right })
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [menu.trigger, menu.from])
  useEffect(() => {
    const onDown = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node) && !menu.trigger.contains(event.target as Node)) onClose() }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [menu.trigger, onClose])
  const onKey = (event: React.KeyboardEvent) => {
    const buttons = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [])
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); onClose() }
    if (event.key === 'ArrowDown') { event.preventDefault(); buttons[(index + 1) % buttons.length]?.focus() }
    if (event.key === 'ArrowUp') { event.preventDefault(); buttons[(index - 1 + buttons.length) % buttons.length]?.focus() }
  }
  return <div ref={ref} className="utr-process" role="menu" aria-label="처리" style={pos} onKeyDown={onKey}>
    <p className="utr-process-target">대상 {menu.itemIds.length}개 항목 · {menu.itemIds.join(', ')}</p>
    {responseOrder.map((r, index) => {
      const disabled = multi && singleOnly.includes(r)
      return [index === 5 && <hr key="hr" />,
        <button key={r} type="button" role="menuitem" disabled={disabled} aria-describedby={`utr-hint-${r}`}
          onMouseEnter={() => setHint(r)} onMouseLeave={() => setHint(null)} onFocus={() => setHint(r)} onBlur={() => setHint(null)} onClick={() => onChoose(r)}>
          {responseLabel[r]}
          {hint === r && <span className="utr-hint" id={`utr-hint-${r}`} role="tooltip">{disabled ? '항목마다 이유를 따로 적어야 해서 여러 항목을 함께 처리할 수 없어요. 하나씩 처리해 주세요.' : responseHint[r]}</span>}
        </button>]
    })}
    {held && <><hr /><button type="button" role="menuitem" onClick={() => onUnhold(held.id)}>보류 취소</button></>}
  </div>
}

const sheetTitle: Record<CitationKind, string> = { original: '고객 원문 · 당시 버전', contract: '계약 조건 · 당시 버전', baseline: '기준선 · 당시 버전' }

function CitationSheet({ kind, request, item, onClose }: { kind: CitationKind; request: UtRequest; item: UtRequestItem; onClose: () => void }) {
  const detail = itemDetail(request, item)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  const decided = item.judgment ? `${item.id} 판단 당시 버전` : `${item.id} 분석 당시 버전`
  const quote = item.quote || ''
  const [before, after] = quote && request.body.includes(quote) ? request.body.split(quote) : [request.body, '']
  return <div ref={ref} className="utr-sheet" role="dialog" aria-modal="false" aria-label={sheetTitle[kind]} tabIndex={-1}>
    <header><h2>{sheetTitle[kind]}</h2><button type="button" className="ut-icon-button" aria-label="닫기" onClick={onClose}><X size={20} strokeWidth={1.5} /></button></header>
    <p className="utr-meta">{kind === 'original' ? `${request.requester} · ${utDateTimeLabel(request.receivedAt)} 수신` : kind === 'contract' ? detail.constraint?.source : '기준선 v1.0'} · {decided} · 읽기 전용</p>
    <p>판단 당시 버전이에요. 이후 문서가 바뀌어도 이 패널에는 당시 내용이 그대로 보여요.</p>
    {kind === 'original' ? <p className="utr-sheet-body">{before}{quote && <mark>{quote}</mark>}{after}</p>
      : detail.constraint ? <>
        <p className="utr-strong">{kind === 'contract' ? `${detail.constraint.source} · ${detail.constraint.page}` : '기준선 v1.0 · 범위 제외 항목'}</p>
        <blockquote className="utr-clause"><small>{detail.constraint.page} · {item.id} 판단 근거 조항</small>{detail.constraint.text}</blockquote>
      </> : <p>연결된 계약 근거가 없어요.</p>}
    <p className="utr-note">문서 전체는 프로젝트의 문서·기준선 탭에서 볼 수 있어요. 담당자: {UT_ME}</p>
  </div>
}
