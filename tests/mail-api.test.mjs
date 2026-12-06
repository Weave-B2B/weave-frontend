import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const mail = await server.ssrLoadModule('/src/features/settings/api/mail.ts')
const originalFetch = globalThis.fetch
const respond = (body, status = 200) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
after(async () => { globalThis.fetch = originalFetch; await server.close() })

test('Gmail connection API handles an empty 204 response and uses the existing MSA paths', async () => {
  const calls = []
  globalThis.fetch = async (path, init) => {
    calls.push([path, init.method || 'GET', init.body])
    if (path.endsWith('/connection')) return respond(null, 204)
    if (path.endsWith('/authorize-url')) return respond({ authorizeUrl: 'https://accounts.google.com/o/oauth2/auth?scope=mail' })
    if (path.endsWith('/sender-rules')) return respond([])
    if (path.endsWith('/sender-rule-id')) return respond(null, 204)
    return respond({ mailConnectionId: 'connection', result: 'OK', outcomes: {} })
  }

  assert.equal(await mail.getMailConnection(), null)
  assert.equal(mail.mailAuthorizeTarget((await mail.getMailAuthorizeUrl()).authorizeUrl), 'https://accounts.google.com/o/oauth2/auth?scope=mail')
  assert.deepEqual(await mail.listSenderRules(), [])
  await mail.addSenderRule('project id', ' Customer@Example.com ')
  await mail.disableSenderRule('sender-rule-id')
  await mail.disconnectMail()
  assert.deepEqual(calls, [
    ['/api/v1/mail/gmail/connection', 'GET', undefined],
    ['/api/v1/mail/gmail/authorize-url', 'GET', undefined],
    ['/api/v1/mail/gmail/sender-rules', 'GET', undefined],
    ['/api/v1/mail/gmail/sender-rules', 'POST', '{"projectId":"project id","senderEmail":"customer@example.com"}'],
    ['/api/v1/mail/gmail/sender-rules/sender-rule-id', 'DELETE', undefined],
    ['/api/v1/mail/gmail/connection', 'DELETE', undefined],
  ])
})

test('Google OAuth redirect only accepts the trusted HTTPS Google authorization host', () => {
  assert.equal(mail.mailAuthorizeTarget('https://accounts.google.com/authorize'), 'https://accounts.google.com/authorize')
  for (const value of [
    'http://accounts.google.com/authorize',
    'https://accounts.google.com.evil.test/authorize',
    'https://user:pass@accounts.google.com/authorize',
    'https://accounts.google.com:444/authorize',
    'javascript:alert(1)',
  ]) assert.throws(() => mail.mailAuthorizeTarget(value), /올바르지 않은 Google 인증 주소입니다/)
})

test('sync summaries explain counts, partial failures, expired auth and retryable interruption', async () => {
  const summary = (result, outcomes = {}) => ({ mailConnectionId: 'connection', result, outcomes })
  assert.equal(mail.syncResultMessage(summary('OK', { COLLECTED: 2, DUPLICATE: 1 })), '동기화 완료 · 수집 2건 / 중복 제외 1건')
  assert.match(mail.syncResultMessage(summary('STARTED')), /증분 동기화 기준을 설정했습니다/)
  assert.throws(() => mail.syncResultMessage(summary('OK', { COLLECTED: 2, FAILED: 1 })), /일부 메일 수집에 실패했습니다.*수집 실패 1건/)
  assert.throws(() => mail.syncResultMessage(summary('EXPIRED')), /Google 인증이 만료되었습니다/)
  assert.throws(() => mail.syncResultMessage(summary('RETRY_LATER', { COLLECTED: 1 })), /일부 메일만 수집되었을 수 있습니다.*수집 1건/)
  assert.throws(() => mail.syncResultMessage(summary('SKIPPED_INACTIVE')), /비활성 연결입니다/)
  assert.throws(() => mail.syncResultMessage(summary('UNKNOWN')), /동기화 결과를 확인할 수 없습니다/)
  await assert.rejects(mail.syncMail(31), /재수집 기간은 1~30일 사이의 정수여야 합니다/)
})

test('OAuth callback reads query or hash parameters and removes invalid callback states', () => {
  assert.deepEqual(mail.mailCallback('?gmail=connected', '#/settings-integration'), { status: 'connected', reason: '' })
  assert.deepEqual(mail.mailCallback('', '#/settings-integration?gmail=error&reason=access_denied'), { status: 'error', reason: 'access_denied' })
  assert.equal(mail.mailCallback('', '#/settings-integration?gmail=unknown'), null)
})
