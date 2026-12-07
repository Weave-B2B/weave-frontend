import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const company = await server.ssrLoadModule('/src/features/billing/api/companyRateCard.ts')
const client = await server.ssrLoadModule('/src/shared/api/client.ts')
const originalFetch = globalThis.fetch
after(async () => { globalThis.fetch = originalFetch; await server.close() })

test('company import uses authenticated multipart and preserves preview concurrency tokens', async () => {
  const calls = []
  client.setApiSession('token', 'company')
  globalThis.fetch = async (path, init) => { calls.push({ path, init }); return new Response(JSON.stringify({ versionId: 'v2', versionNo: 2, replayed: false }), { status: 200 }) }
  const file = new Blob(['xlsx'])
  await company.previewCompanyRate(file)
  await company.confirmCompanyRate(file, { sourceSha256: 'source', currentVersionId: 'v1', parsed: { normalizedInputHash: 'hash' } }, 'operation', true)
  assert.equal(calls[0].path, '/api/v1/company/rate-card-imports/preview')
  assert.equal(calls[0].init.headers.get('Content-Type'), null)
  assert.equal(calls[0].init.headers.get('Authorization'), 'Bearer token')
  assert.equal(calls[0].init.headers.get('X-Company-Id'), 'company')
  assert.equal(calls[1].path, '/api/v1/company/rate-card-imports/confirm')
  for (const [key, value] of Object.entries({ sourceSha256: 'source', normalizedInputHash: 'hash', expectedCurrentVersionId: 'v1', operationId: 'operation', confirmZeroRates: 'true' })) assert.equal(calls[1].init.body.get(key), value)
})

test('company API propagates server permission errors', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ code: 'FORBIDDEN', message: '권한 없음' }), { status: 403 })
  await assert.rejects(company.getCompanyRateCurrent(), error => error.status === 403 && error.code === 'FORBIDDEN')
})

test('company current accepts an empty successful response', async () => {
  globalThis.fetch = async () => new Response(null, { status: 200 })
  assert.equal(await company.getCompanyRateCurrent(), null)
})

test('project PM preview preserves partial import errors and confirmation tokens', async () => {
  const project = await server.ssrLoadModule('/src/features/billing/api/rateCardImport.ts')
  const calls = []
  const preview = { documentVersionId: 'doc', sourceSha256: 'source', normalizedInputHash: 'hash', currentRateCardVersionId: 'current', canRegister: true, registerable: false, errors: [{ cell: 'B2', code: 'STANDARD_INCOMPATIBLE', message: '기준 불일치' }] }
  globalThis.fetch = async (path, init) => { calls.push({ path, init }); return new Response(JSON.stringify(preview), { status: 200 }) }
  const result = await project.previewRateImport('project id', 'doc')
  assert.equal(result.canRegister, true)
  assert.equal(result.registerable, false)
  assert.equal(result.errors[0].code, 'STANDARD_INCOMPATIBLE')
  await project.confirmRateImport('project id', result, 'operation', true)
  assert.equal(calls[0].path, '/api/v1/projects/project%20id/rate-card-imports/preview')
  assert.deepEqual(JSON.parse(calls[1].init.body), { documentVersionId: 'doc', sourceSha256: 'source', normalizedInputHash: 'hash', expectedCurrentRateCardVersionId: 'current', operationId: 'operation', confirmZeroRates: true })
})

test('direct project import sends multipart and server concurrency tokens without creating a document', async () => {
  const direct = await server.ssrLoadModule('/src/features/billing/api/directProjectRateCard.ts')
  const calls = []
  globalThis.fetch = async (path, init) => { calls.push({ path, init }); return new Response(JSON.stringify({ versionId: 'v2', versionNo: 2, replayed: false }), { status: 200 }) }
  const file = new Blob(['xlsx'])
  await direct.previewDirectProjectRate('project id', file)
  await direct.confirmDirectProjectRate('project id', file, { sourceSha256: 'source', normalizedInputHash: 'hash', currentVersionId: 'v1', currentCompanyVersionId: 'company-v1' }, 'operation', true)
  assert.deepEqual(calls.map(call => call.path), ['/api/v1/projects/project%20id/rate-card-imports/direct/preview', '/api/v1/projects/project%20id/rate-card-imports/direct/confirm'])
  assert.equal(calls[1].init.headers.get('Content-Type'), null)
  assert.equal(calls[1].init.body.get('expectedCompanyVersionId'), 'company-v1')
  for (const [key, value] of Object.entries({ sourceSha256: 'source', normalizedInputHash: 'hash', expectedCurrentVersionId: 'v1', operationId: 'operation', confirmZeroRates: 'true' })) assert.equal(calls[1].init.body.get(key), value)
})
