import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { agreementRow } = await server.ssrLoadModule('/src/features/zr-agreements/index.tsx')
const { filterAgreements } = await server.ssrLoadModule('/src/features/zr-agreements/AgreementsList.tsx')

const request = { changeRequestId: 'c1', projectId: 'p1', crNumber: 'CR-42', title: '요청', aiTitle: 'SMS 추가' }
const proposal = (versionNo, status = 'DRAFT') => ({ proposalVersionId: `pv${versionNo}`, versionNo, proposedAmount: 1320000, currency: 'KRW', status, createdAt: '2026-12-21T01:00:00Z', registrationDetails: { title: '실패 회원 SMS' } })
const event = (type, status, at, summary) => ({ type, status, occurredAt: at, referenceId: 'x', summary })

test('제안·합의 행은 최신 견적 버전 하나이고, 상태는 고객 응답 → 전달 → 견적 상태 순으로 정한다', () => {
  assert.equal(agreementRow(request, { name: 'P', pm: null }, [], []), null)
  const draft = agreementRow(request, { name: 'P', pm: '김하늘' }, [proposal(1), proposal(2)], [])
  assert.equal(draft.title, '견적 v2 · 실패 회원 SMS')
  assert.deepEqual([draft.status, draft.statusLabel, draft.owner, draft.amount], ['DRAFT', '작성 중', '김하늘 PM', '1,320,000원'])
  const delivered = agreementRow(request, { name: 'P', pm: null }, [proposal(2)], [event('DELIVERY', 'DELIVERED', '2026-12-21T02:00:00Z', '이서진')])
  assert.deepEqual([delivered.statusLabel, delivered.owner, delivered.updatedAt], ['고객 전달', '담당 미지정', '2026-12-21T02:00:00Z'])
  const agreed = agreementRow(request, { name: 'P', pm: null }, [proposal(2)], [event('DELIVERY', 'DELIVERED', '2026-12-21T02:00:00Z', '이서진'), event('CUSTOMER_RESPONSE', 'RENEGOTIATION_REQUESTED', '2026-12-21T03:00:00Z', '이서진')])
  assert.equal(agreed.statusLabel, '재협의 요청')
})

test('제안·합의 검색은 제목·요청 번호, 필터는 상태·프로젝트', () => {
  const rows = [{ id: 'a', projectId: 'p1', title: '견적 v2 · SMS', sub: 'CR-42 · 견적', keywords: 'CR-42 c1', status: 'APPROVED' }, { id: 'b', projectId: 'p2', title: '견적 v1 · 정산', sub: 'CR-41 · 견적', keywords: 'CR-41 c2', status: 'DRAFT' }]
  assert.deepEqual(filterAgreements(rows, { query: 'cr-41', status: 'all', project: 'all' }).map((r) => r.id), ['b'])
  assert.deepEqual(filterAgreements(rows, { query: '', status: 'APPROVED', project: 'all' }).map((r) => r.id), ['a'])
  assert.deepEqual(filterAgreements(rows, { query: '', status: 'all', project: 'p2' }).map((r) => r.id), ['b'])
})
