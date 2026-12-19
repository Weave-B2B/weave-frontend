import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const { WorkspaceQuestionCard, ClarificationAssumptions } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/WorkspaceQuestionCard.tsx')
after(() => server.close())
const policy = { version: 'clarification-policy/1', action: 'ASK', block_level: 'final_review', answer_owner: 'pm',
  information_need: '공식 투입 등급', affected_outputs: ['pricing'], affected_stages: ['agent3'], assumption_allowed: false, priority: 90 }
const question = { question_id: 'stable-id', text: '공식 투입 등급은 무엇인가요?', status: 'open', blocking: false, policy }
const render = (q) => renderToStaticMarkup(React.createElement(WorkspaceQuestionCard, { question: q, canAnswer: true, onAnswer: async () => {} }))

test('final-only question hides policy and owner guidance but remains answerable', () => {
  const html = render(question)
  assert.doesNotMatch(html, /최종 확정 전 필수 확인|권장 확인|확인 주체/)
  assert.match(html, /답변 저장/)
  const pending = render({ ...question, status: 'resolved', answer: '모름', disposition: 'unknown' })
  assert.match(pending, /예비 분석은 계속/)
})

test('customer decision hides the owner and retains assumptions without inline evidence', () => {
  const html = render({ ...question, choices: ['중급'], target: 'client', policy: { ...policy, answer_owner: 'client' },
    choice_evidence: { 중급: [{ source_type: 'contract', ref: 'r1', title: '승인된 단가표' }] }, assumption_if_unknown: '확정 전 잠정 산정' })
  assert.doesNotMatch(html, /확인 주체|고객 확인 · PM이 답변 전달/)
  assert.doesNotMatch(html, /근거:|승인된 단가표/)
  assert.match(html, /참고 가정 · 필수 확인을 대신하지 않음/)
  assert.match(html, /나중에 답변/)
})

test('unknown optional answer explains continuation rather than claiming confirmation', () => {
  const html = render({ ...question, status: 'resolved', answer: '모름', disposition: 'unknown',
    policy: { ...policy, block_level: 'none', assumption_allowed: true } })
  assert.match(html, /가정을 표시하고 분석을 계속/)
  assert.match(html, /영향을 받는 분석만/)
  assert.match(html, /답변 보완/)
})

test('technical checks are shown as unresolved work rather than PM estimation questions', () => {
  const html = renderToStaticMarkup(React.createElement(ClarificationAssumptions, { assumptions: [{ text: '기술 조사 후 범위 재검토',
    slot: 'gate:DEFER:item:implementation', kind: 'unasked', policy: { ...policy, action: 'DEFER', block_level: 'item', answer_owner: 'technical_owner' },
    evidence: [
      { source_type: 'request', ref: '원문 raw 텍스트 본문 노출 금지', title: '안녕하세요. 원문 snippet 잘림 노출 금지' },
      { source_type: 'activity', ref: 'wb-1', title: '업로드된 운영 자료(WBS·인력 투입 계획)' },
    ] }] }))
  assert.match(html, /미확정/)
  assert.match(html, /기술 담당자 확인/)
  assert.match(html, /요청 원문/)
  assert.match(html, /진행자료 · 업로드된 운영 자료\(WBS·인력 투입 계획\)/)
  assert.doesNotMatch(html, /원문 raw 텍스트 본문 노출 금지|원문 snippet 잘림 노출 금지/)
  assert.doesNotMatch(html, /textarea|답변하고 계속/)
})

test('legacy questions keep the appropriate answer actions without policy labels', () => {
  assert.match(render({ ...question, policy: undefined, blocking: false }), /답변 저장/)
  assert.match(render({ ...question, policy: undefined, blocking: true }), /답변하고 계속/)
})
