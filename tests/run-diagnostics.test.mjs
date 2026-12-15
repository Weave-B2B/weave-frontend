import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const server = await createServer({ cacheDir: '/tmp/weave-diagnostics-vite-test', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const panel = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/RunDiagnosticsPanel.tsx')
const api = await server.ssrLoadModule('/src/features/ai-workspace/api/workflow.ts')
const originalFetch = globalThis.fetch
after(async () => { globalThis.fetch = originalFetch; await server.close() })

test('only active-company administrators see the diagnostics control; never fetch on initial render', () => {
  for (const role of ['OWNER', 'ADMIN', 'COMPANY_ADMIN']) assert.equal(panel.canReadDiagnostics(role), true)
  for (const role of ['PM', 'MEMBER', 'APPROVER', '']) assert.equal(panel.canReadDiagnostics(role), false)
  globalThis.fetch = () => { throw new Error('must not prefetch diagnostics') }
  const props = { projectId: 'p', requestId: 'r', runId: 'run', revision: 3 }
  assert.equal(renderToStaticMarkup(React.createElement(panel.RunDiagnosticsPanel, { ...props, allowed: false })), '')
  const html = renderToStaticMarkup(React.createElement(panel.RunDiagnosticsPanel, { ...props, allowed: true }))
  assert.match(html, /개발자 진단 펼치기/)
  assert.match(html, /aria-expanded="false"/)
  assert.doesNotMatch(html, /호출 스택/)
})

test('diagnostics API uses encoded identifiers, no-store and abort signal; preserves denial', async () => {
  const controller = new AbortController()
  let calls = 0
  globalThis.fetch = async (url, options) => {
    calls++
    assert.equal(url, '/api/v1/projects/p%2F1/change-requests/r%2F2/orchestrations/diagnostics')
    assert.equal(options.cache, 'no-store')
    assert.ok(options.signal)
    return new Response(JSON.stringify({ code: 'GLOBAL_FORBIDDEN', message: '권한 없음' }), { status: 403 })
  }
  await assert.rejects(api.getRunDiagnostics('p/1', 'r/2', controller.signal), error => error.status === 403)
  assert.equal(calls, 1)
})

test('failure details show typed evidence, escaped text and a truthful legacy fallback', () => {
  const failure = { resultId: 'result-2', stage: 'AGENT3', resultRevision: 2, code: 'TOOL_EXECUTION_FAILED',
    occurredAt: '2026-12-15T09:31:00Z', diagnostic: { diagnosticId: 'd', provider: 'openai', model: 'test-model',
      exceptionType: 'RuntimeError', rootCauseType: 'ValidationError', message: '<script>unsafe</script>',
      httpStatus: 429, exceptionChain: ['RuntimeError', 'ValidationError'],
      validationErrors: [{ type: 'float_parsing', location: ['estimates', 0, 'md'] }],
      frames: [{ file: 'app/calculate.py', function: 'calculate', line: 42 }] } }
  const html = renderToStaticMarkup(React.createElement(panel.RunFailure, { failure, runId: 'run' }))
  assert.match(html, /HTTP 429/)
  assert.match(html, /app\/calculate.py:42 in calculate/)
  assert.match(html, /estimates.0.md : float_parsing/)
  assert.match(html, /&lt;script&gt;/)
  assert.doesNotMatch(html, /<script>/)
  const legacy = renderToStaticMarkup(React.createElement(panel.RunFailure, { failure: { ...failure, diagnostic: null }, runId: 'run' }))
  assert.match(legacy, /원본 오류를 복원할 수 없습니다/)
  assert.doesNotMatch(legacy, /test-model/)
})
