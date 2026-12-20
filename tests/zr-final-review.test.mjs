import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { finalReviewBlock } = await server.ssrLoadModule('/src/features/zr-request-analysis/FinalReview.tsx')

const item = (id, content) => ({ requestItemId: id, content, itemType: 'function', intent: 'change_request' })
const review = { reviewVersionId: 'rv', reviewStatus: 'DRAFT', itemRevision: 1, items: [item('a', 'SMS 분리 — 상세'), item('b', '재발송')] }
const judged = (status) => [{ pmJudgmentId: 'j', version: 1, scopeStatus: status, judgmentReason: null, judgedAt: '2026-12-20T00:00:00Z' }]

test('판단이 빠진 항목이 있으면 확정을 막고 첫 항목으로 보낸다', () => {
  const block = finalReviewBlock(review, { a: judged('IN_SCOPE') })
  assert.equal(block.itemId, 'b')
  assert.match(block.text, /판단이 필요한 항목이 1개/)
})
test('판단 보류(불명확)만 남으면 그 항목을 알린다', () => {
  const block = finalReviewBlock(review, { a: judged('UNCLEAR'), b: judged('OUT_OF_SCOPE') })
  assert.equal(block.itemId, 'a')
  assert.match(block.text, /판단 보류인 항목이 1개 있어요: SMS 분리$/)
})
test('모두 판단했으면 막지 않는다', () => {
  assert.equal(finalReviewBlock(review, { a: judged('IN_SCOPE'), b: judged('OUT_OF_SCOPE') }), null)
})
