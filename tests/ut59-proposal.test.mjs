import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { createSeed } = await server.ssrLoadModule('/src/demo/ut56/seed.ts')
const { reduce } = await server.ssrLoadModule('/src/demo/ut56/store.ts')
const { mockOpportunities: repo } = await server.ssrLoadModule('/src/demo/ut56/opportunities/mock.ts')
const { canPropose, proposalReady, changedFields } = await server.ssrLoadModule('/src/demo/ut56/opportunities/model.ts')

const store = () => {
  let snapshot = createSeed()
  return { get: () => snapshot, dispatch: (action) => { snapshot = reduce(snapshot, action) } }
}
const find = (snapshot, id) => repo.list(snapshot).find((row) => row.id === id)
const ctx = (s) => ({ snapshot: s.get(), dispatch: s.dispatch })
const v1 = { title: '정산 리포트 정기 발송', value: '매월 같은 열 추가 요청 없이 결제 수단별 실패 건수를 정해진 날 받아 볼 수 있어요.', scope: '월 1회 정산 리포트 자동 발송 · 결제 수단별 실패 건수 열 포함 · 수신자 2명까지' }

test('정식 제안은 채택한 기회에서만, 세 칸을 모두 채워야 저장한다', async () => {
  const s = store()
  assert.equal(canPropose(find(s.get(), 'OPP-10')), false)
  assert.deepEqual(await repo.saveProposal({ opportunityId: 'OPP-10', fields: v1 }, ctx(s)), { ok: false, reason: 'failed' })
  assert.equal(proposalReady({ ...v1, scope: '  ' }), false)
  await repo.review({ opportunityId: 'OPP-10', status: 'adopted', reason: '정산 리포트 요청이 매월 반복돼요' }, ctx(s))
  assert.equal(canPropose(find(s.get(), 'OPP-10')), true)
  assert.deepEqual(repo.proposals(s.get(), 'OPP-10'), [])
})

test('저장마다 새 버전을 남기고 기회 상태는 채택 그대로, 이력에 한 줄 남긴다', async () => {
  const s = store()
  await repo.review({ opportunityId: 'OPP-10', status: 'adopted' }, ctx(s))
  const [first, second] = await Promise.all([repo.saveProposal({ opportunityId: 'OPP-10', fields: v1 }, ctx(s)), repo.saveProposal({ opportunityId: 'OPP-10', fields: v1 }, ctx(s))])
  assert.deepEqual([first.ok, second.reason], [true, 'duplicate'])
  assert.equal(repo.proposals(s.get(), 'OPP-10').length, 1)
  await repo.saveProposal({ opportunityId: 'OPP-10', fields: { ...v1, scope: v1.scope.replace('2명', '5명') } }, ctx(s))
  const versions = repo.proposals(s.get(), 'OPP-10')
  assert.deepEqual(versions.map((v) => [v.version, v.changed]), [[2, ['scope']], [1, []]])
  assert.match(versions[0].scope, /수신자 5명까지$/)
  assert.match(versions[1].scope, /수신자 2명까지$/)
  const opportunity = find(s.get(), 'OPP-10')
  assert.equal(opportunity.status, 'adopted')
  assert.match(opportunity.history[0].label, /^정식 제안 초안 v2 저장 · .* · 기회 상태는 그대로$/)
  assert.equal(opportunity.history.length, 5)
})

test('결정을 보류로 바꿔도 초안은 남고 수정만 막힌다', async () => {
  const s = store()
  await repo.review({ opportunityId: 'OPP-10', status: 'adopted' }, ctx(s))
  await repo.saveProposal({ opportunityId: 'OPP-10', fields: v1 }, ctx(s))
  await repo.review({ opportunityId: 'OPP-10', status: 'held', reason: '고객 일정 확인' }, ctx(s))
  assert.equal(canPropose(find(s.get(), 'OPP-10')), false)
  assert.equal(repo.proposals(s.get(), 'OPP-10').length, 1)
  assert.deepEqual(changedFields(undefined, v1), [])
})
