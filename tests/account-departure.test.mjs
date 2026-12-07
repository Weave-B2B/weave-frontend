import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const auth = await server.ssrLoadModule('/src/features/auth/api/auth.ts')
const client = await server.ssrLoadModule('/src/shared/api/client.ts')
const savedFetch = globalThis.fetch
after(async () => { globalThis.fetch = savedFetch; await server.close() })
const profile = { user: { userId: 'u', email: 'test@example.invalid', name: 'test' }, companies: [{ companyId: 'remaining', memberStatus: 'ACTIVE' }] }
async function login() {
 globalThis.fetch = async () => new Response(JSON.stringify({ accessToken: 'session', companies: profile.companies, user: profile.user }), { status: 200 })
 await auth.loginWithPassword('test@example.invalid', 'password')
}
test('leaving preserves the account session and selects a remaining active company', async () => {
 await login(); auth.selectCompany('left')
 let paths = []
 globalThis.fetch = async (path, init) => {
  paths.push(path); assert.equal(init.headers.get('Authorization'), 'Bearer session')
  if (path.endsWith('/leave')) { assert.deepEqual(JSON.parse(init.body), { currentPassword: 'password', confirmation: 'LEAVE_COMPANY' }); return new Response(null, { status: 204 }) }
  return new Response(JSON.stringify(profile), { status: 200 })
 }
 assert.deepEqual(await auth.leaveCompany('left', { currentPassword: 'password', confirmation: 'LEAVE_COMPANY' }), profile)
 assert.deepEqual(paths, ['/api/v1/companies/left/leave', '/api/v1/users/me'])
 globalThis.fetch = async (_path, init) => { assert.equal(init.headers.get('X-Company-Id'), 'remaining'); return new Response('{}') }
 await client.api('/api/v1/users/me')
})
test('ownership transfer sends explicit target and proof then refreshes actual roles', async () => {
 await login(); let sent
 globalThis.fetch = async (path, init) => { if (path.endsWith('/ownership-transfer')) { sent = JSON.parse(init.body); return new Response(null, { status: 204 }) }; return new Response(JSON.stringify(profile)) }
 await auth.transferCompanyOwnership('company', 'new-owner', { currentPassword: 'password', confirmation: 'TRANSFER_OWNERSHIP' })
 assert.deepEqual(sent, { targetCompanyMemberId: 'new-owner', proof: { currentPassword: 'password', confirmation: 'TRANSFER_OWNERSHIP' } })
})
test('failed withdrawal retains session; only successful withdrawal clears credentials', async () => {
 await login()
 globalThis.fetch = async () => new Response(JSON.stringify({ code: 'COMMON_COMPANY_LAST_OWNER', message: '소유권을 이전해 주세요.' }), { status: 409 })
 await assert.rejects(auth.withdrawAccount({ currentPassword: 'password', confirmation: 'WITHDRAW_ACCOUNT' }), error => error.status === 409)
 globalThis.fetch = async (_path, init) => { assert.equal(init.headers.get('Authorization'), 'Bearer session'); return new Response('{}') }
 await client.api('/api/v1/users/me')
 globalThis.fetch = async (path, init) => { assert.equal(path, '/api/v1/users/me/withdraw'); assert.equal(JSON.parse(init.body).confirmation, 'WITHDRAW_ACCOUNT'); return new Response(null, { status: 204 }) }
 await auth.withdrawAccount({ currentPassword: 'password', confirmation: 'WITHDRAW_ACCOUNT' })
 globalThis.fetch = async (_path, init) => { assert.equal(init.headers.get('Authorization'), null); assert.equal(init.headers.get('X-Company-Id'), null); return new Response('{}') }
 await client.api('/api/v1/users/me')
})
