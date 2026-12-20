import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { createSeed } = await server.ssrLoadModule('/src/demo/ut56/seed.ts')
const { mockEstimates } = await server.ssrLoadModule('/src/demo/ut56/requests/estimate/mock.ts')
const { estimateEntries, compareEstimates, quoteEntries, compareQuotes } = await server.ssrLoadModule('/src/demo/ut56/requests/estimate/versions.tsx')

const load = (snapshot = createSeed()) => mockEstimates.load(snapshot, 'CR-042', 'R-3')

test('산정 버전 기록: 최신이 위, 현재 표시, 견적이 참조한 버전을 밝힌다', () => {
  const entries = estimateEntries(load())
  assert.deepEqual(entries.map((e) => e.label), ['초안 v2', '초안 v1'])
  assert.equal(entries[0].badge.text, '현재')
  assert.match(entries[0].meta, /2회 연속 실패 판정 로직 수정 · 견적 v1·견적 v2가 참조$/)
  assert.match(entries[1].meta, /처음 저장 · R-3 판단 v1에 연결$/)
})

test('산정 비교: 바뀐 작업만 전후를 보이고 나머지는 같음', () => {
  const c = compareEstimates(load(), 1, 2)
  const changed = c.rows.filter((r) => r.changed)
  assert.deepEqual(changed.map((r) => r.label), ['2회 연속 실패 판정 로직'])
  assert.match(changed[0].before, /^집계 기간은 고객 확인 전/)
  assert.match(c.rows.find((r) => r.label === '작업 시간 합계').same, /^17h · 두 버전 같음$/)
})

test('견적 기록·비교: 제목만 바뀌고, 합의는 기록한 버전에만 붙는다', () => {
  const snapshot = createSeed()
  snapshot.agreements = [{ docId: 'EST-042-v2', projectId: 'P-01', result: '합의', evidence: '메일', at: '2026-12-21T02:10:00Z' }]
  const data = load(snapshot)
  const entries = quoteEntries(data)
  assert.deepEqual(entries.map((e) => [e.label, e.badge?.text]), [['견적 v2', '합의'], ['견적 v1', undefined]])
  assert.match(entries[0].meta, /견적 제목 수정 · 산정 v2 참조 · 합의 기록 12\. 21\. 11:10$/)
  const c = compareQuotes(data, 1, 2)
  assert.deepEqual(c.rows.filter((r) => r.changed).map((r) => r.label), ['견적 제목'])
  assert.equal(c.rows.at(-1).same, '합의 결과는 v2에만 기록돼 있어요')
})
