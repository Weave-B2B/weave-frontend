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

test('공수 편집: 0.25 MD 단위만 받고, 저장 사유는 바뀐 것에서 만든다', async () => {
  const { validMd, editReason } = await server.ssrLoadModule('/src/features/zr-request-analysis/EffortEditor.tsx')
  assert.equal(validMd('1.25'), true)
  assert.equal(validMd('0'), true)
  assert.equal(validMd('1.3'), false)
  assert.equal(validMd('-1'), false)
  assert.equal(validMd(''), false)
  assert.equal(editReason(true, false), 'PM 공수 일괄 수정')
  assert.equal(editReason(true, true), 'PM 공수·청구 처리 방식 일괄 수정')
})
