import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { finalReviewBlock, judgmentCounts } = await server.ssrLoadModule('/src/features/zr-request-analysis/FinalReview.tsx')

const item = (id, content) => ({ requestItemId: id, content, itemType: 'function', intent: 'change_request' })
const review = { reviewVersionId: 'rv', reviewStatus: 'DRAFT', itemRevision: 1, items: [item('a', 'SMS 분리 — 상세'), item('b', '재발송')] }
const judged = (status) => [{ pmJudgmentId: 'j', version: 1, scopeStatus: status, judgmentReason: null, judgedAt: '2026-12-20T00:00:00Z' }]

test('판단이 빠진 항목이 있으면 확정을 막고 첫 항목으로 보낸다', () => {
  const block = finalReviewBlock(review, { a: judged('IN_SCOPE') }, (id) => ({ a: 'R1', b: 'R2' })[id])
  assert.equal(block.itemId, 'b')
  assert.equal(block.text, 'R2 판단이 없어 확정할 수 없어요. 판단을 마치면 확정할 수 있어요.')
  assert.equal(block.link, 'R2 위치 보기')
})
test('판단 보류(불명확)만 남으면 그 항목을 알린다', () => {
  const block = finalReviewBlock(review, { a: judged('UNCLEAR'), b: judged('OUT_OF_SCOPE') })
  assert.equal(block.itemId, 'a')
  assert.match(block.text, /^SMS 분리 판단이 보류라 확정할 수 없어요/)
  assert.equal(block.link, '위치 보기')
})
test('모두 판단했으면 막지 않는다', () => {
  assert.equal(finalReviewBlock(review, { a: judged('IN_SCOPE'), b: judged('OUT_OF_SCOPE') }), null)
})
test('항목 판단 집계: 최신 판단 기준, 보류와 빠짐은 판단 없음', () => {
  assert.deepEqual(judgmentCounts(review, { a: judged('OUT_OF_SCOPE'), b: judged('UNCLEAR') }), { out: ['a'], in: 0, none: 1 })
})

test('공수 편집: 0.25 MD 단위만 받고, 저장 사유는 바뀐 것에서 만든다', async () => {
  const { validMd, editReason } = await server.ssrLoadModule('/src/features/zr-request-analysis/EffortEditor.tsx')
  assert.equal(validMd('1.25'), true)
  assert.equal(validMd('0'), true)
  assert.equal(validMd('1.3'), false)
  assert.equal(validMd('-1'), false)
  assert.equal(validMd(''), false)
  assert.equal(editReason(true, false), 'PM 공수 일괄 수정')
  assert.equal(editReason(true, true), 'PM 공수·청구 처리 방식 일괄 수정')
  assert.equal(editReason(false, false, true), 'PM 직군·등급 일괄 수정')
})
test('공수 편집: 산정에 쓴 단가표가 하나로 정해질 때만 직군·등급을 고른다', async () => {
  const { summaryRateCardId } = await server.ssrLoadModule('/src/features/zr-request-analysis/EffortEditor.tsx')
  assert.equal(summaryRateCardId({ pricing: { rate_card_id: 'rc' } }), 'rc')
  assert.equal(summaryRateCardId({ pricing: { rate_card_id: 'rc' }, estimationBasis: { rateCardsComplete: true, rateCards: [{ versionId: 'a' }, { versionId: 'b' }] } }), null)
  assert.equal(summaryRateCardId({ estimationBasis: { rateCardsComplete: true, rateCards: [{ versionId: 'a' }] } }), 'a')
  assert.equal(summaryRateCardId({ pricing: null }), null)
})
