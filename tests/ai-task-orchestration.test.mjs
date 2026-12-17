import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const { ApiError } = await server.ssrLoadModule('/src/shared/api/client.ts')
const workflow = await server.ssrLoadModule('/src/features/ai-workspace/api/workflow.ts')
const runnerMod = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/orchestrationRunner.ts')
const { answerQuestionSafely } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/questionAnswer.ts')
const { createContinuationRecovery } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/orchestrationRecovery.ts')
const stepsMod = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/orchestrationSteps.ts')
const evidenceMod = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/contractEvidence.ts')
const { DynamicExecutionSteps } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/DynamicExecutionSteps.tsx')
const { AiOrchestrationView } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/AiOrchestrationView.tsx')
const { AiWorkspaceView } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/AiWorkspaceView.tsx')
const { WorkspaceQuestionCard, QuestionAnswerHistory } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/WorkspaceQuestionCard.tsx')

const originalFetch = globalThis.fetch

beforeEach(() => {
  runnerMod.clearOrchestrationSessionCache()
})

after(async () => {
  globalThis.fetch = originalFetch
  await server.close()
})

function makeAgentStates(a1 = 'NOT_STARTED', a2 = 'NOT_STARTED', a3 = 'NOT_STARTED') {
  return {
    agent1: { status: a1, currentResultId: a1 === 'COMPLETED' ? 'r-a1' : null, resultRevision: a1 === 'COMPLETED' ? 1 : null, stale: false },
    agent2: { status: a2, currentResultId: a2 === 'COMPLETED' ? 'r-a2' : null, resultRevision: a2 === 'COMPLETED' ? 1 : null, stale: false },
    agent3: { status: a3, currentResultId: a3 === 'COMPLETED' ? 'r-a3' : null, resultRevision: a3 === 'COMPLETED' ? 1 : null, stale: false },
  }
}

test('changed workbook offers recalculation and sends revision while preserving the rate card', async () => {
  const failed = { runId: 'workbook-changed', status: 'error', stateRevision: 12, action: null,
    reason: '일정·공수 자료가 변경되었습니다. 현재 승인 자료로 재산정해 주세요.',
    failureCode: 'IMPACT_WORKBOOK_CHANGED', agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'FAILED'),
    estimateSummary: {}, questions: [] }
  let captured
  const runner = runnerMod.createOrchestrationRunner('p', 'workbook', { useSessionCache: false,
    api: { getStatus: async () => failed,
      recalculateStepMode: async (...args) => { captured = args; return { ...failed, status: 'waiting_final_review', stateRevision: 15, failureCode: null } } },
  })
  try {
    await runner.loadInitialStatus()
    const html = renderToStaticMarkup(React.createElement(AiOrchestrationView, {
      crNumber: 'CR-TEST', crTitle: '자료 변경', memberName: '테스트', baseline: null,
      projectDetail: null, snapshot: runner.getSnapshot(), canAnalyze: true,
      onBack() {}, onNavigateSubview() {}, onOpenBaseline() {}, onOpenRateCardSettings() {},
      onStartAnalysis() {}, onResumeAnalysis() {}, onRecalculateAnalysis() {}, onDismissDelay() {}, onRequestCancelModal() {},
    }))
    assert.match(html, /현재 승인 자료로 재산정/)
    assert.doesNotMatch(html, /<button[^>]*>다시 시도<\/button>/)
    const blockedHtml = renderToStaticMarkup(React.createElement(AiOrchestrationView, {
      crNumber: 'CR-TEST', crTitle: '자료 변경', memberName: '테스트', baseline: null,
      projectDetail: null, snapshot: { ...runner.getSnapshot(), errorDetail: {
        stageTitle: '영향 산정', code: 'GLOBAL_CONFLICT', message: '현재 승인된 일정·공수 자료가 없습니다', status: 409, retryable: false,
      } }, canAnalyze: true, onBack() {}, onNavigateSubview() {}, onOpenBaseline() {}, onOpenRateCardSettings() {},
      onStartAnalysis() {}, onResumeAnalysis() {}, onRecalculateAnalysis() {}, onDismissDelay() {}, onRequestCancelModal() {},
    }))
    assert.match(blockedHtml, /현재 승인 자료로 재산정/)
    await runner.recalculate('변경된 일정·공수 자료 반영', undefined, true)
    assert.equal(captured[2], '변경된 일정·공수 자료 반영')
    assert.equal(captured[3], undefined)
    assert.equal(captured[5], 12)
  } finally { runner.dispose() }
})

test('continuation recovery coalesces requests, backs off failures and ignores a disposed or changed run', async () => {
  const view = { runId: 'recovery', status: 'ready', stateRevision: 8 }
  let clock = 0, calls = 0, current = true, release
  const recover = createContinuationRecovery({ now: () => clock, signal: () => undefined,
    isCurrent: () => current,
    request: () => { calls++; return new Promise((resolve) => { release = resolve }) },
  })
  const pending = recover(view, 1)
  assert.equal(await recover(view, 1), null)
  assert.equal(calls, 1)
  current = false
  release({ ...view, status: 'running', stateRevision: 9 })
  assert.equal(await pending, null)
  current = true
  clock += 1000
  const changed = recover(view, 2)
  release({ ...view, runId: 'different', stateRevision: 9 })
  assert.equal(await changed, null)
  let failedCalls = 0
  const retry = createContinuationRecovery({ now: () => clock, signal: () => undefined, isCurrent: () => true,
    request: async () => { failedCalls++; throw new ApiError(409, 'CONFLICT', 'moved') } })
  assert.equal(await retry(view, 2), null)
  assert.equal(await retry(view, 2), null)
  assert.equal(failedCalls, 1)
  clock += 1000
  assert.equal(await retry(view, 2), null)
  assert.equal(failedCalls, 2)
})

test('ready reentry recovers once through continue without replaying answers, step or resume', async () => {
  let continues = 0, steps = 0, resumes = 0
  const ready = { runId: 'reentry', status: 'ready', stateRevision: 8, action: null, reason: null,
    agentStates: makeAgentStates('COMPLETED'), estimateSummary: {}, questions: [] }
  const runner = runnerMod.createOrchestrationRunner('p', 'ready-reentry', { useSessionCache: false,
    api: { getStatus: async () => ready, continueRun: async () => { continues++; return { ...ready, status: 'waiting_final_review', stateRevision: 12 } },
      step: async () => { steps++; throw new Error('unexpected step') }, resume: async () => { resumes++; throw new Error('unexpected resume') } },
  })
  try {
    const loaded = await runner.loadInitialStatus()
    assert.equal(loaded.status, 'waiting_final_review')
    assert.equal(continues, 1)
    assert.equal(steps, 0)
    assert.equal(resumes, 0)
    assert.equal(runner.getSnapshot().view.status, 'waiting_final_review')
  } finally { runner.dispose() }
})

test('running watch recovers an expired lease reported ready without waiting for stall timeout', async () => {
  let reads = 0, continues = 0
  const base = { runId: 'expired', stateRevision: 8, action: null, reason: null,
    agentStates: makeAgentStates('RUNNING'), estimateSummary: {} }
  const runner = runnerMod.createOrchestrationRunner('p', 'expired', { useSessionCache: false,
    pollIntervalMs: 10, stallThresholdMs: 60_000,
    api: { getStatus: async () => ({ ...base, status: ++reads === 1 ? 'running' : 'ready' }),
      continueRun: async () => { continues++; return { ...base, status: 'waiting_final_review', stateRevision: 12 } } },
  })
  try {
    await runner.loadInitialStatus()
    await new Promise((r) => setTimeout(r, 60))
    assert.equal(continues, 1)
    assert.equal(runner.getSnapshot().view.status, 'waiting_final_review')
  } finally { runner.dispose() }
})

test('ready recovery never advances unknown questions or PM hold', async () => {
  for (const extra of [{ questions: [{ question_id: 'q', status: 'resolved', disposition: 'unknown', blocking: true }] }, { reason: 'PM hold' }]) {
    let continues = 0
    const view = { runId: 'held', status: 'ready', stateRevision: 8, action: null, reason: null,
      agentStates: makeAgentStates(), estimateSummary: {}, ...extra }
    const runner = runnerMod.createOrchestrationRunner('p', 'held', { useSessionCache: false, pollIntervalMs: 10,
      api: { getStatus: async () => view, continueRun: async () => { continues++; return view } } })
    try {
      await runner.loadInitialStatus()
      await new Promise((r) => setTimeout(r, 35))
      assert.equal(continues, 0)
    } finally { runner.dispose() }
  }
})

test('a question without choices offers a free-text answer', () => {
  const markup = renderToStaticMarkup(React.createElement(WorkspaceQuestionCard, {
    question: { question_id: 'q', text: '어떤 규칙인가요?', status: 'open', choices: [] },
    canAnswer: true, onAnswer: async () => {},
  }))
  assert.match(markup, /<textarea/)
  assert.match(markup, /답변하고 계속/)
})

test('answer response continues from its latest revision without a duplicate resume', async () => {
  const revisions = []
  let resumes = 0
  const base = { runId: 'answer-run-12345678', action: null, reason: null, agentStates: makeAgentStates('COMPLETED'), estimateSummary: {} }
  const runner = runnerMod.createOrchestrationRunner('p', 'answer', {
    useSessionCache: false,
    api: {
      startStepMode: async () => ({ ...base, status: 'waiting_input', stateRevision: 3 }),
      resume: async () => { resumes++; throw new Error('unexpected resume') },
      step: async (_p, _r, revision) => {
        revisions.push(revision)
        return { ...base, status: 'waiting_final_review', stateRevision: 7 }
      },
    },
  })
  await runner.start()
  await runner.continueAfterAnswer({ ...base, status: 'ready', stateRevision: 6 })
  assert.deepEqual(revisions, [6])
  assert.equal(resumes, 0)
  assert.equal(runner.getSnapshot().view.status, 'waiting_final_review')
  runner.dispose()
})

test('resume timeout after server restart of execution recovers latest state without another resume', async () => {
  let resumes = 0
  const base = { runId: 'resume-run', action: null, reason: null, agentStates: makeAgentStates('COMPLETED'), estimateSummary: {} }
  const runner = runnerMod.createOrchestrationRunner('p', 'resume-recovery', { useSessionCache: false, pollIntervalMs: 50_000,
    api: {
      startStepMode: async () => ({ ...base, status: 'error', stateRevision: 3 }),
      resume: async () => { resumes++; throw new ApiError(0, 'TIMEOUT', '시간 초과') },
      getStatus: async () => ({ ...base, status: 'running', stateRevision: 6 }),
    },
  })
  await runner.start()
  await runner.resume()
  assert.equal(resumes, 1)
  assert.equal(runner.getSnapshot().view.stateRevision, 6)
  assert.equal(runner.getSnapshot().errorDetail, null)
  runner.dispose()
})

test('optional confirmations do not turn a running analysis into blocking question wait', async () => {
  const view = { runId: 'optional-run', status: 'running', action: null, reason: null, stateRevision: 5,
    agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED'), documents: { email: { body: '초안' } },
    questions: [{ question_id: 'q', text: '선호 문구는?', status: 'open', blocking: false }], estimateSummary: {} }
  const runner = runnerMod.createOrchestrationRunner('p', 'optional', { useSessionCache: false, pollIntervalMs: 50_000,
    api: { getStatus: async () => view } })
  await runner.loadInitialStatus()
  assert.equal(runner.getSnapshot().variant, 'running')
  runner.dispose()
})

test('workflow step-mode API sends autoExecute:false and uses extended timeout without breaking legacy APIs', async () => {
  const calls = []
  globalThis.fetch = async (path, init) => {
    calls.push([path, JSON.parse(init.body || '{}')])
    return new Response(
      JSON.stringify({
        runId: 'run-12345678',
        status: 'ready',
        action: 'analyze_request',
        reason: null,
        stateRevision: 1,
        agentStates: makeAgentStates('COMPLETED'),
        estimateSummary: {},
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  await workflow.startOrchestrationStepMode('proj-1', 'req-1')
  await workflow.stepOrchestration('proj-1', 'req-1', 1)
  await workflow.resumeOrchestration('proj-1', 'req-1', { expectedStateRevision: 2, operationId: 'op-1' })
  await workflow.recalculateOrchestrationStepMode('proj-1', 'req-1', '자료 변경', undefined, undefined, 12)

  assert.deepEqual(calls, [
    ['/api/v1/projects/proj-1/change-requests/req-1/orchestrations/start', { autoExecute: false }],
    ['/api/v1/projects/proj-1/change-requests/req-1/orchestrations/step', { expectedStateRevision: 1 }],
    ['/api/v1/projects/proj-1/change-requests/req-1/orchestrations/resume', { expectedStateRevision: 2, operationId: 'op-1' }],
    ['/api/v1/projects/proj-1/change-requests/req-1/orchestrations/recalculate', { autoExecute: false, reason: '자료 변경', preserveRateCard: true, expectedStateRevision: 12 }],
  ])
})

test('initial state renders 0 execution steps (never pre-populates 1~7 fixed steps) and sequentially appends checkmarks', async () => {
  let stepResolve
  const observedStepCounts = []

  const runner = runnerMod.createOrchestrationRunner('proj-1', 'req-1', {
    useSessionCache: false,
    pollIntervalMs: 50_000,
    api: {
      getStatus: async () => {
        throw new ApiError(404, 'GLOBAL_NOT_FOUND', 'Run not found')
      },
      startStepMode: async () => ({
        runId: '11112222-3333-4444-5555-666677778888',
        status: 'ready',
        action: 'analyze_request',
        reason: null,
        stateRevision: 2,
        agentStates: makeAgentStates('COMPLETED', 'NOT_STARTED', 'NOT_STARTED'),
        items: [
          { item_id: 'i1', display_no: 'R1', text: 'CSV 다운로드 추가' },
          { item_id: 'i2', display_no: 'R2', text: '12/31 인수 포함 여부' },
        ],
        estimateSummary: {},
      }),
      step: async (_p, _r, rev) => {
        observedStepCounts.push(runner.getSnapshot().steps.map((s) => `${s.key}:${s.tone}`))
        if (rev === 2) {
          await new Promise((r) => {
            stepResolve = r
          })
          return {
            runId: '11112222-3333-4444-5555-666677778888',
            status: 'ready',
            action: 'assess_scope',
            reason: null,
            stateRevision: 4,
            agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'NOT_STARTED'),
            items: [{ item_id: 'i1', text: 'CSV 다운로드 추가' }, { item_id: 'i2', text: '12/31 인수 포함 여부' }],
            latestScopeAnalysis: {
              status: 'READY_FOR_REVIEW',
              assessments: [
                { item_id: 'i1', label: 'out_of_scope', rationale: '신규 기능', evidence: [{ doc_id: 'd1', doc_version: 'v1', section_id: '3.2', quote: 'CSV 제외', verified: true }] },
              ],
            },
            estimateSummary: {},
          }
        }
        if (rev === 4) {
          return {
            runId: '11112222-3333-4444-5555-666677778888',
            status: 'ready',
            action: 'estimate_impact',
            reason: null,
            stateRevision: 6,
            agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED'),
            estimateSummary: {
              estimates: [{ item_ids: ['i1'], status: 'draft', lines: [{ task: 'CSV 구현', role: 'BE', md: 2.5, assumption: '', item_ids: ['i1'] }] }],
              pricing: { total_md: '2.5', supply_amount: 1250000 },
            },
          }
        }
        if (rev === 6) {
          return {
            runId: '11112222-3333-4444-5555-666677778888',
            status: 'ready',
            action: 'draft_documents',
            reason: null,
            stateRevision: 8,
            agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED'),
            documents: { email: { subject: '안내', body: '안내 본문' }, agreement: { subject: '합의서', body: '합의 본문' } },
            estimateSummary: { pricing: { total_md: '2.5', supply_amount: 1250000 } },
          }
        }
        return {
          runId: '11112222-3333-4444-5555-666677778888',
          status: 'waiting_final_review',
          action: null,
          reason: null,
          stateRevision: 9,
          agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED'),
          documents: { email: { subject: '안내', body: '안내 본문' }, agreement: { subject: '합의서', body: '합의 본문' } },
          estimateSummary: { pricing: { total_md: '2.5', supply_amount: 1250000 } },
        }
      },
    },
  })

  await runner.loadInitialStatus()
  assert.equal(runner.getSnapshot().notStarted, true)
  assert.equal(runner.getSnapshot().steps.length, 0)

  const emptyHtml = renderToStaticMarkup(React.createElement(DynamicExecutionSteps, { steps: runner.getSnapshot().steps }))
  assert.match(emptyHtml, /아직 시작된 실행 단계가 없습니다/)
  assert.doesNotMatch(emptyHtml, /data-step-key=/)

  const runPromise = runner.start()
  // start 직후에는 오직 'accepted' 1개 단계만 존재해야 하며 2~7단계가 미리 깔리면 안 된다
  assert.deepEqual(runner.getSnapshot().steps.map((s) => s.key), ['accepted'])

  await new Promise((r) => setTimeout(r, 10))
  // Agent 1 완료 직후 step(rev=2) 대기 중에는 accepted, analyze_request 2개만 있고 Agent 3 단계는 없어야 한다
  assert.deepEqual(runner.getSnapshot().steps.map((s) => s.key), ['accepted', 'analyze_request'])
  stepResolve()
  await runPromise

  const finalSteps = runner.getSnapshot().steps
  // link_quote는 발생하지 않았으므로 생략되어야 한다
  assert.deepEqual(
    finalSteps.map((s) => s.key),
    ['accepted', 'analyze_request', 'assess_scope', 'estimate_impact', 'draft_documents', 'waiting_final_review'],
  )
  assert.ok(finalSteps.every((s) => s.tone === 'completed'))
  assert.match(finalSteps[3].summary, /총 2\.5 MD · 공급가액 1,250,000원 산정/)

  const completedHtml = renderToStaticMarkup(React.createElement(DynamicExecutionSteps, { steps: finalSteps }))
  assert.match(completedHtml, />✓</)
  // 원형 인디케이터 안에 1~7 숫자가 절대 들어가면 안 된다
  assert.doesNotMatch(completedHtml, /wv-aitask__step-circle[^>]*>[1-7]</)
  runner.dispose()
})

test('conditional branches: 0 analyzable items holds without Agent 2/3, and status_check skips estimate_impact', async () => {
  // 케이스 1: 분석 가능 항목 0건 -> 즉시 hold 보류, Agent 2/3 미표시
  const holdRunner = runnerMod.createOrchestrationRunner('p', 'r-hold', {
    useSessionCache: false,
    pollIntervalMs: 50_000,
    api: {
      startStepMode: async () => ({
        runId: 'hold-run-0001',
        status: 'waiting',
        action: 'analyze_request',
        reason: '분석할 요청 항목이 없습니다.',
        stateRevision: 2,
        agentStates: makeAgentStates('COMPLETED', 'NOT_STARTED', 'NOT_STARTED'),
        items: [],
        estimateSummary: {},
      }),
    },
  })
  await holdRunner.start()
  assert.deepEqual(holdRunner.getSnapshot().steps.map((s) => s.key), ['accepted', 'analyze_request', 'waiting_hold'])
  assert.equal(holdRunner.getSnapshot().variant, 'needs_info')
  holdRunner.dispose()

  // 케이스 2: 진행 상황 문의(status_check) -> estimate_impact 없이 draft_documents 직행
  const directDraftRunner = runnerMod.createOrchestrationRunner('p', 'r-inquiry', {
    useSessionCache: false,
    pollIntervalMs: 50_000,
    api: {
      startStepMode: async () => ({
        runId: 'inq-run-0002',
        status: 'ready',
        action: 'analyze_request',
        reason: null,
        stateRevision: 2,
        agentStates: makeAgentStates('COMPLETED', 'NOT_STARTED', 'NOT_STARTED'),
        items: [{ item_id: 'q1', intent: 'status_check', text: '파인콘 이전 진행 상황 확인' }],
        estimateSummary: {},
      }),
      step: async (_p, _r, rev) => {
        if (rev === 2) {
          return {
            runId: 'inq-run-0002',
            status: 'ready',
            action: 'assess_scope',
            reason: null,
            stateRevision: 4,
            agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'NOT_STARTED'),
            latestScopeAnalysis: { assessments: [{ item_id: 'q1', label: 'in_scope', rationale: '기존 범위', evidence: [] }] },
            estimateSummary: {},
          }
        }
        if (rev === 4) {
          return {
            runId: 'inq-run-0002',
            status: 'ready',
            action: 'draft_documents',
            reason: null,
            stateRevision: 6,
            agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED'),
            documents: { email: { subject: '회신', body: '진행 중입니다.' } },
            estimateSummary: {},
          }
        }
        return {
          runId: 'inq-run-0002',
          status: 'waiting_final_review',
          action: null,
          reason: null,
          stateRevision: 7,
          agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED'),
          documents: { email: { subject: '회신', body: '진행 중입니다.' } },
          estimateSummary: {},
        }
      },
    },
  })
  await directDraftRunner.start()
  const inquiryKeys = directDraftRunner.getSnapshot().steps.map((s) => s.key)
  assert.equal(inquiryKeys.includes('estimate_impact'), false)
  assert.deepEqual(inquiryKeys, ['accepted', 'analyze_request', 'assess_scope', 'draft_documents', 'waiting_final_review'])
  assert.match(directDraftRunner.getSnapshot().steps[3].title, /검토 결과 및 회신 초안 정리/)
  directDraftRunner.dispose()
})

test('waiting_input pauses cleanly and Workspace/Orchestration render read-only question state without answer form', async () => {
  const runner = runnerMod.createOrchestrationRunner('p', 'r-q', {
    useSessionCache: false,
    pollIntervalMs: 50_000,
    api: {
      startStepMode: async () => ({
        runId: 'q-run-12345678',
        status: 'waiting_input',
        action: 'assess_scope',
        reason: null,
        stateRevision: 4,
        agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'NOT_STARTED'),
        items: [{ item_id: 'i1', display_no: 'R1', text: 'VIP 기준 확인' }],
        questions: [{ question_id: 'q-1', text: 'VIP 등급 판정 기준이 무엇인가요?', status: 'open', choices: ['매출액', '모름'], stage: 'agent2' }],
        latestScopeAnalysis: { assessments: [{ item_id: 'i1', label: 'unclear', rationale: '기준 불명확', evidence: [] }] },
        estimateSummary: {},
      }),
    },
  })
  await runner.start()
  const snap = runner.getSnapshot()
  assert.equal(snap.variant, 'needs_info')
  assert.equal(snap.steps[snap.steps.length - 1].key, 'waiting_input')

  const orchMarkup = renderToStaticMarkup(
    React.createElement(AiOrchestrationView, {
      crNumber: 'CR-001',
      crTitle: 'VIP 기준 확인',
      projectName: 'TripBranch',
      memberName: 'mintee',
      baseline: null,
      projectDetail: null,
      snapshot: snap,
      canAnalyze: true,
      onBack() {},
      onNavigateSubview() {},
      onStartAnalysis() {},
      onResumeAnalysis() {},
      onRecalculateAnalysis() {},
      onDismissDelay() {},
      onRequestCancelModal() {},
    }),
  )
  assert.match(orchMarkup, /담당자 확인이 필요합니다/)
  assert.doesNotMatch(orchMarkup, /답변 저장 후 계속|<textarea/)

  const wsMarkup = renderToStaticMarkup(
    React.createElement(AiWorkspaceView, {
      projectId: 'p',
      projectName: 'TripBranch',
      customerName: '관광공사',
      requests: [],
      selectedRequestId: 'r-q',
      requestDetail: null,
      reviewDetail: null,
      scopeAnalysis: null,
      estimateSummary: null,
      baseline: null,
      documents: [],
      judgmentsByItem: {},
      runnerSnapshot: snap,
      canAnalyze: true,
      canApprove: false,
      companyRole: 'MEMBER',
      projectRole: null,
      expandOriginalSignal: 0,
      openHistorySignal: 0,
      onSelectRequest() {},
      onStartOrOpenOrchestration() {},
      onNavigateSubview() {},
      onOpenEvidenceOverlay() {},
      onOpenItemJudgmentOverlay() {},
      onOpenStrategyOverlay() {},
      draftChoices: {},
      savingItemId: null,
      onConfirmItemJudgment() {},
      onSubmitFinalReview() {},
      reviewSubmitting: false,
    }),
  )
  assert.match(wsMarkup, /VIP 등급 판정 기준이 무엇인가요\?/)
  // onAnswerQuestion 미전달 시 fallback 질문 체크리스트 렌더링
  assert.match(wsMarkup, /<input type="checkbox" disabled="" aria-label="VIP 등급 판정 기준이 무엇인가요\?"/)

  // 방안 A: onAnswerQuestion 전달 시 활성화된 WorkspaceQuestionCard 인라인 답변 폼 렌더링 검증
  const wsActiveMarkup = renderToStaticMarkup(
    React.createElement(AiWorkspaceView, {
      projectId: 'p',
      projectName: 'TripBranch',
      customerName: '관광공사',
      requests: [],
      selectedRequestId: 'r-q',
      requestDetail: null,
      reviewDetail: null,
      scopeAnalysis: null,
      estimateSummary: null,
      baseline: null,
      documents: [],
      judgmentsByItem: {},
      runnerSnapshot: snap,
      canAnalyze: true,
      canApprove: false,
      companyRole: 'MEMBER',
      projectRole: null,
      expandOriginalSignal: 0,
      openHistorySignal: 0,
      onSelectRequest() {},
      onStartOrOpenOrchestration() {},
      onNavigateSubview() {},
      onOpenEvidenceOverlay() {},
      onOpenItemJudgmentOverlay() {},
      onOpenStrategyOverlay() {},
      draftChoices: {},
      savingItemId: null,
      onConfirmItemJudgment() {},
      onSubmitFinalReview() {},
      reviewSubmitting: false,
      async onAnswerQuestion() {},
    }),
  )
  assert.match(wsActiveMarkup, /Q\. VIP 등급 판정 기준이 무엇인가요\?/)
  assert.match(wsActiveMarkup, /답변하고 계속/)
  // 선택지·기타 입력만 둔다. 모르면 답하지 않고 대기한다 ('미확정 처리' 버튼 없음)
  assert.doesNotMatch(wsActiveMarkup, /미확정 처리/)
  // 일반 구성원(MEMBER, canApprove=false, projectRole=null)은 내부 원가 열람 불가
  assert.match(wsMarkup, /권한 없음/)
  runner.dispose()
})

test('cold hydration reconstructs only executed steps and excludes NOT_STARTED / SKIPPED agents', () => {
  const hydrated = stepsMod.hydrateStepsFromView({
    runId: 'cold-99990000',
    status: 'waiting_input',
    action: null,
    reason: null,
    stateRevision: 5,
    agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'NOT_STARTED'),
    items: [{ item_id: 'i1', text: '항목 1' }],
    questions: [{ question_id: 'q1', text: '질문 1', status: 'open' }],
    latestScopeAnalysis: { assessments: [{ item_id: 'i1', label: 'unclear', rationale: '확인', evidence: [] }] },
    estimateSummary: {},
  })
  assert.deepEqual(hydrated.map((s) => s.key), ['accepted', 'analyze_request', 'assess_scope', 'waiting_input'])
})

test('step failure preserves completed steps, renders error detail card, and reuses operationId on resume retry', async () => {
  let resumeAttempts = 0
  const seenOperationIds = []
  let opCounter = 0

  const runner = runnerMod.createOrchestrationRunner('p', 'r-err', {
    useSessionCache: false,
    pollIntervalMs: 50_000,
    makeOperationId: () => `op-fixed-${++opCounter}`,
    api: {
      startStepMode: async () => ({
        runId: 'err-run-12345678',
        status: 'ready',
        action: 'analyze_request',
        reason: null,
        stateRevision: 2,
        agentStates: makeAgentStates('COMPLETED', 'NOT_STARTED', 'NOT_STARTED'),
        items: [{ item_id: 'i1', text: '기능 추가' }],
        estimateSummary: {},
      }),
      step: async () => {
        throw new ApiError(502, 'AI_UPSTREAM_TIMEOUT', '문서 검색 서버가 응답하지 않습니다.', true)
      },
      resume: async (_p, _r, payload) => {
        resumeAttempts++
        seenOperationIds.push(payload.operationId)
        if (resumeAttempts === 1) {
          throw new ApiError(503, 'TEMPORARY_UNAVAILABLE', '일시적 연결 오류', true)
        }
        return {
          runId: 'err-run-12345678',
          status: 'waiting_final_review',
          action: null,
          reason: null,
          stateRevision: 10,
          agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED'),
          items: [{ item_id: 'i1', text: '기능 추가' }],
          documents: { email: { subject: '초안', body: '본문' } },
          estimateSummary: { pricing: { total_md: '1', supply_amount: 500000 } },
        }
      },
    },
  })

  await runner.start()
  const failedSnap = runner.getSnapshot()
  assert.equal(failedSnap.variant, 'failed')
  // 이전 완료된 단계들은 그대로 완료(completed) 유지되고 마지막 실패만 error(!)
  assert.equal(failedSnap.steps[0].tone, 'completed')
  assert.equal(failedSnap.steps[1].tone, 'completed')
  assert.equal(failedSnap.steps[failedSnap.steps.length - 1].tone, 'error')

  const failedHtml = renderToStaticMarkup(
    React.createElement(AiOrchestrationView, {
      crNumber: 'CR-ERR',
      crTitle: '실패 검증',
      projectName: 'TripBranch',
      memberName: 'mintee',
      baseline: null,
      projectDetail: null,
      snapshot: failedSnap,
      canAnalyze: true,
      onBack() {},
      onNavigateSubview() {},
      onStartAnalysis() {},
      onResumeAnalysis() {},
      onRecalculateAnalysis() {},
      onDismissDelay() {},
      onRequestCancelModal() {},
    }),
  )
  assert.match(failedHtml, /오류 상세/)
  assert.match(failedHtml, /AI_UPSTREAM_TIMEOUT/)

  // 1차 resume 실패 후 같은 stateRevision에서 2차 resume 재시도 시 동일 operationId 유지 검증
  await runner.resume()
  assert.equal(runner.getSnapshot().variant, 'failed')
  await runner.resume()
  assert.equal(seenOperationIds.length, 2)
  assert.equal(seenOperationIds[0], seenOperationIds[1])
  assert.equal(runner.getSnapshot().variant, 'completed')
  runner.dispose()
})

test('missing rate card shows setup guidance without misclassifying unrelated conflicts', async () => {
  const cases = [
    [new ApiError(409, 'GLOBAL_CONFLICT', '프로젝트에 유효한 현재 단가표가 없습니다. 단가표를 먼저 등록하세요.'), true],
    [new ApiError(400, 'PROJECT_RATE_CARD_NOT_FOUND', '단가표를 찾을 수 없습니다.'), true],
    [new ApiError(409, 'GLOBAL_CONFLICT', '현재 검토 버전과 버전 이력이 일치하지 않습니다.'), false],
    [new ApiError(409, 'RUN_STATE_REVISION_CONFLICT', 'state_revision이 일치하지 않습니다.'), false],
  ]
  for (const [error, expected] of cases) {
    const runner = runnerMod.createOrchestrationRunner('p', 'r-rate-card', {
      useSessionCache: false,
      api: { startStepMode: async () => { throw error } },
    })
    try {
      await runner.start()
      const html = renderToStaticMarkup(React.createElement(AiOrchestrationView, {
        crNumber: 'CR-001', crTitle: '요청', projectName: 'TripBranch', memberName: 'mintee',
        baseline: null, projectDetail: null, snapshot: runner.getSnapshot(), canAnalyze: true,
        onBack() {}, onOpenBaseline() {}, onOpenRateCardSettings() {}, onNavigateSubview() {},
        onStartAnalysis() {}, onResumeAnalysis() {}, onRecalculateAnalysis() {},
        onDismissDelay() {}, onRequestCancelModal() {},
      }))
      if (expected) {
        assert.match(html, /단가표 설정 필요/)
        assert.match(html, /단가표 설정하기/)
        assert.match(html, /선행 조건 미충족/)
        assert.doesNotMatch(html, /기술 오류/)
      } else {
        assert.match(html, /기술 오류/)
        assert.doesNotMatch(html, /단가표 설정하기/)
      }
    } finally {
      runner.dispose()
    }
  }
})

test('delay threshold marks active step delayed without auto-advancing, and duplicate/disposed calls are ignored', async () => {
  let clockMs = 1_000_000
  let startCalls = 0
  let resolveStart

  const runner = runnerMod.createOrchestrationRunner('p', 'r-delay', {
    useSessionCache: false,
    now: () => new Date(clockMs),
    pollIntervalMs: 15,
    delayThresholdMs: 5_000,
    api: {
      getStatus: async () => ({
        runId: 'delay-run-1234',
        status: 'running',
        action: null,
        reason: null,
        stateRevision: 1,
        agentStates: makeAgentStates('RUNNING', 'NOT_STARTED', 'NOT_STARTED'),
        estimateSummary: {},
      }),
      startStepMode: async () => {
        startCalls++
        return await new Promise((r) => {
          resolveStart = r
        })
      },
    },
  })

  const p1 = runner.start()
  const p2 = runner.start() // 중복 클릭 방어
  assert.equal(startCalls, 1)

  clockMs += 6_000
  await new Promise((r) => setTimeout(r, 40))

  const delayedSnap = runner.getSnapshot()
  assert.equal(delayedSnap.variant, 'delayed')
  // 지연이 발생해도 다음 단계로 임의 자동 진행하지 않고 실행 중인 단계만 표시
  assert.deepEqual(delayedSnap.steps.map((s) => s.key), ['accepted', 'analyze_request'])
  assert.equal(delayedSnap.steps[1].badgeLabel, '지연')

  runner.dismissDelay()
  assert.equal(runner.getSnapshot().variant, 'running')

  // 프로젝트·요청 전환(dispose) 후 늦게 도착한 응답은 상태를 변경하지 않아야 함
  runner.dispose()
  resolveStart({
    runId: 'delay-run-1234',
    status: 'waiting_final_review',
    action: 'analyze_request',
    reason: null,
    stateRevision: 99,
    agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED'),
    estimateSummary: {},
  })
  await Promise.all([p1, p2])
  assert.notEqual(runner.getSnapshot().view?.stateRevision, 99)
})

test('server-driven run: start returns running, the screen only polls, and a stalled revision triggers one continue request', async () => {
  let clockMs = 2_000_000
  let statusCalls = 0
  let continueCalls = 0
  let stepCalls = 0
  const view = (status, stateRevision, a1 = 'RUNNING') => ({
    runId: 'srv-run-1234', status, action: null, reason: null, stateRevision,
    agentStates: makeAgentStates(a1, 'NOT_STARTED', 'NOT_STARTED'), estimateSummary: {},
  })
  const runner = runnerMod.createOrchestrationRunner('p', 'r-server', {
    useSessionCache: false,
    now: () => new Date(clockMs),
    pollIntervalMs: 10,
    stallThresholdMs: 60_000,
    api: {
      startStepMode: async () => view('running', 1),
      step: async () => { stepCalls++; return view('running', 1) },
      getStatus: async () => {
        statusCalls++
        return statusCalls < 6 ? view('running', 1) : view('waiting_input', 4, 'COMPLETED')
      },
      continueRun: async () => { continueCalls++; return view('running', 1) },
    },
  })

  await runner.start()
  assert.equal(stepCalls, 0) // 서버가 실행을 이끌면 화면은 단계를 직접 호출하지 않는다
  await new Promise((r) => setTimeout(r, 25))
  clockMs += 61_000 // 리비전이 오래 그대로면 이어 실행을 다시 요청한다
  await new Promise((r) => setTimeout(r, 80))
  assert.equal(continueCalls, 1)
  assert.equal(runner.getSnapshot().view?.status, 'waiting_input')
  runner.dispose()
})

test('AI 재분석: 1차 분석이 있으면 시작이 아니라 재분석을 요청하고 서버 실행이 끝날 때까지 상태를 조회한다', async () => {
  let reanalyzeCalls = 0
  let startCalls = 0
  let statusCalls = 0
  const view = (status, stateRevision) => ({
    runId: 'reanalyze-run-1', status, action: null, reason: null, stateRevision,
    agentStates: makeAgentStates('COMPLETED', 'COMPLETED', status === 'running' ? 'RUNNING' : 'COMPLETED'), estimateSummary: {},
  })
  const runner = runnerMod.createOrchestrationRunner('p', 'r-reanalyze', {
    useSessionCache: false,
    pollIntervalMs: 10,
    api: {
      startStepMode: async () => { startCalls++; return view('running', 1) },
      reanalyze: async () => { reanalyzeCalls++; return view('running', 20) },
      getStatus: async () => { statusCalls++; return statusCalls < 3 ? view('running', 21) : view('waiting_final_review', 25) },
    },
  })
  const pending = runner.reanalyze()
  await new Promise((r) => setTimeout(r, 15))
  // 재분석 중에는 영향 산정이 처음 분석처럼 진행 중으로 다시 보인다
  const during = runner.getSnapshot().steps.find((step) => step.key === 'estimate_impact')
  assert.equal(during?.tone, 'running')
  await pending
  await new Promise((r) => setTimeout(r, 80))
  assert.equal(reanalyzeCalls, 1)
  assert.equal(startCalls, 0)
  assert.equal(runner.getSnapshot().view?.status, 'waiting_final_review')
  runner.dispose()
})

test('AI 재분석: 최종 검토 대기 결과를 보던 중 재분석을 누르면 영향 산정 이후 단계가 진행 중부터 다시 보인다', async () => {
  let statusCalls = 0
  let release
  const gate = new Promise((r) => { release = r })
  const view = (status, stateRevision) => ({
    runId: 'reanalyze-run-2', status, action: null, reason: null, stateRevision,
    agentStates: makeAgentStates('COMPLETED', 'COMPLETED', status === 'running' ? 'RUNNING' : 'COMPLETED'), estimateSummary: {},
  })
  const runner = runnerMod.createOrchestrationRunner('p', 'r-reanalyze-2', {
    useSessionCache: false,
    pollIntervalMs: 10,
    api: {
      startStepMode: async () => view('running', 1),
      reanalyze: async () => { await gate; return view('running', 20) },
      getStatus: async () => { statusCalls++; return statusCalls === 1 ? view('waiting_final_review', 19) : statusCalls < 4 ? view('running', 21) : view('waiting_final_review', 25) },
    },
  })
  await runner.loadInitialStatus()
  assert.ok(runner.getSnapshot().steps.some((step) => step.key === 'waiting_final_review'))
  const pending = runner.reanalyze()
  // 서버 응답 전에도 이전 결과(최종 검토 대기)를 그대로 두지 않는다
  const before = runner.getSnapshot().steps
  assert.equal(before.find((step) => step.key === 'estimate_impact')?.tone, 'running')
  assert.equal(before.some((step) => step.key === 'waiting_final_review'), false)
  release()
  await new Promise((r) => setTimeout(r, 15))
  assert.equal(runner.getSnapshot().steps.find((step) => step.key === 'estimate_impact')?.tone, 'running')
  await pending
  await new Promise((r) => setTimeout(r, 80))
  assert.equal(runner.getSnapshot().view?.status, 'waiting_final_review')
  assert.ok(runner.getSnapshot().steps.some((step) => step.key === 'waiting_final_review'))
  runner.dispose()
})

test('단계 사이 공백: 실행 중인데 다음 에이전트가 아직 시작 전이면 다음 단계를 바로 진행 중으로 보여 준다', () => {
  const base = { runId: 'gap-run-1', status: 'running', action: null, reason: null, stateRevision: 11, items: [{ item_id: 'i1', text: '항목' }], estimateSummary: {} }
  const afterA1 = stepsMod.hydrateStepsFromView({ ...base, agentStates: makeAgentStates('COMPLETED', 'NOT_STARTED', 'NOT_STARTED') })
  assert.deepEqual(afterA1.map((s) => [s.key, s.tone]), [['accepted', 'completed'], ['analyze_request', 'completed'], ['assess_scope', 'running']])
  const afterA2 = stepsMod.hydrateStepsFromView({ ...base, agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'NOT_STARTED') })
  assert.equal(afterA2.at(-1).key, 'estimate_impact')
  assert.equal(afterA2.at(-1).tone, 'running')
  // 에이전트가 모두 끝났어도 서버가 초안을 정리하는 동안은 진행 중으로 보인다
  const afterA3 = stepsMod.hydrateStepsFromView({ ...base, agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED'), estimateSummary: { estimates: [{}] } })
  assert.deepEqual(afterA3.slice(-2).map((s) => [s.key, s.tone]), [['estimate_impact', 'completed'], ['draft_documents', 'running']])
  // 실행이 끝났거나 멈춘 상태에서는 다음 단계를 추정해 붙이지 않는다
  const held = stepsMod.hydrateStepsFromView({ ...base, status: 'waiting', agentStates: makeAgentStates('COMPLETED', 'NOT_STARTED', 'NOT_STARTED') })
  assert.equal(held.some((s) => s.tone === 'running'), false)
})

test('진행 중 표시는 하나만: 끝난 단계가 진행 중으로 남아 두 개가 동시에 돌지 않는다', () => {
  const base = { runId: 'one-run-1', status: 'running', action: null, reason: null, stateRevision: 12, items: [{ item_id: 'i1', text: '항목' }], estimateSummary: {} }
  const prev = stepsMod.reconcileStepsWithView([], { ...base, agentStates: makeAgentStates('COMPLETED', 'RUNNING', 'NOT_STARTED') })
  assert.equal(prev.find((s) => s.key === 'assess_scope').tone, 'running')
  const next = stepsMod.reconcileStepsWithView(prev, { ...base, agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'RUNNING') })
  assert.equal(next.find((s) => s.key === 'assess_scope').tone, 'completed')
  assert.deepEqual(next.filter((s) => s.tone === 'running').map((s) => s.key), ['estimate_impact'])
  // 추정으로 붙인 단계는 실행이 멈추면 사라진다
  const guessed = stepsMod.reconcileStepsWithView([], { ...base, agentStates: makeAgentStates('COMPLETED', 'NOT_STARTED', 'NOT_STARTED') })
  const held = stepsMod.reconcileStepsWithView(guessed, { ...base, status: 'waiting', reason: '보류', agentStates: makeAgentStates('COMPLETED', 'NOT_STARTED', 'NOT_STARTED') })
  assert.equal(held.some((s) => s.tone === 'running'), false)
  assert.equal(held.at(-1).key, 'waiting_hold')
})

test('근거 재검토: 한 번 끝난 근거 검토가 다시 돌면 별도 단계로 진행되고 끝나면 완료로 바뀐다', () => {
  const base = { runId: 'retry-run-1', status: 'running', action: null, reason: null, stateRevision: 13, items: [{ item_id: 'i1', text: '항목' }], estimateSummary: {} }
  const agents = (a2, rev) => { const s = makeAgentStates('COMPLETED', a2, 'NOT_STARTED'); s.agent2.resultRevision = rev; return s }
  const first = stepsMod.reconcileStepsWithView([], { ...base, agentStates: agents('COMPLETED', 1) })
  const retry = stepsMod.reconcileStepsWithView(first, { ...base, agentStates: agents('RUNNING', 1) })
  assert.equal(retry.find((s) => s.key === 'assess_scope').tone, 'completed')
  assert.deepEqual(retry.filter((s) => s.tone === 'running').map((s) => s.key), ['assess_scope_retry_2'])
  const done = stepsMod.reconcileStepsWithView(retry, { ...base, agentStates: agents('COMPLETED', 2) })
  assert.equal(done.find((s) => s.key === 'assess_scope_retry_2').tone, 'completed')
  assert.deepEqual(done.filter((s) => s.tone === 'running').map((s) => s.key), ['estimate_impact'])
  // 세 번째 검토도 끝난 재검토 단계를 되살리지 않고 새 단계로 진행한다
  const third = stepsMod.reconcileStepsWithView(done, { ...base, agentStates: agents('RUNNING', 2) })
  assert.equal(third.find((s) => s.key === 'assess_scope_retry_2').tone, 'completed')
  assert.deepEqual(third.filter((s) => s.tone === 'running').map((s) => s.key), ['assess_scope_retry_3'])
})

test('AI 재분석 순서: 재산정이 끝나면 완료로 남고 초안 정리가 이어지며, 끝난 뒤에도 실행 순서대로 보인다', async () => {
  const docs = { customer_notice: { body: '안내 초안' } }
  const view = (status, rev, a3, stale) => {
    const agentStates = makeAgentStates('COMPLETED', 'COMPLETED', a3)
    agentStates.agent3.stale = stale
    return { runId: 'order-run-1', status, action: null, reason: null, stateRevision: rev, agentStates,
      items: [{ item_id: 'i1', text: '항목' }], estimateSummary: { estimates: [{}] }, documents: docs }
  }
  const sequence = [
    view('waiting_final_review', 10, 'COMPLETED', false),
    view('running', 12, 'RUNNING', true),
    { ...view('running', 13, 'COMPLETED', false), documents: {} }, // 산정은 끝났고 초안은 아직 작성 중
    view('waiting_final_review', 14, 'COMPLETED', false),
  ]
  let calls = 0
  const seen = []
  const runner = runnerMod.createOrchestrationRunner('p', 'r-order', {
    useSessionCache: false,
    pollIntervalMs: 10,
    api: {
      startStepMode: async () => sequence[1],
      reanalyze: async () => view('running', 11, 'COMPLETED', true),
      getStatus: async () => sequence[Math.min(calls++, sequence.length - 1)],
    },
  })
  await runner.loadInitialStatus()
  runner.subscribe?.(() => seen.push(runner.getSnapshot().steps.map((s) => `${s.key}:${s.tone}`).join(',')))
  await runner.reanalyze()
  await new Promise((r) => setTimeout(r, 80))
  // 재산정이 끝난 직후: 재산정 완료 + 초안 정리 진행 중이 함께 보인다
  assert.ok(seen.some((line) => line.includes('estimate_impact:completed,draft_documents:running')), seen.join('\n'))
  // 진행 중 표시가 두 개인 순간은 없다
  assert.ok(seen.every((line) => (line.match(/:running/g) ?? []).length <= 1), seen.join('\n'))
  const keys = runner.getSnapshot().steps.map((s) => s.key)
  assert.ok(keys.indexOf('estimate_impact') < keys.indexOf('draft_documents'), keys.join(','))
  assert.equal(keys.at(-1), 'waiting_final_review')
  runner.dispose()
})

test('근거 보강 재검토: 영향 산정 뒤에 근거 검토가 다시 돌면 위가 아니라 맨 아래에 진행 중으로 붙는다', () => {
  const base = { runId: 'loop-run-1', status: 'running', action: null, reason: null, stateRevision: 20, items: [{ item_id: 'i1', text: '항목' }], estimateSummary: {} }
  const agents = (a2, a2rev, a3) => { const s = makeAgentStates('COMPLETED', a2, a3); s.agent2.resultRevision = a2rev; return s }
  let steps = stepsMod.reconcileStepsWithView([], { ...base, agentStates: agents('COMPLETED', 1, 'RUNNING') })
  steps = stepsMod.reconcileStepsWithView(steps, { ...base, agentStates: agents('COMPLETED', 1, 'COMPLETED') })
  // A3가 근거 보강을 요청해 A2가 다시 실행된다
  steps = stepsMod.reconcileStepsWithView(steps, { ...base, agentStates: agents('RUNNING', 1, 'COMPLETED') })
  assert.deepEqual(steps.map((s) => `${s.key}:${s.tone}`).slice(-2), ['estimate_impact:completed', 'assess_scope_retry_2:running'])
  // 보강 뒤 영향 산정이 다시 돌면 그 단계도 맨 아래로 내려온다
  steps = stepsMod.reconcileStepsWithView(steps, { ...base, agentStates: agents('COMPLETED', 2, 'RUNNING') })
  assert.deepEqual(steps.map((s) => `${s.key}:${s.tone}`).slice(-2), ['assess_scope_retry_2:completed', 'estimate_impact:running'])
})

test('등록 직후 화면: 실행이 아직 없으면 분석 전에 멈추지 않고, 자동 시작된 실행이 생기면 진행 화면으로 이어진다', async () => {
  let calls = 0
  const running = { runId: 'auto-run-1', status: 'running', action: null, reason: null, stateRevision: 2,
    agentStates: makeAgentStates('RUNNING', 'NOT_STARTED', 'NOT_STARTED'), estimateSummary: {} }
  const runner = runnerMod.createOrchestrationRunner('p', 'r-auto', {
    useSessionCache: false,
    pollIntervalMs: 10,
    api: {
      getStatus: async () => {
        calls++
        if (calls <= 2) throw new ApiError(404, 'GLOBAL_NOT_FOUND', 'Run not found')
        return running
      },
    },
  })
  await runner.loadInitialStatus()
  assert.equal(runner.getSnapshot().notStarted, true)
  await new Promise((r) => setTimeout(r, 80))
  assert.equal(runner.getSnapshot().notStarted, false)
  assert.equal(runner.getSnapshot().view?.runId, 'auto-run-1')
  assert.equal(runner.getSnapshot().steps.find((s) => s.key === 'analyze_request')?.tone, 'running')
  runner.dispose()
})

test('등록 직후 화면: 정해진 시간 안에 실행이 생기지 않으면 상태 조회를 멈춘다', async () => {
  let calls = 0
  const runner = runnerMod.createOrchestrationRunner('p', 'r-none', {
    useSessionCache: false,
    pollIntervalMs: 10,
    autoStartWatchMs: 40,
    api: { getStatus: async () => { calls++; throw new ApiError(404, 'GLOBAL_NOT_FOUND', 'Run not found') } },
  })
  await runner.loadInitialStatus()
  await new Promise((r) => setTimeout(r, 120))
  const settled = calls
  await new Promise((r) => setTimeout(r, 60))
  assert.equal(calls, settled) // 더 이상 조회하지 않는다
  assert.equal(runner.getSnapshot().notStarted, true)
  runner.dispose()
})

test('등록한 지 오래된 요청: 실행이 없으면(404) 자동 시작 감시를 하지 않는다', async () => {
  let calls = 0
  const runner = runnerMod.createOrchestrationRunner('p', 'r-old', {
    useSessionCache: false,
    pollIntervalMs: 10,
    shouldWatchAutoStart: async () => false,
    api: { getStatus: async () => { calls++; throw new ApiError(404, 'GLOBAL_NOT_FOUND', 'Run not found') } },
  })
  await runner.loadInitialStatus()
  await new Promise((r) => setTimeout(r, 60))
  assert.equal(calls, 1)
  assert.equal(runner.getSnapshot().notStarted, true)
  runner.dispose()
})

test('자동 시작 감시 여부를 확인하지 못하면 이전처럼 감시한다', async () => {
  let calls = 0
  const runner = runnerMod.createOrchestrationRunner('p', 'r-unknown', {
    useSessionCache: false,
    pollIntervalMs: 10,
    autoStartWatchMs: 40,
    shouldWatchAutoStart: async () => { throw new Error('network') },
    api: { getStatus: async () => { calls++; throw new ApiError(404, 'GLOBAL_NOT_FOUND', 'Run not found') } },
  })
  await runner.loadInitialStatus()
  await new Promise((r) => setTimeout(r, 60))
  assert.ok(calls > 1)
  runner.dispose()
})

test('resolveContractEvidences matches backend documentVersionId UUID to real baseline document title and version', () => {
  const resolved = evidenceMod.resolveContractEvidences({
    itemId: 'req-item-1',
    orchestrationItemId: 'orch-item-1',
    view: {
      runId: 'r1',
      status: 'waiting_final_review',
      action: null,
      reason: null,
      stateRevision: 8,
      agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED'),
      latestScopeAnalysis: {
        assessments: [
          {
            item_id: 'orch-item-1',
            label: 'out_of_scope',
            rationale: '기능명세서에 CSV 내보내기 조항 없음',
            evidence: [
              {
                doc_id: 'doc-ver-uuid-999',
                doc_version: 'doc-ver-uuid-999',
                section_id: '4.2',
                page: 14,
                quote: '일정 조회 화면은 웹 열람 전용으로 제공한다.',
                verified: true,
              },
            ],
          },
        ],
      },
      estimateSummary: {},
    },
    scopeAnalysis: null,
    baseline: {
      baselineVersionNo: 4,
      documents: [
        {
          documentId: 'doc-uuid-1',
          documentTitle: 'FSP-TB-001 기능명세서',
          documentCode: 'FSP-002',
          documentVersionId: 'doc-ver-uuid-999',
          documentVersionNo: 2,
        },
      ],
    },
    documents: [],
  })

  assert.equal(resolved.length, 1)
  assert.equal(resolved[0].documentTitle, 'FSP-TB-001 기능명세서')
  assert.equal(resolved[0].versionLabel, 'v2.0')
  assert.equal(resolved[0].baselineLabel, '기준선 v4.0')
  assert.equal(resolved[0].pageNumber, 14)
  assert.equal(resolved[0].verified, true)
})

test('Agent 3 완료·초안 생성 후에도 open 질문과 함께 status=running이면 진행 중 대신 확인 질문 대기로 표시한다', async () => {
  const view = {
    runId: 'wait-q-run-1',
    status: 'running',
    action: null,
    reason: null,
    stateRevision: 39,
    agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED'),
    documents: { email: { body: '안내 초안' } },
    questions: [{ question_id: 'q1', text: '승인 여부?', status: 'open', choices: ['예', '아니요'] }],
    estimateSummary: {},
  }
  const runner = runnerMod.createOrchestrationRunner('p', 'r-wait-q', {
    useSessionCache: false,
    pollIntervalMs: 10,
    api: { getStatus: async () => view },
  })
  await runner.loadInitialStatus()
  const snap = runner.getSnapshot()
  assert.equal(snap.variant, 'needs_info')
  assert.equal(snap.steps.some((s) => s.key === 'finalize_review'), false)
  const waitStep = snap.steps.find((s) => s.key === 'waiting_input')
  assert.equal(waitStep?.title, '담당자 확인 질문 대기')
  assert.equal(waitStep?.tone, 'warning')
  runner.dispose()
})

test('질문 없는 running은 반복 조회만으로 담당자 대기로 바꾸거나 감시를 중단하지 않는다', async () => {
  let polls = 0
  const view = {
    runId: 'wait-hold-run-1',
    status: 'running',
    action: null,
    reason: null,
    stateRevision: 45,
    agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED'),
    documents: { email: { body: '안내 초안' } },
    questions: [{ question_id: 'q1', text: '승인 여부?', status: 'answered', choices: ['예', '아니요'] }],
    estimateSummary: {},
  }
  const runner = runnerMod.createOrchestrationRunner('p', 'r-wait-hold', {
    useSessionCache: false,
    pollIntervalMs: 10,
    api: {
      getStatus: async () => {
        polls += 1
        return view
      },
    },
  })
  await runner.loadInitialStatus()
  await new Promise((r) => setTimeout(r, 80))
  const pollsAtStop = polls
  await new Promise((r) => setTimeout(r, 50))
  const snap = runner.getSnapshot()
  runner.dispose()
  assert.equal(snap.variant, 'running')
  assert.equal(snap.steps.some((s) => s.key === 'finalize_review' && s.tone === 'completed'), false)
  const waitStep = snap.steps.find((s) => s.key === 'waiting_input')
  assert.equal(waitStep, undefined)
  assert.ok(polls > pollsAtStop)
  runner.dispose()
})


test('unknown question survives refresh as a supplement action with prior answer', () => {
  const markup = renderToStaticMarkup(React.createElement(WorkspaceQuestionCard, {
    question: { question_id: 'held', text: '데이터 제공 형태는?', status: 'resolved', disposition: 'unknown', answer: '모름', choices: [] },
    canAnswer: true, onAnswer: async () => {},
  }))
  assert.match(markup, /미확인 · 답변 보완 필요/)
  assert.match(markup, /이전 답변: 모름/)
  assert.match(markup, /답변 보완/)
  assert.doesNotMatch(markup, /<textarea/)
})

test('both the prior unknown and later provided answer remain visible in history', () => {
  const markup = renderToStaticMarkup(React.createElement(QuestionAnswerHistory, { questions: [{
    question_id: 'held', text: '데이터 제공 형태는?', status: 'resolved', disposition: 'provided', answer: 'JSON API',
    answer_history: [{ answer: '모름', disposition: 'unknown' }, { answer: 'JSON API', disposition: 'provided' }],
  }] }))
  assert.match(markup, /미확인 · 모름/)
  assert.match(markup, /답변 제공 · JSON API/)
})


test('supplement response removes the obsolete hold immediately without a refresh', async () => {
  const base = { runId: 'supplement-running', action: null, agentStates: makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED'),
    questions: [{ question_id: 'q', status: 'resolved', disposition: 'unknown', blocking: true }], estimateSummary: {} }
  const runner = runnerMod.createOrchestrationRunner('p', 'supplement-running', { useSessionCache: false, pollIntervalMs: 60_000,
    api: { startStepMode: async () => ({ ...base, status: 'waiting', stateRevision: 5, reason: '모름으로 분석 보류' }) },
  })
  await runner.start()
  assert.ok(runner.getSnapshot().steps.some((s) => s.key === 'waiting_hold'))
  const agents = makeAgentStates('COMPLETED', 'COMPLETED', 'COMPLETED')
  agents.agent3.stale = true
  await runner.continueAfterAnswer({ ...base, status: 'running', stateRevision: 6, reason: null, agentStates: agents,
    questions: [{ question_id: 'q', status: 'resolved', disposition: 'provided', answer: 'API', blocking: true }] })
  const snapshot = runner.getSnapshot()
  assert.ok(!snapshot.steps.some((s) => s.key === 'waiting_hold' || s.key === 'waiting_input'))
  assert.equal(snapshot.steps.at(-1).key, 'estimate_impact')
  assert.equal(snapshot.steps.at(-1).tone, 'running')
  runner.dispose()
})


test('a stored answer followed by dispatch failure continues from the latest ready revision without another answer or resume', async () => {
  const base = { runId: 'saved-answer-idle', action: null, reason: null, agentStates: makeAgentStates('COMPLETED'), estimateSummary: {} }
  const pending = { ...base, status: 'waiting_input', stateRevision: 3,
    questions: [{ question_id: 'q', text: 'API 제공 여부는?', status: 'open', blocking: true }] }
  const saved = { ...base, status: 'ready', stateRevision: 8,
    questions: [{ question_id: 'q', text: 'API 제공 여부는?', status: 'resolved', answer: 'API', disposition: 'provided', blocking: true }] }
  let reads = 0, answers = 0, resumes = 0
  const stepRevisions = []
  const recovered = await answerQuestionSafely('p', 'dispatch-recovery', pending, 'q', 'API', 'provided', {
    getStatus: async () => ++reads === 1 ? pending : saved,
    answer: async () => { answers++; throw new ApiError(500, 'DISPATCH_FAILED', '실행 접수 응답 실패') },
  })
  const runner = runnerMod.createOrchestrationRunner('p', 'dispatch-recovery', { useSessionCache: false,
    api: {
      resume: async () => { resumes++; throw new Error('must not resend resume') },
      step: async (_p, _r, revision) => {
        stepRevisions.push(revision)
        return { ...saved, status: 'waiting_final_review', stateRevision: 12 }
      },
    },
  })
  try {
    await runner.continueAfterAnswer(recovered)
    assert.equal(answers, 1)
    assert.equal(resumes, 0)
    assert.deepEqual(stepRevisions, [8])
    assert.equal(runner.getSnapshot().view.status, 'waiting_final_review')
    assert.equal(runner.getSnapshot().errorDetail, null)
  } finally { runner.dispose() }
})

test('a synthetic legacy run is not treated as an accepted run (#108)', async () => {
  const synth = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/syntheticView.ts')
  const base = { notStarted: true, busy: false, steps: [], attemptCount: 1, elapsedSec: 0,
    delayThresholdMs: 60000, delayDismissed: false, cancelledByUser: false, errorDetail: null }
  const legacy = { runId: 'legacy-ed1973cf', status: 'ready', action: null, reason: null, stateRevision: 1, items: [] }
  assert.equal(synth.isSyntheticRunView(legacy), true)
  assert.equal(synth.isSyntheticRunView({ ...legacy, runId: '1b48d1c7-real' }), false)
  assert.equal(stepsMod.deriveScreenVariant({ ...base, view: legacy }), 'idle')
  assert.equal(stepsMod.deriveScreenVariant({ ...base, notStarted: false, view: { ...legacy, runId: 'real-run' } }), 'accepted')
})

test('starting analysis without a real run calls start, not reanalyze (#108)', () => {
  const synth = { runId: 'legacy-ed1973cf', status: 'ready' }
  const real = { runId: '1b48d1c7-real', status: 'waiting' }
  assert.equal(runnerMod.analysisCommand(synth), 'start')
  assert.equal(runnerMod.analysisCommand(null), 'start')
  assert.equal(runnerMod.analysisCommand(real), 'reanalyze')
})

test('메일 원문 카드에서 수집 분류 상태와 원문을 구분하고 보류 사유는 허용된 문구만 표시한다', async () => {
  const { WorkspaceSourceCard } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/WorkspaceSourceCard.tsx')
  const render = (channel, maskingStatus, reason) => renderToStaticMarkup(React.createElement(WorkspaceSourceCard, {
    projectId: '', crTitle: '합성 요청', fullOriginalText: 'synthetic@example.test',
    requestDetail: { sources: [{ channel }], intake: maskingStatus ? { maskingStatus, reason } : null },
  }))
  for (const [status, label] of [['MASKED', '마스킹 적용'], ['CHECKED', '치환 없음'], ['OFF', '마스킹 OFF'],
    ['HELD', '전송 보류'], ['UNKNOWN', '확인 불가'], [null, '확인 불가']]) {
    const html = render('GMAIL_AUTO', status, 'PRIVATE_MARKER')
    assert.ok(html.includes(label))
    assert.ok(html.includes('data-status="' + (status ?? "UNKNOWN") + '"'))
    assert.match(html, /synthetic@example.test/)
    assert.doesNotMatch(html, /PRIVATE_MARKER/)
  }
  assert.match(render('EMAIL', 'HELD', 'NER_UNAVAILABLE'), /NER 연결/)
  assert.match(render('GMAIL_AUTO', 'HELD', 'PROJECT_POLICY_REQUIRED'), /프로젝트 정책 확인/)
  assert.match(render('EMAIL', 'HELD', 'DESTINATION_DENIED'), /모델 설정 확인/)
  assert.match(render('EMAIL', 'HELD', 'FINANCIAL_REVIEW'), /재무 정보 검토/)
  assert.match(render('EMAIL', 'INVALID'), /확인 불가/)
  assert.doesNotMatch(render('MANUAL'), /AI 메일 분류/)
})

test('메일 상태 5종은 프로젝트 테마 없이 각각 다른 배경과 읽을 수 있는 글자색을 사용한다', async () => {
  const { default: css } = await server.ssrLoadModule('/src/features/requests/mail-masking.css?raw')
  const luminance = hex => hex.match(/../g).reduce((sum, pair, i) => {
    const c = parseInt(pair, 16) / 255
    return sum + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  }, 0)
  const backgrounds = new Set()
  for (const status of ['MASKED', 'CHECKED', 'HELD', 'OFF', 'UNKNOWN']) {
    const rule = css.split('data-status="' + status + '"')[1].split('}')[0]
    const bg = rule.match(/background:\s*#(\w{6})/)[1]
    const fg = rule.match(/color:\s*#(\w{6})/)[1]
    assert.ok((luminance(bg) + 0.05) / (luminance(fg) + 0.05) >= 4.5)
    backgrounds.add(bg)
  }
  assert.equal(backgrounds.size, 5)
})
