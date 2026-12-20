import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { viewOnlyRunnerApi } = await server.ssrLoadModule('/src/features/zr-request-analysis/useLiveRequestAnalysis.ts')
const { getOrchestrationStatus } = await server.ssrLoadModule('/src/features/ai-workspace/api/workflow.ts')
const { createOrchestrationRunner } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/orchestrationRunner.ts')

test('새 요청 분석 화면은 열기만 해서는 실행을 이어 보내지 않는다 (자동 continue는 상태 조회)', async () => {
  assert.equal(viewOnlyRunnerApi.continueRun, getOrchestrationStatus)
  const ready = { runId: 'r1', status: 'ready', action: null, reason: null, stateRevision: 2, agentStates: {}, estimateSummary: {} }
  const writes = []
  const write = (name) => async () => { writes.push(name); return ready }
  const runner = createOrchestrationRunner('p', 'cr', {
    useSessionCache: false, pollIntervalMs: 10_000,
    api: { getStatus: async () => ready, getProgress: async () => ({ runId: 'r1', events: [], lastSeq: 0 }), startStepMode: write('start'), recalculateStepMode: write('recalculate'),
      step: write('step'), resume: write('resume'), review: write('review'), reanalyze: write('reanalyze'), continueRun: async () => { writes.push('status'); return ready } },
  })
  await runner.loadInitialStatus()
  runner.dispose()
  assert.deepEqual(writes.filter((w) => w !== 'status'), [])
})
