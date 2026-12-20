import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { createSeed } = await server.ssrLoadModule('/src/demo/ut56/seed.ts')
const { reduce } = await server.ssrLoadModule('/src/demo/ut56/store.ts')
const { mockOpportunities } = await server.ssrLoadModule('/src/demo/ut56/opportunities/mock.ts')
const { canLink, filterOpportunities } = await server.ssrLoadModule('/src/demo/ut56/opportunities/model.ts')

const store = () => {
  let snapshot = createSeed()
  return { get: () => snapshot, dispatch: (action) => { snapshot = reduce(snapshot, action) } }
}
const find = (snapshot, id) => mockOpportunities.list(snapshot).find((row) => row.id === id)

test('목록: 후보 6개, 금액은 모두 미산정이고 검색·필터를 함께 건다', () => {
  const rows = mockOpportunities.list(createSeed())
  assert.deepEqual(rows.map((row) => row.id), ['OPP-12', 'OPP-11', 'OPP-10', 'OPP-09', 'OPP-08', 'OPP-07'])
  assert.deepEqual(filterOpportunities(rows, 'cr-040', 'all', 'all').map((row) => row.id), ['OPP-09'])
  assert.deepEqual(filterOpportunities(rows, '', 'new', 'P-01').map((row) => row.id), ['OPP-11'])
  assert.equal(filterOpportunities(rows, '없는 후보', 'all', 'all').length, 0)
})

test('근거는 요청 분석의 현재 판단을 따른다', () => {
  const s = store()
  assert.equal(find(s.get(), 'OPP-12').evidence[1].description, '아직 담당자 판단이 없어요')
  s.dispatch({ type: 'judgeItems', eventId: 'e1', requestId: 'CR-042', itemIds: ['R-2'], judgment: { response: 'free', label: '무상 지원' } })
  assert.match(find(s.get(), 'OPP-12').evidence[1].description, /^확정 · 무상 지원/)
})

test('고객 요청 연결: 채택하고 고객 관심을 확인한 후보만, 새 요청은 한 번만 생긴다', async () => {
  const s = store()
  assert.equal(canLink(find(s.get(), 'OPP-11')), false)
  assert.deepEqual(await mockOpportunities.linkRequest({ opportunityId: 'OPP-11', title: '재결제 안내' }, { snapshot: s.get(), dispatch: s.dispatch }), { ok: false, reason: 'not-allowed' })
  const before = s.get().requests.length
  const [first, second] = await Promise.all([
    mockOpportunities.linkRequest({ opportunityId: 'OPP-12', title: 'VIP 등급별 결제 실패 안내 분리' }, { snapshot: s.get(), dispatch: s.dispatch }),
    mockOpportunities.linkRequest({ opportunityId: 'OPP-12', title: 'VIP 등급별 결제 실패 안내 분리' }, { snapshot: s.get(), dispatch: s.dispatch }),
  ])
  assert.deepEqual(first, { ok: true, requestId: 'CR-044' })
  assert.equal(second.ok, false)
  assert.equal(s.get().requests.length, before + 1)
  const request = s.get().requests[0]
  assert.deepEqual([request.id, request.projectId, request.itemsState, request.unread], ['CR-044', 'P-01', 'none', true])
  const linked = find(s.get(), 'OPP-12')
  assert.equal(linked.linkedRequestId, 'CR-044')
  assert.equal(linked.status, 'adopted')
  assert.equal(linked.history.length, 4)
  assert.equal(canLink(linked), false)
})

test('검토 상태를 바꾸면 이력이 남고 초기화하면 시드로 돌아간다', async () => {
  const s = store()
  assert.deepEqual(await mockOpportunities.review({ opportunityId: 'OPP-11', status: 'rejected', reason: '다른 요청에서 다뤄요' }, { snapshot: s.get(), dispatch: s.dispatch }), { ok: true })
  const row = find(s.get(), 'OPP-11')
  assert.equal(row.status, 'rejected')
  assert.match(row.history[0].label, /^기각 · 김하늘 PM · 다른 요청에서 다뤄요/)
  s.dispatch({ type: 'reset' })
  assert.equal(find(s.get(), 'OPP-11').status, 'new')
})

test('PM 직접 등록은 제목·근거가 있어야 하고 새 후보 하나만 만든다', async () => {
  const s = store()
  assert.deepEqual(await mockOpportunities.register({ title: '', projectId: 'P-01', evidence: '근거' }, { snapshot: s.get(), dispatch: s.dispatch }), { ok: false, reason: 'not-allowed' })
  const result = await mockOpportunities.register({ title: '결제 실패 알림 시간대 조정 제안', projectId: 'P-01', evidence: '야간 SMS 불만', relatedRequestId: 'CR-042' }, { snapshot: s.get(), dispatch: s.dispatch })
  assert.deepEqual(result, { ok: true, opportunityId: 'OPP-13' })
  const rows = mockOpportunities.list(s.get())
  assert.equal(rows[0].id, 'OPP-13')
  assert.equal(rows.length, 7)
  assert.equal(rows[0].status, 'new')
  assert.equal(rows[0].origin, 'pm')
  assert.equal(s.get().requests.length, createSeed().requests.length)
})
