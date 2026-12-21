/**
 * 요청 상세 맨 위 '지금 해야 할 일'. 서버가 이미 주는 값(실행 상태·질문·항목·판단·산정·견적)만으로
 * 지금 단계, AI가 한 일, 담당자가 할 일, 이유, 다음에 일어나는 일을 고른다. 새 상태를 만들지 않는다.
 */
export type NextStepInput = {
  runStatus: string | null
  runBusy: boolean
  hasRun: boolean
  failureText: string | null
  items: { key: string; scopeTarget: boolean; requestItemId: string | null; displayNo: string }[]
  /** requestItemId → 마지막 판단 (없으면 미판단). judgmentsLoaded가 false면 판단 수를 세지 않는다 */
  latestScope: Record<string, 'IN_SCOPE' | 'OUT_OF_SCOPE' | 'UNCLEAR' | undefined>
  judgmentsLoaded: boolean
  questions: { blocking: boolean; target: 'pm' | 'client' }[]
  finalReview: boolean
  hasEstimate: boolean
  quoteCount: number
  quoteWriteBlock: string
}

export type NextAction = 'start' | 'run' | 'questions' | 'judge' | 'final' | 'impact' | 'quote-create' | 'quote' | 'history'
export type NextStep = {
  tone: 'brand' | 'warning' | 'danger' | 'success' | 'neutral'
  badge: string
  counts: string
  done: string
  todo: string
  why: string
  then: string
  primary: { label: string; action: NextAction; itemKey?: string } | null
  secondary: { label: string; action: NextAction; itemKey?: string } | null
  blockedReason?: string
}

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

export function nextStep(input: NextStepInput): NextStep {
  const c = itemCounts(input)
  const counts = countsLine(c, input.judgmentsLoaded)
  const blocking = input.questions.filter((q) => q.blocking)
  const others = input.questions.filter((q) => !q.blocking)
  const aiDone = c.total ? `AI가 요청을 ${c.total}개 항목으로 나누고 계약 범위를 검토했어요.` : ''

  if (input.runBusy || input.runStatus === 'running' || input.runStatus === 'retrying') return {
    tone: 'brand', badge: '분석 중', counts, done: c.total ? aiDone : 'AI가 원문을 읽고 항목을 나누고 있어요.',
    todo: '분석이 끝날 때까지 기다리거나 원문을 먼저 확인해 주세요.', why: '분석이 끝나야 항목별 판단과 산정을 할 수 있어요.',
    then: '끝나면 확인할 질문이나 판단할 항목이 이 자리에 나와요.', primary: { label: '진행 상황 보기', action: 'run' }, secondary: null }

  if (input.runStatus === 'error') return {
    tone: 'danger', badge: '분석 실패', counts, done: input.failureText || '분석이 중간에 멈췄어요.',
    todo: '멈춘 이유를 확인하고 다시 시도해 주세요.', why: '분석이 끝나지 않으면 범위 판단과 산정 결과가 비어 있어요.',
    then: '다시 시도하면 멈춘 단계부터 이어서 분석해요.', primary: { label: '오류 확인', action: 'run' }, secondary: null }

  if (!input.hasRun && !c.total) return {
    tone: 'neutral', badge: '분석 전', counts, done: '아직 AI 분석을 하지 않았어요.',
    todo: 'AI 분석을 시작해 원문을 항목으로 나눠 주세요.', why: '항목으로 나눠야 항목마다 계약 범위를 판단할 수 있어요.',
    then: '분석이 끝나면 판단할 항목과 확인 질문이 나와요.', primary: { label: 'AI 분석 시작', action: 'start' }, secondary: null }

  if (blocking.length) return {
    tone: 'warning', badge: '확인 질문 답변 필요', counts, done: aiDone || 'AI가 분석하다 확인이 필요한 내용을 찾았어요.',
    todo: `분석을 계속하려면 확인 질문 ${blocking.length}건에 답해 주세요.${others.length ? ` 그 밖의 확인 질문 ${others.length}건도 있어요.` : ''}`,
    why: '답이 없으면 AI가 이 부분을 추측하지 않고 멈춰 있어요.',
    then: '답을 저장하면 멈춘 단계부터 분석이 이어지고, 결과가 이 화면에 다시 반영돼요.',
    primary: { label: '확인 질문 보기', action: 'questions' }, secondary: null }

  if (c.pending.length) {
    const first = c.pending[0]
    return {
      tone: 'warning', badge: '담당자 판단 필요', counts, done: aiDone,
      todo: `${first.displayNo}${c.pending.length > 1 ? ` 외 ${c.pending.length - 1}개` : ''} 항목의 계약 범위를 판단해 주세요.`,
      why: 'AI 범위 제안은 근거일 뿐이고, 범위 내·범위 밖·불명확은 담당자가 정해요.',
      then: others.length ? `판단을 저장하면 판단 이력에 남아요. 고객 회신에 넣을 확인 질문 ${others.length}건도 남아 있어요.` : '판단을 저장하면 판단 이력에 남고, 다음 남은 항목을 이어서 볼 수 있어요.',
      primary: { label: '판단하기', action: 'judge', itemKey: first.key },
      secondary: others.length ? { label: '확인 질문 보기', action: 'questions' } : null }
  }

  if (c.unclear.length) {
    const first = c.unclear[0]
    return {
      tone: 'warning', badge: '불명확한 판단 있음', counts, done: aiDone,
      todo: `불명확으로 둔 ${first.displayNo}${c.unclear.length > 1 ? ` 외 ${c.unclear.length - 1}개` : ''} 항목을 다시 검토해 주세요.`,
      why: '불명확으로 남은 항목이 있으면 최종 검토를 확정할 수 없어요.',
      then: '범위 내나 범위 밖으로 판단을 바꾸면 이력에 새 판단이 남아요.',
      primary: { label: '다시 검토', action: 'judge', itemKey: first.key }, secondary: null }
  }

  if (input.finalReview) return {
    tone: 'brand', badge: '최종 검토 필요', counts, done: `${aiDone} 산정 초안까지 만들었어요.`.trim(),
    todo: '대응 전략과 산정 내용을 최종 검토해 주세요.', why: '최종 검토를 마쳐야 견적을 쓸 수 있어요.',
    then: '확정하면 견적 작성 단계로 넘어가요. 고객에게 자동으로 보내지 않아요.',
    primary: { label: '최종 검토 열기', action: 'final' }, secondary: { label: '영향 산정 확인', action: 'impact' } }

  if (others.length) return {
    tone: 'brand', badge: '회신 내용 확인', counts, done: aiDone,
    todo: `고객 회신에 넣을 확인 질문 ${others.length}건에 답해 주세요.`, why: '이 질문 때문에 분석이 멈춘 것은 아니지만, 답이 회신 초안에 들어가요.',
    then: '답을 저장하면 회신 초안에 반영돼요. 고객에게 자동으로 보내지 않아요.',
    primary: { label: '확인 질문 보기', action: 'questions' }, secondary: null }

  if (input.quoteCount) return {
    tone: 'success', badge: '견적 있음', counts, done: `${aiDone} 견적 ${input.quoteCount}건이 있어요.`.trim(),
    todo: '견적 버전과 고객 전달·응답 기록을 확인해 주세요.', why: '합의는 고객 응답을 기록할 때만 남아요.',
    then: '고객 응답을 기록하면 합의와 변경 이력에 반영돼요.', primary: { label: '견적 보기', action: 'quote' }, secondary: null }

  if (input.hasEstimate && !input.quoteWriteBlock) return {
    tone: 'brand', badge: '견적 작성 가능', counts, done: `${aiDone} 영향 산정을 마쳤어요.`.trim(),
    todo: '예상 공수와 비용을 확인하고 견적을 작성해 주세요.', why: '견적은 산정 결과를 바탕으로 고객에게 전할 금액이에요.',
    then: '견적을 저장하면 내부 확인을 거쳐 고객 전달을 기록할 수 있어요. 자동으로 보내지 않아요.',
    primary: { label: '견적 작성', action: 'quote-create' }, secondary: { label: '영향 산정 확인', action: 'impact' } }

  if (input.hasEstimate) return {
    tone: 'brand', badge: '산정 확인', counts, done: `${aiDone} 영향 산정 결과가 있어요.`.trim(),
    todo: '예상 공수와 비용을 확인해 주세요.', why: '산정 결과가 견적 금액의 기준이 돼요.',
    then: input.quoteWriteBlock, primary: { label: '영향 산정 확인', action: 'impact' }, secondary: null, blockedReason: input.quoteWriteBlock }

  return {
    tone: 'success', badge: c.total ? '검토 완료' : '확인 필요', counts, done: aiDone || '분석 결과가 있어요.',
    todo: c.total ? '판단 이력과 회신 초안을 확인하고 다음 업무로 넘어가세요.' : '요청 상태를 확인해 주세요.',
    why: c.total ? '모든 판단 대상 항목에 담당자 판단이 남아 있어요.' : '항목이 없어요.',
    then: '추가 비용이 필요한 항목이 없으면 산정과 견적은 생기지 않아요.',
    primary: c.total ? { label: '판단 이력 보기', action: 'history' } : null, secondary: null }
}
