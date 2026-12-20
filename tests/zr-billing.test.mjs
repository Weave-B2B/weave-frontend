import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } })
const { toRecords, liveStage } = await server.ssrLoadModule('/src/features/zr-billing/source.ts')
after(async () => { await server.close() })

const plan = { currency: 'KRW', receipts: [{ invoiceId: 'inv-1', receivedAt: '2026-12-01', note: '', actor: 'PM' }], rows: [
  { id: 'r1', installment: '1차', name: '착수금', basis: '계약', amount: 100, billingDate: '2026-11-01', invoiceId: 'inv-1' },
  { id: 'r2', installment: '2차', name: '중도금', basis: '계약', amount: 200, billingDate: '2026-12-01', invoiceId: 'inv-2' },
  { id: 'r3', installment: '3차', name: '잔금', basis: '계약', amount: 300, billingDate: null, invoiceId: null },
] }
const invoices = [
  { id: 'inv-1', status: 'ISSUED', description: null, subtotal: 100, tax: 10, total: 110, billingDate: '2026-11-01', dueDate: null },
  { id: 'inv-2', status: 'DRAFT', description: null, subtotal: 200, tax: 20, total: 220, billingDate: null, dueDate: null },
  { id: 'inv-3', status: 'ISSUED', description: '변경 합의 청구', subtotal: 50, tax: 5, total: 55, billingDate: '2026-12-10', dueDate: '2026-12-31' },
]

test('정산 회차와 청구서·입금 기록을 묶어 단계를 나눈다 (초안은 청구가 아니다)', () => {
  const records = toRecords('p-1', plan, invoices)
  assert.deepEqual(records.map((r) => [r.title, liveStage(r)]), [['1차 착수금', 'paid'], ['2차 중도금', 'draft'], ['3차 잔금', 'pending'], ['변경 합의 청구', 'unpaid']])
  assert.equal(records[3].planAmount, null)
})

test('기준선 구성 비교는 버전 다름·같음·추가·제외를 실제 구성에서만 가린다', async () => {
  const { diffBaselines } = await server.ssrLoadModule('/src/features/zr-projects/DocsLive.tsx')
  const doc = (id, ver, no) => ({ documentId: id, documentTitle: id, documentVersionId: ver, documentVersionNo: no })
  const prev = { baselineVersionNo: 1, documents: [doc('A', 'a1', 1), doc('B', 'b1', 1), doc('C', 'c1', 1)] }
  const next = { baselineVersionNo: 2, documents: [doc('A', 'a2', 2), doc('B', 'b1', 1), doc('D', 'd1', 1)] }
  assert.deepEqual(diffBaselines(prev, next).map((r) => `${r.title}:${r.kind}`), ['A:버전 다름', 'B:같음', 'D:추가', 'C:제외'])
})
