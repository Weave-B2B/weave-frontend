import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { inboxStatus, inboxStatusLabel, itemCountLabel, filterLiveInbox, receivedLabel } = await server.ssrLoadModule('/src/features/zr-request-analysis/LiveInbox.tsx')
const { itemMenuActions, STRATEGY_NOTE } = await server.ssrLoadModule('/src/features/zr-request-analysis/ItemActionMenu.tsx')

const row = (over) => ({ changeRequestId: 'cr', projectId: 'p', crNumber: 'CR-1', title: '요청', progressStatus: 'IN_REVIEW', scopeSummary: { totalItems: 2, pm: { unjudged: 0, unclear: 0 } }, ...over })

test('수신함 상태는 실행·완료·실패·질문 대기·미판단·최종 검토·보류·고객 협의 순으로 정하고, 그 밖은 서버 진행 상태 문구를 쓴다', () => {
  assert.equal(inboxStatusLabel(row({ analysisRunStatus: 'FAILED' })), '분석 실패')
  assert.equal(inboxStatusLabel(row({ analysisRunStatus: 'WAITING_INPUT', scopeSummary: { totalItems: 2, pm: { unjudged: 2, unclear: 0 } } })), '추가 확인 필요')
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

test('항목 처리 메뉴는 실행할 수 있는 동작만 보인다 (비활성 버튼을 나열하지 않는다)', () => {
  const fresh = itemMenuActions({ title: 'R1 검색 필터', current: null, judgeBlock: '', questions: 0, hasHistory: false })
  assert.deepEqual(fresh.map((a) => a.label), ['범위 내', '범위 밖', '불명확', '이유를 적어 판단하기', 'AI 제안·계약 근거 보기', '고객에게 문의 메일 쓰기'])
  const judged = itemMenuActions({ title: 'R1 검색 필터', current: 'OUT_OF_SCOPE', judgeBlock: '', questions: 2, hasHistory: true })
  assert.equal(judged.find((a) => a.id === 'pick' && a.current).label, '범위 밖')
  assert.deepEqual(judged.slice(3).map((a) => a.label), ['이유를 적어 판단 바꾸기', 'AI 제안·계약 근거 보기', '확인 질문 2건 보기', '판단 이력 보기', '고객에게 문의 메일 쓰기'])
  // 확정된 검토 버전: 판단을 저장할 수 없으니 판단 동작을 아예 넣지 않는다
  const frozen = itemMenuActions({ title: 'R1', current: 'OUT_OF_SCOPE', judgeBlock: '확정된 검토 버전이라 판단을 바꿀 수 없어요.', questions: 0, hasHistory: true })
  assert.deepEqual(frozen.map((a) => a.id), ['detail', 'history', 'ask-customer'])
  assert.match(STRATEGY_NOTE, /대응 전략.*최종 검토/)
  const src = readFileSync(new URL('../src/features/zr-request-analysis/ItemActionMenu.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /준비 중|<button[^>]*\sdisabled/)
})

test('수신함 정렬은 받은 시각(없으면 등록 시각) 기준으로 최근·오래된 순을 바꾼다', async () => {
  const { sortLiveInbox } = await server.ssrLoadModule('/src/features/zr-request-analysis/LiveInbox.tsx')
  const rows = [row({ changeRequestId: 'a', receivedAt: '2026-12-01T00:00:00Z' }), row({ changeRequestId: 'b', receivedAt: null, createdAt: '2026-12-03T00:00:00Z' }), row({ changeRequestId: 'c', receivedAt: '2026-12-02T00:00:00Z' })]
  assert.deepEqual(sortLiveInbox(rows, 'NEWEST').map((r) => r.changeRequestId), ['b', 'c', 'a'])
  assert.deepEqual(sortLiveInbox(rows, 'OLDEST').map((r) => r.changeRequestId), ['a', 'c', 'b'])
})
