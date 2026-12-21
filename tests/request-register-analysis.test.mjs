import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const flow = await server.ssrLoadModule('/src/features/requests/registerFlow.ts')

test('등록만 누르면 분석 시작 API를 부르지 않는다', async () => {
  let calls = 0
  assert.equal(await flow.startAnalysisAfterRegister(false, async () => { calls++ }), null)
  assert.equal(calls, 0)
})

test('등록하고 AI 분석은 등록 뒤 시작 API를 한 번 부른다', async () => {
  let calls = 0
  assert.deepEqual(await flow.startAnalysisAfterRegister(true, async () => { calls++ }), { started: true })
  assert.equal(calls, 1)
})

test('서버 자동 시작이 켜져 시작 요청이 충돌해도, 실행이 이미 있으면 시작된 것으로 본다 (두 번 시작하지 않음)', async () => {
  let starts = 0
  const result = await flow.startAnalysisAfterRegister(true, async () => { starts++; throw new Error('CONFLICT') }, async () => 'running')
  assert.deepEqual(result, { started: true })
  assert.equal(starts, 1)
})

test('시작이 실패하고 실행도 없으면 등록은 유지하고 다시 시작 방법을 안내한다', async () => {
  const result = await flow.startAnalysisAfterRegister(true, async () => { throw new Error('기준선 없음') }, async () => null)
  assert.equal(result.started, false)
  assert.match(result.message, /요청은 등록했지만 AI 분석을 시작하지 못했어요 \(기준선 없음\).*AI 분석 시작/)
})

test('첨부 거절 사유를 파일마다 보여 주고 같은 파일은 한 번만 둔다', () => {
  assert.equal(flow.rejectReason({ name: 'a.txt', size: 10, type: 'text/plain' }), 'PDF가 아님')
  assert.equal(flow.rejectReason({ name: 'b.pdf', size: 60_000_000, type: 'application/pdf' }), '50MB 초과')
  assert.equal(flow.rejectReason({ name: 'c.pdf', size: 0, type: 'application/pdf' }), '빈 파일')
  assert.equal(flow.rejectReason({ name: 'd.pdf', size: 2807, type: 'application/pdf' }), '')
  const { added, duplicates } = flow.withoutDuplicates([{ name: 'd.pdf', size: 2807 }], [{ name: 'd.pdf', size: 2807 }, { name: 'e.pdf', size: 10 }])
  assert.deepEqual(added.map((f) => f.name), ['e.pdf'])
  assert.deepEqual(duplicates, ['d.pdf'])
  assert.equal(flow.rejectedMessage([{ name: 'a.txt', reason: 'PDF가 아님' }], ['d.pdf']), '첨부하지 않은 파일: a.txt(PDF가 아님). PDF · 파일당 50MB 이하만 첨부할 수 있어요. 이미 첨부한 파일: d.pdf')
})

test('등록 창은 누른 버튼에만 진행 표시를 하고, 분석 시작 실패 뒤에는 다시 등록하지 못하게 막는다', () => {
  const src = readFileSync(new URL('../src/features/requests/RequestCreateModal.tsx', import.meta.url), 'utf8')
  assert.match(src, /saving === 'save' \? '등록 중…'/)
  assert.match(src, /saving === 'analyze' \? '등록하고 분석 시작 중…'/)
  assert.match(src, /registered \? <>[\s\S]*요청 화면으로 이동/)
  assert.match(src, /startAnalysisAfterRegister\(analyze, \(\) => startOrchestration\(projectId, created\.changeRequestId\)/)
})

test('확인 질문은 담당자/고객 확인을 구분하고, 분석을 멈추게 하지 않은 질문에 "분석이 이어져요"를 단정하지 않는다', () => {
  const src = readFileSync(new URL('../src/features/zr-request-analysis/RequestAnalysisLive.tsx', import.meta.url), 'utf8')
  assert.match(src, /'고객 확인'|>고객 확인</)
  assert.match(src, />담당자 확인</)
  assert.match(src, /question\.blocking !== false \? '답을 저장하면 멈춘 단계부터 분석이 이어져요\.' : '고객 회신 초안에 반영할 내용이에요/)
  assert.match(src, /왜 묻나요 · \{question\.reason\}/)
})

test('시작 요청이 실패했을 때 기존 실행이 실패·취소·중단이면 시작 성공으로 보지 않는다 (IT-08·09)', async () => {
  for (const status of ['error', 'failed', 'cancelled', 'stopped', 'unknown_state']) {
    const result = await flow.startAnalysisAfterRegister(true, async () => { throw new Error('CONFLICT') }, async () => status)
    assert.equal(result.started, false, status)
  }
  const failed = await flow.startAnalysisAfterRegister(true, async () => { throw new Error('CONFLICT') }, async () => 'error')
  assert.match(failed.message, /현재 실행 상태: 실패/)
  for (const status of ['ready', 'running', 'waiting', 'waiting_input', 'waiting_final_review', 'completed']) {
    assert.equal(flow.runStartedFromStatus(status), true, status)
  }
  assert.equal(flow.runStartedFromStatus(null), false)
})

test('시작 요청이 시간 초과로 실패해도 상태 조회로 실행 중이면 성공, 조회도 실패하면 재시작 안내 (IT-07)', async () => {
  const timeout = () => { throw new Error('요청 시간이 초과됐어요') }
  assert.deepEqual(await flow.startAnalysisAfterRegister(true, async () => timeout(), async () => 'running'), { started: true })
  const r = await flow.startAnalysisAfterRegister(true, async () => timeout(), async () => { throw new Error('net') })
  assert.equal(r.started, false)
})
