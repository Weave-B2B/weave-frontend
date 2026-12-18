import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const model = await server.ssrLoadModule('/src/features/ai-workspace/reply-mail/replyMailModel.ts')
const mail = await server.ssrLoadModule('/src/features/settings/api/mail.ts')
const { ApiError } = await server.ssrLoadModule('/src/shared/api/client.ts')

const originalFetch = globalThis.fetch
const respond = (body, status = 200) =>
  new Response(body == null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

after(async () => {
  globalThis.fetch = originalFetch
  await server.close()
})

test('extractEmailAddress parses display-name format, plain email, and missing requester', () => {
  assert.equal(model.extractEmailAddress('"김고객" <client@example.com>'), 'client@example.com')
  assert.equal(model.extractEmailAddress('  client@example.com  '), 'client@example.com')
  assert.equal(model.extractEmailAddress('구두 요청(이메일 없음)'), '')
  assert.equal(model.extractEmailAddress(null), '')
})

test('pickReplyDraft uses email draft as primary when present and falls back without agreement', () => {
  const docs = {
    email: { subject: '고객 안내', body: '안내 본문' },
    scope_reply: { subject: '범위 확인 회신', body: '범위 확인 본문' },
    needs_info: { subject: '추가 정보 요청', body: '추가 정보 본문' },
    agreement: { subject: '변경 합의서', body: '합의서 본문' },
  }
  const auto = model.pickReplyDraft(docs, null, '요청 제목')
  assert.equal(auto.hasAiDraft, true)
  assert.equal(auto.selectedKind, 'email')
  assert.equal(auto.subject, '고객 안내')
  assert.equal(auto.body, '안내 본문')
  assert.equal(auto.availableDrafts.length, 1)

  const fallbackDocs = {
    scope_reply: { subject: '범위 확인 회신', body: '범위 확인 본문' },
    needs_info: { subject: '추가 정보 요청', body: '추가 정보 본문' },
    agreement: { subject: '변경 합의서', body: '합의서 본문' },
  }
  const fallback = model.pickReplyDraft(fallbackDocs, null, '요청 제목')
  assert.equal(fallback.selectedKind, 'scope_reply')
  assert.equal(fallback.availableDrafts.length, 2)

  const preferred = model.pickReplyDraft(fallbackDocs, 'needs_info', '요청 제목')
  assert.equal(preferred.selectedKind, 'needs_info')
  assert.equal(preferred.body, '추가 정보 본문')

  const empty = model.pickReplyDraft({ agreement: { subject: '변경 합의서', body: '합의서 본문' } }, null, '로그인 개선 요청')
  assert.equal(empty.hasAiDraft, false)
  assert.equal(empty.subject, 'Re: 로그인 개선 요청')
  assert.equal(empty.body, '')
})

test('validateReplyForm validates required fields and email/header constraints', () => {
  const emptyErrs = model.validateReplyForm({ to: '', subject: '', body: '' })
  assert.ok(emptyErrs.to)
  assert.ok(emptyErrs.subject)
  assert.ok(emptyErrs.body)

  const badEmail = model.validateReplyForm({ to: 'a@b.com, c@d.com', subject: '제목', body: '본문' })
  assert.ok(badEmail.to)
  assert.equal(badEmail.subject, undefined)

  const newlineSubject = model.validateReplyForm({ to: 'a@b.com', subject: '제목\n주입', body: '본문' })
  assert.ok(newlineSubject.subject)

  const valid = model.validateReplyForm({ to: 'client@example.com', subject: '회신 드립니다', body: '내용입니다.' })
  assert.deepEqual(valid, {})
})

test('evaluateGmailAuthState distinguishes checking, not_connected, expired, needs_compose, and ready', () => {
  assert.equal(model.evaluateGmailAuthState(undefined).status, 'checking')
  assert.equal(model.evaluateGmailAuthState(null).status, 'not_connected')
  assert.equal(
    model.evaluateGmailAuthState({
      mailConnectionId: '1',
      emailAddress: 'pm@weave.test',
      connectionStatus: 'ACTIVE',
      watching: true,
      watchExpiresAt: null,
      lastSyncedAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      tokenExpiresAt: null,
      canCompose: false,
    }).status,
    'needs_compose',
  )
  assert.equal(
    model.evaluateGmailAuthState(
      {
        mailConnectionId: '1',
        emailAddress: 'pm@weave.test',
        connectionStatus: 'ACTIVE',
        watching: true,
        watchExpiresAt: null,
        lastSyncedAt: null,
        createdAt: '2026-12-01T00:00:00Z',
        tokenExpiresAt: '2026-12-08T00:00:00Z',
        canCompose: true,
      },
      Date.parse('2026-12-09T00:00:00Z'),
    ).status,
    'expired',
  )
  const ready = model.evaluateGmailAuthState({
    mailConnectionId: '1',
    emailAddress: 'pm@weave.test',
    connectionStatus: 'ACTIVE',
    watching: true,
    watchExpiresAt: null,
    lastSyncedAt: null,
    createdAt: '2026-12-01T00:00:00Z',
    tokenExpiresAt: null,
    canCompose: true,
  })
  assert.equal(ready.ready, true)
  assert.equal(ready.emailAddress, 'pm@weave.test')
})

test('change-request Gmail draft, send, and reply history APIs use expected paths and payloads', async () => {
  const calls = []
  globalThis.fetch = async (path, init = {}) => {
    calls.push([path, init.method || 'GET', init.body])
    if (path.endsWith('/gmail-drafts')) return respond({ draftId: 'draft-1', threadId: 'thread-1' })
    if (path.endsWith('/gmail-send')) {
      return respond({
        messageId: 'msg-1',
        threadId: 'thread-1',
        fromEmail: 'pm@weave.test',
        to: 'client@example.com',
        sentAt: '2026-12-09T06:00:00Z',
        alreadySent: false,
      })
    }
    return respond([])
  }

  const draft = await mail.createChangeRequestGmailDraft('p1', 'cr1', {
    to: 'client@example.com',
    subject: '제목',
    body: '본문',
  })
  assert.equal(draft.draftId, 'draft-1')

  const sent = await mail.sendChangeRequestGmailReply('p1', 'cr1', {
    to: 'client@example.com',
    subject: '제목',
    body: '본문',
    idempotencyKey: 'idem-1',
  })
  assert.equal(sent.messageId, 'msg-1')

  const replies = await mail.listChangeRequestGmailReplies('p1', 'cr1')
  assert.deepEqual(replies, [])

  assert.deepEqual(calls, [
    ['/api/v1/projects/p1/change-requests/cr1/gmail-drafts', 'POST', '{"to":"client@example.com","subject":"제목","body":"본문"}'],
    ['/api/v1/projects/p1/change-requests/cr1/gmail-send', 'POST', '{"to":"client@example.com","subject":"제목","body":"본문","idempotencyKey":"idem-1"}'],
    ['/api/v1/projects/p1/change-requests/cr1/gmail-replies', 'GET', undefined],
  ])
})

test('classifyGmailActionError maps compose scope, revoked token, and uncertain 5xx errors', () => {
  const composeErr = mail.classifyGmailActionError(new ApiError(403, 'MAIL_COMPOSE_SCOPE_REQUIRED', '권한 필요'))
  assert.equal(composeErr.needsAuth, true)
  assert.equal(composeErr.authKind, 'compose')

  const revokedErr = mail.classifyGmailActionError(new ApiError(409, 'MAIL_CONNECTION_REVOKED', '만료됨'))
  assert.equal(revokedErr.needsAuth, true)
  assert.equal(revokedErr.authKind, 'reconnect')

  const serverErr = mail.classifyGmailActionError(new ApiError(502, 'MAIL_GMAIL_UNAVAILABLE', '오류', true))
  assert.equal(serverErr.uncertain, true)
  assert.equal(serverErr.retryable, true)
})

test('run todos: remaining excludes done and PM-skipped todos, reply draft needs email or scope_reply body', async () => {
  const todos = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/runTodos.ts')
  const list = [
    { todo_id: 'pm_reply:C-1', kind: 'pm_reply', title: 'R1 일정 회신', item_ids: ['C-1'], owner: 'pm', status: 'pending' },
    { todo_id: 'assess_scope:C-2', kind: 'assess_scope', title: 'R2 범위 판정', item_ids: ['C-2'], owner: 'ai', status: 'done' },
    { todo_id: 'draft_reply', kind: 'draft_reply', title: '답장 초안 작성', item_ids: [], owner: 'ai', status: 'blocked' },
    { todo_id: 'estimate:C-3', kind: 'estimate', title: 'R3 견적 산정', item_ids: ['C-3'], owner: 'ai', status: 'rechecking' },
  ]
  assert.deepEqual(todos.remainingTodos(list).map((t) => t.todo_id), ['pm_reply:C-1', 'draft_reply', 'estimate:C-3'])
  assert.equal(todos.TODO_STATUS_LABELS.rechecking, '재확인')
  assert.deepEqual(todos.remainingTodos(list, new Set(['pm_reply:C-1', 'draft_reply', 'estimate:C-3'])), [])
  assert.deepEqual(todos.remainingTodos(undefined), [])
  assert.equal(todos.hasReplyDraft({ documents: { email: { body: '본문' } } }), true)
  assert.equal(todos.hasReplyDraft({ documents: { agreement: { body: '합의서' } } }), false)
})

test('send reply forwards skipped todo ids and pending-todo rejection is not retryable', async () => {
  let sent
  globalThis.fetch = async (_url, init) => { sent = JSON.parse(init.body); return respond({ messageId: 'm', threadId: 't', fromEmail: 'a@b.c', to: 'c@d.e', sentAt: '', alreadySent: false }) }
  await mail.sendChangeRequestGmailReply('p', 'r', { to: 'c@d.e', subject: 's', body: 'b', idempotencyKey: 'k', skippedTodoIds: ['pm_reply:C-1'] })
  assert.deepEqual(sent.skippedTodoIds, ['pm_reply:C-1'])
  const info = mail.classifyGmailActionError(new ApiError(409, 'MAIL_TODOS_PENDING', '답장 전에 끝나지 않은 할 일이 있습니다: R1 일정 회신'))
  assert.equal(info.retryable, false)
  assert.equal(info.uncertain, false)
})
