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

test('ChatEvidenceCard and ChatPresentationCards render GitHub evidence and charts safely', async () => {
  const React = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { ChatCitationsSection } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/ChatEvidenceCard.tsx')
  const { ChatPresentationSection } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/ChatPresentationCards.tsx')

  const citationsHtml = renderToStaticMarkup(
    React.createElement(ChatCitationsSection, {
      messageId: 'm-gh-1',
      citations: [
        {
          sourceType: 'GITHUB_PR',
          documentId: null,
          documentTitle: null,
          documentVersionId: null,
          documentVersionNo: null,
          pageNumber: null,
          sectionId: null,
          documentChunkId: null,
          quote: null,
          verified: true,
          referenceId: 'Weave-B2B/weave-msa#104',
          label: 'Weave-B2B/weave-msa#104 · feat: GitHub 연동',
          url: 'https://github.com/Weave-B2B/weave-msa/pull/104',
          status: 'merged',
          assignee: 'dev1',
          repo: 'Weave-B2B/weave-msa',
          repositoryId: 101,
          mergedAt: '2026-12-02T10:00:00Z',
          issueKeys: ['WEAVE-123'],
        },
      ],
      baseline: null,
      onOpenEvidenceOverlay: () => {},
    }),
  )
  assert.equal(citationsHtml.includes('참고한 GitHub 개발 활동'), true)
  assert.equal(citationsHtml.includes('Weave-B2B/weave-msa#104'), true)
  assert.equal(citationsHtml.includes('merged'), true)

  const vizHtml = renderToStaticMarkup(
    React.createElement(ChatPresentationSection, {
      presentation: [
        {
          type: 'github_activity_summary',
          data: { repositoryCount: 2, pullRequestCount: 3, mergedCount: 2, openCount: 1, commitCount: 9, contributorCount: 2, activeDaysCount: 4, truncated: false },
        },
        {
          type: 'combined_feature_activity',
          data: { jira_issue_count: 2, pull_request_count: 3, merged_pr_count: 2, open_pr_count: 1, commit_count: 9, recorded_effort_hours: 16, recorded_effort_md: 2 },
        },
      ],
    }),
  )
  assert.equal(vizHtml.includes('GitHub 개발 활동 요약'), true)
  assert.equal(vizHtml.includes('Jira · GitHub 통합 개발 활동'), true)
  assert.equal(vizHtml.includes('16h (2MD)'), true)
})

test('GitHub citations and PR table cap initial items to 4 with expand toggle', async () => {
  const React = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { ChatCitationsSection } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/ChatEvidenceCard.tsx')
  const { ChatPresentationSection } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/ChatPresentationCards.tsx')

  const citations = [1, 2, 3, 4, 5, 6].map((n) => ({
    sourceType: 'GITHUB_PR',
    documentId: null,
    documentTitle: null,
    documentVersionId: null,
    documentVersionNo: null,
    pageNumber: null,
    sectionId: null,
    documentChunkId: null,
    quote: null,
    verified: true,
    referenceId: `Weave-B2B/weave-msa#${n}`,
    label: `Weave-B2B/weave-msa#${n} · PR ${n}`,
    url: `https://github.com/Weave-B2B/weave-msa/pull/${n}`,
    status: 'merged',
    repo: 'Weave-B2B/weave-msa',
  }))

  const citHtml = renderToStaticMarkup(
    React.createElement(ChatCitationsSection, {
      messageId: 'm-cap-1',
      citations,
      baseline: null,
      onOpenEvidenceOverlay: () => {},
    }),
  )
  assert.equal(citHtml.includes('Weave-B2B/weave-msa#4'), true)
  assert.equal(citHtml.includes('Weave-B2B/weave-msa#5'), false)
  assert.equal(citHtml.includes('더 보기 (+2건)'), true)

  const prHtml = renderToStaticMarkup(
    React.createElement(ChatPresentationSection, {
      presentation: [
        {
          type: 'github_pr_table',
          data: {
            total: 6,
            pullRequests: [1, 2, 3, 4, 5, 6].map((n) => ({
              ref: `Weave-B2B/weave-msa#${n}`,
              title: `PR ${n}`,
              author: 'dev1',
              state: 'merged',
              url: `https://github.com/Weave-B2B/weave-msa/pull/${n}`,
            })),
          },
        },
      ],
    }),
  )
  assert.equal(prHtml.includes('Weave-B2B/weave-msa#4'), true)
  assert.equal(prHtml.includes('Weave-B2B/weave-msa#5'), false)
  assert.equal(prHtml.includes('더 보기 (+2건)'), true)
})
