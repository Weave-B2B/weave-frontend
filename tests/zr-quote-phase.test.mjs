import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { quotePhase, quoteWon } = await server.ssrLoadModule('/src/features/zr-request-analysis/QuoteLive.tsx')

const proposal = { proposalVersionId: 'pv2', contentHash: 'h2' }
const approval = (status, hash = 'h2') => ({ internalApprovalStatus: status, approvedContentHash: hash })

test('견적 단계: 이전 버전·산정 변경이 먼저이고, 같은 내용의 승인·대기만 인정한다', () => {
  assert.equal(quotePhase(proposal, false, false, approval('APPROVED')), 'old')
  assert.equal(quotePhase(proposal, true, true, approval('APPROVED')), 'stale')
  assert.equal(quotePhase(proposal, true, false, null), 'draft')
  assert.equal(quotePhase(proposal, true, false, approval('PENDING')), 'pending')
  assert.equal(quotePhase(proposal, true, false, approval('APPROVED')), 'approved')
  assert.equal(quotePhase(proposal, true, false, approval('APPROVED', 'h1')), 'draft')
  assert.equal(quotePhase(proposal, true, false, approval('SUPERSEDED')), 'draft')
  assert.equal(quotePhase(proposal, true, false, approval('REJECTED')), 'draft')
})

test('견적 금액은 원화면 "원", 그 밖은 통화 코드를 붙인다', () => {
  assert.equal(quoteWon(1320000, 'KRW'), '1,320,000원')
  assert.equal(quoteWon(1500, 'USD'), '1,500 USD')
})
