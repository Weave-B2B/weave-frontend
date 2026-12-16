import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const gate = await server.ssrLoadModule('/src/features/ai-workspace/pmJudgmentGate.ts')

after(async () => {
  await server.close()
})

const item = (id, itemType, content = id) => ({ requestItemId: id, itemType, content, requestSourceId: null, sourceStart: null, sourceEnd: null })
const judged = (scopeStatus) => [{ pmJudgmentId: 'j', version: 1, scopeStatus, judgmentReason: null, judgedAt: '2026-01-01' }]

test('findPmJudgmentGaps follows server rule: skips constraint/deadline/dependency and unjudged questions', () => {
  const items = [item('f1', 'function'), item('q1', 'question'), item('d1', 'deadline'), item('c1', 'constraint')]
  const { missing, unclear } = gate.findPmJudgmentGaps(items, {})
  assert.deepEqual(missing.map((i) => i.requestItemId), ['f1'])
  assert.equal(unclear.length, 0)
})

test('findPmJudgmentGaps flags judged question with UNCLEAR latest judgment', () => {
  const items = [item('f1', 'function'), item('q1', 'question')]
  const { missing, unclear } = gate.findPmJudgmentGaps(items, { f1: judged('IN_SCOPE'), q1: judged('UNCLEAR') })
  assert.equal(missing.length, 0)
  assert.deepEqual(unclear.map((i) => i.requestItemId), ['q1'])
})

test('pmJudgmentBlockReason names missing items and returns null when all judged', () => {
  const items = [item('f1', 'function', '영문 상품 상세페이지 추가 — 상품명 영어 표시')]
  assert.equal(gate.pmJudgmentBlockReason(items, {}), '담당자 판단이 필요한 항목이 1건 있습니다: 영문 상품 상세페이지 추가')
  assert.equal(gate.pmJudgmentBlockReason(items, { f1: judged('OUT_OF_SCOPE') }), null)
})

test('findPmJudgmentGaps uses item_type and intent together (#142)', () => {
  const withIntent = (id, itemType, intent) => ({ ...item(id, itemType), intent })
  const items = [
    withIntent('f-confirm', 'function', 'confirmation'),
    withIntent('f-change', 'function', 'change_request'),
    withIntent('f-inform', 'function', 'inform'),
    withIntent('f-quote', 'function', 'estimate_request'),
    withIntent('d-confirm', 'deadline', 'confirmation'),
    withIntent('dep-confirm', 'dependency', 'confirmation'),
    withIntent('q-confirm', 'question', 'confirmation'),
  ]
  const { missing } = gate.findPmJudgmentGaps(items, {})
  assert.deepEqual(missing.map((i) => i.requestItemId), ['f-confirm', 'f-change', 'q-confirm'])
})
