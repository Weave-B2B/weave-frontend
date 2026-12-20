import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { createSeed } = await server.ssrLoadModule('/src/demo/ut56/seed.ts')
const { reduce } = await server.ssrLoadModule('/src/demo/ut56/store.ts')
const { mockEstimates } = await server.ssrLoadModule('/src/demo/ut56/requests/estimate/mock.ts')
const { estimateCrumb, latest, totalHours, undecided } = await server.ssrLoadModule('/src/demo/ut56/requests/estimate/model.ts')
const { executionItems } = await server.ssrLoadModule('/src/demo/ut56/projects/execution.ts')

const store = () => {
  let snapshot = createSeed()
  return { get: () => snapshot, dispatch: (action) => { snapshot = reduce(snapshot, action) } }
}
const load = (s) => mockEstimates.load(s.get(), 'CR-042', 'R-3')

test('처음 상태: 산정 초안 v2 17h, 견적 초안 v2, 합의 기록 없음', () => {
  const data = load(store())
  assert.equal(latest(data.estimates).version, 2)
  assert.equal(totalHours(latest(data.estimates).work), 17)
  assert.equal(latest(data.quotes).version, 2)
  assert.equal(data.agreement, undefined)
  assert.equal(mockEstimates.load(createSeed(), 'CR-041', 'R-1'), null)
  assert.equal(estimateCrumb({ screen: 'requests', requestId: 'CR-042', itemId: 'R-3', tab: 'quote' }), 'CR-042 · R-3 견적 초안')
  assert.equal(estimateCrumb({ screen: 'requests', requestId: 'CR-042', itemId: 'R-3' }), undefined)
})

test('산정 편집 저장은 새 버전을 만들고 이전 버전은 그대로 남는다. 미정 시간은 합계에서 뺀다', async () => {
  const s = store()
  const work = latest(load(s).estimates).work.map((row) => row.id === 'W-3' ? { ...row, hours: null } : row)
  assert.deepEqual(await mockEstimates.saveEstimate({ requestId: 'CR-042', itemId: 'R-3', work }, { snapshot: s.get(), dispatch: s.dispatch }), { ok: true })
  const data = load(s)
  assert.deepEqual(data.estimates.map((e) => e.version), [1, 2, 3])
  assert.equal(totalHours(data.estimates[1].work), 17)
  assert.equal(totalHours(latest(data.estimates).work), 14)
  assert.equal(undecided(latest(data.estimates).work), 1)
})

test('견적 편집 저장은 v3를 만들고 참조 산정 버전을 고정한다. 저장 중 두 번째 저장은 무시한다', async () => {
  const s = store()
  const fields = { ...latest(load(s).quotes), title: '결제 2회 실패 SMS 추가 발송' }
  const [first, second] = await Promise.all([
    mockEstimates.saveQuote({ requestId: 'CR-042', itemId: 'R-3', fields }, { snapshot: s.get(), dispatch: s.dispatch }),
    mockEstimates.saveQuote({ requestId: 'CR-042', itemId: 'R-3', fields }, { snapshot: s.get(), dispatch: s.dispatch }),
  ])
  assert.deepEqual([first.ok, second.ok], [true, false])
  const quotes = load(s).quotes
  assert.deepEqual(quotes.map((q) => [q.version, q.title]).slice(1), [[2, '결제 2회 연속 실패 회원 SMS 추가 발송'], [3, '결제 2회 실패 SMS 추가 발송']])
  assert.equal(latest(quotes).estimateVersion, 2)
})

test('합의 기록은 공통 합의 기록에 쌓이고, 합의일 때만 프로젝트 실행 항목이 생긴다', async () => {
  const s = store()
  const record = { docId: 'EST-042-v2', projectId: 'P-01', evidence: '이서진 매니저 메일 · 12. 21. 11:00 "견적 v2 내용으로 진행해 주세요"' }
  await mockEstimates.recordAgreement({ ...record, result: '보류', note: '금액 확정 대기', eventId: 'a1' }, { snapshot: s.get(), dispatch: s.dispatch })
  assert.equal(load(s).agreement.result, '보류')
  await mockEstimates.recordAgreement({ ...record, result: '합의', eventId: 'a2' }, { snapshot: s.get(), dispatch: s.dispatch })
  await mockEstimates.recordAgreement({ ...record, result: '합의', eventId: 'a2' }, { snapshot: s.get(), dispatch: s.dispatch })
  assert.equal(s.get().agreements.length, 2)
  assert.equal(load(s).agreement.result, '합의')
  assert.ok(executionItems([{ docId: 'EST-042-v2' }], { agreements: s.get().agreements }).length === 1)
})

test('견적을 v3로 고쳐도 합의는 고객 응답이 가리킨 v2 기록을 같은 견적의 결과로 읽는다', async () => {
  const s = store()
  const fields = { ...latest(load(s).quotes), title: '새 제목' }
  await mockEstimates.saveQuote({ requestId: 'CR-042', itemId: 'R-3', fields }, { snapshot: s.get(), dispatch: s.dispatch })
  const data = load(s)
  assert.equal(latest(data.quotes).version, 3)
  assert.equal(data.agreementVersion, 2)
  await mockEstimates.recordAgreement({ docId: 'EST-042-v2', projectId: 'P-01', result: '합의', evidence: '메일', eventId: 'a9' }, { snapshot: s.get(), dispatch: s.dispatch })
  assert.equal(load(s).agreement.docId, 'EST-042-v2')
  assert.equal(load(s).execution, '담당 지정 대기')
})
