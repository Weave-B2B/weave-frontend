import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const auth = await server.ssrLoadModule('/src/features/auth/api/auth.ts')
const client = await server.ssrLoadModule('/src/shared/api/client.ts')
const entry = await server.ssrLoadModule('/src/features/auth/invitationEntry.ts')
const savedFetch = globalThis.fetch
after(async () => { globalThis.fetch = savedFetch; await server.close() })

test('invitation keeps the existing authenticated API and selected role', async () => {
  client.setApiSession('fixture-token', 'company')
  let sent
  globalThis.fetch = async (path, init) => { sent = { path, init }; return new Response(JSON.stringify({ memberStatus: 'INVITED' }), { status: 201 }) }
  await auth.inviteMember('company', 'guest@example.invalid', 'ADMIN')
  assert.equal(sent.path, '/api/v1/companies/company/members')
  assert.equal(sent.init.method, 'POST')
  assert.equal(sent.init.headers.get('Authorization'), 'Bearer fixture-token')
  assert.deepEqual(JSON.parse(sent.init.body), { memberName: 'guest', memberEmail: 'guest@example.invalid', memberRole: 'ADMIN', canApprove: true })
})

test('mail delivery errors reach the invitation dialog without reporting success', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ code: 'COMMON_MAIL_SEND_FAILED', message: '메일을 보내지 못했습니다.' }), { status: 503 })
  await assert.rejects(auth.inviteMember('company', 'guest@example.invalid', 'MEMBER'), error => error.status === 503 && error.code === 'COMMON_MAIL_SEND_FAILED')
})

test('only the exact invitation marker requests post-login invitation entry', () => {
  assert.equal(entry.hasInvitationEntry('?invitation=1'), true)
  assert.equal(entry.hasInvitationEntry('?other=kept&invitation=1'), true)
  for (const value of ['', '?invitation=0', '?invitation=https://evil.example', '?redirect=onboarding-invitation']) assert.equal(entry.hasInvitationEntry(value), false)
})
