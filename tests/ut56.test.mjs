import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { utRequestStatus, utReceivedLabel, utItemCountLabel } = await server.ssrLoadModule('/src/demo/ut56/contract.ts')
const { createSeed } = await server.ssrLoadModule('/src/demo/ut56/seed.ts')
const { reduce } = await server.ssrLoadModule('/src/demo/ut56/store.ts')
const { parseUtHash, formatUtHash, fallbackRoute, isUtHash } = await server.ssrLoadModule('/src/demo/ut56/route.ts')
const { buildHomeTasks, buildHomeHistory, buildHomeMetrics } = await server.ssrLoadModule('/src/demo/ut56/home/homeData.ts')

const request = (snapshot, id) => snapshot.requests.find((item) => item.id === id)
const judge = (eventId, itemIds) => ({ type: 'judgeItems', eventId, requestId: 'CR-042', itemIds, judgment: { response: 'extra', label: '추가 합의로 처리' } })

test('시드: 수신함 12건 중 프로젝트 요청 8건, 내 확인 필요 4건·응답 대기 3건', () => {
  const seed = createSeed()
  assert.equal(seed.requests.length, 12)
  assert.deepEqual(seed.requests.filter((item) => item.projectId === 'P-01').map((item) => item.id), ['CR-043', 'CR-042', 'CR-041', 'CR-039', 'CR-037', 'CR-036', 'CR-034', 'CR-033'])
  const count = (status) => seed.requests.filter((item) => utRequestStatus(item) === status).length
  assert.deepEqual([count('needs-me'), count('waiting'), count('analyzing')], [4, 3, 1])
  assert.equal(utItemCountLabel(request(seed, 'CR-043')), '집계 중')
  assert.equal(utItemCountLabel(request(seed, 'CR-037')), '미집계')
  assert.equal(utItemCountLabel(request(seed, 'CR-042')), '3개')
  const p01 = seed.projects.find((item) => item.id === 'P-01')
  assert.deepEqual([p01.actualHours, p01.plannedHours, Math.round(p01.actualHours / p01.plannedHours * 100)], [412, 480, 86])
})

test('받은 때는 UT 기준 시각(12월 21일 11:05)으로 계산한다', () => {
  const seed = createSeed()
  assert.equal(utReceivedLabel(request(seed, 'CR-042').receivedAt), '10:05')
  assert.equal(utReceivedLabel(request(seed, 'CR-041').receivedAt), '어제')
  assert.equal(utReceivedLabel(request(seed, 'CR-039').receivedAt), '11. 16.')
})

test('판단: 고른 항목만 바뀌고, 판단이 남으면 요청은 끝나지 않으며, 같은 이벤트는 한 번만 반영된다', () => {
  const seed = createSeed()
  const once = reduce(seed, judge('e1', ['R-3']))
  assert.equal(request(once, 'CR-042').items.find((item) => item.id === 'R-3').status, 'decided')
  assert.equal(request(once, 'CR-042').items.find((item) => item.id === 'R-2').status, 'needs-judgment')
  assert.equal(utRequestStatus(request(once, 'CR-042')), 'needs-me')
  assert.equal(once.history.length, seed.history.length + 1)
  assert.deepEqual(once.history[0].itemIds, ['R-3'])
  assert.equal(reduce(once, judge('e1', ['R-3'])), once)
  const done = reduce(once, judge('e2', ['R-2']))
  assert.equal(utRequestStatus(request(done, 'CR-042')), 'done')
  assert.equal(reduce(seed, judge('e3', ['R-9'])), seed)
})

test('보류와 보류 취소: 보류한 항목만 판단 필요로 돌아온다', () => {
  const seed = createSeed()
  const held = reduce(seed, { type: 'holdItems', eventId: 'h1', requestId: 'CR-042', itemIds: ['R-2', 'R-3'], reason: '고객 확인 대기' })
  assert.equal(utRequestStatus(request(held, 'CR-042')), 'waiting')
  const back = reduce(held, { type: 'cancelHold', eventId: 'h2', requestId: 'CR-042', itemIds: ['R-1', 'R-2'] })
  assert.deepEqual(request(back, 'CR-042').items.map((item) => item.status), ['reviewed', 'needs-judgment', 'held'])
  assert.deepEqual(back.history[0].itemIds, ['R-2'])
})

test('초기화: 판단·이력·복귀 상태·임시 값이 시드로 돌아간다', () => {
  let state = reduce(createSeed(), judge('e1', ['R-2', 'R-3']))
  state = reduce(state, { type: 'saveReturn', key: 'projects', state: { tab: 'requests' } })
  state = reduce(state, { type: 'setLocal', key: 'home.view', value: { scope: 'all' } })
  state = reduce(state, { type: 'setFavorite', projectId: 'P-02', favorite: true })
  assert.deepEqual(reduce(state, { type: 'reset' }), createSeed())
})

test('해시 라우트: 쿼리를 보존하고 모르는 화면·from은 버린다', () => {
  const route = { screen: 'requests', projectId: 'P-01', requestId: 'CR-042', itemId: 'R-3', from: 'project-requests' }
  assert.deepEqual(parseUtHash(formatUtHash(route)), route)
  assert.deepEqual(parseUtHash('#/ut'), { screen: 'home' })
  assert.equal(parseUtHash('#/ut/unknown'), null)
  assert.deepEqual(parseUtHash('#/ut/projects?projectId=P-01&tab=work&from=https://example.com'), { screen: 'projects', projectId: 'P-01', tab: 'work' })
  assert.deepEqual(fallbackRoute(route), { screen: 'projects', projectId: 'P-01', tab: 'requests' })
  assert.deepEqual(fallbackRoute({ screen: 'requests', requestId: 'CR-042' }), { screen: 'requests' })
  assert.equal(isUtHash('#/ut/home'), true)
  assert.equal(isUtHash('#/home'), false)
  assert.equal(isUtHash('#/utility'), false)
})

test('업무 현황: 할 일은 요청 원본에서 나오고 판단하면 지난 결정으로 옮겨진다', () => {
  const seed = createSeed()
  const before = buildHomeTasks(seed, 'mine', '')
  assert.deepEqual(before.todo.map((task) => task.id), ['T-OPP-10', 'T-CR-042', 'T-CR-040', 'T-CR-039', 'T-CR-036'])
  assert.equal(before.todo.find((task) => task.id === 'T-CR-042').open.itemId, 'R-3')
  const partly = reduce(seed, judge('e1', ['R-3']))
  assert.equal(buildHomeTasks(partly, 'mine', '').todo.find((task) => task.id === 'T-CR-042').title, '요청 항목 1개의 대응을 판단해요')
  const done = reduce(partly, judge('e2', ['R-2']))
  assert.equal(buildHomeTasks(done, 'mine', '').todo.some((task) => task.id === 'T-CR-042'), false)
  assert.equal(buildHomeHistory(done, 'mine', 'P-01').length, buildHomeHistory(seed, 'mine', 'P-01').length + 2)
  assert.equal(buildHomeTasks(seed, 'all', '').todo.length, before.todo.length + 1)
  assert.deepEqual(buildHomeTasks(seed, 'mine', 'P-02').todo.map((task) => task.id), ['T-CR-040'])
})

test('업무 현황 지표: 확인하지 못한 값은 0으로 더하지 않고 따로 센다', () => {
  const seed = createSeed()
  const mine = buildHomeMetrics(seed, 'mine', '', 'month')
  assert.deepEqual([mine.projectCount, mine.needsCheck.count, mine.agreements.value, mine.freeHours.value, mine.unbilled.value, mine.unpaid.value], [2, 1, 1, 6.5, 1, 0])
  assert.equal(buildHomeMetrics(seed, 'mine', 'P-01', 'month').freeHours.value, 4)
  const all = buildHomeMetrics(seed, 'all', '', 'month')
  assert.deepEqual([all.freeHours.value, all.freeHours.unknown, all.unbilled.unknown], [8, 1, 1])
  const unknownOnly = buildHomeMetrics(seed, 'all', 'P-04', 'month')
  assert.equal(unknownOnly.unbilled.value, null)
})

test('제안 기회: 주소 왕복, 고객 요청 연결은 한 번만 반영되고 초기화로 사라진다', () => {
  const route = parseUtHash('#/ut/opportunities?opportunityId=OPP-12&from=home')
  assert.deepEqual(route, { screen: 'opportunities', opportunityId: 'OPP-12', from: 'home' })
  assert.equal(formatUtHash(route), '#/ut/opportunities?opportunityId=OPP-12&from=home')
  assert.deepEqual(fallbackRoute({ screen: 'requests', requestId: 'CR-044', opportunityId: 'OPP-12', from: 'opportunities' }), { screen: 'opportunities', opportunityId: 'OPP-12' })
  const seed = createSeed()
  const linked = { ...seed.requests[0], id: 'CR-044', title: '연결한 요청' }
  const action = { type: 'linkOpportunity', eventId: 'ev-link', opportunityId: 'OPP-12', request: linked }
  const once = reduce(seed, action)
  assert.equal(once.requests[0].id, 'CR-044')
  assert.equal(reduce(once, action), once)
  assert.equal(reduce(once, { ...action, eventId: 'ev-other' }), once)
  assert.equal(reduce(once, { type: 'reset' }).requests.length, seed.requests.length)
})

test('업무 현황: 합의에서 온 실행 항목이 할 일에 들어오고 연결되면 빠진다', () => {
  const seed = createSeed()
  const ids = (snapshot) => buildHomeTasks(snapshot, 'all', '').todo.map((task) => task.id)
  assert.equal(ids(seed).some((id) => id.startsWith('T-EX-')), false)
  const withState = (state) => ({ ...seed, local: { ...seed.local, 'projects.execution': state } })
  const agreed = buildHomeTasks(withState({ agreed: true }), 'all', '').todo.find((task) => task.id.startsWith('T-EX-'))
  assert.equal(agreed.type, '담당 지정')
  const assigned = buildHomeTasks(withState({ agreed: true, assignee: 'dev' }), 'all', '').todo.find((task) => task.id.startsWith('T-EX-'))
  assert.equal(assigned.type, '연동 업무 연결')
  assert.equal(ids(withState({ agreed: true, assignee: 'dev', task: 'X-1' })).some((id) => id.startsWith('T-EX-')), false)
})

test('합의 기록: 같은 eventId는 한 번만 반영하고 초기화하면 지워진다', () => {
  const record = { docId: 'EST-v2', projectId: 'P-01', result: '합의', evidence: '고객 회신 메일', at: '2026-12-21T11:05:00+09:00' }
  const once = reduce(createSeed(), { type: 'recordAgreement', eventId: 'ag-1', record })
  assert.equal(once.agreements.length, 1)
  assert.equal(reduce(once, { type: 'recordAgreement', eventId: 'ag-1', record }), once)
  assert.equal(reduce(once, { type: 'recordAgreement', eventId: 'ag-2', record: { ...record, result: '보류' } }).agreements[0].result, '보류')
  assert.deepEqual(reduce(once, { type: 'reset' }).agreements, [])
})
