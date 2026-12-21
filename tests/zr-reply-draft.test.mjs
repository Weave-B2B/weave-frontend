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

const mail = await server.ssrLoadModule('/src/features/zr-request-analysis/mailModel.ts')
const NONE = { required: false, quotation: null, fileName: null, blockedReason: null }
const READY = { required: true, quotation: Q, fileName: 'CR-9_v2.pdf', blockedReason: null }
const BLOCKED = { required: true, quotation: null, fileName: null, blockedReason: '변경견적서의 내부 확인(승인)을 완료해 주세요.' }

test('일반 회신: 산정 결과가 없는 문의는 견적서 없이 보낼 수 있다', () => {
  const r = mail.mailRules('reply', mail.attachmentState(NONE), NONE, true)
  assert.equal(r.sendBlock, ''); assert.equal(r.attach, false)
})

test('일반 회신: 첨부 상태 조회가 실패해도 보내기를 막지 않는다 (서버가 판단)', () => {
  const r = mail.mailRules('reply', mail.attachmentState(null, true), null, true)
  assert.equal(r.sendBlock, ''); assert.equal(r.attach, false)
})

test('일반 회신: 산정 결과가 있으면 서버 규칙을 알리고 다른 길을 준다 (우회하지 않는다)', () => {
  const ready = mail.mailRules('reply', 'ready', READY, true)
  assert.match(ready.sendBlock, /서버 규칙/); assert.equal(ready.alternative, 'switch-quote'); assert.equal(ready.attach, false)
  const blocked = mail.mailRules('reply', 'blocked', BLOCKED, true)
  assert.match(blocked.sendBlock, /승인된 견적서/); assert.equal(blocked.alternative, 'gmail-draft')
})

test('견적서 전달: 승인된 견적만 붙여 보내고, 승인 전·견적 없음은 막는다', () => {
  const ready = mail.mailRules('quote', 'ready', READY, true)
  assert.equal(ready.sendBlock, ''); assert.equal(ready.attach, true)
  assert.equal(mail.mailRules('quote', 'blocked', BLOCKED, true).sendBlock, BLOCKED.blockedReason)
  assert.match(mail.mailRules('quote', 'none', NONE, true).sendBlock, /일반 회신/)
  assert.match(mail.mailRules('quote', 'error', null, true).sendBlock, /다시 불러온/)
})

test('Gmail이 준비되지 않으면 어느 목적이든 보내기를 막고 이유를 그대로 보인다', () => {
  assert.equal(mail.mailRules('reply', 'none', NONE, false, 'Gmail 연결이 필요합니다.').sendBlock, 'Gmail 연결이 필요합니다.')
  assert.equal(mail.mailRules('quote', 'ready', READY, false, 'x').sendBlock, 'x')
})

test('보내기 확인 창은 서버가 바꾸는 상태를 숨기지 않는다', () => {
  const reply = mail.sendEffects('reply', false).join(' ')
  assert.match(reply, /처리 완료/); assert.match(reply, /판단·AI 할 일·확인 질문은 바뀌지 않아요/); assert.doesNotMatch(reply, /전달 기록이 자동/)
  const quote = mail.sendEffects('quote', true, 3).join(' ')
  assert.match(quote, /견적 v3 고객 전달 기록이 자동으로 남아요/)
})
