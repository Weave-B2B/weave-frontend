import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const { rateCardIssueText, rateCardNeedsAttention } = await server.ssrLoadModule('/src/features/billing/rateCardIssue.ts')
after(() => server.close())
test('rate card unit mismatch preserves the server reason and code', () => {
  assert.equal(rateCardIssueText({ code: 'PROJECT_RATE_CARD_UNIT_MISMATCH', message: '기준 시간이 다릅니다.' }), '기준 시간이 다릅니다. [PROJECT_RATE_CARD_UNIT_MISMATCH]')
  assert.equal(rateCardIssueText(null), null)
  assert.equal(rateCardIssueText(undefined), null)
})

test('a server issue blocks estimation even if a rate card is present', () => {
  assert.equal(rateCardNeedsAttention({ code: 'PROJECT_RATE_CARD_UNIT_MISMATCH', message: '기준 시간이 다릅니다.' }, false), true)
  assert.equal(rateCardNeedsAttention(null, true), true)
  assert.equal(rateCardNeedsAttention(null, false), false)
})
