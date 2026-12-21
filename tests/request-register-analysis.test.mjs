import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const flow = await server.ssrLoadModule('/src/features/requests/registerFlow.ts')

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

test('확인 질문은 담당자/고객 확인·질문 이유·보완·최종 확정 전·나중에 답하기·모름을 유지하고, 회신 질문에 "분석이 이어져요"를 단정하지 않는다', () => {
  const src = readFileSync(new URL('../src/features/zr-request-analysis/RequestAnalysisLive.tsx', import.meta.url), 'utf8')
  assert.match(src, /'고객 확인' : '담당자 확인'/)
  assert.match(src, /question\.reason && <p className="lra-q-why">/)
  assert.match(src, /label: '보완 필요'/)
  assert.match(src, /label: '최종 확정 전'/)
  assert.match(src, />나중에 답하기</)
  assert.match(src, />모름으로 저장</)
  assert.match(src, /stops \? '저장하면 멈춘 단계부터 분석이 이어져요\.'/)
  assert.match(src, /'고객 회신 초안에 반영돼요\. 고객에게 자동으로 보내지 않아요\.'/)
})

test('등록 창은 지금 서버 동작(등록하면 AI 분석 자동 시작)을 그대로 안내한다', () => {
  assert.match(flow.REGISTER_ANALYSIS_NOTE, /등록하면 AI 분석이 자동으로 시작돼요/)
})

test('등록 창은 누른 버튼에만 진행 표시를 하고, 분석 시작 API를 따로 부르지 않는다 (서버 실행 정책 그대로)', () => {
  const src = readFileSync(new URL('../src/features/requests/RequestCreateModal.tsx', import.meta.url), 'utf8')
  assert.match(src, /aria-busy=\{saving === 'save'\}/)
  assert.match(src, /aria-busy=\{saving === 'analyze'\}/)
  assert.doesNotMatch(src, /startOrchestration/)
  assert.match(src, /REGISTER_ANALYSIS_NOTE/)
})

test('미리보기 창은 같은 파일이면 부모가 다시 그려져도 서명 URL을 다시 받지 않는다 (LV-16)', () => {
  const src = readFileSync(new URL('../src/features/documents/PreviewModal.tsx', import.meta.url), 'utf8')
  assert.match(src, /\}, \[preview\.fileObjectId\]\)/)
  assert.doesNotMatch(src, /\}, \[preview, source\]\)/)
})

test('AI 분석 단계는 근거 0건 범위 판정을 완료가 아니라 근거 없음으로 표시한다 (LV-07)', () => {
  for (const f of ['orchestrationSteps.ts', 'orchestrationTransitions.ts']) {
    const src = readFileSync(new URL(`../src/features/ai-workspace/ai-task/${f}`, import.meta.url), 'utf8')
    assert.match(src, /연결된 계약 근거 없음/)
    assert.match(src, /'근거 없음'/)
  }
})
