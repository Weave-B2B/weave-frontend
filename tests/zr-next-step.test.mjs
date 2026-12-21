import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { nextStep, itemCounts, countsLine, itemName } = await server.ssrLoadModule('/src/features/zr-request-analysis/nextStep.ts')

// 실서비스 CR-02와 같은 모양: 항목 3개 중 범위 판단 대상 1개(검색 필터), 회신 질문 1건(분석을 멈추지 않음), 실행은 담당자 확인 대기
const cr02 = {
  runStatus: 'waiting', runBusy: false, hasRun: true, failureText: null,
  items: [
    { key: 'a', scopeTarget: true, requestItemId: 'b29b', displayNo: 'R1', name: '검색 필터' },
    { key: 'b', scopeTarget: false, requestItemId: 'd5a5', displayNo: 'R2', name: '요청 일정' },
    { key: 'c', scopeTarget: false, requestItemId: 'fdad', displayNo: 'R3', name: '영문 상세 번역' },
  ],
  latestScope: {}, judgmentsLoaded: true,
  questions: [{ id: 'reply-2', blocking: false, finalOnly: false, reply: true, names: ['영문 상세 번역'] }],
  finalReview: false, hasEstimate: false, quoteCount: 0, quoteWriteBlock: '산정 최종 검토(판단 확정)가 끝나야 견적을 쓸 수 있어요.',
}

test('CR-02: 항목 번호 대신 항목 이름으로 할 일을 말하고, 주 행동 1개·보조 행동 1개만 둔다', () => {
  const s = nextStep(cr02)
  assert.equal(s.kind, 'judge')
  assert.equal(s.badge, '담당자 판단 필요 · 1건')
  assert.equal(s.task, '검색 필터의 계약 범위를 확인해 주세요.')
  assert.deepEqual(s.primary, { label: '계약 범위 판단하기', action: 'judge', target: 'a' })
  assert.deepEqual(s.secondary, { label: 'AI 질문 1건', action: 'questions', target: 'reply-2' })
  assert.doesNotMatch(s.task + s.why, /R\d/)
  assert.equal(Object.keys(s).filter((k) => ['counts', 'done', 'then'].includes(k)).length, 0)
})

test('항목 이름은 문장의 앞부분만 쓴다', () => {
  assert.equal(itemName('검색 필터 — 동시 적용 범위 확인'), '검색 필터')
  assert.equal(itemName('영문 상세 번역 — 번역 제공 주체 확인'), '영문 상세 번역')
  assert.equal(itemName('관리자 화면에서 정산 리포트를 엑셀로 내려받는 기능을 추가해 주세요'), '관리자 화면에서 정산 리포트를 엑셀로 내려받…')
})

test('전체 항목 수를 판단 필요 수로 세지 않는다 (수치는 요청 항목 섹션에 둔다)', () => {
  const c = itemCounts(cr02)
  assert.equal(c.total, 3)
  assert.equal(c.pending.length, 1)
  assert.equal(c.others, 2)
  assert.equal(countsLine(c, true), '전체 3개 · 판단 필요 1개 · 판단 완료 0개 · 판단 대상 아님 2개')
  assert.equal(countsLine(c, false), '전체 3개 · 판단 대상 아님 2개')
})

test('분석을 멈춘 질문이 있으면 판단보다 답변을 먼저, 대상 항목 이름으로 안내한다', () => {
  const s = nextStep({ ...cr02, questions: [{ id: 'q1', blocking: true, finalOnly: false, reply: false, names: ['검색 필터'] }, ...cr02.questions] })
  assert.equal(s.badge, '추가 확인 필요 · 1건')
  assert.equal(s.task, '검색 필터 관련 질문에 답해 주세요.')
  assert.match(s.why, /답해야 멈춘 분석이 이어져요/)
  assert.deepEqual(s.primary, { label: 'AI 질문 확인하기', action: 'questions', target: 'q1' })
  assert.equal(s.secondary, null)
})

test('판단이 끝나고 회신 질문만 남으면 분석이 멈춘 게 아니라 회신 내용을 적을 차례라고 안내한다', () => {
  const s = nextStep({ ...cr02, latestScope: { b29b: 'OUT_OF_SCOPE' } })
  assert.equal(s.badge, '확인 질문 남음 · 1건')
  assert.equal(s.task, '영문 상세 번역 문의에 회신할 내용을 적어 주세요.')
  assert.match(s.why, /회신 초안/)
  const finalOnly = nextStep({ ...cr02, latestScope: { b29b: 'OUT_OF_SCOPE' }, questions: [{ id: 'f', blocking: false, finalOnly: true, reply: false, names: [] }] })
  assert.match(finalOnly.why, /최종 확정 전에는 답해야/)
})

test('불명확 판단이 남으면 다시 판단을, 실행 중·실패·분석 전은 각자 맞는 행동을 안내한다', () => {
  const unclear = nextStep({ ...cr02, questions: [], latestScope: { b29b: 'UNCLEAR' } })
  assert.equal(unclear.badge, '담당자 판단 필요 · 불명확 1건'); assert.equal(unclear.primary.label, '다시 판단하기')
  assert.equal(nextStep({ ...cr02, runStatus: 'running' }).primary.label, '진행 상황 보기')
  const failed = nextStep({ ...cr02, runStatus: 'error', failureText: '기준선이 바뀌었어요.' })
  assert.equal(failed.badge, '분석 실패'); assert.equal(failed.task, '기준선이 바뀌었어요.')
  assert.equal(nextStep({ ...cr02, hasRun: false, runStatus: null, items: [] }).primary.label, 'AI 분석 시작')
})

test('산정이 있어도 견적을 쓸 수 없으면 이유를 그대로 보여 주고, 쓸 수 있으면 견적 작성을 안내한다', () => {
  const done = { ...cr02, runStatus: 'completed', questions: [], latestScope: { b29b: 'OUT_OF_SCOPE' }, hasEstimate: true }
  const blocked = nextStep(done)
  assert.equal(blocked.primary.label, '영향 산정 보기')
  assert.equal(blocked.blockedReason, cr02.quoteWriteBlock)
  assert.equal(blocked.why, cr02.quoteWriteBlock)
  assert.equal(nextStep({ ...done, quoteWriteBlock: '' }).primary.label, '견적 작성')
  assert.equal(nextStep({ ...done, quoteCount: 2 }).primary.label, '견적 보기')
  assert.equal(nextStep({ ...done, finalReview: true }).primary.label, '최종 검토 열기')
  assert.equal(nextStep({ ...done, hasEstimate: false, runStatus: 'completed' }).badge, '검토 완료')
})

test('하단 행동 버튼은 메뉴라는 사실이 드러나게 "처리 방법 선택"으로 부른다', () => {
  const src = readFileSync(new URL('../src/features/zr-request-analysis/RequestAnalysisLive.tsx', import.meta.url), 'utf8')
  assert.match(src, />처리 방법 선택<ChevronDown/)
  // 여러 항목은 한 번에 저장하지 않고 순서대로 판단한다. 하단 파란 버튼은 지금 실행할 수 있는 다음 행동이다
  assert.match(src, /개 순서대로 판단하기/)
  assert.match(src, /step\.primary && <button type="button" className="ut-button primary"/)
  assert.match(src, /<NextStepPanel step=\{step\} onAction=\{runStep\} \/>/)
})

test('확인 질문은 먼저 답할 질문부터 보이고, 종류별 수를 짧게 요약하고, 제목에서 항목 이름을 겹쳐 쓰지 않는다', async () => {
  const { orderQuestions, questionSummary, questionKind, questionHeading, groupQuestions } = await server.ssrLoadModule('/src/features/zr-request-analysis/questionModel.ts')
  const list = [
    { question_id: 'reply-x-2', status: 'open', blocking: false, text: '' },
    { question_id: 'sup', status: 'resolved', disposition: 'unknown', blocking: true, text: '' },
    { question_id: 'final', status: 'open', blocking: true, policy: { block_level: 'final_review' }, text: '' },
    { question_id: 'stop', status: 'open', blocking: true, text: '' },
  ]
  assert.deepEqual(orderQuestions(list).map((q) => q.question_id), ['stop', 'final', 'reply-x-2', 'sup'])
  assert.equal(questionSummary(list), '분석 대기 1 · 최종 확정 전 1 · 회신 1 · 보완 필요 1')
  assert.deepEqual(list.map((q) => questionKind(q).label), ['회신', '보완 필요', '최종 확정 전', '분석 대기'])
  const reply = { question_id: 'reply-x-2', text: 'R2 확인문의 답변: 영문 상세 번역 — 번역 제공 주체 확인' }
  assert.equal(questionHeading(reply, '영문 상세 번역'), '번역 제공 주체 확인')
  assert.equal(questionHeading({ question_id: 'q', text: 'R1 기준선 문서가 있나요?' }, '검색 필터'), '기준선 문서가 있나요?')
  // 고른 항목 기준 묶음: 이 항목의 질문 → 요청 전체 질문(항목에 넣지 않는다) → 다른 항목의 질문. 여러 항목에 걸린 질문은 고른 항목이 들어 있으면 이 항목의 질문
  const items = [{ key: 'a', orchestrationItemId: 'CR-1', requestItemId: 'ri-1' }, { key: 'b', orchestrationItemId: 'CR-2', requestItemId: 'ri-2' }]
  const qs = [{ question_id: 'both', status: 'open', blocking: false, item_ids: ['CR-1', 'CR-2'], text: '' }, { question_id: 'all', status: 'open', blocking: false, item_ids: [], text: '' }, { question_id: 'b-only', status: 'open', blocking: true, item_ids: ['CR-2'], text: '' }]
  const g = groupQuestions(qs, items, 'a')
  assert.deepEqual([g.mine.map((q) => q.question_id), g.general.map((q) => q.question_id), g.others.map((q) => q.question_id)], [['both'], ['all'], ['b-only']])
  assert.deepEqual(groupQuestions(qs, items, 'b').mine.map((q) => q.question_id), ['b-only', 'both'])
})

test('같은 요청은 수신함·상세·AI 분석에서 같은 단계 이름을 쓴다', async () => {
  const { inboxStatusLabel, inboxStatus } = await server.ssrLoadModule('/src/features/zr-request-analysis/LiveInbox.tsx')
  const { runBadge, userStep } = await server.ssrLoadModule('/src/features/zr-request-analysis/RequestAnalysisLive.tsx')
  const row = { changeRequestId: 'cr', projectId: 'p', crNumber: 'CR-02', title: '', progressStatus: 'RECEIVED', analysisRunStatus: 'HELD', scopeSummary: { totalItems: 3, pm: { unjudged: 3, unclear: 0 } } }
  const detail = nextStep(cr02)
  assert.equal(inboxStatusLabel(row), detail.badge.split(' · ')[0])
  assert.equal(inboxStatus(row), 'needs-me')
  // 상세에서 판단을 끝낸 뒤에는 목록 응답이 아직 미판단 수를 세더라도 지금 연 요청 카드는 상세가 고른 단계를 쓴다
  const after = nextStep({ ...cr02, latestScope: { b29b: 'OUT_OF_SCOPE' } })
  assert.equal(inboxStatusLabel(row, { kind: after.kind, label: after.badge.split(' · ')[0] }), '확인 질문 남음')
  assert.deepEqual(runBadge('waiting', 'needs_info', { agent1: { status: 'COMPLETED' }, agent2: { status: 'COMPLETED' }, agent3: { status: 'COMPLETED' } }), { label: 'AI 검토 완료', tone: 'success' })
  assert.equal(runBadge('waiting_input', 'needs_info').label, '답변 대기')
  const accepted = userStep({ key: 'accepted', title: '작업 요청 접수', summary: '실행 ID 214ba212 접수', tone: 'completed', badgeLabel: '완료', badgeVariant: 'success' })
  assert.doesNotMatch(accepted.summary, /실행 ID/)
  assert.equal(userStep({ key: 'waiting_hold', title: '작업 보류 · 담당자 확인 필요', summary: '', tone: 'warning', badgeLabel: '보류', badgeVariant: 'warning' }).title, '담당자 확인 대기')
})

test('일반 사용자 화면에 내부 실행 구조 이름(Agent·총괄·실행 ID)을 쓰지 않는다', () => {
  const src = readFileSync(new URL('../src/features/zr-request-analysis/RequestAnalysisLive.tsx', import.meta.url), 'utf8')
  const visible = src.split('\n').filter((l) => !/^\s*(\/\*|\*|\/\/)/.test(l)).join('\n')
  assert.doesNotMatch(visible, /Agent [123]|총괄이|분석을 보류했어요/)
})

test('판단을 저장한 뒤에는 다시 분석을 안내한다 (서버는 다시 분석할 때 확정 판단을 읽는다)', () => {
  const judged = { ...cr02, questions: [], latestScope: { b29b: 'OUT_OF_SCOPE' }, holdReason: '미확정 항목·단가·계약 판단이 남아 있어 최종 확정을 보류합니다.' }
  const fresh = nextStep({ ...judged, judgedAfterRun: true })
  assert.equal(fresh.kind, 'reanalyze'); assert.equal(fresh.badge, '다시 분석 필요')
  assert.deepEqual(fresh.primary, { label: '다시 분석하기', action: 'reanalyze' })
  assert.match(fresh.why, /실제 AI를 호출/)
  // 회신 질문이 남아 있으면 질문이 먼저지만, 모르면 다시 분석부터 할 수 있게 보조 행동으로 둔다
  const withReply = nextStep({ ...cr02, latestScope: { b29b: 'OUT_OF_SCOPE' }, judgedAfterRun: true })
  assert.equal(withReply.kind, 'reply'); assert.deepEqual(withReply.secondary, { label: '다시 분석하기', action: 'reanalyze' })
  // 이미 다시 분석했는데도 서버가 멈춰 있으면 '검토 완료'로 끝내지 않고 서버가 준 이유를 보인다
  const held = nextStep({ ...judged, judgedAfterRun: false })
  assert.equal(held.kind, 'held'); assert.equal(held.task, judged.holdReason); assert.equal(held.secondary.action, 'reanalyze')
  // 확정된 검토 버전은 판단·다시 분석을 안내하지 않는다
  assert.notEqual(nextStep({ ...judged, judgedAfterRun: true, frozen: true }).kind, 'reanalyze')
  // 불명확은 최종 검토를 막지만 고객 확인 질문 초안으로 이어갈 수 있다
  const unclear = nextStep({ ...cr02, questions: [], latestScope: { b29b: 'UNCLEAR' } })
  assert.deepEqual(unclear.secondary, { label: '고객 확인 질문 쓰기', action: 'ask-customer' })
  // AI가 근거를 찾지 못한 항목은 그 사실을 이유로 말한다
  assert.match(nextStep({ ...cr02, items: cr02.items.map((i) => ({ ...i, noEvidence: true })) }).why, /계약 근거를 찾지 못했어요/)
})
