import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const { answerQuestionSafely } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/questionAnswer.ts')
const { ApiError } = await server.ssrLoadModule('/src/shared/api/client.ts')
after(() => server.close())

const view = (revision, status = 'waiting_input', question = {}) => ({
  runId: 'run-a', stateRevision: revision, status, agentStates: {},
  questions: [{ question_id: 'q1', text: '데이터 제공 형태는?', status: 'open', blocking: true, ...question }],
})
const run = (api) => answerQuestionSafely('p', 'r', view(1), 'q1', 'API', 'provided', api)

test('fetches latest revision before submitting an answer', async () => {
  const calls = []
  const result = await run({ getStatus: async () => view(4), answer: async (_p, _r, body) => {
    calls.push(body); return view(5, 'running', { status: 'resolved', answer: 'API' })
  } })
  assert.equal(calls[0].expectedStateRevision, 4)
  assert.equal(calls.length, 1)
  assert.equal(result.status, 'running')
})

for (const error of [new ApiError(409, 'CONFLICT', '충돌'), new ApiError(0, 'TIMEOUT', '시간 초과')]) {
  test(`saved answer after ${error.code} resumes from server state without a second answer`, async () => {
    let reads = 0, writes = 0
    const result = await run({
      getStatus: async () => ++reads === 1 ? view(2) : view(8, 'running', { status: 'resolved', answer: 'API', disposition: 'provided' }),
      answer: async () => { writes++; throw error },
    })
    assert.equal(writes, 1)
    assert.equal(result.stateRevision, 8)
  })
}

test('409 with a still-open question retries once using only the new revision', async () => {
  const writes = []
  let reads = 0
  await run({ getStatus: async () => view(++reads + 2), answer: async (_p, _r, body) => {
    writes.push(body)
    if (writes.length === 1) throw new ApiError(409, 'CONFLICT', '충돌')
    return view(5, 'ready', { status: 'resolved', answer: 'API' })
  } })
  assert.deepEqual(writes.map((w) => w.expectedStateRevision), [3, 4])
})

test('uncertain timeout with open question never blindly resends', async () => {
  let writes = 0
  await assert.rejects(run({ getStatus: async () => view(3), answer: async () => { writes++; throw new ApiError(0, 'TIMEOUT', '시간 초과') } }), /시간 초과/)
  assert.equal(writes, 1)
})

test('failed recovery read never authorizes another write', async () => {
  let reads = 0, writes = 0
  await assert.rejects(run({ getStatus: async () => { if (++reads > 1) throw new Error('offline'); return view(3) },
    answer: async () => { writes++; throw new ApiError(409, 'CONFLICT', '충돌') } }), /충돌/)
  assert.equal(writes, 1)
})

test('refresh recognizes the exact saved answer without writing', async () => {
  const latest = view(9, 'waiting_final_review', { status: 'resolved', answer: 'API', disposition: 'provided' })
  const result = await run({ getStatus: async () => latest, answer: async () => { assert.fail('duplicate write') } })
  assert.equal(result, latest)
})

test('a different saved answer or a replacement run requires review', async () => {
  const answer = async () => assert.fail('must not write')
  await assert.rejects(run({ getStatus: async () => view(9, 'ready', { status: 'resolved', answer: 'CSV' }), answer }), /다른 답변/)
  await assert.rejects(run({ getStatus: async () => ({ ...view(9), runId: 'new-run' }), answer }), /실행이 변경/)
})

test('answering one of multiple questions preserves the remaining blocker', async () => {
  const pending = { ...view(5), questions: [
    { question_id: 'q1', status: 'resolved', answer: 'API', disposition: 'provided', blocking: true },
    { question_id: 'q2', status: 'open', blocking: true, text: '접근 권한은?' },
  ] }
  const result = await run({ getStatus: async () => view(4), answer: async () => pending })
  assert.equal(result.status, 'waiting_input')
  assert.equal(result.questions.filter((q) => q.status === 'open' && q.blocking).length, 1)
})

test('unknown disposition remains unknown after a saved-answer timeout recovery', async () => {
  let reads = 0, writes = 0
  const result = await answerQuestionSafely('p', 'r', view(1), 'q1', '모름', 'unknown', {
    getStatus: async () => ++reads === 1 ? view(2) : view(3, 'waiting', { status: 'resolved', answer: '모름', disposition: 'unknown' }),
    answer: async () => { writes++; throw new ApiError(0, 'TIMEOUT', '시간 초과') },
  })
  assert.equal(writes, 1)
  assert.equal(result.status, 'waiting')
  assert.equal(result.questions[0].disposition, 'unknown')
})


const unknownView = (revision, status = 'waiting', extra = {}) => view(revision, status, {
  status: 'resolved', answer: '모름', disposition: 'unknown', ...extra,
})

test('supplements an unknown answer on the same run using latest revision', async () => {
  const sent = []
  const result = await answerQuestionSafely('p', 'r', unknownView(4), 'q1', 'API', 'provided', {
    getStatus: async () => unknownView(6), answer: async (_p, _r, body) => {
      sent.push(body); return view(7, 'ready', { status: 'resolved', answer: 'API', disposition: 'provided' })
    },
  })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].supplement, true)
  assert.equal(sent[0].runId, 'run-a')
  assert.equal(sent[0].expectedStateRevision, 6)
  assert.equal(result.stateRevision, 7)
})

for (const status of [0, 409]) {
  test(`supplement saved before ${status} is recovered without a duplicate write`, async () => {
    let reads = 0, writes = 0
    const result = await answerQuestionSafely('p', 'r', unknownView(4), 'q1', 'API', 'provided', {
      getStatus: async () => ++reads === 1 ? unknownView(5) : view(9, 'running', { status: 'resolved', answer: 'API', disposition: 'provided' }),
      answer: async () => { writes++; throw new ApiError(status, 'UNCERTAIN', '응답 불확실') },
    })
    assert.equal(writes, 1)
    assert.equal(result.stateRevision, 9)
  })
}

test('supplement never overwrites another provided answer or another run', async () => {
  for (const latest of [view(6, 'running', { status: 'resolved', answer: 'CSV', disposition: 'provided' }),
                         { ...unknownView(6), runId: 'replacement' }]) {
    await assert.rejects(answerQuestionSafely('p', 'r', unknownView(4), 'q1', 'API', 'provided', {
      getStatus: async () => latest, answer: async () => assert.fail('must not overwrite'),
    }))
  }
})

test('unknown text is canonicalized and an unchanged unknown answer is not resubmitted', async () => {
  await answerQuestionSafely('p', 'r', unknownView(4), 'q1', '모름', 'provided', {
    getStatus: async () => unknownView(5), answer: async () => assert.fail('duplicate unknown'),
  })
})

test('supplement 409 retries only while still unknown, using the latest revision', async () => {
  let reads = 0
  const revisions = []
  await answerQuestionSafely('p', 'r', unknownView(4), 'q1', 'API', 'provided', {
    getStatus: async () => unknownView(++reads === 1 ? 5 : 8),
    answer: async (_p, _r, body) => {
      revisions.push(body.expectedStateRevision)
      assert.equal(body.supplement, true)
      if (revisions.length === 1) throw new ApiError(409, 'CONFLICT', '충돌')
      return view(9, 'ready', { status: 'resolved', answer: 'API', disposition: 'provided' })
    },
  })
  assert.deepEqual(revisions, [5, 8])
})

test('supplement timeout with no saved answer does not blindly resend', async () => {
  let writes = 0
  await assert.rejects(answerQuestionSafely('p', 'r', unknownView(4), 'q1', 'API', 'provided', {
    getStatus: async () => unknownView(5),
    answer: async () => { writes++; throw new ApiError(0, 'TIMEOUT', '시간 초과') },
  }), /시간 초과/)
  assert.equal(writes, 1)
})
