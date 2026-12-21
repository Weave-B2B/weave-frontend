/**
 * 요청 상세 맨 위 '지금 해야 할 일'. 현재 단계, 지금 할 핵심 업무 한 문장, 최소한의 이유, 주 행동 1개와 보조 행동 1개만 고른다.
 * 진행 수치와 분석 상세는 각 섹션(요청 항목·AI 분석·확인 질문)에 둔다. 서버가 주는 값만 쓰고 새 상태를 만들지 않는다.
 */
import { STAGE_LABEL, STAGE_TONE, type StageKind, type StageTone } from './requestStage'

export type NextStepInput = {
  runStatus: string | null
  runBusy: boolean
  hasRun: boolean
  failureText: string | null
  /** 서버가 분석을 멈춰 둔 이유(실행 상태 waiting). 사용자에게 보일 수 있는 문구만 */
  holdReason?: string | null
  /** 요청 내용이 바뀌어 서버가 다시 분석이 필요하다고 표시한 요청 */
  needsReanalysis?: boolean
  /** 마지막 분석 뒤에 저장한 담당자 판단이 있다 (아직 분석에 반영되지 않았다) */
  judgedAfterRun?: boolean
  /** 확정(동결)된 검토 버전. 판단을 바꾸거나 다시 분석할 수 없다 */
  frozen?: boolean
  /** noEvidence: AI가 계약 근거를 찾지 못한 항목 */
  items: { key: string; scopeTarget: boolean; requestItemId: string | null; displayNo: string; name: string; noEvidence?: boolean }[]
  /** requestItemId → 마지막 판단 (없으면 미판단). judgmentsLoaded가 false면 판단 수를 세지 않는다 */
  latestScope: Record<string, 'IN_SCOPE' | 'OUT_OF_SCOPE' | 'UNCLEAR' | undefined>
  judgmentsLoaded: boolean
  /** 열린 질문만 넣는다. blocking: 답해야 분석이 이어짐, finalOnly: 최종 확정 전에만 필요, names: 연결된 항목 이름 */
  questions: { id: string; blocking: boolean; finalOnly: boolean; reply: boolean; names: string[] }[]
  finalReview: boolean
  hasEstimate: boolean
  quoteCount: number
  quoteWriteBlock: string
}

export type NextAction = 'start' | 'run' | 'questions' | 'judge' | 'reanalyze' | 'ask-customer' | 'final' | 'impact' | 'quote-create' | 'quote' | 'history'
type Action = { label: string; action: NextAction; target?: string }
export type NextStep = {
  kind: StageKind
  tone: StageTone
  badge: string
  task: string
  why: string
  primary: Action | null
  secondary: Action | null
  blockedReason?: string
}

/** 항목 문장에서 이름만 뗀다: '검색 필터 — 동시 적용 범위 확인' → '검색 필터'. 구분이 없으면 앞부분만 줄여 쓴다 */
export function itemName(text: string) {
  const head = (text || '').split(/\s+[—–-]\s+|:\s+/)[0].trim()
  return head.length > 24 ? `${head.slice(0, 24).trim()}…` : head || '이름 없는 항목'
}
const more = (names: string[], unit: string) => names.length > 1 ? `${names[0]} 외 ${names.length - 1}${unit}` : names[0]

export function itemCounts(input: Pick<NextStepInput, 'items' | 'latestScope' | 'judgmentsLoaded'>) {
  const targets = input.items.filter((i) => i.scopeTarget && i.requestItemId)
  const judged = input.judgmentsLoaded ? targets.filter((i) => input.latestScope[i.requestItemId!]) : []
  const unclear = judged.filter((i) => input.latestScope[i.requestItemId!] === 'UNCLEAR')
  const pending = input.judgmentsLoaded ? targets.filter((i) => !input.latestScope[i.requestItemId!]) : []
  return { total: input.items.length, targets: targets.length, judged: judged.length - unclear.length, unclear, pending, others: input.items.length - targets.length }
}

export function countsLine(c: ReturnType<typeof itemCounts>, loaded: boolean) {
  if (!c.total) return '요청 항목 없음'
  const parts = [`전체 ${c.total}개`]
  if (loaded) {
    parts.push(`판단 필요 ${c.pending.length}개`, `판단 완료 ${c.judged}개`)
    if (c.unclear.length) parts.push(`불명확 ${c.unclear.length}개`)
  }
  if (c.others) parts.push(`판단 대상 아님 ${c.others}개`)
  return parts.join(' · ')
}

const step = (kind: StageKind, badge: string, task: string, why: string, primary: Action | null, secondary: Action | null = null, tone: StageTone = STAGE_TONE[kind]): NextStep =>
  ({ kind, tone, badge, task, why, primary, secondary })

export function nextStep(input: NextStepInput): NextStep {
  const c = itemCounts(input)
  const blocking = input.questions.filter((q) => q.blocking)
  const others = input.questions.filter((q) => !q.blocking)
  const questionLink = (list: typeof input.questions): Action | null => list.length ? { label: `AI 질문 ${list.length}건`, action: 'questions', target: list[0].id } : null

  if (input.runBusy || input.runStatus === 'running' || input.runStatus === 'retrying')
    return step('analyzing', STAGE_LABEL.analyzing, 'AI가 요청을 항목으로 나누고 계약 범위를 검토하고 있어요.', '끝나면 할 일이 이 자리에 나와요.', { label: '진행 상황 보기', action: 'run' })

  if (input.runStatus === 'error')
    return step('failed', STAGE_LABEL.failed, input.failureText || '분석이 중간에 멈췄어요.', '이유를 확인한 뒤 다시 시도할 수 있어요.', { label: '오류 확인', action: 'run' })

  if (!input.hasRun && !c.total)
    return step('start', STAGE_LABEL.start, 'AI 분석을 시작해 요청을 항목으로 나눠 주세요.', '항목으로 나눠야 계약 범위를 판단할 수 있어요.', { label: 'AI 분석 시작', action: 'start' })

  if (blocking.length) {
    const names = [...new Set(blocking.flatMap((q) => q.names))]
    return step('answer', `${STAGE_LABEL.answer} · ${blocking.length}건`,
      names.length ? `${more(names, '개 항목')} 관련 질문에 답해 주세요.` : `확인 질문 ${blocking.length}건에 답해 주세요.`,
      '답해야 멈춘 분석이 이어져요. AI 어시스턴트에서 답해요.', { label: 'AI 질문 확인하기', action: 'questions', target: blocking[0].id })
  }

  const hold = input.runStatus === 'waiting'
  const reanalyze: Action = { label: '다시 분석하기', action: 'reanalyze' }
  /** 저장한 판단은 다시 분석해야 산정과 최종 검토에 반영된다 (서버 재분석이 확정 판단을 읽는다) */
  const canReanalyze = !input.frozen && (hold || !!input.needsReanalysis) && (!!input.judgedAfterRun || !!input.needsReanalysis)

  if (c.pending.length && !input.frozen) {
    const first = c.pending[0]
    return step('judge', `${STAGE_LABEL.judge} · ${c.pending.length}건`, `${more(c.pending.map((i) => i.name), '개 항목')}의 계약 범위를 확인해 주세요.`,
      first.noEvidence ? 'AI가 계약 근거를 찾지 못했어요. 범위는 담당자가 정해요.' : 'AI 제안은 참고용이고, 범위는 담당자가 정해요.',
      { label: '계약 범위 판단하기', action: 'judge', target: first.key }, questionLink(others))
  }

  if (c.unclear.length && !input.frozen) {
    const first = c.unclear[0]
    return step('unclear', `${STAGE_LABEL.unclear} · 불명확 ${c.unclear.length}건`, `불명확으로 둔 ${more(c.unclear.map((i) => i.name), '개 항목')}의 계약 범위를 정해 주세요.`,
      '불명확이 남으면 최종 검토가 열리지 않아요. 고객 확인이 필요하면 고객에게 문의 메일을 쓰고 다른 항목부터 볼 수 있어요.',
      { label: '다시 판단하기', action: 'judge', target: first.key }, questionLink(others) ?? { label: '고객에게 문의하기', action: 'ask-customer' })
  }

  if (input.finalReview)
    return step('final', STAGE_LABEL.final, '대응 전략을 고르고 판단을 확정해 주세요.', '확정해야 견적을 쓸 수 있어요. 고객에게 자동으로 보내지 않아요.',
      { label: '최종 검토 열기', action: 'final' }, others.length ? questionLink(others) : { label: '영향 산정 보기', action: 'impact' })

  if (others.length) {
    const names = [...new Set(others.flatMap((q) => q.names))]
    const finalOnly = others.some((q) => q.finalOnly)
    const reply = others.every((q) => q.reply)
    return step('reply', `${STAGE_LABEL.reply} · ${others.length}건`,
      reply ? (names.length ? `${more(names, '개 항목')} 문의에 회신할 내용을 적어 주세요.` : `고객 회신에 넣을 답변 ${others.length}건을 적어 주세요.`)
        : names.length ? `${more(names, '개 항목')} 관련 질문에 답해 주세요.` : `확인 질문 ${others.length}건에 답해 주세요.`,
      finalOnly ? '분석은 이어지지만, 최종 확정 전에는 답해야 해요.' : reply ? `적은 답은 고객 회신 초안에 들어가요.${canReanalyze ? ' 지금 모르면 다시 분석부터 할 수 있어요.' : ''}` : '분석을 멈추지는 않지만, 답하면 결과가 더 정확해져요.',
      { label: 'AI 질문 확인하기', action: 'questions', target: others[0].id }, canReanalyze ? reanalyze : null)
  }

  if (canReanalyze)
    return step('reanalyze', STAGE_LABEL.reanalyze, input.judgedAfterRun ? '저장한 판단을 반영해 다시 분석해 주세요.' : '요청 내용이 바뀌었어요. 다시 분석해 주세요.',
      '다시 분석해야 산정과 최종 검토로 넘어가요. 실제 AI를 호출해 사용량이 들어요.', reanalyze, input.hasEstimate ? { label: '영향 산정 보기', action: 'impact' } : null)

  if (hold && !input.frozen)
    return step('held', STAGE_LABEL.held, input.holdReason || '담당자 확인이 필요해 분석이 멈춰 있어요.', '필요한 내용을 확인한 뒤 다시 분석하면 이어져요.',
      { label: 'AI 분석 보기', action: 'run' }, reanalyze)

  if (input.quoteCount)
    return step('quote', STAGE_LABEL.quote, '견적과 고객 응답 기록을 확인해 주세요.', '합의는 고객 응답을 기록할 때만 남아요.', { label: '견적 보기', action: 'quote' })

  if (input.hasEstimate && !input.quoteWriteBlock)
    return step('estimate', STAGE_LABEL.estimate, '산정 결과를 확인하고 견적을 작성해 주세요.', '견적은 고객에게 자동으로 보내지 않아요.',
      { label: '견적 작성', action: 'quote-create' }, { label: '영향 산정 보기', action: 'impact' })

  if (input.hasEstimate)
    return { ...step('impact', STAGE_LABEL.impact, '예상 공수와 비용을 확인해 주세요.', input.quoteWriteBlock, { label: '영향 산정 보기', action: 'impact' }), blockedReason: input.quoteWriteBlock }

  return c.total
    ? step('reviewed', STAGE_LABEL.reviewed, '판단할 항목이 남아 있지 않아요.', '추가 비용이 생기는 항목이 없으면 산정과 견적은 만들지 않아요.', { label: '판단 이력 보기', action: 'history' })
    : step('other', '확인 필요', '요청 항목이 없어요.', '항목 편집으로 원문을 항목으로 나눌 수 있어요.', null, null, 'neutral')
}
