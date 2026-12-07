import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const auth = await server.ssrLoadModule('/src/features/auth/api/auth.ts')
const client = await server.ssrLoadModule('/src/shared/api/client.ts')
const savedFetch = globalThis.fetch
after(async () => { globalThis.fetch = savedFetch; await server.close() })

test('Google linking requires the existing session plus both credential proofs and accepts 204', async () => {
  client.setApiSession('existing-session', 'company')
  let sent
  globalThis.fetch = async (path, init) => { sent = { path, init }; return new Response(null, { status: 204 }) }
  await auth.linkGoogleAccount('google-id-token', 'current-password')
  assert.equal(sent.path, '/api/v1/auth/google/link')
  assert.equal(sent.init.method, 'POST')
  assert.equal(sent.init.headers.get('Authorization'), 'Bearer existing-session')
  assert.deepEqual(JSON.parse(sent.init.body), { idToken: 'google-id-token', currentPassword: 'current-password' })
  globalThis.fetch = async (_path, init) => { assert.equal(init.headers.get('Authorization'), 'Bearer existing-session'); return new Response(JSON.stringify({}), { status: 200 }) }
  await client.api('/api/v1/users/me')
})

test('Google link status comes from the server instead of browser login provider history', async () => {
  globalThis.fetch = async (path, init) => {
    assert.equal(path, '/api/v1/auth/google/link')
    assert.equal(init.headers.get('Authorization'), 'Bearer existing-session')
    return new Response(JSON.stringify({ linked: true, passwordLoginAvailable: true }), { status: 200 })
  }
  assert.deepEqual(await auth.getGoogleAccountLinkStatus(), { linked: true, passwordLoginAvailable: true })
})

test('link errors are surfaced without replaying credential changes or clearing the session', async () => {
  for (const [status, code] of [[400, 'COMMON_PASSWORD_CURRENT_INVALID'], [400, 'COMMON_AUTH_GOOGLE_EMAIL_MISMATCH'], [409, 'COMMON_AUTH_GOOGLE_ACCOUNT_ALREADY_LINKED'], [401, 'COMMON_GOOGLE_ID_TOKEN_INVALID']]) {
    let count = 0
    globalThis.fetch = async () => { count++; return new Response(JSON.stringify({ code, message: '연결을 확인해 주세요.' }), { status }) }
    await assert.rejects(auth.linkGoogleAccount('token', 'password'), error => error.status === status && error.code === code)
    assert.equal(count, 1)
  }
})
