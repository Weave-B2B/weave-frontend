import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const { itemLabel } = await server.ssrLoadModule('/src/features/requests/projectRequests.tsx')

after(async () => {
  await server.close()
})

test('항목 번호는 AI 화면 번호를 우선하고, 없을 때만 순서 번호', () => {
  assert.equal(itemLabel('R3', 0, 2), 'R3')
  assert.equal(itemLabel('R1', 0, 1), 'R1')
  assert.equal(itemLabel(null, 1, 2), 'R2')
  assert.equal(itemLabel(undefined, 0, 1), '요청')
})
