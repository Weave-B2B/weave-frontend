import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const { ApiError } = await server.ssrLoadModule('/src/shared/api/client.ts')
const transitions = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/orchestrationTransitions.ts')

after(async () => {
  await server.close()
})

const fixedNow = new Date('2026-12-07T01:00:00Z')

test('applyStepResponseTransition builds step, log, and terminal endedAt for waiting_final_review', () => {
  const result = transitions.applyStepResponseTransition({
    steps: [],
    endedAt: null,
    source: 'step',
    now: fixedNow,
    view: {
      runId: 'run-12345678',
      status: 'waiting_final_review',
      stateRevision: 4,
      action: 'draft_documents',
      reason: null,
      items: [{ item_id: 'i1', display_no: 'R1', text: '요구사항' }],
      documents: { scope_reply: { subject: '안내', body: '본문' } },
      agentStates: {
        agent1: { status: 'COMPLETED', currentResultId: 'r1', resultRevision: 1, stale: false },
        agent2: { status: 'COMPLETED', currentResultId: 'r2', resultRevision: 1, stale: false },
        agent3: { status: 'COMPLETED', currentResultId: 'r3', resultRevision: 1, stale: false },
      },
      estimateSummary: {},
    },
  })

  assert.ok(result.steps.some((s) => s.key === 'accepted' && s.tone === 'completed'))
  assert.ok(result.steps.some((s) => s.key === 'draft_documents' && s.tone === 'completed'))
  assert.equal(result.errorDetail, null)
  assert.ok(result.endedAt)
  assert.equal(result.newLogs.length, 2)
  assert.equal(result.newLogs[1].stageTitle, '분석 완료 · 담당자 검토 대기')
})

test('buildFailureTransition marks active running step as error and keeps completed steps', () => {
  const result = transitions.buildFailureTransition({
    steps: [
      { key: 'accepted', title: '작업 요청 접수', summary: '완료', tone: 'completed', badgeLabel: '완료', badgeVariant: 'success', updatedAt: '10:00' },
      { key: 'assess_scope', title: '계약 근거 검토', summary: '진행 중', tone: 'running', badgeLabel: '진행 중', badgeVariant: 'info', updatedAt: '10:00' },
    ],
    runId: 'run-fail-1234',
    attemptCount: 2,
    error: new ApiError(503, 'UPSTREAM_BUSY', '일시적 오류', true),
    now: fixedNow,
  })

  assert.equal(result.steps[0].tone, 'completed')
  assert.equal(result.steps[1].tone, 'error')
  assert.equal(result.steps[1].summary, '일시적 오류')
  assert.equal(result.errorDetail.code, 'UPSTREAM_BUSY')
  assert.equal(result.errorDetail.retryable, true)
  assert.equal(result.logEntry.isError, true)
  assert.equal(result.logEntry.isRetry, true)
})

test('prepareResumeSteps resets error/cancelled steps to running while preserving completed steps', () => {
  const next = transitions.prepareResumeSteps([
    { key: 'accepted', title: '접수', summary: '완료', tone: 'completed', badgeLabel: '완료', badgeVariant: 'success', updatedAt: '10:00' },
    { key: 'execution_error', title: '실패', summary: '에러', tone: 'error', badgeLabel: '실패', badgeVariant: 'error', updatedAt: '10:00' },
    { key: 'assess_scope', title: '근거 검토', summary: '실패', tone: 'error', badgeLabel: '실패', badgeVariant: 'error', updatedAt: '10:00' },
  ], fixedNow)

  assert.equal(next.length, 2)
  assert.equal(next[0].tone, 'completed')
  assert.equal(next[1].tone, 'running')
})
