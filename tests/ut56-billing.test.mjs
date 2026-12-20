import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } })
const model = await server.ssrLoadModule('/src/demo/ut56/billing/model.ts')
const { billingSource } = await server.ssrLoadModule('/src/demo/ut56/billing/source.ts')
const { projectSource } = await server.ssrLoadModule('/src/demo/ut56/projects/source.ts')
after(async () => { await server.close() })

test('청구 탭 수는 청구 기록 2 · 청구 전 1 · 미입금 0이다', async () => {
  const records = await billingSource.load(['P-01', 'P-02'])
  assert.deepEqual(model.tabCounts(records), { records: 2, pending: 1, unpaid: 0 })
})

test('프로젝트 개요·예산의 청구 요약은 청구 화면과 같은 기록에서 센다', () => {
  const summary = projectSource.records('P-01').billing
  assert.equal(summary.pending, 1)
  assert.equal(summary.unpaid, 0)
  assert.equal(summary.asOf, billingSource.asOf())
  for (const row of summary.rows) assert.ok(billingSource.record(row.id))
})

test('청구 기록은 청구일, 청구 전은 정산일로 정렬하고 결정 필터는 연결된 건만 남긴다', async () => {
  const records = await billingSource.load(['P-01', 'P-02'])
  const latest = model.billingRows(records, 'records', model.emptyBillingFilter, 'latest').map((row) => row.billedAt)
  assert.deepEqual(latest, ['2026-11-20', '2026-11-10'])
  assert.deepEqual(model.billingRows(records, 'records', model.emptyBillingFilter, 'oldest').map((row) => row.billedAt), ['2026-11-10', '2026-11-20'])
  assert.equal(model.billingRows(records, 'records', { projects: [], decisions: ['CR-042 R-3'] }, 'latest').length, 0)
  assert.equal(model.billingRows(records, 'records', { projects: [], decisions: [model.NO_DECISION] }, 'latest').length, 2)
  assert.equal(model.sortLabel('pending', 'latest'), '정산일 최신 순')
})

test('조회 실패는 빈 목록이 아니라 오류로 끝난다', async () => {
  await assert.rejects(billingSource.load(['P-01'], true))
  assert.equal(billingSource.access(true).view, false)
})
