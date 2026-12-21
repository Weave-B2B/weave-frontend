import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { nextStep, itemCounts, countsLine } = await server.ssrLoadModule('/src/features/zr-request-analysis/nextStep.ts')

// 실서비스 CR-02와 같은 모양: 항목 3개 중 범위 판단 대상 1개(R1), 회신 질문 1건(분석을 멈추지 않음), 실행은 담당자 확인 대기
const cr02 = {
  runStatus: 'waiting', runBusy: false, hasRun: true, failureText: null,
  items: [
    { key: 'a', scopeTarget: true, requestItemId: 'b29b', displayNo: 'R1' },
    { key: 'b', scopeTarget: false, requestItemId: 'd5a5', displayNo: 'R2' },
    { key: 'c', scopeTarget: false, requestItemId: 'fdad', displayNo: 'R3' },
  ],
  latestScope: {}, judgmentsLoaded: true,
  questions: [{ blocking: false, target: 'pm' }],
  finalReview: false, hasEstimate: false, quoteCount: 0, quoteWriteBlock: '산정 최종 검토(판단 확정)가 끝나야 견적을 쓸 수 있어요.',
}

test('CR-02: 판단할 항목 R1을 주 행동으로, 회신 질문은 보조 행동으로 안내한다', () => {
  const s = nextStep(cr02)
  assert.equal(s.badge, '담당자 판단 필요')
  assert.deepEqual(s.primary, { label: '판단하기', action: 'judge', itemKey: 'a' })
  assert.deepEqual(s.secondary, { label: '확인 질문 보기', action: 'questions' })
  assert.match(s.todo, /^R1 항목의 계약 범위를 판단해 주세요/)
  assert.equal(s.counts, '전체 3개 · 판단 필요 1개 · 판단 완료 0개 · 판단 대상 아님 2개')
})

test('전체 항목 수를 판단 필요 수로 세지 않는다', () => {
  const c = itemCounts(cr02)
  assert.equal(c.total, 3)
  assert.equal(c.pending.length, 1)
  assert.equal(c.others, 2)
  assert.equal(countsLine(c, false), '전체 3개 · 판단 대상 아님 2개')
})

test('분석을 멈춘 질문이 있으면 판단보다 질문 답변을 먼저 안내하고, 답하면 분석이 이어진다고 알린다', () => {
  const s = nextStep({ ...cr02, questions: [{ blocking: true, target: 'pm' }, { blocking: false, target: 'pm' }] })
  assert.equal(s.badge, '확인 질문 답변 필요')
  assert.match(s.todo, /확인 질문 1건에 답해 주세요\. 그 밖의 확인 질문 1건/)
  assert.match(s.then, /멈춘 단계부터 분석이 이어지고/)
  assert.equal(s.primary.action, 'questions')
})

test('판단이 끝나고 회신 질문만 남으면 분석이 멈춘 게 아니라고 안내한다', () => {
  const s = nextStep({ ...cr02, latestScope: { b29b: 'OUT_OF_SCOPE' } })
  assert.equal(s.badge, '회신 내용 확인')
  assert.match(s.why, /분석이 멈춘 것은 아니지만/)
})

test('불명확 판단이 남으면 다시 검토를, 실행 중·실패·분석 전은 각자 맞는 행동을 안내한다', () => {
  assert.equal(nextStep({ ...cr02, questions: [], latestScope: { b29b: 'UNCLEAR' } }).primary.label, '다시 검토')
  assert.equal(nextStep({ ...cr02, runStatus: 'running' }).primary.label, '진행 상황 보기')
  const failed = nextStep({ ...cr02, runStatus: 'error', failureText: '기준선이 바뀌었어요.' })
  assert.equal(failed.badge, '분석 실패'); assert.equal(failed.done, '기준선이 바뀌었어요.')
  assert.equal(nextStep({ ...cr02, hasRun: false, runStatus: null, items: [] }).primary.label, 'AI 분석 시작')
})

test('산정이 있어도 견적을 쓸 수 없으면 이유를 그대로 보여 주고, 쓸 수 있으면 견적 작성을 안내한다', () => {
  const done = { ...cr02, questions: [], latestScope: { b29b: 'OUT_OF_SCOPE' }, hasEstimate: true }
  const blocked = nextStep(done)
  assert.equal(blocked.primary.label, '영향 산정 확인')
  assert.equal(blocked.blockedReason, cr02.quoteWriteBlock)
  assert.equal(nextStep({ ...done, quoteWriteBlock: '' }).primary.label, '견적 작성')
  assert.equal(nextStep({ ...done, quoteCount: 2 }).primary.label, '견적 보기')
  assert.equal(nextStep({ ...done, finalReview: true }).primary.label, '최종 검토 열기')
})

test('하단 행동 버튼은 메뉴라는 사실이 드러나게 "처리 방법 선택"으로 부른다', () => {
  const src = readFileSync(new URL('../src/features/zr-request-analysis/RequestAnalysisLive.tsx', import.meta.url), 'utf8')
  assert.match(src, />처리 방법 선택<ChevronDown/)
  assert.match(src, /개 항목 처리 방법 선택<ChevronUp/)
  assert.match(src, /<NextStepPanel step=\{step\} onAction=\{runStep\} \/>/)
})

test('확인 질문은 분석을 멈춘 질문부터 보이고, 종류별 수를 요약한다', async () => {
  const { orderQuestions, questionSummary } = await server.ssrLoadModule('/src/features/zr-request-analysis/RequestAnalysisLive.tsx')
  const list = [
    { question_id: 'reply', status: 'open', blocking: false, text: '' },
    { question_id: 'sup', status: 'resolved', disposition: 'unknown', blocking: true, text: '' },
    { question_id: 'final', status: 'open', blocking: true, policy: { block_level: 'final_review' }, text: '' },
    { question_id: 'stop', status: 'open', blocking: true, text: '' },
  ]
  assert.deepEqual(orderQuestions(list).map((q) => q.question_id), ['stop', 'final', 'sup', 'reply'])
  assert.match(questionSummary(list), /^분석을 계속하려면 필요한 질문 1건 · 최종 확정 전 질문 1건 · 답변 보완 1건 · 회신 내용 1건/)
})
