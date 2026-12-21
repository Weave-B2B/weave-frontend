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

test('확인 질문은 AI 어시스턴트에서 담당자/고객 확인·질문 이유·보완·최종 확정 전·모름을 다루고, 본문에는 질문 섹션을 두지 않는다', () => {
  const panel = readFileSync(new URL('../src/features/zr-request-analysis/AssistantPanel.tsx', import.meta.url), 'utf8')
  const model = readFileSync(new URL('../src/features/zr-request-analysis/questionModel.ts', import.meta.url), 'utf8')
  const page = readFileSync(new URL('../src/features/zr-request-analysis/RequestAnalysisLive.tsx', import.meta.url), 'utf8')
  assert.match(panel, /'고객 확인 질문' : '담당자 확인 질문'/)
  assert.match(panel, /question\.reason && <p className="lra-q-why">/)
  assert.match(model, /label: '보완 필요'/)
  assert.match(model, /label: '최종 확정 전'/)
  assert.match(panel, />모름으로 두기</)
  assert.doesNotMatch(panel, /나중에 답하기/)   // 서버가 모름과 같은 미확인으로 처리해 하나로 합쳤다
  assert.match(panel, /stops \? '저장하면 멈춘 단계부터 분석이 이어져요\.'/)
  assert.match(panel, /다시 저장/)
  assert.match(panel, /id="lra-ai-tab-runs"/)
  assert.match(panel, />실행 기록</)
  assert.doesNotMatch(page, /QuestionSection|aria-labelledby="lra-questions"/)
  assert.match(page, /<AssistantPanel /)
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
