import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const chatApi = await server.ssrLoadModule('/src/features/ai-workspace/api/chat.ts')
const useRequestChatMod = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/useRequestChat.ts')
const originalFetch = globalThis.fetch
const respond = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
after(async () => { globalThis.fetch = originalFetch; await server.close() })

test('getChatMessages requests the request-scoped chat endpoint', async () => {
  globalThis.fetch = async (path, init) => {
    assert.equal(path, '/api/v1/projects/p-1/change-requests/cr-1/chat/messages')
    assert.equal(init.method ?? 'GET', 'GET')
    return respond({ threadId: 'th-1', projectId: 'p-1', changeRequestId: 'cr-1', messages: [] })
  }
  const res = await chatApi.getChatMessages('p-1', 'cr-1')
  assert.equal(res.threadId, 'th-1')
  assert.deepEqual(res.messages, [])
})

test('sendChatMessage posts question and clientMessageId without mutating request data', async () => {
  globalThis.fetch = async (path, init) => {
    assert.equal(path, '/api/v1/projects/p-1/change-requests/cr-1/chat/messages')
    assert.equal(init.method, 'POST')
    const body = JSON.parse(init.body)
    assert.equal(body.question, '범위 외 판단 사유가 뭐야?')
    assert.equal(body.clientMessageId, 'cid-1')
    return respond({
      threadId: 'th-1',
      userMessage: { messageId: 'm-1', role: 'USER', content: body.question, citations: [], status: 'COMPLETED', createdAt: '2026-12-09T09:00:00Z' },
      assistantMessage: { messageId: 'm-2', role: 'ASSISTANT', content: '계약서 제12조에 근거합니다.', citations: [], status: 'COMPLETED', createdAt: '2026-12-09T09:00:01Z' },
    })
  }
  const res = await chatApi.sendChatMessage('p-1', 'cr-1', { question: '범위 외 판단 사유가 뭐야?', clientMessageId: 'cid-1' })
  assert.equal(res.assistantMessage.content, '계약서 제12조에 근거합니다.')
})

test('citationToResolvedEvidence maps document citation and respects message baseline version', () => {
  const ev = useRequestChatMod.citationToResolvedEvidence(
    {
      sourceType: 'DOCUMENT',
      documentId: 'doc-1',
      documentTitle: '표준 개발 계약서',
      documentVersionId: 'dv-1',
      documentVersionNo: 2,
      baselineVersionNo: 2,
      pageNumber: 4,
      sectionId: 'sec-12',
      documentChunkId: 'chunk-12',
      quote: '유상 처리한다.',
      verified: true,
      referenceId: 'sec-12',
      label: '표준 개발 계약서 v2 · 4쪽',
    },
    { baselineId: 'bl-current', baselineVersionNo: 5, documents: [] },
    'bl-old',
  )
  assert.equal(ev.documentId, 'doc-1')
  assert.equal(ev.documentVersionId, 'dv-1')
  assert.equal(ev.pageNumber, 4)
  assert.equal(ev.versionLabel, 'v2.0')
  assert.equal(ev.baselineLabel, '기준선 v2.0')
  assert.equal(ev.verified, true)

  const evWithoutBaselineVer = useRequestChatMod.citationToResolvedEvidence(
    {
      sourceType: 'DOCUMENT',
      documentId: 'doc-1',
      documentTitle: '표준 개발 계약서',
      documentVersionId: 'dv-1',
      documentVersionNo: 2,
      pageNumber: 4,
      sectionId: 'sec-12',
      documentChunkId: 'chunk-12',
      quote: '유상 처리한다.',
      verified: true,
      referenceId: 'sec-12',
      label: '표준 개발 계약서 v2 · 4쪽',
    },
    { baselineId: 'bl-current', baselineVersionNo: 5, documents: [] },
    'bl-old',
  )
  assert.equal(evWithoutBaselineVer.baselineLabel, '연결된 기준선')
})

test('resolveParentUserMessage matches exact replyToMessageId among multiple turns', () => {
  const messages = [
    { messageId: 'u-1', role: 'USER', content: '첫 번째 질문', clientMessageId: 'c-1', citations: [], status: 'COMPLETED', createdAt: '2026-12-09T09:00:00Z' },
    { messageId: 'a-1', role: 'ASSISTANT', content: '실패 1', clientMessageId: null, replyToMessageId: 'u-1', citations: [], status: 'FAILED', createdAt: '2026-12-09T09:00:01Z' },
    { messageId: 'u-2', role: 'USER', content: '두 번째 질문', clientMessageId: 'c-2', citations: [], status: 'COMPLETED', createdAt: '2026-12-09T09:01:00Z' },
    { messageId: 'a-2', role: 'ASSISTANT', content: '실패 2', clientMessageId: null, replyToMessageId: 'u-2', citations: [], status: 'FAILED', createdAt: '2026-12-09T09:01:01Z' },
  ]
  const parent = useRequestChatMod.resolveParentUserMessage(messages, messages[3])
  assert.equal(parent?.messageId, 'u-2')
  assert.equal(parent?.content, '두 번째 질문')

  const next = useRequestChatMod.applyRetryTurnState(messages, 'c-2', {
    messageId: 'opt-c-2',
    role: 'USER',
    content: '두 번째 질문',
    clientMessageId: 'c-2',
    citations: [],
    status: 'PENDING',
    createdAt: '2026-12-09T09:02:00Z',
  })
  assert.equal(next.some((m) => m.messageId === 'a-1'), true)
  assert.equal(next.some((m) => m.messageId === 'a-2'), false)
})

test('chat module exports Jira presentation and citation types cleanly', async () => {
  const presMod = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/ChatPresentationCards.tsx')
  const evMod = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/ChatEvidenceCard.tsx')
  assert.equal(typeof presMod.ChatPresentationSection, 'function')
  assert.equal(typeof evMod.ChatCitationsSection, 'function')
})

test('IssueProgressCard separates unknown from todo and shows partial badge', async () => {
  const React = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const presMod = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/ChatPresentationCards.tsx')
  const html = renderToStaticMarkup(
    React.createElement(presMod.ChatPresentationSection, {
      presentation: [
        {
          type: 'issue_progress',
          data: {
            total: 4,
            completed: 1,
            inProgress: 1,
            todo: 1,
            unknown: 1,
            completionRate: 25,
            partial: true,
            scopeLabel: '조회된 관련 이슈 4건 기준 · 상한 도달로 일부만 포함',
          },
        },
        {
          type: 'effort_summary',
          data: {
            original_estimate_hours: 16,
            recorded_hours: null,
            remaining_estimate_hours: 16,
            has_worklogs: false,
            isPartial: true,
            note: '일부 이슈 Worklog 조회 실패',
          },
        },
      ],
    })
  )
  assert.equal(html.includes('미착수 1'), true)
  assert.equal(html.includes('미확인 1'), true)
  assert.equal(html.includes('is-unknown'), true)
  assert.equal(html.includes('일부 조회 기준'), true)
  assert.equal(html.includes('일부 조회·실패'), true)
})
