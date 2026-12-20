import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { projectAgreementRows } = await server.ssrLoadModule('/src/features/zr-agreements/ProjectAgreements.tsx')
const { readHashOf } = await server.ssrLoadModule('/src/app/routes.ts')

const request = { changeRequestId: 'cr1', projectId: 'p1', crNumber: 'CR-042', title: '결제 실패 안내', aiTitle: null, reviewVersionId: 'rv1' }
const proposal = (versionNo, status = 'DRAFT') => ({ proposalVersionId: `pv${versionNo}`, versionNo, status, proposedAmount: 1000000, currency: 'KRW', createdAt: `2026-12-1${versionNo}T00:00:00Z`, registrationDetails: { title: '결제 실패 추가 발송 견적' } })

test('프로젝트 제안·합의: 최신 버전은 합의 상태, 이전 버전은 대체됨', () => {
  const rows = projectAgreementRows(request, [proposal(1), proposal(2, 'DELIVERED')], [
    { type: 'DELIVERY', occurredAt: '2026-12-18T00:00:00Z', summary: '박도윤' },
    { type: 'CUSTOMER_RESPONSE', status: 'APPROVED', occurredAt: '2026-12-19T00:00:00Z', summary: '박도윤' },
  ])
  assert.equal(rows.length, 2)
  assert.deepEqual([rows[0].version, rows[0].status, rows[0].latest], ['v2', '합의', true])
  assert.deepEqual([rows[1].version, rows[1].status, rows[1].latest], ['v1', '대체됨', false])
  assert.equal(rows[0].request, 'CR-042')
})

test('프로젝트 제안·합의: 견적이 없으면 줄을 만들지 않는다', () => {
  assert.deepEqual(projectAgreementRows(request, [], []), [])
})

test('주소 조각 화면 이름: 로그인 만료 뒤 돌아갈 주소 판정', () => {
  assert.equal(readHashOf('#/ai-analysis?project=p1&request=r1'), 'ai-analysis')
  assert.equal(readHashOf('#/login'), 'login')
  assert.equal(readHashOf('#/없는화면'), 'not-found')
  assert.equal(readHashOf(''), 'login')
})
