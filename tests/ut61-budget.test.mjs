import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { createSeed } = await server.ssrLoadModule('/src/demo/ut56/seed.ts')
const { reduce } = await server.ssrLoadModule('/src/demo/ut56/store.ts')
const { mockEstimates: repo } = await server.ssrLoadModule('/src/demo/ut56/requests/estimate/mock.ts')
const { budgetAmountLabel } = await server.ssrLoadModule('/src/demo/ut56/requests/estimate/budget.tsx')
const { readFaults } = await server.ssrLoadModule('/src/demo/ut56/requests/actions.ts')

const store = () => {
  let snapshot = createSeed()
  return { get: () => snapshot, dispatch: (action) => { snapshot = reduce(snapshot, action) } }
}
const ctx = (s) => ({ snapshot: s.get(), dispatch: s.dispatch })
const ids = { requestId: 'CR-042', itemId: 'R-3' }

test('대외 금액이 정해지기 전이면 금액은 확정 전이고 0원으로 보이지 않는다', () => {
  const data = repo.load(createSeed(), 'CR-042', 'R-3')
  assert.equal(data.quoteAmount, null)
  assert.equal(budgetAmountLabel(null), '확정 전')
  assert.equal(budgetAmountLabel(1320000), '1,320,000원')
})

test('예산 기록은 실패하면 남지 않고, 다시 기록하면 견적 버전과 금액이 남는다', async () => {
  const s = store()
  readFaults('#/ut?utFault=budget')
  assert.deepEqual(await repo.recordBudget({ ...ids, quoteVersion: 2, amount: 1320000 }, ctx(s)), { ok: false })
  assert.equal(repo.load(s.get(), 'CR-042', 'R-3').budget, undefined)
  assert.deepEqual(await repo.recordBudget({ ...ids, quoteVersion: 2, amount: 1320000 }, ctx(s)), { ok: true })
  const budget = repo.load(s.get(), 'CR-042', 'R-3').budget
  assert.deepEqual([budget.quoteVersion, budget.amount], [2, 1320000])
  assert.equal(s.get().agreements.length, 0)
})
