import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { inboxStatus, inboxStatusLabel, itemCountLabel, filterLiveInbox, receivedLabel } = await server.ssrLoadModule('/src/features/zr-request-analysis/LiveInbox.tsx')
const { UNSUPPORTED_SINGLE, UNSUPPORTED_MULTI } = await server.ssrLoadModule('/src/features/zr-request-analysis/UnsupportedProcessMenu.tsx')

const row = (over) => ({ changeRequestId: 'cr', projectId: 'p', crNumber: 'CR-1', title: '요청', progressStatus: 'IN_REVIEW', scopeSummary: { totalItems: 2, pm: { unjudged: 0, unclear: 0 } }, ...over })

test('수신함 상태는 실행·완료·실패·질문 대기·미판단·최종 검토·보류·고객 협의 순으로 정하고, 그 밖은 서버 진행 상태 문구를 쓴다', () => {
  assert.equal(inboxStatusLabel(row({ analysisRunStatus: 'FAILED' })), '분석 실패')
  assert.equal(inboxStatusLabel(row({ analysisRunStatus: 'WAITING_INPUT', scopeSummary: { totalItems: 2, pm: { unjudged: 2, unclear: 0 } } })), '답변 필요')
  assert.equal(inboxStatusLabel(row({ analysisRunStatus: 'HELD', scopeSummary: { totalItems: 2, pm: { unjudged: 1, unclear: 0 } } })), '담당자 판단 필요')
  assert.equal(inboxStatusLabel(row({ analysisRunStatus: 'WAITING_PM_REVIEW' })), '최종 검토 필요')
  assert.equal(inboxStatusLabel(row({ analysisRunStatus: 'HELD' })), '담당자 확인 필요')
  assert.equal(inboxStatus(row({ analysisRunStatus: 'RUNNING', progressStatus: 'CLOSED' })), 'analyzing')
  assert.equal(inboxStatus(row({ progressStatus: 'CLOSED', scopeSummary: { totalItems: 2, pm: { unjudged: 2, unclear: 0 } } })), 'done')
  assert.equal(inboxStatus(row({ scopeSummary: { totalItems: 2, pm: { unjudged: 0, unclear: 1 } } })), 'needs-me')
  assert.equal(inboxStatus(row({ progressStatus: 'NEGOTIATING' })), 'waiting')
  assert.equal(inboxStatusLabel(row({ progressStatus: 'APPROVED' })), '승인')
})

test('항목 수는 응답에 있는 값만 쓰고, 없으면 집계 중·미집계로 나눈다', () => {
  assert.equal(itemCountLabel(row({})), '항목 2개')
  assert.equal(itemCountLabel(row({ scopeSummary: null, analysisRunStatus: 'QUEUED' })), '항목 집계 중')
  assert.equal(itemCountLabel(row({ scopeSummary: null })), '항목 미집계')
})

test('검색은 AI 제목·원래 제목·번호에서 찾고 보기 탭과 함께 거른다', () => {
  const rows = [row({ changeRequestId: 'a', aiTitle: '결제 안내', title: 'x', crNumber: 'CR-1', scopeSummary: { totalItems: 1, pm: { unjudged: 1, unclear: 0 } } }), row({ changeRequestId: 'b', title: '정산 리포트', crNumber: 'CR-2' })]
  assert.deepEqual(filterLiveInbox(rows, 'all', '결제').map((r) => r.changeRequestId), ['a'])
  assert.deepEqual(filterLiveInbox(rows, 'all', 'cr-2').map((r) => r.changeRequestId), ['b'])
  assert.deepEqual(filterLiveInbox(rows, 'needs-me', '').map((r) => r.changeRequestId), ['a'])
})

test('수신 시각은 오늘이면 시각, 어제면 어제, 그 전은 날짜로 보인다', () => {
  const now = new Date(2026, 11, 21, 15, 0)
  assert.equal(receivedLabel(new Date(2026, 11, 21, 9, 5).toISOString(), now), '09:05')
  assert.equal(receivedLabel(new Date(2026, 11, 20, 23, 0).toISOString(), now), '어제')
  assert.equal(receivedLabel(new Date(2026, 10, 3, 1, 0).toISOString(), now), '11. 3.')
  assert.equal(receivedLabel(null, now), '')
})

test('대응 7종은 서버가 없어 준비 중 안내를 보이고, 범위 판단은 항목 상세로 안내한다', () => {
  assert.match(UNSUPPORTED_SINGLE, /서버 준비 중/)
  assert.match(UNSUPPORTED_SINGLE, /항목 상세에서 저장/)
  assert.match(UNSUPPORTED_MULTI, /하나씩/)
})

test('수신함 정렬은 받은 시각(없으면 등록 시각) 기준으로 최근·오래된 순을 바꾼다', async () => {
  const { sortLiveInbox } = await server.ssrLoadModule('/src/features/zr-request-analysis/LiveInbox.tsx')
  const rows = [row({ changeRequestId: 'a', receivedAt: '2026-12-01T00:00:00Z' }), row({ changeRequestId: 'b', receivedAt: null, createdAt: '2026-12-03T00:00:00Z' }), row({ changeRequestId: 'c', receivedAt: '2026-12-02T00:00:00Z' })]
  assert.deepEqual(sortLiveInbox(rows, 'NEWEST').map((r) => r.changeRequestId), ['b', 'c', 'a'])
  assert.deepEqual(sortLiveInbox(rows, 'OLDEST').map((r) => r.changeRequestId), ['a', 'c', 'b'])
})
