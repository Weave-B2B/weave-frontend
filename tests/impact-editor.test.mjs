import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const { createImpactEditor } = await server.ssrLoadModule('/src/features/ai-workspace/impactEditor.ts')
const { ApiError } = await server.ssrLoadModule('/src/shared/api/client.ts')
after(() => server.close())
const settle = () => new Promise((resolve) => setImmediate(resolve))
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const line = (id, md = 1) => ({ estimateLineId: id, task: id, jobRoleId: 'BE', estimatedMd: md,
  sellingRateSnapshot: 500000, internalAmount: md * 400000, sellingAmount: md * 500000,
  assumptions: null, estimateStatus: 'DRAFT' })
const status = (analysisStatus = 'COMPLETED') => ({ changeRequestId: 'request', reviewVersionId: 'review',
  aiAnalysisId: 'analysis', analysisStatus, resultStatus: 'IMPACT_DRAFT_READY', errorCode: null,
  retryable: false, requestedAt: null, completedAt: null })

function fixture(overrides = {}) {
  const timers = new Set()
  const deps = {
    getRequest: async () => ({ review: { reviewVersionId: 'review', reviewStatus: 'DRAFT' } }),
    getSummary: async () => ({ lines: [line('A'), line('B')] }),
    getStatus: async () => status(),
    run: async () => ({ aiAnalysisId: 'next', reviewVersionId: 'review', status: 'QUEUED' }),
    save: async (id, payload) => line(id, payload.estimatedMd),
    schedule: (callback) => { timers.add(callback); return () => timers.delete(callback) },
    ...overrides,
  }
  const editor = createImpactEditor(deps)
  return { editor, deps, timers, tick: async () => {
    const callback = timers.values().next().value
    assert.ok(callback, 'expected a retry or polling timer')
    timers.delete(callback); callback(); await settle()
  } }
}

test('initial query failures do not turn an unknown estimate into a zero estimate', async (t) => {
  let broken = true
  const f = fixture({
    getSummary: async () => { if (broken) throw new ApiError(503, 'UNAVAILABLE', 'offline'); return { lines: [line('A', 2)] } },
    getStatus: async () => { if (broken) throw new ApiError(503, 'UNAVAILABLE', 'offline'); return status() },
  })
  t.after(f.editor.start()); await settle()
  assert.equal(f.editor.getSnapshot().lines, null)
  assert.match(f.editor.getSnapshot().loadError, /견적 조회 실패.*산정 상태 조회 실패/)
  broken = false; await f.tick()
  assert.equal(f.editor.getSnapshot().lines[0].estimatedMd, 2)
  assert.equal(f.editor.getSnapshot().loadError, '')
  assert.equal(f.timers.size, 0)
})

test('transient status failure preserves the running status and resumes polling', async (t) => {
  let phase = 0
  const f = fixture({
    getSummary: async () => { if (phase === 1) throw new ApiError(0, 'NETWORK_ERROR', 'offline'); return { lines: [line('A', phase === 2 ? 4 : 1)] } },
    getStatus: async () => { if (phase === 1) throw new ApiError(503, 'UNAVAILABLE', 'offline'); return status(phase === 2 ? 'COMPLETED' : 'QUEUED') },
  })
  t.after(f.editor.start()); await settle()
  phase = 1; await f.tick()
  assert.equal(f.editor.getSnapshot().impact.analysisStatus, 'QUEUED')
  assert.equal(f.editor.getSnapshot().lines[0].estimatedMd, 1)
  phase = 2; await f.tick()
  assert.equal(f.editor.getSnapshot().lines[0].estimatedMd, 4)
  assert.equal(f.editor.getSnapshot().impact.analysisStatus, 'COMPLETED')
  assert.equal(f.timers.size, 0)
})

test('summary is retried even after analysis completes; authorization errors allow manual retry', async (t) => {
  let failure = null
  const f = fixture({ getSummary: async () => { if (failure) throw failure; return { lines: [line('A')] } } })
  t.after(f.editor.start()); await settle()
  failure = new ApiError(503, 'UNAVAILABLE', 'offline')
  await f.editor.refresh()
  assert.equal(f.timers.size, 1)
  failure = new ApiError(403, 'FORBIDDEN', 'denied')
  await f.tick()
  assert.equal(f.timers.size, 0)
  assert.equal(f.editor.getSnapshot().lines[0].estimatedMd, 1)
  failure = null; await f.editor.refresh()
  assert.equal(f.editor.getSnapshot().loadError, '')
})

test('an in-flight save blocks other saves and AI execution, then a failed save cannot undo a later success', async (t) => {
  const first = deferred()
  let calls = 0, runs = 0
  let saved = [line('A'), line('B')]
  const f = fixture({ getSummary: async () => ({ lines: saved }), run: async () => { runs++; return {} },
    save: async (id, payload) => {
      calls++
      if (calls === 1) return first.promise
      const result = line(id, payload.estimatedMd)
      saved = saved.map((value) => value.estimateLineId === id ? result : value)
      return result
    },
  })
  t.after(f.editor.start()); await settle()
  const a = f.editor.saveLine('A', 2)
  assert.equal(await f.editor.saveLine('B', 3), false)
  await f.editor.run()
  assert.equal(calls, 1); assert.equal(runs, 0)
  first.reject(new ApiError(409, 'CONFLICT', 'conflict'))
  assert.equal(await a, false)
  assert.equal(f.editor.getSnapshot().lines[0].estimatedMd, 1)
  assert.equal(await f.editor.saveLine('B', 3), true)
  assert.equal(f.editor.getSnapshot().lines[1].estimatedMd, 3)
})

test('a save timeout re-reads server state instead of blindly restoring the old value', async (t) => {
  let saved = line('A')
  const f = fixture({ getSummary: async () => ({ lines: [saved] }), save: async () => {
    saved = line('A', 2.5)
    throw new ApiError(0, 'TIMEOUT', 'timeout')
  } })
  t.after(f.editor.start()); await settle()
  assert.equal(await f.editor.saveLine('A', 2.5), false)
  assert.equal(f.editor.getSnapshot().lines[0].estimatedMd, 2.5)
  assert.match(f.editor.getSnapshot().actionError, /저장 실패/)
})

test('server save response is retained when the following summary refresh fails', async (t) => {
  let broken = false
  const f = fixture({ getSummary: async () => { if (broken) throw new ApiError(503, 'UNAVAILABLE', 'offline'); return { lines: [line('A')] } },
    save: async () => { broken = true; return { ...line('A', 2), sellingAmount: 123456 } } })
  t.after(f.editor.start()); await settle()
  assert.equal(await f.editor.saveLine('A', 2), true)
  assert.equal(f.editor.getSnapshot().lines[0].sellingAmount, 123456)
  assert.match(f.editor.getSnapshot().loadError, /견적 조회 실패/)
})

test('a read started before saving cannot overwrite the saved response', async (t) => {
  const stale = deferred()
  let reads = 0
  const f = fixture({
    getSummary: async () => { reads++; return reads === 2 ? stale.promise : { lines: [line('A', reads > 2 ? 2 : 1)] } },
  })
  t.after(f.editor.start()); await settle()
  const oldRead = f.editor.refresh(); await settle()
  assert.equal(await f.editor.saveLine('A', 2), true)
  stale.resolve({ lines: [line('A', 1)] }); await oldRead
  assert.equal(f.editor.getSnapshot().lines[0].estimatedMd, 2)
})

test('non-quarter-day effort and confirmed lines do not issue writes', async (t) => {
  let writes = 0
  const f = fixture({ save: async () => { writes++; return line('A') },
    getSummary: async () => ({ lines: [line('A'), { ...line('B'), estimateStatus: 'CONFIRMED' }] }) })
  t.after(f.editor.start()); await settle()
  assert.equal(await f.editor.saveLine('A', 1.2), false)
  assert.equal(await f.editor.saveLine('B', 2), false)
  assert.equal(writes, 0)
})

test('stopped editors ignore late responses and cancel their polling', async () => {
  const response = deferred()
  const f = fixture({ getSummary: () => response.promise })
  const stop = f.editor.start(); await settle()
  stop(); response.resolve({ lines: [line('A')] }); await settle()
  assert.equal(f.editor.getSnapshot().lines, null)
  assert.equal(f.timers.size, 0)
})

test('two-hour edits use quarter MD and retain the server result', async (t) => {
  let payload
  const f=fixture({save:async(id,value)=>{payload=value;return line(id,value.estimatedMd)}})
  t.after(f.editor.start());await settle()
  assert.equal(await f.editor.saveLine('A',0.25),true)
  assert.equal(payload.estimatedMd,0.25)
})

test('effort edits preserve the applied grade and a same-role grade change keeps effort', async (t) => {
  let saved = { ...line('A'), roleRateId: 'be-mid' }
  const writes = []
  const f = fixture({
    getSummary: async () => ({ lines: [saved] }),
    save: async (id, payload) => {
      writes.push(payload)
      saved = { ...line(id, payload.estimatedMd), roleRateId: payload.roleRateId, sellingAmount: 876543 }
      return saved
    },
  })
  t.after(f.editor.start()); await settle()
  assert.equal(await f.editor.saveLine('A', 1.25), true)
  assert.equal(writes[0].roleRateId, 'be-mid')
  assert.equal(await f.editor.saveLine('A', 1.25, { jobRoleId: 'BE', roleRateId: 'be-senior' }), true)
  assert.equal(writes[1].roleRateId, 'be-senior')
  assert.equal(writes[1].estimatedMd, 1.25)
  assert.equal(f.editor.getSnapshot().lines[0].sellingAmount, 876543)
})
