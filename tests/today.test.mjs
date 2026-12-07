import { test, after, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { today } = await server.ssrLoadModule('/src/shared/lib/format.ts')

test('today는 서울 날짜를 쓴다 (한국 시간 0~9시에도 어제가 되지 않는다)', (t) => {
  t.after(() => mock.timers.reset())
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-07T23:30:00Z') }) // 서울 12월 8일 08:30
  assert.equal(today(), '2026-12-08')
  mock.timers.setTime(Date.parse('2026-12-08T15:00:00Z')) // 서울 12월 9일 00:00
  assert.equal(today(), '2026-12-09')
  mock.timers.setTime(Date.parse('2026-12-08T14:59:59Z')) // 서울 12월 8일 23:59:59
  assert.equal(today(), '2026-12-08')
})
