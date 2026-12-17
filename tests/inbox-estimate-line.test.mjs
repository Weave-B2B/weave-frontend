import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const { estimateSentence } = await server.ssrLoadModule('/src/features/requests/projectRequests.tsx')

after(async () => {
  await server.close()
})

const request = (estimate, extra = {}) => ({ id: 'r', title: 't', channel: '', owner: '', date: '', items: [], reviewCount: 0, estimate, ...extra })
const brief = { totalMd: 4.75, totalHours: 38, totalCost: 1130000, currency: 'KRW', confirmed: false }

test('확정 전에는 예상 표현과 메일 분류를 쓴다', () => {
  assert.equal(estimateSentence(request(brief, { intakeIntent: 'INQUIRY' })),
    '공수 38h (4.75 MD)과 원가 1,130,000원 변동이 예상되는 문의가 도착했습니다.')
})

test('확정 후에는 예상을 빼고, 분류가 없으면 변경 요청', () => {
  assert.equal(estimateSentence(request({ ...brief, confirmed: true })),
    '공수 38h (4.75 MD)과 원가 1,130,000원 변동이 있는 변경 요청이 도착했습니다.')
})

test('원가 권한이 없으면 공수만, 산정 전·분석 중이면 표시하지 않는다', () => {
  assert.equal(estimateSentence(request({ ...brief, totalCost: null }, { intakeIntent: 'CHANGE_REQUEST' })),
    '공수 38h (4.75 MD) 변동이 예상되는 변경 요청이 도착했습니다.')
  assert.equal(estimateSentence(request(null)), null)
  assert.equal(estimateSentence(request(brief, { runStatus: 'RUNNING' })), null)
})
