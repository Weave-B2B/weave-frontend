/* 새 디자인 요청 분석 (실서비스). 로그인 뒤 'AI 작업 및 판단' 자리에서 전환 스위치가 켜졌을 때만 열린다.
 * 원문 → AI 실행 상태(Agent 1·2·3·총괄) → PM 확인 질문 → 항목별 AI 범위 제안·계약 근거 → 담당자 판단 저장·이력, 오른쪽은 요청별 AI 채팅.
 * AI 제안과 담당자 판단을 나눠 보이고, 고객에게 보내거나 계약·청구를 바꾸는 동작은 없다 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { markChangeRequestViewed } from '../requests/api/changeRequests'
import { ChevronDown, ChevronRight, ChevronUp, CircleAlert, FolderOpen, Inbox as InboxIcon, Mail, Sparkles } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import { aiScopeText, channelKorean, type MergedWorkspaceItem } from '../ai-workspace/ai-task/workspaceItem'
import { PM_SCOPE_LABELS, type PmScopeChoice } from '../ai-workspace/ai-task/AiTaskOverlays'
import * as workflow from '../ai-workspace/api/workflow'
import { isScopeTarget } from '../ai-workspace/itemScope'
import type { ExecutionStepItem, OrchestrationScreenVariant } from '../ai-workspace/ai-task/orchestrationTypes'
import { UtModal, UtState } from '../../demo/ut56/ui'
import { Checkbox } from '../../demo/ut56/requests/Checkbox'
import { AppFrame } from '../../layouts/AppLayout'
import { AppGnb } from '../../layouts/ProjectLayout'
import { useLiveRequestAnalysis, type Judgments, type LiveQuotes } from './useLiveRequestAnalysis'
import { canOpenDocument, openDocument, type DocumentRef } from './openDocument'
import { LiveInbox } from './LiveInbox'
import { getLiveUi, patchLiveUi, useLiveUi } from './liveUi'
import { FROZEN_JUDGE_BLOCK, ItemActionMenu, STRATEGY_NOTE, UNSAVED_ITEM_BLOCK, type ItemMenuAction, type ProcessMenuState } from './ItemActionMenu'
import { QuoteLive, quoteWon } from './QuoteLive'
import { QuoteEditor, quoteWriteBlock } from './QuoteEditor'
import { FinalReview, FinalReviewActions, finalReviewBlock, useFinalReview } from './FinalReview'
import { IntakeNotice, RequestMenu } from './RequestActions'
import { ReplyDraft, type MailOpen } from './ReplyDraft'
import { RequestBins, type RequestBin } from './RequestBins'
import { AssistantPanel, questionOpenKey } from './AssistantPanel'
import { isFinalOnly, isReplyQuestion, questionHeading, questionItems, questionStops } from './questionModel'
import { ItemEditor } from './ItemEditor'
import { QuestionDrafts } from './QuestionDrafts'
import { EffortEditor } from './EffortEditor'
import { RequestAttachments } from '../requests/requestAttachments'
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
  /** 선택한 항목을 순서대로 판단하는 중이면 남은 항목 키(첫 번째가 지금 항목)와 처음 개수 */
  const [queue, setQueue] = useState<{ keys: string[]; total: number } | null>(null)
  const [notice, setNotice] = useState<{ tone: 'saving' | 'ok' | 'error'; text: string; retry?: () => void } | null>(null)
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [editingItems, setEditingItems] = useState(false)
  const [editingEffort, setEditingEffort] = useState(false)
  const [creatingQuote, setCreatingQuote] = useState(false)
  const [askAnalyze, setAskAnalyze] = useState(0)
  const [mail, setMail] = useState<MailOpen | null>(null)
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
  // 견적 화면은 주소(…&quote=<견적 버전 ID>)로 연다: 뒤로·앞으로 가기, 새로고침, 다른 요청에서 돌아오기가 같은 화면을 연다.
  // 수신함에서 요청을 고르면 주소에 quote가 없으므로 언제나 원본 요청이 열린다
  const [quoteParam, setQuoteParam] = useState(readQuoteParam)
  useEffect(() => { const sync = () => setQuoteParam(readQuoteParam()); window.addEventListener('hashchange', sync); return () => window.removeEventListener('hashchange', sync) }, [])
  const openQuote = useCallback((id: string, replace = false) => {
    const next = quoteHash(id)
    if (replace) { window.history.replaceState(window.history.state, '', next); setQuoteParam(id) } else window.location.hash = next.slice(1)
  }, [])
  // 제안·합의 목록에서 견적을 골라 온 경우: 한 번만 견적 화면으로 바꾼다 (뒤로 가기는 목록으로)
  useEffect(() => {
    const intent = getLiveUi().quoteIntent[requestId]
    if (!intent) return
    patchLiveUi((u) => { const quoteIntent = { ...u.quoteIntent }; delete quoteIntent[requestId]; return { quoteIntent } })
    openQuote(intent, true)
  }, [requestId, openQuote])
  const quoteOpen = live.quotes?.status === 'ready' && live.quotes.versions.some((q) => q.proposalVersionId === quoteParam) ? quoteParam : ''
  const quoteMissing = !!quoteParam && live.quotes?.status === 'ready' && !quoteOpen
  const quoteVersionOf = (id: string) => live.quotes?.status === 'ready' ? live.quotes.versions.find((q) => q.proposalVersionId === id)?.versionNo ?? null : null
  const kind = ui.kinds?.[requestId]
  const mailLabel = kind === 'INQUIRY' ? '답변 메일 작성' : '메일 답장'
  const openMail = (purpose: MailOpen['purpose'], prefill?: string) => { setMenu(null); setMail({ purpose, prefill }) }
  const loaded = live.load.status === 'ready'
  // 기존 AI 작업 화면처럼 연 요청을 읽음으로 바꾼다 (신규 표시·사이드바 숫자에서 빠진다)
  useEffect(() => { if (loaded) markChangeRequestViewed(projectId, requestId).catch(() => undefined) }, [loaded, projectId, requestId])
  const judgmentsLoaded = Object.keys(live.judgments).length > 0
  /** 확정(동결)된 검토 버전은 서버가 판단 저장·항목 편집을 받지 않는다 */
  const frozen = !!live.review && live.review.reviewStatus !== 'DRAFT'
  /** 범위 판단 대상: 최종 확정 조건·기존 화면과 같은 규칙(항목 유형·의도, 이전 기준 문의 항목은 판단을 남긴 경우만) */
  const reviewItemOf = (item: MergedWorkspaceItem) => live.review?.items.find((r) => r.requestItemId === item.requestItemId)
  const isTarget = (item: MergedWorkspaceItem) => { const r = reviewItemOf(item); return r ? isScopeTarget(r.itemType, r.intent, !!live.judgments[r.requestItemId]?.length) : !nonScopeLabel(item) }
  const judgeBlockOf = (item: MergedWorkspaceItem | undefined) => !item?.requestItemId ? UNSAVED_ITEM_BLOCK : frozen ? FROZEN_JUDGE_BLOCK : ''
  const latestOf = (item: MergedWorkspaceItem | undefined) => (item?.requestItemId ? live.judgments[item.requestItemId]?.[0] : undefined)
  // 마지막 분석 뒤에 저장한 판단이 있으면 아직 산정·최종 검토에 반영되지 않았다 (서버는 다시 분석할 때 확정 판단을 읽는다)
  const lastRunAt = Math.max(0, Date.parse(live.run.view?.runCreatedAt || '') || 0, ...Object.values(live.run.view?.latestProgressByStage ?? {}).map((e) => Date.parse(e.occurredAt) || 0))
  const lastJudgedAt = Math.max(0, ...Object.values(live.judgments).map((list) => Date.parse(list?.[0]?.judgedAt || '') || 0))
  const latestScope: NextStepInput['latestScope'] = Object.fromEntries(Object.entries(live.judgments).map(([id, list]) => [id, [...(list || [])].sort((a, b) => b.version - a.version)[0]?.scopeStatus]))
  const stepInput: NextStepInput = {
    runStatus: live.run.view?.status ?? null, runBusy: live.run.busy, hasRun: !!live.run.view?.runId,
    failureText: live.run.view?.status === 'error' ? runReason(live.run.view.reason, RUN_FAILED) : null,
    holdReason: live.run.view?.status === 'waiting' ? runReason(live.run.view.reason, '') || null : null,
    needsReanalysis: live.request?.needsReanalysis === true, judgedAfterRun: lastJudgedAt > 0 && lastJudgedAt > lastRunAt, frozen,
    items: items.map((i) => ({ key: i.key, scopeTarget: isTarget(i), requestItemId: i.requestItemId ?? null, displayNo: i.displayNo, name: itemName(i.text), noEvidence: !!i.aiLabel && i.evidences.length === 0 })),
    latestScope, judgmentsLoaded,
    questions: live.questions.filter((q) => q.status === 'open').map((q) => ({ id: q.question_id, blocking: questionStops(q), finalOnly: isFinalOnly(q),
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
  /** AI 어시스턴트를 열어 확인 질문으로 보낸다: 대화 탭 → 그 질문의 대상 항목 맥락 → 질문 펼침 → 답변 입력에 초점 */
  const openQuestion = (questionId?: string) => {
    const question = live.questions.find((q) => q.question_id === questionId) ?? live.questions[0]
    const linked = question ? questionItems(question, items) : []
    patchLiveUi((u) => ({ aiOpen: true, inboxOpen: false, aiTab: 'chat',
      target: linked.length && !linked.some((i) => i.key === u.target[requestId]) ? { ...u.target, [requestId]: linked[0].key } : u.target,
      expanded: question ? { ...u.expanded, [questionOpenKey(requestId, question.question_id)]: true } : u.expanded }))
    if (!question) return
    setTimeout(() => {
      const card = document.getElementById(`lra-q-${question.question_id}`)
      card?.scrollIntoView({ block: 'center' })
      card?.querySelector<HTMLElement>('input, textarea')?.focus()
    }, 80)
  }
  const openRuns = () => patchLiveUi(() => ({ aiOpen: true, inboxOpen: false, aiTab: 'runs' }))
  const scrollTo = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  const runStep = (action: NextAction, itemKey?: string) => {
    if (action === 'start') setAskAnalyze((n) => n + 1)
    else if (action === 'run') { if (live.run.view?.status === 'error' || !live.run.view) scrollTo('lra-run'); else openRuns() }
    else if (action === 'questions') openQuestion(itemKey)
    else if (action === 'judge' && itemKey) goJudge(itemKey)
    else if (action === 'reanalyze') setAskAnalyze((n) => n + 1)
    else if (action === 'ask-customer') openMail('reply', customerAsk(items.filter((i) => isTarget(i) && latestOf(i)?.scopeStatus === 'UNCLEAR')))
    else if (action === 'final') { patchLiveUi((u) => ({ target: { ...u.target, [requestId]: FINAL_TARGET } })); scrollTo('lra-final') }
    else if (action === 'impact') scrollTo('lra-impact')
    else if (action === 'quote-create') setCreatingQuote(true)
    else if (action === 'quote' && live.quotes?.status === 'ready') { const latest = [...live.quotes.versions].sort((a, b) => b.versionNo - a.versionNo)[0]; if (latest) openQuote(latest.proposalVersionId) }
    else if (action === 'history') scrollTo('lra-history')
  }

  const say = (next: typeof notice) => {
    clearTimeout(noticeTimer.current)
    setNotice(next)
    if (next?.tone === 'ok') noticeTimer.current = setTimeout(() => setNotice(null), 6000)
  }
  useEffect(() => () => clearTimeout(noticeTimer.current), [])
  /** 판단을 저장한 뒤: 순서대로 판단 중이면 다음 항목으로 보낸다 */
  const afterJudged = (key: string) => {
    if (!queue || !queue.keys.includes(key)) return
    const keys = queue.keys.filter((k) => k !== key)
    if (keys.length) { setQueue({ keys, total: queue.total }); goJudge(keys[0]) }
    else { setQueue(null); say({ tone: 'ok', text: `선택한 ${queue.total}개 항목을 모두 봤어요. 맨 위에서 다음 할 일을 확인해 주세요.` }) }
  }
  /** [처리] 메뉴에서 고른 범위 판단을 바로 저장한다 (기존 AI 작업 화면의 항목 메뉴와 같은 동작). 이유는 비워 둔다 */
  const quickJudge = async (key: string, choice: PmScopeChoice) => {
    const item = items.find((i) => i.key === key)
    if (!item?.requestItemId) return
    const name = itemName(item.text)
    say({ tone: 'saving', text: `${name} 판단을 저장하고 있어요.` })
    try {
      await live.judge(item.requestItemId, choice, '', item.evidences.map((e) => e.id))
      say({ tone: 'ok', text: `저장했어요 · ${name} · ${PM_SCOPE_LABELS[choice]}` })
      afterJudged(key)
    } catch (e) { say({ tone: 'error', text: `${name} 판단을 저장하지 못했어요. ${errorMessage(e)}`, retry: () => void quickJudge(key, choice) }) }
  }
  /** 선택한 항목을 위에서부터 하나씩 판단한다. 저장은 항목마다 담당자가 직접 한다 */
  const startQueue = (keys: string[]) => {
    const ordered = items.filter((i) => keys.includes(i.key) && !judgeBlockOf(i)).map((i) => i.key)
    if (!ordered.length) return
    setSelection([])
    if (ordered.length > 1) setQueue({ keys: ordered, total: ordered.length })
    goJudge(ordered[0])
  }
  const skipQueue = () => { if (queue) { const keys = queue.keys.slice(1); if (keys.length) { setQueue({ keys, total: queue.total }); goJudge(keys[0]) } else setQueue(null) } }
  const showItem = (key: string) => {
    patchLiveUi((u) => ({ target: { ...u.target, [requestId]: key }, expanded: { ...u.expanded, [at(key)]: true } }))
    requestAnimationFrame(() => document.getElementById(`lra-row-${key}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }
  const openQuestionsOf = (item: MergedWorkspaceItem) => live.questions.filter((q) => q.status === 'open' && questionItems(q, items).includes(item))
  const menuItem = menu ? items.find((i) => i.key === menu.key) : undefined
  const selectable = selection.filter((key) => !judgeBlockOf(items.find((i) => i.key === key)))
  const onMenuAction = (action: ItemMenuAction) => {
    const key = menu?.key
    closeMenu()
    if (!key || !menuItem) return
    if (action.id === 'pick') void quickJudge(key, action.choice)
    else if (action.id === 'reason') goJudge(key)
    else if (action.id === 'detail') showItem(key)
    else if (action.id === 'question') { const q = openQuestionsOf(menuItem)[0]; if (q) openQuestion(q.question_id) }
    else if (action.id === 'ask-customer') openMail('reply', customerAsk([menuItem]))
    else if (action.id === 'history') { showItem(key); requestAnimationFrame(() => document.getElementById(`lra-history-${key}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })) }
  }
  /** 지금 항목 다음에 판단할 항목 (판단 전인 항목 먼저) */
  const nextPending = (key: string) => {
    const counts = itemCounts({ ...stepInput, latestScope: { ...latestScope } })
    return counts.pending.find((i) => i.key !== key) ?? null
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
        onSelect={openQuote} onChanged={live.reloadQuotes} onBack={() => openQuote('')} onSendMail={() => openMail('quote')} />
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
                {live.request && <button type="button" className="ut-button secondary sm lra-mail-open" onClick={() => openMail('reply')}><Mail size={16} strokeWidth={1.5} aria-hidden />{mailLabel}</button>}
                <button type="button" className={`utr-ai-toggle${ui.aiOpen ? ' on' : ''}`} aria-pressed={ui.aiOpen} onClick={() => patchLiveUi((u) => (u.aiOpen ? { aiOpen: false } : { aiOpen: true, inboxOpen: false }))}>
                  <Sparkles size={18} strokeWidth={1.5} />AI{live.questions.length > 0 && <span className="utr-count" aria-label={`확인 질문 ${live.questions.length}건`}>{live.questions.length}</span>}
                </button>
                <RequestMenu projectId={projectId} requestId={requestId} crNumber={live.request?.crNumber || '이 요청'} onRemoved={onBack} onUseLegacy={props.onUseLegacy}
                  onEditItems={live.review ? () => setEditingItems(true) : undefined} editItemsBlock={live.review && live.review.reviewStatus !== 'DRAFT' ? '확정된 검토 버전은 항목을 바꿀 수 없어요' : ''}
                  onReplyMail={live.request ? () => openMail('reply') : undefined} onBin={setBin} />
              </header>

              {live.load.status === 'ready' && <NextStepPanel step={step} onAction={runStep} />}
              {quoteMissing && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />주소의 견적 버전을 이 요청에서 찾지 못해 요청 화면을 열었어요.
                <button type="button" className="lra-link" onClick={() => openQuote('', true)}>알림 닫기</button></p>}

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
              <RunPanel live={live} crNumber={live.request?.crNumber || '이 요청'} projectId={projectId} onSettings={props.onSettings} askAnalyze={askAnalyze} onOpenRuns={openRuns} />
              {finalOpen && <FinalReview state={final} review={live.review} judgments={live.judgments} canApprove={props.canApprove === true}
                crNumber={live.request?.crNumber || '이 요청'} itemNo={itemNo} amount={live.estimate?.supplyAmount != null ? quoteWon(live.estimate.supplyAmount, live.estimate.currency || 'KRW') : null}
                onFocusItem={(id) => { const key = items.find((i) => i.requestItemId === id)?.key; if (key) goJudge(key) }} />}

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
                  <tbody>{items.map((item) => { const next = queue ? null : nextPending(item.key); return <ItemRow key={item.key} item={item} judgments={live.judgments} onJudge={live.judge}
                    open={!!ui.expanded[at(item.key)]} onToggle={() => patchLiveUi((u) => ({ expanded: { ...u.expanded, [at(item.key)]: !u.expanded[at(item.key)] }, target: u.expanded[at(item.key)] ? u.target : { ...u.target, [requestId]: item.key } }))}
                    target={isTarget(item)} questionCount={openQuestionsOf(item).length} onQuestions={() => openQuestion(openQuestionsOf(item)[0]?.question_id)}
                    checked={selection.includes(item.key)} onCheck={(on) => setSelection(on ? [...selection, item.key] : selection.filter((k) => k !== item.key))}
                    menuOpen={menu?.from === 'row' && menu.key === item.key}
                    onMenu={(trigger) => setMenu({ key: item.key, from: 'row', trigger })}
                    judgeBlock={judgeBlockOf(item)} onSaved={() => afterJudged(item.key)}
                    nextLabel={next ? `다음 항목 판단하기 · ${next.name}` : queue ? '' : '다음 할 일 보기'}
                    onNext={() => next ? goJudge(next.key) : document.getElementById('lra-next-title')?.scrollIntoView({ block: 'center', behavior: 'smooth' })}
                    onOpenDocument={(ref) => openDocument(projectId, ref)} /> })}</tbody>
                </table>
                  : <UtState kind={live.run.view?.runId ? 'loading' : 'empty'} title={live.run.view?.runId ? 'AI가 원문을 읽고 항목을 나누고 있어요' : '아직 항목을 나누지 않았어요'}
                    description={live.run.view?.runId ? '끝나면 이 자리에 항목이 나와요. 그동안 원문을 먼저 확인할 수 있어요.' : 'AI 분석을 시작하면 원문을 항목으로 나눠요.'} />}
              </section>

              {live.review && <QuestionDrafts projectId={projectId} requestId={requestId} review={live.review} onSaved={() => void live.reload()} onMail={(text) => openMail('reply', text)} />}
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
            </> : queue ? <>
              <div className="utr-bar-target"><strong>순서대로 판단 중 · {queue.total - queue.keys.length + 1}/{queue.total}</strong>
                <span className="utr-ellipsis">{labelOf(queue.keys[0])} {itemName(items.find((i) => i.key === queue.keys[0])?.text || '')} · 판단은 항목마다 직접 저장해요</span></div>
              <div className="utr-bar-actions">
                <button type="button" className="ut-button secondary" onClick={skipQueue}>건너뛰기</button>
                <button type="button" className="ut-button secondary" onClick={() => setQueue(null)}>끝내기</button>
              </div>
            </> : selection.length ? <>
              <div className="utr-bar-target">
                <Checkbox checked={selection.length === items.length} mixed={selection.length < items.length} label="선택 해제" onChange={() => setSelection([])} />
                <strong>{selection.length}개 선택됨 · {selection.map(labelOf).join(', ')}</strong>
                <button type="button" className="utr-link" onClick={() => setSelection([])}>선택 해제</button>
              </div>
              <div className="utr-bar-actions">
                {selectable.length ? <button type="button" className="ut-button primary" title="여러 항목을 한 번에 저장하지 않아요. 하나씩 확인하며 저장해요." onClick={() => startQueue(selection)}>
                  {selectable.length > 1 ? `${selectable.length}개 순서대로 판단하기` : '계약 범위 판단하기'}</button>
                  : <span className="lra-bar-note" role="status">{judgeBlockOf(items.find((i) => i.key === selection[0]))}</span>}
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
                  : <>
                    <button type="button" className="ut-button secondary" aria-haspopup="menu" aria-expanded={menu?.from === 'bar'} disabled={!targetKey}
                      onClick={(e) => targetKey && setMenu({ key: targetKey, from: 'bar', trigger: e.currentTarget })}>처리 방법 선택<ChevronDown size={16} strokeWidth={1.5} /></button>
                    {step.primary && <button type="button" className="ut-button primary" onClick={() => runStep(step.primary!.action, step.primary!.target)}>
                      {step.primary.action === 'judge' ? `${itemName(items.find((i) => i.key === step.primary!.target)?.text || '')} ${step.kind === 'unclear' ? '다시 판단하기' : '판단하기'}` : step.primary.label}</button>}
                  </>}
              </div>
            </>}
            {notice && <p className={`lra-toast is-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>{notice.text}
              {notice.retry && <button type="button" className="lra-link" onClick={notice.retry}>다시 저장</button>}
              {notice.tone !== 'saving' && <button type="button" className="lra-link" onClick={() => say(null)}>닫기</button>}</p>}
          </div>}
        </section>
        {ui.aiOpen && <AssistantPanel projectId={projectId} requestId={requestId} crNumber={live.request?.crNumber || '이 요청'} items={items}
          selected={items.find((i) => i.key === targetKey) ?? null} questions={live.questions} onAnswer={live.answer} onShowItem={showItem}
          steps={live.run.steps.map(userStep)} stepText={stepReason} holdReason={stepInput.holdReason ?? null}
          runBadge={live.run.loadingInitial ? { label: '상태 확인 중', tone: 'neutral' } : runBadge(live.run.view?.status, live.run.variant, live.run.view?.agentStates)}
          onOpenWorkspace={props.onOpenWorkspace} onClose={() => patchLiveUi(() => ({ aiOpen: false }))}
          onAskCustomer={(q) => { const linked = questionItems(q, items); openMail('reply', customerQuestion(questionHeading(q, linked.length === 1 ? itemName(linked[0].text) : null), linked)) }} />}
        {editingItems && live.review && <ItemEditor projectId={projectId} requestId={requestId} review={live.review} sourceId={live.request?.sources[0]?.requestSourceId ?? null}
          onClose={() => setEditingItems(false)} onSaved={() => { setEditingItems(false); void live.reload() }} />}
        {editingEffort && live.review && <EffortEditor projectId={projectId} reviewId={live.review.reviewVersionId} items={items.flatMap((i) => i.requestItemId ? [{ requestItemId: i.requestItemId, label: i.displayNo }] : [])} roleName={(code) => ROLE_NAMES[code] || code}
          itemNo={(id) => items.find((i) => i.requestItemId === id)?.displayNo || '-'} onClose={() => setEditingEffort(false)}
          onSaved={() => { setEditingEffort(false); void live.reload() }} onOpenLegacy={props.onOpenImpact} />}
        {creatingQuote && live.review && live.estimate && <QuoteEditor reviewId={live.review.reviewVersionId} estimate={live.estimate} base={null} mode="create" defaultTitle={title}
          onClose={() => setCreatingQuote(false)} onSaved={(saved) => { setCreatingQuote(false); live.reloadQuotes(); openQuote(saved.proposalVersionId) }} />}
        {bin && <RequestBins projectId={projectId} projectName={projectName} bin={bin} onSwitch={setBin} onClose={() => setBin(null)} onChanged={() => setInboxKey((k) => k + 1)} />}
        {menu && menuItem && <ItemActionMenu menu={menu} onAction={onMenuAction} onClose={closeMenu}
          model={{ title: `${menuItem.displayNo} ${itemName(menuItem.text)}`, current: latestOf(menuItem)?.scopeStatus ?? null, judgeBlock: judgeBlockOf(menuItem),
            questions: openQuestionsOf(menuItem).length, hasHistory: !!latestOf(menuItem) }} />}
      </>}
    {mail && live.request && <ReplyDraft key={`${requestId}:${mail.purpose}:${mail.prefill || ''}`} projectId={projectId} requestId={requestId} crNumber={live.request.crNumber || '이 요청'} request={live.request} view={live.run.view}
      open={mail} quoteVersionOf={quoteVersionOf} onClose={() => { setMail(null); live.reloadQuotes() }}
      onOpenQuote={live.quotes?.status === 'ready' && live.quotes.versions.length ? () => { setMail(null); openQuote([...(live.quotes as Extract<LiveQuotes, { status: 'ready' }>).versions].sort((a, b) => b.versionNo - a.versionNo)[0].proposalVersionId) } : undefined} />}
  </Shell>
}

const readQuoteParam = () => new URLSearchParams(window.location.hash.split('?')[1] || '').get('quote') || ''
/** 지금 주소에서 quote 값만 바꾼 주소 */
const quoteHash = (id: string) => {
  const [path, query = ''] = window.location.hash.replace(/^#/, '').split('?')
  const params = new URLSearchParams(query)
  if (id) params.set('quote', id); else params.delete('quote')
  const q = params.toString()
  return `#${path}${q ? `?${q}` : ''}`
}
/** 불명확 항목을 고객에게 물어보는 메일 본문 (담당자가 고쳐 쓴다) */
export const customerAsk = (items: { displayNo: string; text: string }[]) => items.length
  ? `아래 항목의 범위를 정하려면 확인이 필요합니다.\n${items.map((i) => `- ${i.displayNo} ${itemName(i.text)}: `).join('\n')}`
  : ''

/** AI 고객 확인 질문을 고객에게 묻는 메일 본문 */
export const customerQuestion = (heading: string, linked: { displayNo: string; text: string }[]) =>
  `확인 부탁드립니다.\n- ${linked.length ? `${linked.map((i) => `${i.displayNo} ${itemName(i.text)}`).join(', ')}: ` : ''}${heading}`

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
const stepReason = (step: ExecutionStepItem) => step.tone === 'error' ? runReason(step.liveMessage || step.summary, '이 단계에서 멈췄어요.') : step.liveMessage || step.summary

/** AI 분석 섹션 상태: AI가 할 일을 마치고 담당자를 기다리면(서버 waiting) '분석 완료', 질문 대기면 '답변 대기'.
 *  맨 위 '지금 해야 할 일'이 담당자 할 일을 맡으므로 여기서는 AI 진행만 말한다 */
export function runBadge(status: string | undefined, variant: OrchestrationScreenVariant, agents?: Record<string, { status?: string } | undefined> | null) {
  if (status === 'waiting_input') return { label: '답변 대기', tone: 'warning' }
  if (status === 'waiting') {
    const done = Object.values(agents ?? {}).every((a) => !a || a.status === 'COMPLETED' || a.status === 'SKIPPED' || a.status === 'NOT_STARTED')
    return done ? { label: 'AI 검토 완료', tone: 'success' } : { label: '담당자 확인 대기', tone: 'warning' }
  }
  return { label: VARIANT_LABEL[variant], tone: VARIANT_TONE[variant] || 'neutral' }
}

/** 화면에 보이는 단계 이름. 실행 번호 같은 내부 값은 진행 기록에만 두고, 보류는 '최종 확정 대기'로 쓴다 */
export function userStep(step: ExecutionStepItem): ExecutionStepItem {
  if (step.key === 'accepted') return { ...step, title: '분석 요청 접수', summary: '분석 요청을 받았어요' }
  if (step.key === 'waiting_hold') return { ...step, title: '담당자 확인 대기', badgeLabel: '대기' }
  if (step.key === 'waiting_input') return { ...step, title: step.badgeLabel === '정보 필요' ? '확인 질문 답변 대기' : '담당자 판단 대기' }
  return step
}

function RunPanel({ live, crNumber, projectId, onSettings, askAnalyze, onOpenRuns }: { live: ReturnType<typeof useLiveRequestAnalysis>; crNumber: string; projectId: string; onSettings?: () => void; askAnalyze: number; onOpenRuns: () => void }) {
  const { run } = live
  const started = !!run.view?.runId
  const status = run.view?.status
  /** 실행이 만들어지기 전에 서버가 거절한 경우(단가표 없음 등)는 실패가 아니라 시작 전 확인 사항이다 */
  const blocked = !run.view && !!run.errorDetail && [400, 404, 409].includes(run.errorDetail.status)
  const failure = status === 'error' ? FAILURE[run.view?.failureCode || ''] : undefined
  const closed = status === 'completed'
  const running = run.busy || status === 'ready' || status === 'running'
  const [confirming, setConfirming] = useState<'analyze' | 'resume' | 'recalculate' | 'cancel' | null>(null)
  const failureCode = run.errorDetail?.code || run.view?.failureCode
  const baselineRequired = run.variant === 'failed' && failureCode === 'PROJECT_BASELINE_NOT_FOUND'
  const workbookChanged = run.variant === 'failed' && failureCode === 'IMPACT_WORKBOOK_CHANGED'
  const cancellable = run.busy && (run.variant === 'accepted' || run.variant === 'running' || run.variant === 'retrying' || run.variant === 'delayed')
  const closeConfirm = useCallback(() => setConfirming(null), [])
  useEffect(() => { if (askAnalyze) setConfirming('analyze') }, [askAnalyze])
  const limitReached = /호출 한도/.test(run.errorDetail?.message || '')
  const badge = runBadge(status, run.variant, run.view?.agentStates)
  return <section className="lra-section" aria-labelledby="lra-run">
    <div className="lra-section-head">
      <h2 id="lra-run">AI 분석</h2>
      <span className={`ut-badge ${blocked ? 'neutral' : badge.tone}`} role="status">{run.loadingInitial ? '상태 확인 중' : blocked ? VARIANT_LABEL.idle : badge.label}</span>
      {(started || running || live.items.length > 0) && <button type="button" className={`ut-button ${started ? 'secondary' : 'primary'} sm`} disabled={running || run.loadingInitial || closed || (failure && !failure.retry)} aria-busy={run.busy} onClick={() => setConfirming('analyze')}>
        {running ? '실행 중' : started ? '요청 전체 재분석' : 'AI 분석 시작'}</button>}
      {started && (run.variant === 'failed' || run.variant === 'partial_failure' || run.variant === 'cancelled') && !workbookChanged && <button type="button" className="ut-button ghost sm" disabled={running || limitReached} onClick={() => setConfirming('resume')}>이어서 실행</button>}
      {workbookChanged && <button type="button" className="ut-button ghost sm" disabled={running || limitReached} onClick={() => setConfirming('recalculate')}>현재 승인 자료로 재산정</button>}
      {cancellable && <button type="button" className="ut-button ghost sm" onClick={() => setConfirming('cancel')}>취소 요청</button>}
      {started && <button type="button" className="ut-button ghost sm" onClick={onOpenRuns}>실행 기록 보기</button>}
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
    {status === 'error' && !baselineRequired && <div className="lra-notice danger" role="alert"><CircleAlert size={20} strokeWidth={1.5} aria-hidden />
      <div><strong>AI 분석이 멈췄어요</strong><p>{failure?.text || runReason(run.view?.reason, RUN_FAILED)}</p></div>
      {(!failure || failure.retry) && !workbookChanged && <button type="button" className="ut-button secondary sm" disabled={running || limitReached} onClick={() => setConfirming('resume')}>다시 시도</button>}</div>}
    {limitReached && <p className="lra-error" role="status"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />이 요청은 AI 호출 한도에 도달했어요. 더 실행할 수 없어요. 새 요청으로 검토해 주세요.</p>}
    {blocked && <BlockedNotice message={run.errorDetail!.message} onSettings={onSettings} />}
    {run.errorDetail && !blocked && status !== 'error' && !limitReached && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{run.errorDetail.stageTitle} · {runReason(run.errorDetail.message, RUN_FAILED)}</p>}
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

type ItemRowProps = {
  item: MergedWorkspaceItem; judgments: Judgments; open: boolean; checked: boolean; menuOpen: boolean
  /** 범위 판단 대상인지 (최종 확정 조건과 같은 규칙) */
  target: boolean
  /** 판단을 저장할 수 없는 이유. 저장할 수 있으면 빈 문자열 */
  judgeBlock: string
  onSaved: () => void; nextLabel: string; onNext: () => void
  /** 이 항목에 연결된 열린 AI 확인 질문 수 */
  questionCount: number; onQuestions: () => void
  onToggle: () => void; onCheck: (on: boolean) => void; onMenu: (trigger: HTMLElement) => void
  onJudge: (id: string, choice: PmScopeChoice, reason: string, evidenceIds: string[]) => Promise<void>; onOpenDocument: (ref: DocumentRef) => Promise<string | null>
}

/** 체크는 다중 선택, 제목은 상세 펼침, 행 끝 [처리]는 대응 메뉴. 상태는 담당자 판단을 앞세우고 AI 제안은 제목 옆에 따로 둔다 */
function ItemRow({ item, judgments, open, checked, menuOpen, target, judgeBlock, onSaved, nextLabel, onNext, questionCount, onQuestions, onToggle, onCheck, onMenu, onJudge, onOpenDocument }: ItemRowProps) {
  const [savedLabel, setSavedLabel] = useState('')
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
    try { await onJudge(item.requestItemId, choice, reason, item.evidences.map((e) => e.id)); setSavedLabel(PM_SCOPE_LABELS[choice]); setChoice(''); setReason(''); onSaved() }
    catch (e) { setError(errorMessage(e)) }
    finally { setSaving(false) }
  }
  const status = latest ? { tone: SCOPE_TONE[latest.scopeStatus], label: `확정 · ${PM_SCOPE_LABELS[latest.scopeStatus]}` }
    : target ? { tone: 'warning', label: '판단 필요' } : { tone: 'neutral', label: '범위 판정 대상 아님' }
  const hintId = `lra-judge-hint-${item.key}`
  return <>
    <tr className={checked ? 'selected' : ''} id={`lra-row-${item.key}`}>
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
      {questionCount > 0 && <p className="lra-item-q">이 항목에 AI 확인 질문 {questionCount}건이 있어요. <button type="button" className="lra-link" onClick={onQuestions}>AI 질문 확인하기</button></p>}
      {judgeBlock ? <p className="lra-note">{judgeBlock}</p> : <fieldset className="lra-judge" id={`lra-judge-${item.key}`} disabled={saving}>
        <legend>{latest ? `담당자 범위 판단 바꾸기 · 지금 ${PM_SCOPE_LABELS[latest.scopeStatus]}` : target ? '담당자 범위 판단' : '담당자 범위 판단 (선택)'}</legend>
        <div className="lra-choices" role="radiogroup" aria-label={`${item.displayNo} 범위 판단`}>{CHOICES.map((c) => <label key={c}>
          <input type="radio" name={`lra-${item.key}`} checked={choice === c} onChange={() => { setChoice(c); setSavedLabel('') }} />{PM_SCOPE_LABELS[c]}</label>)}</div>
        <textarea rows={2} value={reason} placeholder="판단 이유 (선택 · 이력에 남아요)" aria-label="판단 이유" onChange={(e) => setReason(e.target.value)} />
        <div className="lra-judge-actions">
          <button type="button" className="ut-button primary sm" disabled={!choice || saving} aria-busy={saving} aria-describedby={!choice ? hintId : undefined} onClick={() => void save()}>{saving ? '저장 중' : latest ? '바꾼 판단 저장' : '판단 저장'}</button>
          {!choice && !saving && !savedLabel && <span className="lra-note" id={hintId}>범위 내·범위 밖·불명확 중 하나를 고르면 저장할 수 있어요.</span>}
          {savedLabel && <span className="lra-judge-done" role="status">저장했어요 · {savedLabel}{nextLabel && <button type="button" className="lra-link" onClick={onNext}>{nextLabel}</button>}</span>}
        </div>
        <p className="lra-note">{STRATEGY_NOTE}</p>
        {error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />판단을 저장하지 못했어요. {error} 고른 값은 그대로 있어요.</p>}
      </fieldset>}
      {history.length > 0 && <ol className="lra-history" id={`lra-history-${item.key}`} aria-label="판단 이력">{history.map((h) => <li key={h.pmJudgmentId}>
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
      <p>견적은 고객에게 자동으로 보내지 않아요. 버전을 열어 내부 확인을 받고, 승인된 견적서는 담당자가 확인해 메일로 보내요. 합의는 고객 응답을 기록할 때만 남아요.</p>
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
        {history.length > 0 && <ol className="lra-history" aria-label="견적·합의 이력">{history.map((h) => <li key={`${h.type}-${h.referenceId}-${h.occurredAt}`}>{when(h.occurredAt)} · {h.type === 'DELIVERY' ? `고객 전달 · ${h.summary}` : h.type === 'CUSTOMER_RESPONSE' ? `고객 응답 · ${h.summary}` : h.summary}</li>)}</ol>}
      </>}
  </section>
}
