import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const model = await server.ssrLoadModule('/src/features/projects/projectOverviewModel.ts')
const loader = await server.ssrLoadModule('/src/features/projects/projectOverviewAi.ts')
const { ApiError } = await server.ssrLoadModule('/src/shared/api/client.ts')
const selection = await server.ssrLoadModule('/src/features/projects/projectSelection.ts')
after(() => server.close())
const request = (overrides = {}) => ({ changeRequestId: 'r', projectId: 'p', title: 'Request', crNumber: 'CR-1', progressStatus: 'RECEIVED', needsReanalysis: false, createdAt: '2026-12-01T00:00:00Z', reviewVersionId: null, scopeSummary: null, ...overrides })
test('closed or cancelled requests never return as pending even if reanalysis flag remains', () => {
 const rows = ['CLOSED', 'CANCELLED'].map(progressStatus => request({ progressStatus, needsReanalysis: true }))
 assert.equal(model.overviewModel(rows).attention.length, 0)
 assert.equal(model.overviewModel(rows).open.length, 0)
})
test('one request with many unjudged items is counted once and reanalysis has priority', () => {
 const row = request({ needsReanalysis: true, scopeSummary: { pm: { unjudged: 8, unclear: 2 }, analysisStatus: 'COMPLETED' } })
 assert.equal(model.requestReviewCount(row), 10)
 assert.equal(model.overviewModel([row]).attention.length, 1)
 assert.equal(model.attentionKinds(row)[0], 'reanalysis')
})
test('missing judgment data is unknown while confirmed zero remains zero', () => {
 assert.equal(model.requestReviewCount(request()), null)
 assert.equal(model.requestReviewCount(request({ scopeSummary: { pm: { unjudged: 0, unclear: 0 } } })), 0)
})
test('AI result confirmation differs from active AI execution', () => {
 const completed = request({ scopeSummary: { pm: { unjudged: 3, unclear: 0 }, analysisStatus: 'COMPLETED' }, analysisRunStatus: 'COMPLETED' })
 assert.ok(model.attentionKinds(completed).includes('ai'))
 assert.equal(model.overviewModel([completed]).aiRuns.length, 1)
 assert.equal(model.overviewModel([request({ analysisRunStatus: null })]).aiRuns.length, 0)
})
test('latest reception is not claimed to be a decision or modification timestamp', () => {
 const a = request({ receivedAt: '2026-12-03T00:00:00Z', createdAt: '2026-12-07T00:00:00Z' })
 const b = request({ receivedAt: '2026-12-05T00:00:00Z' })
 assert.equal(model.overviewModel([a,b]).latestReceivedAt, b.receivedAt)
 assert.equal(model.overviewModel([]).latestReceivedAt, null)
})

test('one request can carry several attention signals without increasing request count', () => {
 const row = request({ needsReanalysis: true, analysisRunStatus: 'WAITING_INPUT', scopeSummary: { pm: { unjudged: 1, unclear: 0 }, analysisStatus: 'COMPLETED' } })
 const states = { r: { evidenceCount: 2, questionCount: 1, failed: false } }
 assert.deepEqual(model.attentionKinds(row, states.r), ['reanalysis', 'review', 'ai', 'evidence', 'questions'])
 assert.equal(model.overviewModel([row], states).attention.length, 1)
})
test('unknown evidence and questions are not claimed as missing evidence or pending questions', () => {
 const row = request({ progressStatus: 'IMPLEMENTING' })
 assert.deepEqual(model.attentionKinds(row, { evidenceCount: null, questionCount: null, failed: true }), [])
 assert.deepEqual(model.attentionKinds({ ...row, analysisRunStatus: 'WAITING_PM_REVIEW' }), ['review'])
})
test('closed requests do not acquire attention from detail signals', () => {
 assert.deepEqual(model.attentionKinds(request({ progressStatus: 'CLOSED' }), { evidenceCount: 2, questionCount: 4, failed: false }), [])
})
const review = { reviewVersionId: 'v', items: [{ requestItemId: 'i' }], questions: [{ questionStatus: 'OPEN' }, { questionStatus: 'OPEN', retired: true }, { questionStatus: 'ANSWERED' }] }
const scope = { reviewVersionId: 'v', items: [
 { requestItemId: 'i', evidenceLevel: 'none', evidences: [] },
 { requestItemId: 'retired', evidenceLevel: 'none', evidences: [] },
 { requestItemId: 'i', evidenceLevel: 'interpretation_needed', evidences: [] },
 { requestItemId: 'i', evidenceLevel: 'none', evidences: [{ excluded: false, locationVerified: true }] },
] }
const read = (overrides = {}) => ({ scope: async () => scope, review: async () => review, run: async () => null, ...overrides })
const reviewed = (overrides = {}) => request({ reviewVersionId: 'v', ...overrides })
test('detail signals use current items and explicit evidence absence, ignoring retired questions', async () => {
 const states = await loader.loadOverviewAiStates('p', [reviewed()], new AbortController().signal, read())
 assert.deepEqual(states.r, { evidenceCount: 1, questionCount: 1, failed: false })
})
test('stale scope results do not become current evidence warnings', async () => {
 const states = await loader.loadOverviewAiStates('p', [reviewed()], new AbortController().signal, read({ scope: async () => ({ ...scope, reviewVersionId: 'old' }) }))
 assert.equal(states.r.evidenceCount, null)
 assert.equal(states.r.failed, true)
})
test('completed runs suppress historical questions; unknown answers remain pending on active runs', async () => {
 const questions = [{ status: 'open' }, { status: 'resolved', disposition: 'unknown' }, { status: 'resolved', disposition: 'provided' }]
 for (const [status, count] of [['completed', 0], ['waiting_input', 2]]) {
  const states = await loader.loadOverviewAiStates('p', [reviewed({ analysisRunStatus: 'WAITING_INPUT' })], new AbortController().signal, read({ run: async () => ({ runId: 'run', status, questions }) }))
  assert.equal(states.r.questionCount, count)
 }
})
test('run failure stays unknown; missing run can use saved review questions', async () => {
 for (const [status, expectedCount, failed] of [[503, null, true], [404, 1, false]]) {
  const states = await loader.loadOverviewAiStates('p', [reviewed({ analysisRunStatus: 'RUNNING' })], new AbortController().signal, read({ run: async () => { throw new ApiError(status, 'TEST', 'test') } }))
  assert.equal(states.r.questionCount, expectedCount)
  assert.equal(states.r.failed, failed)
 }
})
test('cancelled loads stop queuing and never publish obsolete detail results', async () => {
 const abort = new AbortController(); let calls = 0
 const states = await loader.loadOverviewAiStates('p', Array.from({length: 8}, (_, i) => reviewed({changeRequestId: String(i)})), abort.signal, read({ scope: async () => { calls++; abort.abort(); return scope } }))
 assert.equal(calls, 1)
 assert.deepEqual(states, {})
})

test('fresh completed detail suppresses a stale waiting-input list status', () => {
 assert.equal(model.attentionKinds(request({ analysisRunStatus: 'WAITING_INPUT', progressStatus: 'IMPLEMENTING' }), { questionCount: 0, evidenceCount: 0, failed: false }).includes('questions'), false)
})

test('explicit project selection never falls back to a different project; empty server results stay empty', () => {
 const projects = [{id: 'a'}, {id: 'b'}]
 assert.equal(selection.selectProject(projects, 'missing', 'a'), undefined)
 assert.equal(selection.selectProject([], null, 'p1'), undefined)
 assert.equal(selection.selectProject(projects, 'b', 'a').id, 'b')
 assert.equal(selection.selectProject(projects, null, 'b').id, 'b')
 assert.equal(selection.projectUrl('a/b'), '/project?project=a%2Fb')
})
test('detail readers inspect at most three requests concurrently', async () => {
 let active = 0; let maximum = 0
 const rows = Array.from({length: 10}, (_, i) => reviewed({changeRequestId: String(i)}))
 await loader.loadOverviewAiStates('p', rows, new AbortController().signal, read({ scope: async () => {
  active++; maximum = Math.max(maximum, active)
  await new Promise(resolve => setTimeout(resolve, 2)); active--; return scope
 } }))
 assert.equal(maximum, 3)
})
