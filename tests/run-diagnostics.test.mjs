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

test('stop cause summary explains yellow holds, question waits, errors and step tags in Korean', async () => {
  const waitingHold = panel.summarizeStopCause({
    runId: 'run-1', status: 'waiting', action: null, reason: '단가표 확인이 필요합니다.', stateRevision: 5,
    agentStates: { agent1: { status: 'COMPLETED', currentResultId: 'r1', resultRevision: 1, stale: false } },
    estimateSummary: {},
  })
  assert.equal(waitingHold.tone, 'warning')
  assert.match(waitingHold.badge, /노란색 보류 · waiting/)
  assert.match(waitingHold.detail, /단가표 확인이 필요합니다/)

  const questionWait = panel.summarizeStopCause({
    runId: 'run-2', status: 'waiting_input', action: 'answer', reason: null, stateRevision: 6,
    questions: [{ question_id: 'q1', text: '권한 확인', status: 'open', stage: 'agent2' }],
    agentStates: {}, estimateSummary: {},
  })
  assert.equal(questionWait.tone, 'warning')
  assert.match(questionWait.headline, /확인 질문 1건/)

  const errSummary = panel.summarizeStopCause(
    { runId: 'run-3', status: 'error', action: 'retry', reason: '모델 호출 실패', stateRevision: 7, failureCode: 'TOOL_EXECUTION_FAILED', agentStates: {}, estimateSummary: {} },
    'failed',
    { stageTitle: '영향·공수·일정 산정', message: '모델 호출 실패', code: 'TOOL_EXECUTION_FAILED', status: 502, retryable: true },
  )
  assert.equal(errSummary.tone, 'error')
  assert.match(errSummary.headline, /TOOL_EXECUTION_FAILED · HTTP 502/)

  const collapsedWithView = renderToStaticMarkup(React.createElement(panel.RunDiagnosticsPanel, {
    projectId: 'p', requestId: 'r', runId: 'run-1', revision: 5, allowed: true,
    view: { runId: 'run-1', status: 'waiting', action: null, reason: '단가 확인 필요', stateRevision: 5, agentStates: {}, estimateSummary: {} },
  }))
  assert.match(collapsedWithView, /노란색 보류 · waiting/)

  const stepsMod = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/DynamicExecutionSteps.tsx')
  const stepsHtml = renderToStaticMarkup(React.createElement(stepsMod.DynamicExecutionSteps, {
    steps: [{
      key: 'analyze_request', title: '요청 내용 및 항목 분석', summary: '요청 항목 3건 추출 완료',
      tone: 'completed', badgeLabel: '완료', badgeVariant: 'success', updatedAt: '방금',
    }],
  }))
  assert.match(stepsHtml, /1단계 · 요청 분석 \(Agent 1\)/)
})

test('blocker extraction and copyable diagnostic report summarize waiting/NEEDS_INPUT details cleanly', () => {
  const sampleView = {
    runId: 'cc7e3581-5d37-4d55-8421-aff83b6555fb',
    status: 'waiting',
    action: null,
    reason: '확인 필요 사항에 답하거나 판단을 수정한 뒤 AI 재분석을 눌러 주세요.',
    stateRevision: 51,
    agentStates: {
      agent1: { status: 'COMPLETED', currentResultId: '21c3999059c3', resultRevision: 1, stale: false },
      agent2: { status: 'COMPLETED', currentResultId: '3169a23c0bd5', resultRevision: 1, stale: false },
      agent3: { status: 'COMPLETED', currentResultId: '8f0bdf1821f5', resultRevision: 2, stale: false },
    },
    items: [{ item_id: 'item-1', display_no: '1', text: '엑셀 다운로드 기능 추가' }],
    latestScopeAnalysis: {
      assessments: [{
        item_id: 'item-1', label: 'unclear', rationale: '다운로드 권한 조건 확인 필요',
        evidence: [{ doc_id: 'd1', doc_version: 'v1', section_id: 's1', quote: '권한', verified: false }],
        missing_info: ['다운로드 가능 역할'], uncertainties: [],
      }],
    },
    assumptions: [{
      stage: 'agent3', kind: 'unasked', slot: 'role_grade', item_ids: ['item-1'],
      text: '등급 미확인으로 최종 검토 전 확인 필요',
      policy: {
        version: 'clarification-policy/1', action: 'DEFER', block_level: 'final_review',
        answer_owner: 'pm', information_need: '투입 등급', affected_outputs: ['effort'],
        affected_stages: ['agent3'], assumption_allowed: false, priority: 1,
      },
    }],
    estimateSummary: {
      resultStatus: 'NEEDS_INPUT',
      estimates: [{ item_ids: ['item-1'], status: 'not_estimable', lines: [] }],
      plan_detail: {
        unavailable_reason: '인력 미배정 또는 엑셀과 맞지 않는 작업이 있어 완료일·일정 영향을 계산하지 않음',
        unassigned: ['기능 개발(BE): 담당자 미지정'],
      },
      pricing: { provisional_reasons: ['미등록 직군 등급'] },
    },
  }

  const blockers = panel.extractRunBlockers(sampleView)
  assert.equal(blockers.notEstimableGroups.length, 1)
  assert.equal(blockers.blockingAssumptions.length, 1)
  assert.equal(blockers.scopeIssues.length, 1)
  assert.deepEqual(blockers.unassignedTasks, ['기능 개발(BE): 담당자 미지정'])
  assert.deepEqual(blockers.provisionalReasons, ['미등록 직군 등급'])

  const report = panel.formatDiagnosticsReport({
    projectId: 'proj-1',
    requestId: 'req-1',
    runId: sampleView.runId,
    view: sampleView,
    hasBaseline: true,
    diagnostics: {
      runId: sampleView.runId,
      holdReason: '확인 필요 사항에 답하거나 판단을 수정한 뒤 AI 재분석을 눌러 주세요.',
      a3Needs: [
        {
          kind: 'more_evidence',
          topic: '기존 권한 검증 범위 재확인',
          source: 'agent3',
          target: 'agent2',
          blocking: true,
          itemIds: ['item-1'],
        },
        {
          kind: 'not_required',
          topic: '비차단 참고 항목',
          source: 'server',
          blocking: false,
          itemIds: ['item-1'],
        },
      ],
      failures: [],
    },
  })
  assert.match(report, /\[Weave 개발자 진단 리포트\]/)
  assert.match(report, /coordination\.hold_reason 원문: 확인 필요 사항에 답하거나 판단을 수정한 뒤 AI 재분석을 눌러 주세요\./)
  assert.match(report, /\[Agent 3 차단 needs \(a3\.needs · blocking=True\): 1건\]/)
  assert.match(report, /\[kind=more_evidence · source=agent3 · target=agent2\] 기존 권한 검증 범위 재확인 \(대상: 1 엑셀 다운로드 기능 추가\)/)
  assert.doesNotMatch(report, /비차단 참고 항목/)
  assert.match(report, /공수 미산정\(not_estimable\) 그룹: 1건/)
  assert.match(report, /보류·차단 가정\(assumptions\): 1건/)
  assert.match(report, /범위 판단 보류·근거 미검증 항목: 1건/)
  assert.match(report, /기능 개발\(BE\): 담당자 미지정/)
  assert.match(report, /미등록 직군 등급/)
})
