import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const kind = await server.ssrLoadModule('/src/features/requests/requestKind.ts')
after(() => server.close())

test('종류를 모르는 요청(구 서버)은 변경 요청으로 세고 필터한다', () => {
  assert.deepEqual(kind.countKinds(['CHANGE', 'INQUIRY', null, undefined]), { CHANGE: 3, INQUIRY: 1 })
  assert.equal(kind.matchesKind(null, 'CHANGE'), true)
  assert.equal(kind.matchesKind('INQUIRY', 'CHANGE'), false)
  assert.equal(kind.matchesKind('INQUIRY', 'ALL'), true)
})

test('신규 수를 변경 요청과 문의·일정으로 나눈다', () => {
  assert.deepEqual(kind.splitNewCount(5, 2), { change: 3, inquiry: 2 })
  assert.deepEqual(kind.splitNewCount(1, 0), { change: 1, inquiry: 0 })
  assert.deepEqual(kind.splitNewCount(1, 3), { change: 0, inquiry: 1 })
})
