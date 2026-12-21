/* 새 디자인 요청 분석 (실서비스). 로그인 뒤 'AI 작업 및 판단' 자리에서 전환 스위치가 켜졌을 때만 열린다.
 * 원문 → AI 실행 상태(Agent 1·2·3·총괄) → PM 확인 질문 → 항목별 AI 범위 제안·계약 근거 → 담당자 판단 저장·이력, 오른쪽은 요청별 AI 채팅.
 * AI 제안과 담당자 판단을 나눠 보이고, 고객에게 보내거나 계약·청구를 바꾸는 동작은 없다 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { markChangeRequestViewed } from '../requests/api/changeRequests'
import { ChevronDown, ChevronRight, ChevronUp, CircleAlert, FolderOpen, Inbox as InboxIcon, Send, Sparkles, X } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import { aiScopeText, channelKorean, type MergedWorkspaceItem } from '../ai-workspace/ai-task/workspaceItem'
import { PM_SCOPE_LABELS, type PmScopeChoice } from '../ai-workspace/ai-task/AiTaskOverlays'
import { useRequestChat } from '../ai-workspace/ai-task/useRequestChat'
import * as workflow from '../ai-workspace/api/workflow'
import type { OrchestrationQuestionDto } from '../ai-workspace/api/workflow'
import type { ExecutionStepItem, OrchestrationScreenVariant } from '../ai-workspace/ai-task/orchestrationTypes'
import { UtModal, UtState } from '../../demo/ut56/ui'
import { Checkbox } from '../../demo/ut56/requests/Checkbox'
import { AppFrame } from '../../layouts/AppLayout'
import { AppGnb } from '../../layouts/ProjectLayout'
import { useLiveRequestAnalysis, type Judgments, type LiveQuotes } from './useLiveRequestAnalysis'
import { canOpenDocument, openDocument, type DocumentRef } from './openDocument'
import { LiveInbox } from './LiveInbox'
import { getLiveUi, patchLiveUi, useLiveUi } from './liveUi'
import { UnsupportedProcessMenu, type ProcessMenuState } from './UnsupportedProcessMenu'
import { QuoteLive, quoteWon } from './QuoteLive'
import { QuoteEditor, quoteWriteBlock } from './QuoteEditor'
import { FinalReview, FinalReviewActions, finalReviewBlock, useFinalReview } from './FinalReview'
import { IntakeNotice, RequestMenu } from './RequestActions'
import { ReplyDraft } from './ReplyDraft'
import { RequestBins, type RequestBin } from './RequestBins'
import { ProgressDrawer } from './ProgressDrawer'
import { ItemEditor } from './ItemEditor'
import { QuestionDrafts } from './QuestionDrafts'
import { EffortEditor } from './EffortEditor'
import { RequestAttachments } from '../requests/requestAttachments'
import { questionTitle } from './questionText'
import { countsLine, itemCounts, itemName, nextStep, type NextAction, type NextStepInput } from './nextStep'

type Props = {
  projectId: string
  requestId: string
  projectName?: string
  /** 수신함에서 다른 요청 열기. 없으면 주소를 바꿔 연다 */
  onOpenRequest?: (projectId: string, requestId: string) => void
  onBack: () => void
  onUseLegacy: () => void
  onOpenWorkspace?: () => void
  /** 견적 내부 확인 승인 권한 (회사 멤버 권한) */
  canApprove?: boolean
  /** 공수·금액 편집은 기존 영향 산정 화면에서 한다 */
  onOpenImpact?: () => void
  onSettings?: () => void
}

/** 하단 바 대상: 요청 전체 최종 검토 */
const FINAL_TARGET = '__final'

const VARIANT_LABEL: Record<OrchestrationScreenVariant, string> = {
  idle: '분석 전', accepted: '분석 요청됨', running: '분석 중', delayed: '평소보다 오래 걸려요', partial_failure: '일부 단계 실패', failed: '분석 실패',
  retrying: '다시 시도 중', needs_info: '담당자 확인 필요', cancelled: '중단됨', completed: '분석 완료',
}
const VARIANT_TONE: Partial<Record<OrchestrationScreenVariant, string>> = { completed: 'success', failed: 'danger', partial_failure: 'danger', needs_info: 'warning', delayed: 'warning', running: 'brand', accepted: 'brand', retrying: 'brand' }
/** 범위 판정 대상이 아닌 항목(확인 문의·일정·조건 등). AI가 범위를 판정하지 않으니 '판단 전'과 다르게 보인다 */
const NON_SCOPE_TYPE: Record<string, string> = { question: '확인 문의', deadline: '일정', constraint: '조건', schedule: '일정', reply_format: '회신 형식' }
export const nonScopeLabel = (item: { aiLabel?: unknown; itemType?: string }) => !item.aiLabel && item.itemType && item.itemType !== 'function' ? NON_SCOPE_TYPE[item.itemType] || '참고 항목' : null
/** 서버 failureCode별 안내. 모르는 코드는 서버 메시지를 그대로 보인다 */
const FAILURE: Record<string, { text: string; retry: boolean }> = {
  UPSTREAM_NOT_READY: { text: '외부 전송 정책이나 개인정보 검사 확인이 필요해 분석을 멈췄어요. 관리자에게 확인을 요청해 주세요.', retry: false },
  BASELINE_SUPERSEDED: { text: '기준선이 바뀌었어요. 현재 기준선으로 다시 분석해 주세요.', retry: true },
  MODEL_TIMEOUT: { text: 'AI 응답이 늦어 멈췄어요. 다시 시도해 주세요.', retry: true },
  RETRIEVAL_UNAVAILABLE: { text: '계약 문서 검색이 잠시 안 돼요. 다시 시도해 주세요.', retry: true },
  INDEXING_UNAVAILABLE: { text: '문서 색인이 잠시 안 돼요. 다시 시도해 주세요.', retry: true },
  OUTPUT_INVALID: { text: 'AI 결과가 형식 검사를 통과하지 못했어요. 다시 시도하고, 반복되면 관리자에게 알려 주세요.', retry: true },
  STATE_CONFLICT: { text: '다른 화면에서 먼저 바뀌었어요. 최신 상태를 다시 불러왔어요.', retry: false },
}
const SCOPE_TONE: Record<string, string> = { IN_SCOPE: 'success', OUT_OF_SCOPE: 'warning', UNCLEAR: 'neutral', APPROVED_CHANGE: 'success' }
const CHOICES: PmScopeChoice[] = ['IN_SCOPE', 'OUT_OF_SCOPE', 'UNCLEAR']
const when = (iso?: string | null) => iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : ''

export function RequestAnalysisLive(props: Props) {
  const { projectId, requestId, onBack } = props
  const live = useLiveRequestAnalysis(projectId, requestId)
  const ui = useLiveUi()
  const [menu, setMenu] = useState<ProcessMenuState | null>(null)
  const [editingItems, setEditingItems] = useState(false)
  const [editingEffort, setEditingEffort] = useState(false)
  const [creatingQuote, setCreatingQuote] = useState(false)
  const [askAnalyze, setAskAnalyze] = useState(0)
  const [replying, setReplying] = useState(false)
  const [bin, setBin] = useState<RequestBin | null>(null)
  const [inboxKey, setInboxKey] = useState(0)
  const title = live.request?.aiTitle || ui.aiTitles?.[requestId] || live.request?.title || '변경 요청'
  const projectName = live.project?.projectName || props.projectName || '프로젝트'
  const openRequest = props.onOpenRequest ?? openRequestByHash
  const items = live.items
  const at = (key: string) => `${requestId}/${key}`
  const selection = (ui.selection[requestId] || []).filter((key) => items.some((i) => i.key === key))
  const finalOpen = live.run.view?.status === 'waiting_final_review'
  const final = useFinalReview(live.runner, live.review, () => void live.reload())
  const itemNo = (requestItemId: string) => items.find((i) => i.requestItemId === requestItemId)?.displayNo || ''
  const targetKey = finalOpen && (!ui.target[requestId] || ui.target[requestId] === FINAL_TARGET) ? FINAL_TARGET
    : items.some((i) => i.key === ui.target[requestId]) ? ui.target[requestId] : items[0]?.key
  const setSelection = (keys: string[]) => patchLiveUi((u) => ({ selection: { ...u.selection, [requestId]: keys } }))
  const labelOf = (key: string) => items.find((i) => i.key === key)?.displayNo || key
  const closeMenu = useCallback(() => setMenu((current) => { const trigger = current?.trigger; requestAnimationFrame(() => trigger?.focus()); return null }), [])
  /** 범위 판단 자리로 보낸다: 펼치고 판단 선택지에 초점을 둔다 */
  const goJudge = (key: string) => {
    setMenu(null)
    patchLiveUi((u) => ({ target: { ...u.target, [requestId]: key }, expanded: { ...u.expanded, [at(key)]: true } }))
    requestAnimationFrame(() => {
      const field = document.getElementById(`lra-judge-${key}`)
      field?.scrollIntoView({ block: 'center' })
      field?.querySelector<HTMLInputElement>('input')?.focus()
    })
  }
  const quoteOpen = live.quotes?.status === 'ready' && live.quotes.versions.some((q) => q.proposalVersionId === ui.quote[requestId]) ? ui.quote[requestId] : ''
  const openQuote = (id: string) => patchLiveUi((u) => ({ quote: { ...u.quote, [requestId]: id } }))
  const loaded = live.load.status === 'ready'
  // 기존 AI 작업 화면처럼 연 요청을 읽음으로 바꾼다 (신규 표시·사이드바 숫자에서 빠진다)
  useEffect(() => { if (loaded) markChangeRequestViewed(projectId, requestId).catch(() => undefined) }, [loaded, projectId, requestId])
  const judgmentsLoaded = Object.keys(live.judgments).length > 0
  const latestScope: NextStepInput['latestScope'] = Object.fromEntries(Object.entries(live.judgments).map(([id, list]) => [id, [...(list || [])].sort((a, b) => b.version - a.version)[0]?.scopeStatus]))
  const stepInput: NextStepInput = {
    runStatus: live.run.view?.status ?? null, runBusy: live.run.busy, hasRun: !!live.run.view?.runId,
    failureText: live.run.view?.status === 'error' ? runReason(live.run.view.reason, RUN_FAILED) : null,
    items: items.map((i) => ({ key: i.key, scopeTarget: !nonScopeLabel(i), requestItemId: i.requestItemId ?? null, displayNo: i.displayNo, name: itemName(i.text) })),
    latestScope, judgmentsLoaded,
    questions: live.questions.filter((q) => q.status === 'open').map((q) => ({ id: q.question_id, blocking: questionStops(q), finalOnly: q.policy?.block_level === 'final_review',
      reply: isReplyQuestion(q), names: questionItems(q, items).map((i) => itemName(i.text)) })),
    finalReview: finalOpen, hasEstimate: !!live.estimate?.lines?.length,
    quoteCount: live.quotes?.status === 'ready' ? live.quotes.versions.length : 0,
    quoteWriteBlock: quoteWriteBlock(live.review?.reviewStatus, live.estimate),
  }
  const step = nextStep(stepInput)
  // 수신함의 같은 요청 카드가 상세 맨 위와 같은 단계 이름을 쓰게 한다
  const stageLabel = step.badge.split(' · ')[0]
  useEffect(() => {
    if (!loaded) return
    const current = getLiveUi().stage
    if (current?.id !== requestId || current.mark.kind !== step.kind || current.mark.label !== stageLabel) patchLiveUi(() => ({ stage: { id: requestId, mark: { kind: step.kind, label: stageLabel } } }))
  }, [loaded, requestId, step.kind, stageLabel])
  /** 확인 질문을 펼치고 그 질문으로 보낸다 */
  const openQuestion = (questionId: string) => {
    patchLiveUi((u) => ({ expanded: { ...u.expanded, [at(`q:${questionId}`)]: true } }))
    requestAnimationFrame(() => document.getElementById(`lra-q-${questionId}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }
  const scrollTo = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  const runStep = (action: NextAction, itemKey?: string) => {
    if (action === 'start') setAskAnalyze((n) => n + 1)
    else if (action === 'run') scrollTo('lra-run')
    else if (action === 'questions') { if (itemKey) openQuestion(itemKey); else scrollTo('lra-questions') }
    else if (action === 'judge' && itemKey) goJudge(itemKey)
    else if (action === 'final') { patchLiveUi((u) => ({ target: { ...u.target, [requestId]: FINAL_TARGET } })); scrollTo('lra-final') }
    else if (action === 'impact') scrollTo('lra-impact')
    else if (action === 'quote-create') setCreatingQuote(true)
    else if (action === 'quote' && live.quotes?.status === 'ready') { const latest = [...live.quotes.versions].sort((a, b) => b.versionNo - a.versionNo)[0]; if (latest) openQuote(latest.proposalVersionId) }
    else if (action === 'history') scrollTo('lra-history')
  }

  const quoteNo = quoteOpen && live.quotes?.status === 'ready' ? live.quotes.versions.find((q) => q.proposalVersionId === quoteOpen)?.versionNo : undefined
  const crumbs: Crumb[] = [{ label: '요청 분석' }, { label: projectName, onClick: onBack }, { label: live.request?.crNumber || '변경 요청', onClick: quoteOpen ? () => openQuote('') : undefined }]
  return <Shell {...props} crumbs={quoteOpen ? [...crumbs, { label: quoteNo ? `견적 v${quoteNo}` : '견적' }] : crumbs}>
    {ui.inboxOpen && !quoteOpen && <LiveInbox key={inboxKey} projectId={projectId} projectName={projectName} activeId={requestId} onOpen={openRequest} />}
    {live.load.status === 'loading' ? <State title="변경 요청을 불러오는 중이에요" />
      : live.load.status === 'denied' ? <State title="이 변경 요청을 볼 수 없어요" description="요청이 없거나 이 프로젝트를 볼 권한이 없어요." action={<button type="button" className="ut-button secondary" onClick={onBack}>프로젝트로 돌아가기</button>} />
      : live.load.status === 'error' ? <State title="변경 요청을 불러오지 못했어요" description={live.load.message} action={<button type="button" className="ut-button secondary" onClick={() => void live.reload()}>다시 불러오기</button>} />
      : quoteOpen && live.quotes?.status === 'ready' && live.review ? <QuoteLive reviewId={live.review.reviewVersionId} reviewStatus={live.review.reviewStatus} crNumber={live.request?.crNumber || '변경 요청'}
        versions={live.quotes.versions} history={live.quotes.history} estimate={live.estimate} proposalId={quoteOpen} canApprove={props.canApprove === true}
        onSelect={openQuote} onChanged={live.reloadQuotes} />
      : <>
        <section className="ut-workspace utr-workspace lra-main" aria-label={`${live.request?.crNumber || ''} 요청 상세`}>
          <div className="ut-scroll">
            <div className="utr-page">
              <header className="utr-head">
                {!ui.inboxOpen && <button type="button" className="utr-inbox-open" onClick={() => patchLiveUi(() => ({ inboxOpen: true }))}
                  aria-label={ui.needsMe === null ? '수신함 열기' : `수신함 열기, 내 확인 필요 ${ui.needsMe}건`}><InboxIcon size={16} strokeWidth={1.5} />수신함{ui.needsMe !== null && <span className="utr-count">{ui.needsMe}</span>}</button>}
                <div className="utr-title">
                  <h1>{title}</h1>
                  <p>{[live.request?.crNumber, live.request?.sources[0]?.requester || '요청자 미지정', projectName].join(' · ')}</p>
                </div>
                <button type="button" className={`utr-ai-toggle${ui.aiOpen ? ' on' : ''}`} aria-pressed={ui.aiOpen} onClick={() => patchLiveUi((u) => (u.aiOpen ? { aiOpen: false } : { aiOpen: true, inboxOpen: false }))}>
                  <Sparkles size={18} strokeWidth={1.5} />AI
                </button>
                <RequestMenu projectId={projectId} requestId={requestId} crNumber={live.request?.crNumber || '이 요청'} onRemoved={onBack} onUseLegacy={props.onUseLegacy}
                  onEditItems={live.review ? () => setEditingItems(true) : undefined} editItemsBlock={live.review && live.review.reviewStatus !== 'DRAFT' ? '확정된 검토 버전은 항목을 바꿀 수 없어요' : ''}
                  onReplyMail={live.request ? () => setReplying(true) : undefined} onBin={setBin} />
              </header>

              {live.load.status === 'ready' && <NextStepPanel step={step} onAction={runStep} />}

              <section className="utr-original" aria-label="고객 원문">
                <div className="utr-original-head">
                  <h2>고객 원문</h2>
                  <span className="utr-meta">{channelKorean(live.request?.sources[0]?.channel)} · {when(live.request?.sources[0]?.receivedAt || live.request?.createdAt)} 수신</span>
                  <button type="button" className="ut-button ghost sm" aria-expanded={!!ui.expanded[at('original')]} onClick={() => patchLiveUi((u) => ({ expanded: { ...u.expanded, [at('original')]: !u.expanded[at('original')] } }))}>
                    원문 {ui.expanded[at('original')] ? '접기' : '펼치기'}{ui.expanded[at('original')] ? <ChevronUp size={16} strokeWidth={1.5} /> : <ChevronDown size={16} strokeWidth={1.5} />}</button>
                </div>
                <p className={`utr-original-body${ui.expanded[at('original')] ? ' open' : ''}`}>{live.request?.sources.map((s) => s.mailMaskedBody || s.originalText).join('\n\n') || '원문이 없어요.'}</p>
                {live.request?.sources.some((s) => s.summary) && <p className="lra-summary"><span>요약</span>{live.request.sources.map((s) => s.summary).filter(Boolean).join(' ')}</p>}
                <RequestAttachments projectId={projectId} files={(live.request?.sources ?? []).flatMap((s) => s.attachments ?? [])} />
              </section>

              {live.request?.intake && <IntakeNotice projectId={projectId} requestId={requestId} reviewVersionId={live.request.reviewVersionId} itemCount={items.length}
                intake={live.request.intake} started={!!live.run.view?.runId} onDismissed={onBack} onAccepted={() => void live.reload()} />}
              <RunPanel live={live} crNumber={live.request?.crNumber || '이 요청'} projectId={projectId} onSettings={props.onSettings} askAnalyze={askAnalyze} onOpenWorkspace={props.onOpenWorkspace} />
              {finalOpen && <FinalReview state={final} review={live.review} judgments={live.judgments} canApprove={props.canApprove === true}
                crNumber={live.request?.crNumber || '이 요청'} itemNo={itemNo} amount={live.estimate?.supplyAmount != null ? quoteWon(live.estimate.supplyAmount, live.estimate.currency || 'KRW') : null}
                onFocusItem={(id) => { const key = items.find((i) => i.requestItemId === id)?.key; if (key) goJudge(key) }} />}

              {live.questions.length > 0 && <QuestionSection questions={live.questions} items={items} onAnswer={live.answer} onFocusItem={goJudge}
                isOpen={(id) => ui.expanded[at(`q:${id}`)]} onToggle={(id, open) => patchLiveUi((u) => ({ expanded: { ...u.expanded, [at(`q:${id}`)]: open } }))} />}

              <section className="utr-items" aria-label="요청 항목">
                <div className="utr-section-head">
                  <h2>요청 항목 <span>{items.length || ''}</span></h2>
                  {live.review && <button type="button" className="ut-button secondary sm" disabled={live.review.reviewStatus !== 'DRAFT'} title={live.review.reviewStatus !== 'DRAFT' ? '확정된 검토 버전은 항목을 바꿀 수 없어요' : undefined} onClick={() => setEditingItems(true)}>항목 편집</button>}
                  {items.length > 0 && <p>{countsLine(itemCounts(stepInput), judgmentsLoaded)} · 범위 판단은 AI 제안을 참고해 담당자가 저장해요.</p>}
                </div>
                {items.length ? <table className="utr-table lra-table">
                  <colgroup><col className="c-check" /><col className="c-expand" /><col className="c-no" /><col /><col className="c-status" /><col className="c-process" /></colgroup>
                  <thead><tr>
                    <th><Checkbox checked={selection.length === items.length} mixed={selection.length > 0 && selection.length < items.length} label="모든 항목 선택"
                      onChange={(on) => setSelection(on ? items.map((i) => i.key) : [])} /></th>
                    <th aria-hidden /><th>번호</th><th>항목</th><th>상태</th><th className="end">처리</th>
                  </tr></thead>
                  <tbody>{items.map((item) => <ItemRow key={item.key} item={item} judgments={live.judgments} onJudge={live.judge}
                    open={!!ui.expanded[at(item.key)]} onToggle={() => patchLiveUi((u) => ({ expanded: { ...u.expanded, [at(item.key)]: !u.expanded[at(item.key)] } }))}
                    checked={selection.includes(item.key)} onCheck={(on) => setSelection(on ? [...selection, item.key] : selection.filter((k) => k !== item.key))}
                    menuOpen={menu?.from === 'row' && menu.keys[0] === item.key}
                    onMenu={(trigger) => setMenu({ keys: [item.key], labels: [item.displayNo], from: 'row', trigger })}
                    onOpenDocument={(ref) => openDocument(projectId, ref)} />)}</tbody>
                </table>
                  : <UtState kind={live.run.view?.runId ? 'loading' : 'empty'} title={live.run.view?.runId ? 'AI가 원문을 읽고 항목을 나누고 있어요' : '아직 항목을 나누지 않았어요'}
                    description={live.run.view?.runId ? '끝나면 이 자리에 항목이 나와요. 그동안 원문을 먼저 확인할 수 있어요.' : 'AI 분석을 시작하면 원문을 항목으로 나눠요.'} />}
              </section>

              {live.review && <QuestionDrafts projectId={projectId} requestId={requestId} review={live.review} onSaved={() => void live.reload()} />}
              <JudgmentHistory items={items} judgments={live.judgments} />
              <ImpactSection impact={live.impact} estimate={live.estimate} view={live.run.view} items={items} onOpenImpact={props.onOpenImpact}
                canEdit={live.review?.reviewStatus === 'DRAFT'} onEdit={() => setEditingEffort(true)} />
              <QuoteSection quotes={live.quotes} onOpen={openQuote} writeBlock={quoteWriteBlock(live.review?.reviewStatus, live.estimate)} onCreate={() => setCreatingQuote(true)} onRetry={live.reloadQuotes} />
            </div>
          </div>

          {live.load.status === 'ready' && <div className="ut-action-bar utr-bar">
            {!items.length ? <>
              <div className="utr-bar-target"><strong>{live.request?.crNumber || '이 요청'}</strong>항목 0개 · AI 분석으로 원문을 항목으로 나눠요</div>
              <div className="utr-bar-actions">
                {live.run.view?.runId || live.run.busy
                  ? <button type="button" className="ut-button primary" onClick={() => document.getElementById('lra-run')?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>{live.run.busy ? '분석 진행 보기' : '분석 상태 보기'}</button>
                  : <button type="button" className="ut-button primary" disabled={live.run.loadingInitial} onClick={() => setAskAnalyze((n) => n + 1)}>AI 분석 시작</button>}
              </div>
            </> : selection.length ? <>
              <div className="utr-bar-target">
                <Checkbox checked={selection.length === items.length} mixed={selection.length < items.length} label="선택 해제" onChange={() => setSelection([])} />
                <strong>{selection.length}개 선택됨 · {selection.map(labelOf).join(', ')}</strong>
                <button type="button" className="utr-link" onClick={() => setSelection([])}>선택 해제</button>
              </div>
              <div className="utr-bar-actions">
                <button type="button" className="ut-button primary" aria-haspopup="menu" aria-expanded={menu?.from === 'bar'}
                  onClick={(e) => setMenu({ keys: selection, labels: selection.map(labelOf), from: 'bar', trigger: e.currentTarget })}>{selection.length}개 항목 처리 방법 선택<ChevronUp size={16} strokeWidth={1.5} /></button>
              </div>
            </> : <>
              <label className="utr-select">
                <span className="utr-sr-only">처리할 항목</span>
                <select value={targetKey} onChange={(e) => { const key = e.target.value; patchLiveUi((u) => ({ target: { ...u.target, [requestId]: key } })) }}>
                  {finalOpen && <option value={FINAL_TARGET}>{live.request?.crNumber || '이 요청'} 요청 전체 · 최종 검토</option>}
                  {items.map((i) => <option key={i.key} value={i.key}>{i.displayNo} {i.text}</option>)}
                </select>
                <ChevronDown size={16} strokeWidth={1.5} aria-hidden />
              </label>
              <div className="utr-bar-actions">
                {targetKey === FINAL_TARGET ? <FinalReviewActions state={final} blocked={!!finalReviewBlock(live.review, live.judgments)} canApprove={props.canApprove === true} />
                  : <button type="button" className="ut-button primary" aria-haspopup="menu" aria-expanded={menu?.from === 'bar'} disabled={!targetKey}
                    onClick={(e) => targetKey && setMenu({ keys: [targetKey], labels: [labelOf(targetKey)], from: 'bar', trigger: e.currentTarget })}>처리 방법 선택<ChevronDown size={16} strokeWidth={1.5} /></button>}
              </div>
            </>}
          </div>}
        </section>
        {ui.aiOpen && <ChatPanel projectId={projectId} requestId={requestId} onClose={() => patchLiveUi(() => ({ aiOpen: false }))} />}
        {editingItems && live.review && <ItemEditor projectId={projectId} requestId={requestId} review={live.review} sourceId={live.request?.sources[0]?.requestSourceId ?? null}
          onClose={() => setEditingItems(false)} onSaved={() => { setEditingItems(false); void live.reload() }} />}
        {editingEffort && live.review && <EffortEditor projectId={projectId} reviewId={live.review.reviewVersionId} items={items.flatMap((i) => i.requestItemId ? [{ requestItemId: i.requestItemId, label: i.displayNo }] : [])} roleName={(code) => ROLE_NAMES[code] || code}
          itemNo={(id) => items.find((i) => i.requestItemId === id)?.displayNo || '-'} onClose={() => setEditingEffort(false)}
          onSaved={() => { setEditingEffort(false); void live.reload() }} onOpenLegacy={props.onOpenImpact} />}
        {creatingQuote && live.review && live.estimate && <QuoteEditor reviewId={live.review.reviewVersionId} estimate={live.estimate} base={null} mode="create" defaultTitle={title}
          onClose={() => setCreatingQuote(false)} onSaved={(saved) => { setCreatingQuote(false); live.reloadQuotes(); openQuote(saved.proposalVersionId) }} />}
        {bin && <RequestBins projectId={projectId} projectName={projectName} bin={bin} onSwitch={setBin} onClose={() => setBin(null)} onChanged={() => setInboxKey((k) => k + 1)} />}
        {replying && live.request && <ReplyDraft projectId={projectId} requestId={requestId} crNumber={live.request.crNumber || '이 요청'} request={live.request} view={live.run.view} onClose={() => setReplying(false)} />}
        {menu && <UnsupportedProcessMenu menu={menu} onJudge={goJudge} onClose={closeMenu} />}
      </>}
  </Shell>
}

/** 다른 요청 열기: 앱이 주소 변경을 듣고 같은 요청 분석 화면으로 연다 */
const openRequestByHash = (projectId: string, requestId: string) => {
  window.location.hash = `/ai-analysis?project=${encodeURIComponent(projectId)}&request=${encodeURIComponent(requestId)}`
}

/** 공용 사이드바·GNB 안에 본문만 그린다. 설정·로그아웃·회사 전환·AI 작업·알림은 공용 틀이 맡는다 */
type Crumb = { label: string; onClick?: () => void }
function Shell({ projectId, requestId, onBack, crumbs, children }: Props & { crumbs: Crumb[]; children: ReactNode }) {
  return <AppFrame sidebar={{ active: '변경 요청', favorite: crumbs[1].label, onFavorite: onBack }}>
    <div className="wv-pd lra-frame">
      <main className="wv-pd-main">
        <AppGnb onBack={onBack} projectId={projectId} requestId={requestId} />
        <nav className="wv-pd-lnb" aria-label="현재 위치"><span className="wv-pd-crumbs">{crumbs.map(({ label, onClick }, index) => <span key={`${label}-${index}`} aria-current={index === crumbs.length - 1 ? 'page' : undefined}>
          {index > 0 && <i aria-hidden="true" />}{onClick ? <button type="button" className="lra-crumb" onClick={onClick}>{label}</button> : label}</span>)}</span></nav>
        <div className="ut56 lra"><div className="ut-main lra-body">{children}</div></div>
      </main>
    </div>
  </AppFrame>
}

function State({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <section className="ut-workspace"><div className="ut-state"><FolderOpen size={24} strokeWidth={1.5} aria-hidden /><strong>{title}</strong>{description && <p>{description}</p>}{action}</div></section>
}

/** 지금 해야 할 일: 현재 단계, 핵심 업무 한 문장, 최소한의 이유, 주 행동 1개와 보조 행동 1개. 수치·분석 상세는 각 섹션에 둔다 */
function NextStepPanel({ step, onAction }: { step: ReturnType<typeof nextStep>; onAction: (action: NextAction, target?: string) => void }) {
  return <section className={`lra-next tone-${step.tone}`} aria-labelledby="lra-next-title">
    <div className="lra-next-text">
      <p className="lra-next-state"><span className="utr-sr-only">지금 단계 </span><span className={`ut-badge ${step.tone === 'neutral' ? '' : step.tone}`.trim()}>{step.badge}</span></p>
      <h2 id="lra-next-title">{step.task}</h2>
      {step.why && <p className="lra-next-why">{step.why}</p>}
    </div>
    {(step.primary || step.secondary) && <div className="lra-next-actions">
      {step.secondary && <button type="button" className="ut-button secondary" onClick={() => onAction(step.secondary!.action, step.secondary!.target)}>{step.secondary.label}</button>}
      {step.primary && <button type="button" className="ut-button primary" onClick={() => onAction(step.primary!.action, step.primary!.target)}>{step.primary.label}</button>}
    </div>}
  </section>
}

/** 서버가 넘긴 내부 오류 문장(영문 예외 등)은 사용자 문구로 바꾼다 */
export const runReason = (text: string | null | undefined, fallback: string) => text && /[가-힣]/.test(text) ? text : fallback
const RUN_FAILED = '분석 중 문제가 생겨 멈췄어요. 멈춘 단계부터 이어서 실행하거나 요청 전체를 다시 분석해 주세요.'
const STEP_BADGE: Record<ExecutionStepItem['badgeVariant'], string> = { success: 'success', info: 'brand', warning: 'warning', error: 'danger', neutral: 'neutral' }

/** AI 분석 섹션 상태: AI가 할 일을 마치고 담당자를 기다리면(서버 waiting) '분석 완료', 질문 대기면 '답변 대기'.
 *  맨 위 '지금 해야 할 일'이 담당자 할 일을 맡으므로 여기서는 AI 진행만 말한다 */
export function runBadge(status: string | undefined, variant: OrchestrationScreenVariant, agents?: Record<string, { status?: string } | undefined> | null) {
  if (status === 'waiting_input') return { label: '답변 대기', tone: 'warning' }
  if (status === 'waiting') {
    const done = Object.values(agents ?? {}).every((a) => !a || a.status === 'COMPLETED' || a.status === 'SKIPPED' || a.status === 'NOT_STARTED')
    return done ? { label: '분석 완료', tone: 'success' } : { label: '담당자 확인 대기', tone: 'warning' }
  }
  return { label: VARIANT_LABEL[variant], tone: VARIANT_TONE[variant] || 'neutral' }
}

/** 화면에 보이는 단계 이름. 실행 번호 같은 내부 값은 진행 기록에만 두고, 보류는 '최종 확정 대기'로 쓴다 */
export function userStep(step: ExecutionStepItem): ExecutionStepItem {
  if (step.key === 'accepted') return { ...step, title: '분석 요청 접수', summary: '분석 요청을 받았어요' }
  if (step.key === 'waiting_hold') return { ...step, title: '최종 확정 대기', badgeLabel: '대기' }
  if (step.key === 'waiting_input') return { ...step, title: step.badgeLabel === '정보 필요' ? '확인 질문 답변 대기' : '담당자 판단 대기' }
  return step
}

function RunPanel({ live, crNumber, projectId, onSettings, askAnalyze, onOpenWorkspace }: { live: ReturnType<typeof useLiveRequestAnalysis>; crNumber: string; projectId: string; onSettings?: () => void; askAnalyze: number; onOpenWorkspace?: () => void }) {
  const { run } = live
  const started = !!run.view?.runId
  const status = run.view?.status
  /** 실행이 만들어지기 전에 서버가 거절한 경우(단가표 없음 등)는 실패가 아니라 시작 전 확인 사항이다 */
  const blocked = !run.view && !!run.errorDetail && [400, 404, 409].includes(run.errorDetail.status)
  const failure = status === 'error' ? FAILURE[run.view?.failureCode || ''] : undefined
  const closed = status === 'completed'
  const running = run.busy || status === 'ready' || status === 'running'
  const [confirming, setConfirming] = useState<'analyze' | 'resume' | 'recalculate' | 'cancel' | null>(null)
  const [record, setRecord] = useState(false)
  const stepText = (step: ExecutionStepItem) => step.tone === 'error' ? runReason(step.liveMessage || step.summary, '이 단계에서 멈췄어요.') : step.liveMessage || step.summary
  const failureCode = run.errorDetail?.code || run.view?.failureCode
  const baselineRequired = run.variant === 'failed' && failureCode === 'PROJECT_BASELINE_NOT_FOUND'
  const workbookChanged = run.variant === 'failed' && failureCode === 'IMPACT_WORKBOOK_CHANGED'
  const cancellable = run.busy && (run.variant === 'accepted' || run.variant === 'running' || run.variant === 'retrying' || run.variant === 'delayed')
  const closeConfirm = useCallback(() => setConfirming(null), [])
  useEffect(() => { if (askAnalyze) setConfirming('analyze') }, [askAnalyze])
  const limitReached = /호출 한도/.test(run.errorDetail?.message || '')
  const badge = runBadge(status, run.variant, run.view?.agentStates)
  const shownSteps = run.steps.map(userStep)
  /** 진행 중·실패면 단계를 펼쳐 두고, 끝났으면 한 줄 요약만 둔다. 근거 없음 같은 주의 단계는 요약에 남긴다 */
  const settled = !running && status !== 'error' && run.variant !== 'failed' && run.variant !== 'partial_failure'
  const [showSteps, setShowSteps] = useState(false)
  const stepsOpen = !settled || showSteps
  const doneCount = shownSteps.filter((st) => st.tone === 'completed').length
  const caution = shownSteps.filter((st) => st.tone !== 'completed' && st.key !== 'waiting_hold' && st.key !== 'waiting_input').map((st) => `${st.title} · ${st.badgeLabel}`)
  return <section className="lra-section" aria-labelledby="lra-run">
    <div className="lra-section-head">
      <h2 id="lra-run">AI 분석</h2>
      <span className={`ut-badge ${blocked ? 'neutral' : badge.tone}`} role="status">{run.loadingInitial ? '상태 확인 중' : blocked ? VARIANT_LABEL.idle : badge.label}</span>
      {(started || running || live.items.length > 0) && <button type="button" className={`ut-button ${started ? 'secondary' : 'primary'} sm`} disabled={running || run.loadingInitial || closed || (failure && !failure.retry)} aria-busy={run.busy} onClick={() => setConfirming('analyze')}>
        {running ? '실행 중' : started ? '요청 전체 재분석' : 'AI 분석 시작'}</button>}
      {started && (run.variant === 'failed' || run.variant === 'partial_failure' || run.variant === 'cancelled') && !workbookChanged && <button type="button" className="ut-button ghost sm" disabled={running || limitReached} onClick={() => setConfirming('resume')}>이어서 실행</button>}
      {workbookChanged && <button type="button" className="ut-button ghost sm" disabled={running || limitReached} onClick={() => setConfirming('recalculate')}>현재 승인 자료로 재산정</button>}
      {cancellable && <button type="button" className="ut-button ghost sm" onClick={() => setConfirming('cancel')}>취소 요청</button>}
      <p>AI가 요청을 항목으로 나누고, 계약 범위를 검토하고, 영향을 산정해요. 결과는 제안이고 고객에게 보내지 않아요. 분석 시작은 PM·관리자만 할 수 있어요.</p>
    </div>
    {confirming === 'cancel' && <UtModal title="AI 분석을 취소할까요?" width={480} onClose={closeConfirm}
      footer={<>
        <button type="button" className="ut-button secondary" onClick={closeConfirm}>계속 진행</button>
        <button type="button" className="ut-button primary" onClick={() => { setConfirming(null); live.runner.confirmCancel() }}>분석 취소</button>
      </>}>
      <p className="lra-dialog-text">{crNumber} 분석의 다음 단계를 더 진행하지 않아요. 진행 중인 단계는 끝난 뒤 멈출 수 있고, 실제 멈추는 시점은 서버 처리에 따라 달라요. 지금까지의 결과와 판단은 그대로 남아요.</p>
    </UtModal>}
    {confirming && confirming !== 'cancel' && !running && <UtModal title={confirming === 'resume' ? '멈춘 단계부터 다시 실행할까요?' : confirming === 'recalculate' ? '현재 승인 자료로 다시 산정할까요?' : started ? `${crNumber} 요청 전체를 다시 분석할까요?` : 'AI 분석을 시작할까요?'} width={480} onClose={closeConfirm}
      footer={<>
        <button type="button" className="ut-button secondary" onClick={closeConfirm}>취소</button>
        <button type="button" className="ut-button primary" onClick={() => { const action = confirming; setConfirming(null); if (action === 'resume') void live.runner.resume(); else if (action === 'recalculate') void live.runner.recalculate('변경된 일정·공수 자료 반영', undefined, true); else live.analyze() }}>
          {confirming === 'resume' ? '다시 실행' : confirming === 'recalculate' ? '다시 산정' : started ? '다시 분석' : '분석 시작'}</button>
      </>}>
      <p className="lra-dialog-text">{confirming === 'resume' ? `${crNumber} 분석에서 멈춘 단계부터 이어서 실행해요.`
        : confirming === 'recalculate' ? `${crNumber}의 영향·공수·일정 산정을 지금 승인된 일정·공수 자료로 다시 해요. 단가표는 그대로 써요.`
        : started ? `${crNumber}의 기존 범위 판단은 유지하고 영향 산정과 문서 초안을 다시 생성해요. 담당자 판단과 답변을 반영하고, 판단 이력은 그대로 남아요.`
        : `${crNumber} 고객 원문을 항목으로 나누고 계약 범위와 영향을 분석해요. 결과는 제안이고 고객에게 보내지 않아요.`}</p>
      <p className="lra-dialog-text">실제 AI를 호출해 사용량이 들어요.</p>
    </UtModal>}
    {closed && <p className="lra-note">최종 검토가 끝난 요청이에요. 다시 분석할 수 없어요.</p>}
    {live.paused && <p className="lra-note">한동안 바뀐 내용이 없어 자동 갱신을 멈췄어요. <button type="button" className="lra-link" onClick={live.resumeWatching}>상태 다시 확인</button></p>}
    {started && running && !run.loadingInitial && <p className="lra-note">분석이 진행 중이라 다시 분석할 수 없어요. 끝나면 결과를 보고 다시 할 수 있어요.</p>}
    {run.variant === 'delayed' && !run.delayDismissed && <p className="lra-note">평소보다 오래 걸리고 있어요. <button type="button" className="lra-link" onClick={live.runner.dismissDelay}>계속 기다리기</button></p>}
    {run.variant === 'cancelled' && <p className="lra-note">분석을 취소했어요. 지금까지의 결과와 판단은 그대로예요. 이어서 실행하면 멈춘 단계부터 다시 해요.</p>}
    {baselineRequired && <div className="lra-notice warning" role="status"><CircleAlert size={20} strokeWidth={1.5} aria-hidden />
      <div><strong>프로젝트 기준선이 없어 분석하지 못했어요</strong><p>계약 문서로 기준선을 만든 뒤 다시 시도해 주세요.</p></div>
      <button type="button" className="ut-button secondary sm" onClick={() => { window.location.hash = `/baseline-docs?project=${encodeURIComponent(projectId)}` }}>기준선 설정</button></div>}
    {status === 'waiting' && <p className="lra-note" role="status">최종 확정 대기 · {runReason(run.view?.reason, '담당자 판단과 답변이 끝나면 최종 확정할 수 있어요.')}</p>}
    {status === 'error' && !baselineRequired && <div className="lra-notice danger" role="alert"><CircleAlert size={20} strokeWidth={1.5} aria-hidden />
      <div><strong>AI 분석이 멈췄어요</strong><p>{failure?.text || runReason(run.view?.reason, RUN_FAILED)}</p></div>
      {(!failure || failure.retry) && !workbookChanged && <button type="button" className="ut-button secondary sm" disabled={running || limitReached} onClick={() => setConfirming('resume')}>다시 시도</button>}</div>}
    {limitReached && <p className="lra-error" role="status"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />이 요청은 AI 호출 한도에 도달했어요. 더 실행할 수 없어요. 새 요청으로 검토해 주세요.</p>}
    {blocked && <BlockedNotice message={run.errorDetail!.message} onSettings={onSettings} />}
    {run.errorDetail && !blocked && status !== 'error' && !limitReached && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{run.errorDetail.stageTitle} · {runReason(run.errorDetail.message, RUN_FAILED)}</p>}
    {!blocked && shownSteps.length > 0 && settled && <button type="button" className="lra-steps-toggle" aria-expanded={stepsOpen} onClick={() => setShowSteps((v) => !v)}>
      {stepsOpen ? <ChevronDown size={16} strokeWidth={1.5} aria-hidden /> : <ChevronRight size={16} strokeWidth={1.5} aria-hidden />}
      분석 단계 {shownSteps.length}개 중 {doneCount}개 완료{caution.length ? <span className="lra-steps-caution"> · {caution.join(' · ')}</span> : null}</button>}
    {!blocked && shownSteps.length > 0 && stepsOpen && <ol className="lra-steps">{shownSteps.map((step) => <li key={step.key} className={`is-${step.tone}`}>
      <strong>{step.title}</strong><span className={`ut-badge ${STEP_BADGE[step.badgeVariant]}`}>{step.badgeLabel}</span>
      <p>{stepText(step)}</p>
    </li>)}</ol>}
    {!blocked && run.steps.length > 0 && <button type="button" className="lra-link" onClick={() => setRecord(true)}>진행 기록 보기</button>}
    {record && <ProgressDrawer crNumber={crNumber} state={badge.label} steps={run.steps} reason={stepText} onOpenWorkspace={onOpenWorkspace} onClose={() => setRecord(false)} />}
  </section>
}

/** 실행 전에 서버가 거절한 사전 조건. 단가표가 없으면 기존 설정 화면으로 보낸다 */
function BlockedNotice({ message, onSettings }: { message: string; onSettings?: () => void }) {
  const rateCard = /단가표/.test(message)
  return <div className="lra-notice warning" role="status">
    <CircleAlert size={20} strokeWidth={1.5} aria-hidden />
    <div>
      <strong>{rateCard ? '프로젝트에 유효한 현재 단가표가 없어요' : '분석을 시작하기 전에 확인할 것이 있어요'}</strong>
      <p>{rateCard ? '' : `${message} `}분석은 실행되지 않았고 사용량도 들지 않았어요.</p>
    </div>
    {rateCard && onSettings && <button type="button" className="ut-button secondary sm" onClick={onSettings}>단가표 등록</button>}
  </div>
}

/** 서버 질문 값으로만 나누는 기준 (기존 질문 카드와 같다). 모름으로 넘긴 답은 보완 대상, 최종 확정 전에만 필요한 질문은 분석을 멈추지 않는다 */
const isSupplement = (q: OrchestrationQuestionDto) => q.status === 'resolved' && q.disposition === 'unknown'
const isFinalOnly = (q: OrchestrationQuestionDto) => q.policy?.block_level === 'final_review'
export const questionStops = (q: OrchestrationQuestionDto) => q.status === 'open' && q.blocking !== false && !isFinalOnly(q)
export const isReplyQuestion = (q: Pick<OrchestrationQuestionDto, 'question_id'> & { field?: string | null }) => q.field === 'reply' || q.question_id.startsWith('reply-')
/** 질문에 연결된 항목 (AI 항목 ID 또는 저장 항목 ID로 찾는다) */
export const questionItems = (q: OrchestrationQuestionDto, items: MergedWorkspaceItem[]) =>
  (q.item_ids || []).flatMap((id) => items.filter((i) => i.orchestrationItemId === id || i.requestItemId === id).slice(0, 1))

/** 분석을 멈춘 질문 → 최종 확정 전 질문 → 그 밖의 열린 질문 → 보완할 질문 → 답한 질문 순. 서버 질문을 합치거나 빼지 않고 순서만 정한다 */
const questionRank = (q: OrchestrationQuestionDto) => q.status === 'resolved' ? (isSupplement(q) ? 3 : 4) : isFinalOnly(q) ? 1 : q.blocking !== false ? 0 : 2
export const orderQuestions = (list: OrchestrationQuestionDto[]) => list.map((q, i) => [q, i] as const).sort((a, b) => questionRank(a[0]) - questionRank(b[0]) || a[1] - b[1]).map(([q]) => q)
const KIND_ORDER = ['분석 대기', '최종 확정 전', '회신', '확인 권장', '보완 필요', '답변 완료']
export function questionSummary(list: OrchestrationQuestionDto[]) {
  const labels = list.map((q) => questionKind(q).label)
  return KIND_ORDER.map((k) => [k, labels.filter((l) => l === k).length] as const).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(' · ')
}
/** 질문 종류 배지: 무엇 때문에 답해야 하는지 한 단어로 */
export function questionKind(q: OrchestrationQuestionDto & { field?: string | null }): { label: string; tone: string; priority: boolean } {
  if (isSupplement(q)) return { label: '보완 필요', tone: 'warning', priority: false }
  if (q.status === 'resolved') return { label: '답변 완료', tone: 'success', priority: false }
  if (isFinalOnly(q)) return { label: '최종 확정 전', tone: 'warning', priority: true }
  if (q.blocking !== false) return { label: '분석 대기', tone: 'warning', priority: true }
  return isReplyQuestion(q) ? { label: '회신', tone: 'neutral', priority: false } : { label: '확인 권장', tone: 'neutral', priority: false }
}
/** 제목이 항목 문장을 그대로 쓰면(회신 질문) 항목 이름을 앞에서 뗀다 */
export function questionHeading(q: OrchestrationQuestionDto, name: string | null) {
  const title = questionTitle(q)
  if (!name) return title
  const rest = title.startsWith(name) ? title.slice(name.length).replace(/^\s*[—–:-]\s*/, '').trim() : ''
  return rest || title
}

type QuestionSectionProps = {
  questions: OrchestrationQuestionDto[]; items: MergedWorkspaceItem[]
  onAnswer: (id: string, text: string, disposition: 'provided' | 'unknown') => Promise<void>; onFocusItem: (key: string) => void
  isOpen: (id: string) => boolean | undefined; onToggle: (id: string, open: boolean) => void
}

/** 확인 질문: 먼저 답할 질문(분석 대기·최종 확정 전)을 위에, 그 밖의 열린 질문은 접어 두고, 보완·답변 완료는 한 줄로 묶어 접는다 */
function QuestionSection({ questions, items, onAnswer, onFocusItem, isOpen, onToggle }: QuestionSectionProps) {
  const ordered = orderQuestions(questions)
  const open = ordered.filter((q) => q.status !== 'resolved')
  const done = ordered.filter((q) => q.status === 'resolved')
  const supplements = done.filter(isSupplement).length
  const [showDone, setShowDone] = useState(false)
  const expanded = (q: OrchestrationQuestionDto) => isOpen(q.question_id) ?? q === open[0]
  const card = (q: OrchestrationQuestionDto) => <QuestionCard key={q.question_id} question={q} items={items} onAnswer={onAnswer} onFocusItem={onFocusItem}
    open={expanded(q)} onToggle={() => onToggle(q.question_id, !expanded(q))} />
  return <section className="lra-section" aria-labelledby="lra-questions">
    <div className="lra-section-head"><h2 id="lra-questions">확인 질문 <span>{questions.length}</span></h2><span className="lra-section-meta">{questionSummary(questions)}</span></div>
    {open.length > 0 && <ul className="lra-qlist">{open.map(card)}</ul>}
    {done.length > 0 && <>
      <button type="button" className="lra-qdone-toggle" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
        {showDone ? <ChevronDown size={16} strokeWidth={1.5} aria-hidden /> : <ChevronRight size={16} strokeWidth={1.5} aria-hidden />}
        {supplements === done.length ? `모름·나중에로 저장한 질문 ${done.length}건 · 보완할 수 있어요` : `답한 질문 ${done.length}건${supplements ? ` · 보완 필요 ${supplements}건` : ''}`}</button>
      {showDone && <ul className="lra-qlist">{done.map(card)}</ul>}
    </>}
  </section>
}

type QuestionCardProps = {
  question: OrchestrationQuestionDto & { field?: string | null }; items: MergedWorkspaceItem[]; open: boolean; onToggle: () => void
  onAnswer: (id: string, text: string, disposition: 'provided' | 'unknown') => Promise<void>; onFocusItem: (key: string) => void
}

function QuestionCard({ question, items, open, onToggle, onAnswer, onFocusItem }: QuestionCardProps) {
  const [choice, setChoice] = useState('')
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<{ value: string; disposition: 'provided' | 'unknown' } | null>(null)
  const closePending = useCallback(() => setPending(null), [])
  const linked = questionItems(question, items)
  const name = linked[0] ? itemName(linked[0].text) : null
  const title = questionHeading(question, name)
  const kind = questionKind(question)
  const supplement = isSupplement(question)
  const resolved = question.status === 'resolved' && !supplement
  const stops = questionStops(question)
  const finalOnly = isFinalOnly(question)
  const assumed = question.policy?.assumption_allowed || (!question.policy && question.blocking === false)
  const choices = question.choices ?? []
  const allowText = question.allow_other !== false || !choices.length
  const value = choice || text.trim()
  const submit = (v: string, disposition: 'provided' | 'unknown') => { if (!saving && v.trim()) setPending({ value: v, disposition }) }
  const save = async (v: string, disposition: 'provided' | 'unknown') => {
    setPending(null)
    setSaving(true); setError('')
    try { await onAnswer(question.question_id, v, disposition); setText(''); setChoice('') }
    catch (e) { setError(errorMessage(e)) }
    finally { setSaving(false) }
  }
  const bodyId = `lra-q-body-${question.question_id}`
  return <li id={`lra-q-${question.question_id}`} className={`lra-q${kind.priority ? ' is-priority' : ''}${open ? ' open' : ''}`}>
    <div className="lra-q-head">
      <button type="button" className="lra-q-toggle" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        {open ? <ChevronDown size={16} strokeWidth={1.5} aria-hidden /> : <ChevronRight size={16} strokeWidth={1.5} aria-hidden />}
        <span className="lra-q-title">{title}</span>
      </button>
      <span className="lra-q-meta">
        {name && linked[0] && <button type="button" className="lra-q-item" title={`${linked[0].displayNo} ${linked[0].text} 항목으로 이동`} onClick={() => onFocusItem(linked[0].key)}>{name}</button>}
        <span className={`ut-badge ${question.target === 'client' ? 'brand' : ''}`.trim()}>{question.target === 'client' ? '고객 확인' : '담당자 확인'}</span>
        <span className={`ut-badge ${kind.tone}`}>{kind.label}</span>
      </span>
    </div>
    {open && <div className="lra-q-body" id={bodyId}>
      {question.reason && <p className="lra-q-why">{question.reason}</p>}
      {question.target === 'client' && !resolved && <p className="lra-note">고객에게 받은 답을 적어요. 고객에게 자동으로 보내지 않아요.</p>}
      {(resolved || supplement) && <p className="lra-q-answer"><span>{supplement ? '미확인으로 저장' : '저장한 답'}</span>{question.answer || '모름'}</p>}
      {supplement && <p className="lra-note">{assumed ? '가정을 표시하고 분석을 계속했어요. 지금 보완하면 영향을 받는 분석만 다시 진행해요.' : '확인한 내용을 보완하면 이 질문에 필요한 분석을 이어가요.'}</p>}
      {!resolved && <>
        {choices.length > 0 && <div className="lra-qchoices" role="radiogroup" aria-label="답변 선택">{choices.map((c) => <label key={c} className={choice === c ? 'on' : ''}>
          <input type="radio" name={`lra-q-${question.question_id}`} checked={choice === c} disabled={saving} onChange={() => { setChoice(c); setText('') }} />{c}</label>)}</div>}
        {allowText && <label className="lra-qtext">
          {choices.length > 0 && <span>선택지에 없으면 직접 입력</span>}
          <textarea rows={2} value={text} disabled={saving} placeholder={choices.length ? '직접 입력' : '답을 적어 주세요'} aria-label={`${title} 답변`}
            onChange={(e) => { setText(e.target.value); if (e.target.value) setChoice('') }} />
        </label>}
        <div className="lra-qactions">
          <button type="button" className="ut-button primary sm" disabled={saving || !value} aria-busy={saving} onClick={() => submit(value, 'provided')}>{saving ? '저장 중' : supplement ? '보완 답변 저장' : '답변 저장'}</button>
          {!supplement && <span className="lra-qalt">
            <button type="button" className="lra-link" disabled={saving} title="확인할 수 없는 내용이면 미확인으로 저장해요" onClick={() => submit('모름', 'unknown')}>모름으로 저장</button>
            <button type="button" className="lra-link" disabled={saving} title="지금은 건너뛰고 미확인으로 저장해요. 나중에 보완할 수 있어요" onClick={() => submit('나중에 답변', 'unknown')}>나중에 답하기</button>
          </span>}
        </div>
        {!supplement && <p className="lra-note">모름·나중에 답하기는 둘 다 미확인으로 저장되고, 나중에 보완할 수 있어요.</p>}
        {!supplement && question.assumption_if_unknown && <p className="lra-note">{assumed ? '미확인이면 이렇게 가정하고 분석해요' : '참고 가정(필수 확인을 대신하지 않아요)'} · {question.assumption_if_unknown}</p>}
      </>}
    </div>}
    {pending && <UtModal title={stops ? '답을 저장하고 분석을 이어갈까요?' : '답을 저장할까요?'} width={480} onClose={closePending}
      footer={<>
        <button type="button" className="ut-button secondary" onClick={closePending}>취소</button>
        <button type="button" className="ut-button primary" onClick={() => void save(pending.value, pending.disposition)}>{stops ? '저장하고 이어서 분석' : '저장'}</button>
      </>}>
      <p className="lra-dialog-text">{pending.disposition === 'unknown' ? `미확인(${pending.value})으로 저장해요.` : `“${pending.value}”로 저장해요.`} {stops ? '저장하면 멈춘 단계부터 분석이 이어져요.' : finalOnly ? '분석은 계속되고, 최종 확정 전에 이 답을 확인해요.' : isReplyQuestion(question) ? '고객 회신 초안에 반영돼요. 고객에게 자동으로 보내지 않아요.' : '저장 뒤 서버가 남은 분석 단계를 이어갈 수 있어요.'}</p>
      <p className="lra-dialog-text">분석이 이어지면 실제 AI를 호출해 사용량이 들어요.</p>
    </UtModal>}
    {error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{error} 입력한 답은 그대로 있어요.</p>}
  </li>
}

type ItemRowProps = {
  item: MergedWorkspaceItem; judgments: Judgments; open: boolean; checked: boolean; menuOpen: boolean
  onToggle: () => void; onCheck: (on: boolean) => void; onMenu: (trigger: HTMLElement) => void
  onJudge: (id: string, choice: PmScopeChoice, reason: string, evidenceIds: string[]) => Promise<void>; onOpenDocument: (ref: DocumentRef) => Promise<string | null>
}

/** 체크는 다중 선택, 제목은 상세 펼침, 행 끝 [처리]는 대응 메뉴. 상태는 담당자 판단을 앞세우고 AI 제안은 제목 옆에 따로 둔다 */
function ItemRow({ item, judgments, open, checked, menuOpen, onToggle, onCheck, onMenu, onJudge, onOpenDocument }: ItemRowProps) {
  const [docError, setDocError] = useState('')
  const history = item.requestItemId ? judgments[item.requestItemId] ?? [] : []
  const latest = history[0]
  const [choice, setChoice] = useState<PmScopeChoice | ''>('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const ai = aiScopeText(item.aiLabel)
  const nonScope = nonScopeLabel(item)
  const save = async () => {
    if (!choice || !item.requestItemId || saving) return
    setSaving(true); setError('')
    try { await onJudge(item.requestItemId, choice, reason, item.evidences.map((e) => e.id)); setChoice(''); setReason('') }
    catch (e) { setError(errorMessage(e)) }
    finally { setSaving(false) }
  }
  const status = latest ? { tone: SCOPE_TONE[latest.scopeStatus], label: `확정 · ${PM_SCOPE_LABELS[latest.scopeStatus]}` }
    : nonScope ? { tone: 'neutral', label: '범위 판정 대상 아님' } : { tone: 'warning', label: '판단 필요' }
  return <>
    <tr className={checked ? 'selected' : ''}>
      <td><Checkbox checked={checked} label={`${item.displayNo} 선택`} onChange={onCheck} /></td>
      <td><button type="button" className="ut-icon-button" aria-expanded={open} aria-label={`${item.displayNo} 상세 ${open ? '접기' : '펼치기'}`} onClick={onToggle}>
        {open ? <ChevronDown size={18} strokeWidth={1.5} /> : <ChevronRight size={18} strokeWidth={1.5} />}</button></td>
      <td className="utr-no">{item.displayNo}</td>
      <td><span className="lra-title-cell">
        <button type="button" className="utr-item-title" aria-expanded={open} onClick={onToggle}>{item.text}</button>
        {nonScope ? <span className="ut-badge neutral" title="범위 판정 대상이 아니에요">{nonScope}</span>
          : <span className={`ut-badge ${item.aiLabel ? SCOPE_TONE[item.aiLabel] : 'neutral'}`} title="AI 제안">AI · {ai.main}{ai.tag ? ` · ${ai.tag}` : ''}</span>}
      </span></td>
      <td><span className={`ut-badge ${status.tone}`}>{status.label}</span></td>
      <td className="end"><button type="button" className="ut-button ghost sm" aria-haspopup="menu" aria-expanded={menuOpen} onClick={(e) => onMenu(e.currentTarget)}>
        처리<ChevronDown size={16} strokeWidth={1.5} /></button></td>
    </tr>
    {open && <tr className="utr-detail-row"><td colSpan={6}><div className="utr-detail lra-item-body">
      <dl>
        <dt>AI 범위 제안</dt><dd>{nonScope ? `${nonScope} 항목이라 AI가 범위를 판정하지 않았어요. 필요하면 담당자가 직접 판단할 수 있어요.` : <>{ai.main} · {ai.sub}{item.aiLabel === 'APPROVED_CHANGE' ? ' · 이미 승인된 변경이라 다시 청구하지 않아요' : ''}{item.rationale ? ` · ${item.rationale}` : ''}</>}</dd>
        {item.missingInfo.length > 0 && <><dt>부족한 정보</dt><dd>{item.missingInfo.join(' · ')}</dd></>}
        {item.uncertainties.length > 0 && <><dt>불확실한 점</dt><dd>{item.uncertainties.join(' · ')}</dd></>}
        <dt>계약 근거 {item.evidences.length}</dt>
        <dd>{item.evidences.length ? <ul className="lra-evidence">{item.evidences.map((e) => <li key={e.id}>
          <strong>{e.documentLabel} {e.versionLabel}{e.pageNumber ? ` ${e.pageNumber}쪽` : ''}{e.sectionLabel ? ` · ${e.sectionLabel}` : ''}</strong>
          {e.quote && <q>{e.quote}</q>}{!e.verified && <span className="ut-badge warning">원문 대조 전</span>}
          {canOpenDocument(e) && <button type="button" className="lra-link" onClick={() => void onOpenDocument(e).then((message) => setDocError(message || ''))}>원본 열기</button>}
        </li>)}</ul> : '연결된 근거가 없어요.'}
          {docError && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{docError}</p>}</dd>
      </dl>
      {item.requestItemId ? <fieldset className="lra-judge" id={`lra-judge-${item.key}`} disabled={saving}>
        <legend>담당자 범위 판단</legend>
        <div className="lra-choices" role="radiogroup" aria-label={`${item.displayNo} 범위 판단`}>{CHOICES.map((c) => <label key={c}>
          <input type="radio" name={`lra-${item.key}`} checked={choice === c} onChange={() => setChoice(c)} />{PM_SCOPE_LABELS[c]}</label>)}</div>
        <textarea rows={2} value={reason} placeholder="판단 이유 (이력에 남아요)" aria-label="판단 이유" onChange={(e) => setReason(e.target.value)} />
        <button type="button" className="ut-button primary sm" disabled={!choice || saving} aria-busy={saving} onClick={() => void save()}>{saving ? '저장 중' : '판단 저장'}</button>
        <p className="lra-note">여기서는 범위 판단만 저장해요. 단순 이행·무상 지원·추가 비용 협의 같은 업무 대응은 아직 저장하지 않아요.</p>
        {error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />판단을 저장하지 못했어요. {error} 고른 값은 그대로 있어요.</p>}
      </fieldset> : <p className="lra-note">항목 저장이 끝나면 판단할 수 있어요.</p>}
      {history.length > 0 && <ol className="lra-history" aria-label="판단 이력">{history.map((h) => <li key={h.pmJudgmentId}>
        {when(h.judgedAt)} · v{h.version} · {PM_SCOPE_LABELS[h.scopeStatus]}{h.judgmentReason ? ` · ${h.judgmentReason}` : ''}</li>)}</ol>}
    </div></td></tr>}
  </>
}

/** 요청의 판단 이력 (항목별 이력을 시간순으로 모은다). 서버 이력만 보이고 저장 전 선택은 넣지 않는다 */
function JudgmentHistory({ items, judgments }: { items: MergedWorkspaceItem[]; judgments: Judgments }) {
  const rows = items.flatMap((item) => (item.requestItemId ? judgments[item.requestItemId] ?? [] : []).map((h) => ({ ...h, no: item.displayNo })))
    .sort((a, b) => Date.parse(b.judgedAt) - Date.parse(a.judgedAt))
  return <section className="utr-history" aria-label="판단 이력" id="lra-history">
    <div className="utr-section-head"><h2>판단 이력 <span>{rows.length}</span></h2></div>
    {rows.length ? <ol className="utr-history-list">{rows.map((h) => <li key={h.pmJudgmentId}>
      <span className="utr-meta">{when(h.judgedAt)}</span>
      <span><strong>{h.no} · {PM_SCOPE_LABELS[h.scopeStatus]} · v{h.version}</strong>{h.judgmentReason && <small>이유: {h.judgmentReason}</small>}</span>
      <span className="utr-meta">담당자 판단</span>
    </li>)}</ol> : <p className="utr-empty-line">아직 이 요청에서 남긴 판단이 없어요.</p>}
  </section>
}

function ChatPanel({ projectId, requestId, onClose }: { projectId: string; requestId: string; onClose: () => void }) {
  const chat = useRequestChat(projectId, requestId)
  const [draft, setDraft] = useState('')
  const [docError, setDocError] = useState('')
  const send = () => {
    if (!draft.trim() || chat.sending) return
    void chat.send(draft.trim())
    setDraft('')
  }
  return <aside className="ut-workspace lra-chat" aria-label="AI 어시스턴트">
    <header><div className="lra-chat-title"><h2>AI 어시스턴트</h2><button type="button" className="ut-icon-button" aria-label="AI 어시스턴트 닫기" onClick={onClose}><X size={20} strokeWidth={1.5} /></button></div><p>이 요청의 분석 결과와 계약 문서를 근거로 답해요. 대화는 항목별이 아니라 이 요청 하나로 이어져요. 고객에게 보내지 않아요.</p></header>
    <ol className="lra-messages" aria-live="polite">
      {chat.loading && <li className="lra-note">대화를 불러오는 중이에요.</li>}
      {chat.messages.map((m) => <li key={m.messageId} className={m.role === 'USER' ? 'is-user' : 'is-ai'}>
        <p>{m.content}</p>
        {m.citations.length > 0 && <ul className="lra-cites">{m.citations.map((c, i) => <li key={`${m.messageId}-${i}`} className="ut-badge">
          {canOpenDocument(c) ? <button type="button" title="원본 열기" onClick={() => void openDocument(projectId, c).then((message) => setDocError(message || ''))}>{c.documentTitle || c.sourceType}{c.pageNumber ? ` ${c.pageNumber}쪽` : ''}</button>
            : <>{c.documentTitle || c.sourceType}{c.pageNumber ? ` ${c.pageNumber}쪽` : ''}</>}</li>)}</ul>}
      </li>)}
      {chat.sending && <li className="is-ai lra-note">답을 만들고 있어요.</li>}
    </ol>
    {docError && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{docError}</p>}
    {chat.error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{chat.error}{chat.canRetry && <button type="button" className="lra-link" onClick={chat.retry}>다시 보내기</button>}</p>}
    <div className="lra-composer">
      <textarea rows={3} value={draft} placeholder="이 요청에 대해 물어보세요" aria-label="AI에게 질문"
        onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
      <button type="button" className="ut-icon-button" aria-label="보내기" disabled={!draft.trim() || chat.sending} onClick={send}><Send size={20} strokeWidth={1.5} /></button>
    </div>
    <p className="lra-note">AI가 정리한 내용이에요. 범위 판단과 업무 확정은 담당자가 해요.</p>
  </aside>
}

const ROLE_NAMES: Record<string, string> = { PM: '기획·PM', UX: '디자인', FE: '프론트엔드', BE: '백엔드', QA: 'QA' }
const won = (value: number | null | undefined) => value == null ? null : `₩${Math.round(Number(value)).toLocaleString('ko-KR')}`

/** 영향 산정(Agent 3) 결과 읽기. 산정 실행·공수 편집은 기존 영향 산정 화면에서 한다. 원가·마진은 서버가 권한 있는 사람에게만 값을 준다 */
function ImpactSection({ impact, estimate, view, items, onOpenImpact, canEdit, onEdit }: {
  impact: workflow.ImpactStatusDto | null; estimate: workflow.EstimateSummaryDto | null; view: workflow.OrchestrationView | null | undefined
  items: MergedWorkspaceItem[]; onOpenImpact?: () => void; canEdit: boolean; onEdit: () => void
}) {
  const lines = estimate?.lines ?? []
  const result = workflow.resolveEffectiveImpactResultStatus(impact, view ?? null)
  if (!lines.length && !impact?.analysisStatus && !result) return null
  const noOf = (id: string) => items.find((item) => item.requestItemId === id)?.displayNo
  const summary = impact?.analysisStatus === 'FAILED' ? '영향 산정에 실패했어요. 기존 영향 산정 화면에서 다시 시도할 수 있어요.'
    : result === 'NOT_REQUIRED' ? workflow.notRequiredEstimateMessage(workflow.resolveNotRequiredEstimateReason(view ?? null, { hasConditionalSwitch: false }), { actionAvailable: false })
    : result === 'NEEDS_INPUT' ? '산정에 필요한 정보가 부족해요.'
    : lines.length ? '계약 범위 밖 요청에 대한 추가 작업과 비용이에요.' : '아직 산정한 작업이 없어요.'
  return <section className="lra-section" aria-labelledby="lra-impact">
    <div className="lra-section-head">
      <h2 id="lra-impact">영향 산정 <span>{lines.length}</span></h2>
      {lines.length > 0 && <button type="button" className="ut-button secondary sm" disabled={!canEdit} title={canEdit ? undefined : '확정된 검토 버전은 공수를 바꿀 수 없어요'} onClick={onEdit}>공수 편집</button>}
      {onOpenImpact && <button type="button" className="ut-button ghost sm" onClick={onOpenImpact}>영향·견적 상세 보기</button>}
      <p>{summary}</p>
    </div>
    {lines.length > 0 && <>
      <dl className="lra-impact-summary">
        <div><dt>추가 공수</dt><dd>{estimate?.totalMd == null ? '-' : `${Number(estimate.totalMd).toFixed(1)} MD`}</dd></div>
        <div><dt>예상 금액 (VAT 별도)</dt><dd>{won(estimate?.totalPrice) ?? '-'}</dd></div>
        <div><dt>원가</dt><dd>{won(estimate?.totalCost) ?? '볼 권한 없음'}</dd></div>
        <div><dt>마진</dt><dd>{estimate?.margin == null ? '볼 권한 없음' : `${(Number(estimate.margin) * 100).toFixed(1)}%`}</dd></div>
      </dl>
      {Object.keys(estimate?.mdByRole ?? {}).length > 0 && <p className="lra-note">{Object.entries(estimate!.mdByRole!).map(([role, md]) => `${ROLE_NAMES[role] || role} ${Number(md).toFixed(1)}`).join(' · ')} MD · VAT 별도</p>}
      <div className="ut-table-wrap"><table className="ut-table lra-impact-table">
        <thead><tr><th>작업</th><th>직군</th><th className="num">공수 MD</th><th className="num">금액 원</th><th>항목</th></tr></thead>
        <tbody>{lines.map((line) => <tr key={line.estimateLineId}>
          <td>{line.task}</td><td>{ROLE_NAMES[line.jobRoleCode] || line.jobRoleCode}</td>
          <td className="num">{Number(line.estimatedMd).toFixed(1)}</td><td className="num">{Math.round(Number(line.sellingAmount)).toLocaleString('ko-KR')}</td>
          <td>{(line.itemIds?.length ? line.itemIds : [line.requestItemId]).map((id) => noOf(id) || '-').join(', ')}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="lra-note">원가와 마진은 내부 검토용이고 고객에게 보이지 않아요.</p>
    </>}
  </section>
}

const QUOTE_STATUS: Record<string, { label: string; tone: string }> = { DRAFT: { label: '작성 중', tone: 'brand' }, DELIVERED: { label: '고객 전달', tone: 'success' } }

/** 견적(제안) 버전과 전달·고객 응답 이력 읽기. 작성·내부 확인·전달·응답 기록은 기존 작업 화면에서 한다 */
function QuoteSection({ quotes, onOpen, writeBlock, onCreate, onRetry }: { quotes: LiveQuotes | null; onOpen: (proposalVersionId: string) => void; writeBlock: string; onCreate: () => void; onRetry: () => void }) {
  if (!quotes) return null
  const versions = quotes.status === 'ready' ? [...quotes.versions].sort((a, b) => b.versionNo - a.versionNo) : []
  const history = quotes.status === 'ready' ? [...quotes.history].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)).slice(0, 5) : []
  return <section className="lra-section" aria-labelledby="lra-quote">
    <div className="lra-section-head">
      <h2 id="lra-quote">견적·합의 <span>{versions.length || ''}</span></h2>
      {quotes.status === 'ready' && !quotes.versions.length && <button type="button" className="ut-button secondary sm" disabled={!!writeBlock} title={writeBlock || undefined} onClick={onCreate}>견적 만들기</button>}
      <p>견적은 고객에게 자동으로 보내지 않아요. 버전을 열어 내부 확인, 전달·응답을 기록해요. 합의는 고객 응답을 기록할 때만 남아요.</p>
    </div>
    {quotes.status === 'error' ? <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />견적을 불러오지 못했어요. {quotes.message}<button type="button" className="lra-link" onClick={onRetry}>다시 불러오기</button></p>
      : !versions.length ? <p className="lra-empty">{writeBlock ? `아직 만든 견적이 없어요. ${writeBlock}` : '아직 만든 견적이 없어요. 견적 만들기로 초안을 만들어요.'}</p>
      : <>
        <div className="ut-table-wrap"><table className="ut-table lra-impact-table">
          <thead><tr><th>버전</th><th>견적</th><th>상태</th><th className="num">금액</th><th>만든 때</th><th><span className="utr-sr-only">열기</span></th></tr></thead>
          <tbody>{versions.map((v) => <tr key={v.proposalVersionId}>
            <td>v{v.versionNo}</td><td>{v.registrationDetails?.title || v.proposalText.split('\n')[0] || '제목 없음'}</td>
            <td><span className={`ut-badge ${QUOTE_STATUS[v.status]?.tone || 'neutral'}`}>{QUOTE_STATUS[v.status]?.label || v.status}</span></td>
            <td className="num">{quoteWon(v.proposedAmount, v.currency)}</td><td>{when(v.createdAt)}</td>
            <td><button type="button" className="ut-button secondary sm" onClick={() => onOpen(v.proposalVersionId)}>열기</button></td>
          </tr>)}</tbody>
        </table></div>
        {history.length > 0 && <ol className="lra-history" aria-label="견적·합의 이력">{history.map((h) => <li key={`${h.type}-${h.referenceId}-${h.occurredAt}`}>{when(h.occurredAt)} · {h.summary}</li>)}</ol>}
      </>}
  </section>
}
