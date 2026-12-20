import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { parseOverrides, applyFlagParam, resolveFlag, stripFlagParam, FLAG_NAMES } = await server.ssrLoadModule('/src/shared/lib/featureFlags.ts')

test('전환 스위치: 기본값은 전환한 묶음(1단계 shell·home·projects, 2단계 requestAnalysis, 3단계 billing·opportunities·agreements, 4단계 auth)만 켜짐', () => {
  const stage1 = ['shell', 'home', 'projects', 'requestAnalysis', 'billing', 'opportunities', 'agreements', 'auth']
  for (const name of FLAG_NAMES) assert.equal(resolveFlag(name, {}), stage1.includes(name), name)
  assert.equal(resolveFlag('analytics', {}), false)
})

test('전환 스위치: 저장값이 깨졌거나 모르는 이름이면 무시한다', () => {
  assert.deepEqual(parseOverrides('{'), {})
  assert.deepEqual(parseOverrides('[1]'), {})
  assert.deepEqual(parseOverrides(JSON.stringify({ requestAnalysis: true, unknown: true, other: 'on' })), { requestAnalysis: true })
  assert.deepEqual(parseOverrides(JSON.stringify({ requestAnalysis: 'yes' })), {})
})

test('전환 스위치: zrFlag 로 켜고 끄고, all:off 로 전부 되돌린다', () => {
  const on = applyFlagParam({}, 'requestAnalysis:on')
  assert.equal(resolveFlag('requestAnalysis', on), true)
  assert.equal(resolveFlag('requestAnalysis', applyFlagParam(on, 'requestAnalysis:off')), false)
  const off = applyFlagParam(on, 'all:off')
  assert.equal(Object.values(off).every((value) => value === false), true)
  assert.equal(resolveFlag('shell', off, ['shell']), false)
  assert.deepEqual(applyFlagParam(off, 'all:reset'), {})
  assert.equal(resolveFlag('shell', {}, ['shell']), true)
  assert.equal(resolveFlag('shell', { shell: false }, ['shell']), false)
  assert.deepEqual(applyFlagParam({}, 'nope:on,requestAnalysis:maybe,'), {})
  assert.deepEqual(applyFlagParam(on, null), on)
})

test('전환 스위치: 주소에서 zrFlag 만 지우고 나머지 값은 유지한다', () => {
  assert.equal(stripFlagParam('#/home?zrFlag=requestAnalysis:on'), '#/home')
  assert.equal(stripFlagParam('#/ai-analysis?project=p1&zrFlag=all:off&request=r1'), '#/ai-analysis?project=p1&request=r1')
  assert.equal(stripFlagParam('#/ai-analysis?project=p1'), '#/ai-analysis?project=p1')
})
