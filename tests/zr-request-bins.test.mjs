import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { trashRows, dismissedRows } = await server.ssrLoadModule('/src/features/zr-request-analysis/RequestBins.tsx')

test('휴지통 행은 AI 제목을 먼저 쓰고 번호·옮긴 날·요청자를 잇는다', () => {
  const [row] = trashRows([{ changeRequestId: 't', crNumber: 'CR-038', title: '원제목', aiTitle: 'AI 제목', requester: '김하늘', channel: null, receivedAt: null, deletedAt: '2026-12-14T12:00:00Z', usedInProposal: true }])
  assert.deepEqual([row.id, row.title, row.meta, row.locked], ['t', 'AI 제목', 'CR-038 · 12월 14일 옮김 · 김하늘', true])
})

test('제외된 메일 행은 요청자·수신일·번호와 제외 사유, 되돌릴 때 쓸 검토 버전을 가진다', () => {
  const [row] = dismissedRows([{ changeRequestId: 'd', crNumber: 'CR-050', title: 'Re: 정산', aiTitle: null, requester: null, receivedAt: null, createdAt: '2026-12-16T12:00:00Z', reviewVersionId: 'rv', scopeSummary: { totalItems: 2 }, intake: { reason: '정산 문의' } }])
  assert.deepEqual([row.title, row.meta, row.reason, row.reviewVersionId, row.itemCount], ['Re: 정산', '12월 16일 수신 · CR-050', '정산 문의', 'rv', 2])
})

test('완전 삭제 권한이 없으면 처음부터 안내하고 복원만 열어 둔다', async () => {
  const { RequestBins } = await server.ssrLoadModule('/src/features/zr-request-analysis/RequestBins.tsx')
  const props = { projectId: 'p', projectName: '프로젝트', bin: 'trash', onSwitch() {}, onClose() {}, onChanged() {} }
  assert.match(renderToString(createElement(RequestBins, { ...props, canPurge: false })), /완전 삭제는 담당 PM 또는 관리자만 할 수 있어요/)
  assert.match(renderToString(createElement(RequestBins, props)), /복원하면 수신함으로 돌아가요/)
})
