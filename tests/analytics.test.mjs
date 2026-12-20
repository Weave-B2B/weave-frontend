import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { analyticsEnabled, sanitizeProps, appAreaOf, track, refreshAnalytics, ANALYTICS_EVENTS } = await server.ssrLoadModule('/src/shared/lib/analytics.ts')

test('사용 분석: 키가 없으면 스위치·빌드 값과 상관없이 꺼짐', () => {
  assert.equal(analyticsEnabled({}), false)
  assert.equal(analyticsEnabled({ apiKey: '  ', envEnabled: 'true', override: true }), false)
})

test('사용 분석: 키가 있어도 기본은 꺼짐. 빌드 값 true 또는 브라우저 스위치로만 켠다', () => {
  assert.equal(analyticsEnabled({ apiKey: 'k' }), false)
  assert.equal(analyticsEnabled({ apiKey: 'k', envEnabled: 'false' }), false)
  assert.equal(analyticsEnabled({ apiKey: 'k', envEnabled: 'true' }), true)
  assert.equal(analyticsEnabled({ apiKey: 'k', override: true }), true)
  assert.equal(analyticsEnabled({ apiKey: 'k', envEnabled: 'true', override: false }), false)
})

test('사용 분석: 정해 둔 속성만 보내고 이메일·이름·URL·ID 같은 값은 버린다', () => {
  assert.deepEqual(sanitizeProps({ method: 'email', email: 'a@b.com', name: '홍길동', userId: 'u1', zero_rates_confirmed: false }), { method: 'email', zero_rates_confirmed: false })
  assert.deepEqual(sanitizeProps({ source: 'a@b.com', screen: '#/home?project=p1', kind: '3f2a9c1e-1234-4abc-9def-000000000000', scope: 'x'.repeat(41) }), {})
  assert.deepEqual(sanitizeProps({ screen: 'ai-task-judgment', replayed: true, app_area: 'service' }), { screen: 'ai-task-judgment', replayed: true, app_area: 'service' })
  assert.deepEqual(sanitizeProps(undefined), {})
})

test('사용 분석: #/ut 주소는 app_area=ut 로 나눈다', () => {
  assert.equal(appAreaOf('#/ut/home'), 'ut')
  assert.equal(appAreaOf('#/ut'), 'ut')
  assert.equal(appAreaOf('#ut?projectId=p1'), 'ut')
  assert.equal(appAreaOf('#/home'), 'service')
  assert.equal(appAreaOf('#/utility'), 'service')
  assert.equal(appAreaOf(''), 'service')
})

test('사용 분석: 브라우저 밖·꺼진 상태에서 호출해도 예외 없이 아무것도 하지 않는다', () => {
  refreshAnalytics()
  for (const name of ANALYTICS_EVENTS) track(name, { email: 'a@b.com' })
})

test('사용 분석: 이벤트 설계 문서와 코드의 이벤트 이름이 같다', () => {
  const doc = readFileSync(new URL('../docs/analytics/amplitude-events.md', import.meta.url), 'utf8')
  for (const name of ANALYTICS_EVENTS) assert.ok(doc.includes(`\`${name}\``), `${name} 문서 누락`)
})
