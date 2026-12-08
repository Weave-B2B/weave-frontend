import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const api = await server.ssrLoadModule('/src/features/requests/api/changeRequests.ts')
const { toRequest } = await server.ssrLoadModule('/src/features/requests/toRequest.ts')
const originalFetch = globalThis.fetch
const respond = (body, status = 200) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
after(async () => { globalThis.fetch = originalFetch; await server.close() })

const item = (extra = {}) => ({
  changeRequestId: 'cr', projectId: 'p', crNumber: 'CR-1', title: '제목', priority: 'NORMAL', progressStatus: 'RECEIVED',
  needsReanalysis: false, createdAt: '2026-12-08T00:00:00Z', reviewVersionId: 'rv', scopeSummary: null, ...extra,
})

test('수집 메일 분류 API: 제외된 메일 조회·제외·확정 후 항목이 없으면 분해 요청', async () => {
  const calls = []
  globalThis.fetch = async (path, init) => {
    calls.push([path, init.method || 'GET'])
    if (path.includes('progressStatus=DISMISSED')) return respond({ items: [item({ progressStatus: 'DISMISSED' })], hasNext: false })
    if (path.endsWith('/decompositions')) return respond({ aiAnalysisId: 'a' })
    return respond(null, 204)
  }

  assert.equal((await api.listDismissedRequests('p')).length, 1)
  await api.dismissIntake('p', 'cr')
  await api.acceptIntake('p', { id: 'cr', reviewVersionId: 'rv', itemCount: 0 })
  await api.acceptIntake('p', { id: 'cr', reviewVersionId: 'rv', itemCount: 2 })
  assert.deepEqual(calls, [
    ['/api/v1/projects/p/change-requests?page=0&size=100&progressStatus=DISMISSED', 'GET'],
    ['/api/v1/projects/p/change-requests/cr/intake/dismiss', 'POST'],
    ['/api/v1/projects/p/change-requests/cr/intake/accept', 'POST'],
    ['/api/v1/projects/p/change-requests/cr/review-versions/rv/decompositions', 'POST'],
    ['/api/v1/projects/p/change-requests/cr/intake/accept', 'POST'],
  ])
})

test('목록 항목의 분류 결과를 화면 요청으로 옮긴다', () => {
  const review = toRequest(item({ intake: { intent: null, confidence: null, reason: '분류 실패', reviewRequired: true } }))
  assert.equal(review.intakeReview, true)
  assert.equal(review.intakeClassified, true)
  assert.equal(review.reviewVersionId, 'rv')
  const manual = toRequest(item())
  assert.equal(manual.intakeReview, false)
  assert.equal(manual.intakeClassified, false)
})
