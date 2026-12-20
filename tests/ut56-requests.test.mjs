import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { createSeed } = await server.ssrLoadModule('/src/demo/ut56/seed.ts')
const { reduce } = await server.ssrLoadModule('/src/demo/ut56/store.ts')
const { filterInbox } = await server.ssrLoadModule('/src/demo/ut56/requests/Inbox.tsx')
const { saveJudgment, newEventId, askAi, rerun } = await server.ssrLoadModule('/src/demo/ut56/requests/actions.ts')
const { bindLocal, getLocal, itemKey } = await server.ssrLoadModule('/src/demo/ut56/requests/local.ts')

const store = () => {
  let snapshot = createSeed()
  const dispatch = (action) => { snapshot = reduce(snapshot, action) }
  return { get: () => snapshot, dispatch }
}
const item = (snapshot, requestId, itemId) => snapshot.requests.find((r) => r.id === requestId).items.find((i) => i.id === itemId)

test('수신함: 탭·검색·프로젝트 조건을 함께 건다', () => {
  const { requests } = createSeed()
  assert.equal(filterInbox(requests, 'all', '', 'all').length, 12)
  assert.equal(filterInbox(requests, 'needs-me', '', 'all').length, 4)
  assert.deepEqual(filterInbox(requests, 'all', 'cr-042', 'all').map((r) => r.id), ['CR-042'])
  assert.ok(filterInbox(requests, 'all', '', 'P-01').every((r) => r.projectId === 'P-01'))
  assert.equal(filterInbox(requests, 'needs-me', '없는 제목', 'all').length, 0)
})

test('판단 저장: 고른 항목만 바뀌고 같은 이벤트는 한 번만 남는다', async () => {
  const s = store()
  const judgment = { requestId: 'CR-042', itemIds: ['R-2'], response: 'free', eventId: newEventId() }
  const results = await Promise.all([saveJudgment(judgment, s.dispatch), saveJudgment(judgment, s.dispatch)])
  assert.deepEqual(results, ['saved', 'saved'])
  assert.equal(item(s.get(), 'CR-042', 'R-2').status, 'decided')
  assert.equal(item(s.get(), 'CR-042', 'R-2').judgment.label, '무상 지원')
  assert.equal(item(s.get(), 'CR-042', 'R-3').status, 'needs-judgment')
  assert.equal(s.get().history.filter((h) => h.requestId === 'CR-042' && h.itemIds.includes('R-2')).length, 1)
})

test('판단 저장 실패: 상태는 그대로이고 사유 없는 보류는 저장하지 않는다', async () => {
  const s = store()
  const before = JSON.stringify(s.get())
  assert.equal(await saveJudgment({ requestId: 'CR-042', itemIds: ['R-2', 'R-3'], response: 'extra', eventId: newEventId() }, s.dispatch, true), 'failed')
  assert.equal(await saveJudgment({ requestId: 'CR-042', itemIds: ['R-3'], response: 'hold', note: '  ', eventId: newEventId() }, s.dispatch), 'failed')
  assert.equal(JSON.stringify(s.get()), before)
  assert.equal(await saveJudgment({ requestId: 'CR-042', itemIds: ['R-3'], response: 'hold', note: '운영팀 회신 대기', eventId: newEventId() }, s.dispatch), 'saved')
  assert.equal(item(s.get(), 'CR-042', 'R-3').status, 'held')
  assert.equal(item(s.get(), 'CR-042', 'R-2').status, 'needs-judgment')
})

test('AI 답변은 질문한 항목의 대화에만 붙고, 재분석은 판단을 바꾸지 않는다', async () => {
  const s = store()
  bindLocal(s.get(), s.dispatch)
  const request = s.get().requests.find((r) => r.id === 'CR-042')
  const asking = askAi(request, request.items[2], '근거 알려줘')
  await askAi(request, request.items[2], '두 번째 질문')
  await asking
  const chats = getLocal().chats
  assert.equal(chats[itemKey('CR-042', 'R-3')].filter((m) => m.role === 'user').length, 1)
  assert.ok(chats[itemKey('CR-042', 'R-3')].some((m) => m.role === 'ai' && m.citations?.length))
  assert.equal(chats[itemKey('CR-042', 'R-2')], undefined)
  const before = JSON.stringify(s.get().requests)
  await Promise.all([rerun('CR-042'), rerun('CR-042', 'R-2')])
  assert.equal(getLocal().runs.filter((r) => r.requestId === 'CR-042').length, 1)
  assert.equal(JSON.stringify(s.get().requests), before)
})
