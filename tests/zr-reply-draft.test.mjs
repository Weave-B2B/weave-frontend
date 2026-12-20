import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { attachmentState } = await server.ssrLoadModule('/src/features/zr-request-analysis/ReplyDraft.tsx')
const Q = { proposalId: 'p', contentHash: 'h', approvalId: 'a' }

test('견적서 첨부 상태는 기존 회신 화면 규칙을 따른다', () => {
  assert.equal(attachmentState(null), 'loading')
  assert.equal(attachmentState({ required: false, quotation: null, fileName: null, blockedReason: null }), 'none')
  assert.equal(attachmentState({ required: true, quotation: Q, fileName: 'a.pdf', blockedReason: null }), 'ready')
  assert.equal(attachmentState({ required: true, quotation: null, fileName: 'a.pdf', blockedReason: null }), 'blocked')
  assert.equal(attachmentState({ required: true, quotation: Q, fileName: 'a.pdf', blockedReason: '승인 전' }), 'blocked')
})

test('회신 기록 받는 사람은 이름이 있으면 이름을 먼저 보여 준다', async () => {
  const { recipientLabel } = await server.ssrLoadModule('/src/features/zr-request-analysis/ReplyDraft.tsx')
  assert.equal(recipientLabel('이서진 <seojin@example.com>'), '이서진 (seojin@example.com)')
  assert.equal(recipientLabel('"이서진 매니저" <a@b.co>'), '이서진 매니저 (a@b.co)')
  assert.equal(recipientLabel('a@b.co'), 'a@b.co')
})
