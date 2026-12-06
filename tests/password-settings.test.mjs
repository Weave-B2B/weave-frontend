import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const auth = await server.ssrLoadModule('/src/features/auth/api/auth.ts')
const client = await server.ssrLoadModule('/src/shared/api/client.ts')
const originalFetch = globalThis.fetch
const response = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
after(async () => { globalThis.fetch = originalFetch; await server.close() })
const signIn = async () => {
 globalThis.fetch = async () => response({ accessToken: 'fixture-token', user: { userId: 'fixture-user' }, companies: [{ companyId: 'fixture-company', memberStatus: 'ACTIVE' }] })
 await auth.loginWithPassword('fixture@example.invalid', 'fixture-password')
}
test('successful password change accepts 204 and clears account credentials only after success', async () => {
 await signIn()
 globalThis.fetch = async (path, init) => {
  assert.equal(path, '/api/v1/users/me/password')
  assert.equal(init.headers.get('Authorization'), 'Bearer fixture-token')
  assert.equal(init.method, 'POST')
  return new Response(null, { status: 204 })
 }
 await auth.changeAccountPassword({ currentPassword: 'old', newPassword: 'new', newPasswordConfirmation: 'new' })
 globalThis.fetch = async (_path, init) => { assert.equal(init.headers.get('Authorization'), null); assert.equal(init.headers.get('X-Company-Id'), null); return response({}) }
 await client.api('/api/v1/users/me')
})
test('invalid current password keeps session and does not silently retry a credential change', async () => {
 await signIn(); let calls = 0
 globalThis.fetch = async () => { calls++; return response({ code: 'COMMON_PASSWORD_CURRENT_INVALID', message: '현재 비밀번호가 올바르지 않습니다.' }, 400) }
 await assert.rejects(auth.changeAccountPassword({ currentPassword: 'wrong', newPassword: 'new', newPasswordConfirmation: 'new' }), error => error.code === 'COMMON_PASSWORD_CURRENT_INVALID')
 assert.equal(calls, 1)
 globalThis.fetch = async (_path, init) => { assert.equal(init.headers.get('Authorization'), 'Bearer fixture-token'); return response({}) }
 await client.api('/api/v1/users/me')
})
test('Google account shows provider guidance instead of a password change button', async () => {
 const { AccountPasswordSettings } = await server.ssrLoadModule('/src/features/auth/components/AccountPasswordSettings.tsx')
 const React = await import('react'); const { renderToStaticMarkup } = await import('react-dom/server')
 const html = renderToStaticMarkup(React.createElement(AccountPasswordSettings, { state: { enabled: true, error: '', reload() {}, settings: { provider: 'GOOGLE', passwordChangeAllowed: false } }, onChanged() {} }))
 assert.match(html, /Google 계정은 Google에서 비밀번호를 관리해요/)
 assert.doesNotMatch(html, /<button/)
})

test('settings and company verification pages expose the common logout action', async () => {
 const { AccountLogoutButton } = await server.ssrLoadModule('/src/features/auth/components/AccountLogoutButton.tsx')
 const React = await import('react'); const { renderToStaticMarkup } = await import('react-dom/server')
 const html = renderToStaticMarkup(React.createElement(AccountLogoutButton, { onLogout: async () => {} }))
 assert.match(html, /<button[^>]*type="button"/)
 assert.match(html, /로그아웃/)
})
test('logout revokes the server session and clears token and selected company', async () => {
 await signIn()
 globalThis.fetch = async (path, init) => {
  assert.equal(path, '/api/v1/auth/logout'); assert.equal(init.method, 'POST')
  assert.equal(init.headers.get('Authorization'), 'Bearer fixture-token')
  return new Response(null, { status: 204 })
 }
 await auth.logout()
 globalThis.fetch = async (_path, init) => { assert.equal(init.headers.get('Authorization'), null); assert.equal(init.headers.get('X-Company-Id'), null); return response({}) }
 await client.api('/api/v1/users/me')
})
