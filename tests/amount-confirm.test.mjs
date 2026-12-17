import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const m = await server.ssrLoadModule('/src/features/ai-workspace/amountConfirm.ts')
const api = await server.ssrLoadModule('/src/features/agreements/api/estimateAgreement.ts')

after(async () => { await server.close() })

const pricing = (reasons, ackHash) => ({ input_hash: 'h1', provisional: true, provisional_reasons: reasons,
  policy_acknowledgement: ackHash ? { input_hash: ackHash, acknowledged_at: '2026-12-17T03:00:00Z' } : null })

test('정책 미확정만 남고 같은 금액에 확정 기록이 있으면 금액 확정으로 본다', () => {
  assert.equal(m.amountConfirmed(pricing(['policy:SYNTHETIC'], 'h1')), true)
  assert.equal(m.amountConfirmed(pricing(['policy:SYNTHETIC'], null)), false)
})

test('금액이 바뀌거나 경비·원가가 비어 있으면 확정으로 보지 않는다', () => {
  assert.equal(m.amountConfirmed(pricing(['policy:SYNTHETIC'], 'old')), false)
  assert.equal(m.amountConfirmed(pricing(['policy:SYNTHETIC', 'expenses:NOT_ENTERED'], 'h1')), false)
  assert.equal(m.costMissing(pricing(['policy:SYNTHETIC', 'cost:NOT_ENTERED'])), true)
  assert.equal(m.onlyPolicyPending(pricing([])), false)
})

test('금액 확정 API는 검토 버전별 confirm 경로로 POST한다', async () => {
  const calls = []
  const original = globalThis.fetch
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }) }
  try {
    await api.confirmEstimatePricing('rv 1', { expectedInputHash: 'h1', acknowledgeSyntheticPolicy: true })
  } finally { globalThis.fetch = original }
  assert.equal(calls.length, 1)
  assert.match(calls[0].url, /\/api\/v1\/estimates\/reviews\/rv%201\/pricing\/confirm$/)
  assert.equal(calls[0].init.method, 'POST')
  assert.deepEqual(JSON.parse(calls[0].init.body), { expectedInputHash: 'h1', acknowledgeSyntheticPolicy: true })
})
