import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { createSeed } = await server.ssrLoadModule('/src/demo/ut56/seed.ts')
const { reduce } = await server.ssrLoadModule('/src/demo/ut56/store.ts')
const { mockEstimates: repo } = await server.ssrLoadModule('/src/demo/ut56/requests/estimate/mock.ts')

const store = () => {
  let snapshot = createSeed()
  return { get: () => snapshot, dispatch: (action) => { snapshot = reduce(snapshot, action) } }
}
const ctx = (s) => ({ snapshot: s.get(), dispatch: s.dispatch })
const ids = { requestId: 'CR-042', itemId: 'R-3' }

test('고객 전달 기록은 견적 버전에 붙고 합의를 만들지 않는다', async () => {
  const s = store()
  assert.deepEqual(await repo.recordDelivery({ ...ids, quoteVersion: 2, method: '메일', to: ' 이서진 매니저 ', at: '12. 21. 10:52' }, ctx(s)), { ok: true })
  const data = repo.load(s.get(), 'CR-042', 'R-3')
  assert.deepEqual(data.deliveries.map((d) => [d.quoteVersion, d.method, d.to]), [[2, '메일', '이서진 매니저']])
  assert.equal(data.agreement, undefined)
  assert.equal(s.get().agreements.length, 0)
})

test('산정 저장: 기준 버전이 최신이 아니면 덮어쓰지 않고 충돌로 돌려준다', async () => {
  const s = store()
  const work = repo.load(s.get(), 'CR-042', 'R-3').estimates[1].work.map((row) => ({ ...row }))
  assert.deepEqual(await repo.saveEstimate({ ...ids, work, baseVersion: 2 }, ctx(s)), { ok: true })
  assert.deepEqual(await repo.saveEstimate({ ...ids, work, baseVersion: 2 }, ctx(s)), { ok: false, conflict: true })
  assert.equal(repo.load(s.get(), 'CR-042', 'R-3').estimates.length, 3)
  assert.deepEqual(await repo.saveEstimate({ ...ids, work, baseVersion: 3 }, ctx(s)), { ok: true })
  assert.deepEqual(repo.load(s.get(), 'CR-042', 'R-3').estimates.map((e) => e.version), [1, 2, 3, 4])
})
