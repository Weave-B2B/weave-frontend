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
