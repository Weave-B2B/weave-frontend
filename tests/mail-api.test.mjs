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

test('회사 메일 정책 변경은 조회 당시 회사와 버전을 함께 전송한다', async () => {
  const path = '/api/v1/mail/gmail/company-ai-policy'
  const original = { companyId: 'company-a', mode: 'PROJECT', revision: 0 }
  globalThis.fetch = async (url, init) => {
    assert.equal(url, path)
    if (!init.method || init.method === 'GET') return respond(original)
    assert.equal(init.method, 'PUT')
    assert.deepEqual(JSON.parse(init.body), { ...original, mode: 'BLOCK' })
    return respond({ ...original, mode: 'BLOCK', revision: 1 })
  }
  const policy = await mail.getMailPolicy(new AbortController().signal)
  assert.equal((await mail.updateMailPolicy(policy, 'BLOCK')).revision, 1)
})

test('회사 메일 설정은 소속 회사의 관리자에게만 표시한다', async () => {
  const React = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { IntegrationSettings } = await server.ssrLoadModule('/src/features/settings/IntegrationSettings.tsx')
  const view = (memberRole, companyId) => renderToStaticMarkup(
    React.createElement(IntegrationSettings, { companyId, memberRole }))
  for (const role of ['OWNER', 'ADMIN', 'COMPANY_ADMIN']) assert.match(view(role, 'company'), /회사 메일 AI 정책/)
  for (const role of ['MEMBER', 'PM']) assert.doesNotMatch(view(role, 'company'), /회사 메일 AI 정책/)
  assert.doesNotMatch(view('ADMIN'), /회사 메일 AI 정책/)
})

test('메일 비교는 원문별 저장된 결과만 사용하고 예시는 구분한다', async () => {
  const React = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { MailComparison, ComparisonContent } = await server.ssrLoadModule('/src/features/requests/MailComparison.tsx')
  const render = props => renderToStaticMarkup(React.createElement(MailComparison, props))
  const source = { originalText: '가상인', mailMaskedBody: '[PERSON]', mailMaskingStatus: 'MASKED' }
  assert.match(render({ source }), /마스킹 전후 보기/)
  assert.match(render({ demo: true }), /마스킹 예시 보기/)
  assert.equal(render({ source: { ...source, mailMaskedBody: null } }), '')
  assert.equal(render({ source: { ...source, mailMaskingStatus: 'HELD' } }), '')
  const html = renderToStaticMarkup(React.createElement(ComparisonContent, {
    original: '<script>가상인</script>', masked: '[PERSON] [AMOUNT_1]', demo: false,
  }))
  assert.match(html, /<mark>\[PERSON\]<\/mark>/)
  assert.match(html, /<mark>\[AMOUNT_1\]<\/mark>/)
  assert.doesNotMatch(html, /<script>/)
})

test('본문과 회신은 마스킹된 사본이 있을 때만 원문 모드로 스위치를 표시한다', async () => {
  const React = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { WorkspaceSourceCard } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/WorkspaceSourceCard.tsx')
  const source = { requestSourceId: 'a', channel: 'GMAIL_AUTO', originalText: '가상인', mailMaskingStatus: 'MASKED', mailMaskedBody: '[PERSON]' }
  const render = sources => renderToStaticMarkup(React.createElement(WorkspaceSourceCard, {
    requestDetail: { sources }, fullOriginalText: source.originalText, crTitle: '메일',
  }))
  const html = render([source, { ...source, requestSourceId: 'b' }])
  assert.equal(html.match(/role="switch" aria-checked="false"/g)?.length, 2)
  assert.match(html, /가상인/)
  assert.doesNotMatch(html, /\[PERSON\]/)
  for (const mailMaskingStatus of ['HELD', 'CHECKED', 'OFF', 'UNKNOWN']) {
    assert.doesNotMatch(render([{ ...source, mailMaskingStatus }]), /role="switch"/)
  }
  assert.doesNotMatch(render([{ ...source, mailMaskedBody: '  ' }]), /role="switch"/)
})
