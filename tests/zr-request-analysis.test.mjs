import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { createViewOnlyRunnerApi, POLL_INTERVAL_MS, requestRefreshKey, judgmentRefreshKey } = await server.ssrLoadModule('/src/features/zr-request-analysis/useLiveRequestAnalysis.ts')
const { createOrchestrationRunner } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/orchestrationRunner.ts')

test('새 요청 분석 화면은 열기만 해서는 실행을 이어 보내지 않는다 (자동 continue는 상태 조회)', async () => {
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

test('실행 중 리비전만 바뀌면 요청 상세·범위 분석을 다시 읽지 않는다 (2분 실행에 다시 읽기 4번)', () => {
  assert.equal(POLL_INTERVAL_MS, 3000)
  const view = (rev, status, a1 = null, a2 = null) => ({ runId: 'r1', status, stateRevision: rev, agentStates: { agent2: { currentResultId: a2 }, agent1: { currentResultId: a1 } } })
  const polls = [
    ...Array.from({ length: 20 }, (_, i) => view(i + 1, 'running')),
    ...Array.from({ length: 10 }, (_, i) => view(21 + i, 'ready', 'a1')),
    ...Array.from({ length: 10 }, (_, i) => view(31 + i, 'running', 'a1', 'a2')),
    view(41, 'waiting', 'a1', 'a2'), view(42, 'waiting', 'a1', 'a2'),
  ]
  const keys = new Set([null, ...polls].map(requestRefreshKey))
  assert.equal(keys.size - 1, 4)
  assert.equal(requestRefreshKey(null), '')
})

test('판단 이력은 항목 목록이 바뀔 때만 읽는다', () => {
  const review = (...ids) => ({ items: ids.map((requestItemId) => ({ requestItemId })) })
  assert.equal(judgmentRefreshKey(null), '')
  assert.equal(judgmentRefreshKey(review('b', 'a')), judgmentRefreshKey(review('a', 'b')))
  assert.notEqual(judgmentRefreshKey(review('a', 'b')), judgmentRefreshKey(review('a', 'b', 'c')))
})

test('실행 감시: 한 주기에 상태를 한 번만 읽고, 질문 대기·완료에서 조회를 멈춘다', async () => {
  const view = (rev, status, extra = {}) => ({ runId: 'r1', status, action: null, reason: null, stateRevision: rev, agentStates: {}, estimateSummary: {}, ...extra })
  const sequence = [view(1, 'running'), view(2, 'running'), view(3, 'ready'), view(4, 'ready'), view(5, 'running'), view(6, 'waiting', { reason: '미확정 항목이 남아 최종 확정을 보류합니다.' })]
  let calls = 0
  const fetchStatus = async () => { calls++; return sequence[Math.min(calls - 1, sequence.length - 1)] }
  const api = createViewOnlyRunnerApi(fetchStatus)
  const writes = []
  const write = (name) => async () => { writes.push(name); return view(9, 'running') }
  const runner = createOrchestrationRunner('p', 'cr', {
    useSessionCache: false, pollIntervalMs: 20,
    api: { ...api, getProgress: async () => ({ runId: 'r1', events: [], lastSeq: 0 }), startStepMode: write('start'), recalculateStepMode: write('recalculate'),
      step: write('step'), resume: write('resume'), review: write('review'), reanalyze: write('reanalyze') },
  })
  await runner.loadInitialStatus()
  await new Promise((resolve) => setTimeout(resolve, 400))
  const settled = calls
  await new Promise((resolve) => setTimeout(resolve, 200))
  runner.dispose()
  assert.equal(runner.getSnapshot().view.status, 'waiting')
  assert.equal(calls, settled)
  assert.equal(settled, sequence.length)
  assert.deepEqual(writes, [])
  const before = calls
  await api.continueRun('p', 'cr')
  assert.equal(calls, before, '이어 실행 확인은 방금 읽은 상태를 쓴다')
})

test('확인 문의·일정·조건 항목은 범위 판정 대상이 아니라고 따로 보인다', async () => {
  const { nonScopeLabel } = await server.ssrLoadModule('/src/features/zr-request-analysis/RequestAnalysisLive.tsx')
  assert.equal(nonScopeLabel({ itemType: 'question' }), '확인 문의')
  assert.equal(nonScopeLabel({ itemType: 'deadline' }), '일정')
  assert.equal(nonScopeLabel({ itemType: 'function' }), null)
  assert.equal(nonScopeLabel({ itemType: 'question', aiLabel: 'IN_SCOPE' }), null)
})

test('ready에서 감시를 멈추면 더 조회하지 않고, 다시 확인하면 한 번 읽는다', async () => {
  const ready = { runId: 'r1', status: 'ready', action: null, reason: null, stateRevision: 2, agentStates: {}, estimateSummary: {} }
  let calls = 0
  const api = createViewOnlyRunnerApi(async () => { calls++; return ready })
  const noop = async () => ready
  const runner = createOrchestrationRunner('p', 'cr', { useSessionCache: false, pollIntervalMs: 20,
    api: { ...api, getProgress: async () => ({ runId: 'r1', events: [], lastSeq: 0 }), startStepMode: noop, recalculateStepMode: noop, step: noop, resume: noop, review: noop, reanalyze: noop } })
  await runner.loadInitialStatus()
  await new Promise((resolve) => setTimeout(resolve, 100))
  runner.stopWatching()
  const stopped = calls
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.equal(calls, stopped)
  runner.dispose()
})

test('항목 번호는 기존 요청 상세의 저장 순서를 따른다', async () => {
  const { numberLikeLegacy } = await server.ssrLoadModule('/src/features/zr-request-analysis/useLiveRequestAnalysis.ts')
  const items = [{ requestItemId: 'b', displayNo: 'R1', text: '상품 검색' }, { requestItemId: 'a', displayNo: 'R2', text: '영문 상세' }, { requestItemId: null, displayNo: 'R3', text: '저장 전' }]
  const review = { items: [{ requestItemId: 'a' }, { requestItemId: 'b' }] }
  assert.deepEqual(numberLikeLegacy(items, review).map((i) => `${i.displayNo} ${i.text}`), ['R1 영문 상세', 'R2 상품 검색', 'R3 저장 전'])
})

test('새 요청 분석 화면의 고객 원문 영역은 기존 원문 첨부 컴포넌트로 첨부 파일을 보여 준다', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../src/features/zr-request-analysis/RequestAnalysisLive.tsx', import.meta.url), 'utf8')
  const original = src.slice(src.indexOf('aria-label="고객 원문"'), src.indexOf('</section>', src.indexOf('aria-label="고객 원문"')))
  assert.match(original, /<RequestAttachments projectId=\{projectId\} files=\{\(live\.request\?\.sources \?\? \[\]\)\.flatMap\(\(s\) => s\.attachments \?\? \[\]\)\} \/>/)
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { RequestAttachments } = await server.ssrLoadModule('/src/features/requests/requestAttachments.tsx')
  const html = renderToStaticMarkup(createElement(RequestAttachments, { projectId: 'p', files: [{ fileObjectId: 'f1', fileName: 'Ziper_QA_scope.pdf', fileSize: 2867 }] }))
  assert.match(html, /Ziper_QA_scope\.pdf · 3 KB/)
  assert.equal(renderToStaticMarkup(createElement(RequestAttachments, { projectId: 'p', files: [] })), '')
})

test('확인 질문 제목에는 AI가 붙인 항목 번호를 쓰지 않는다 (대상 번호는 항목 ID로 찾는다)', async () => {
  const { questionTitle } = await server.ssrLoadModule('/src/features/zr-request-analysis/questionText.ts')
  assert.equal(questionTitle({ question_id: 'reply-ri-3', text: 'R2 확인문의 답변: 영문 상세 번역 — 번역 제공 주체 확인' }), '영문 상세 번역 — 번역 제공 주체 확인')
  assert.equal(questionTitle({ question_id: 'reply-ri-1', text: 'R1 일정 회신: 요청 일정 미정' }), '요청 일정 미정')
  assert.equal(questionTitle({ question_id: 'q-1', text: 'R4 추가 작업 일정 확인' }), '추가 작업 일정 확인')
  assert.equal(questionTitle({ question_id: 'q-2', text: '영문 상품 상세페이지 기능이 기준선 범위에 포함되나요?' }), '영문 상품 상세페이지 기능이 기준선 범위에 포함되나요?')
  assert.equal(questionTitle({ question_id: 'reply-x', text: 'RFP 문서를 확인해 주세요' }), 'RFP 문서를 확인해 주세요')
})
