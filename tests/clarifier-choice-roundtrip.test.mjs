// Captured from the isolated real Backend after storing the rebuilt AI output.
// Server rendering only: no browser, network or model calls.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const fixture = JSON.parse(await readFile(new URL('./fixtures/clarifier-choice-roundtrip.json', import.meta.url), 'utf8'))
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const { WorkspaceQuestionCard } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/WorkspaceQuestionCard.tsx')
after(() => server.close())

for (const question of fixture.questions) {
  test(`Backend choices render as answer controls: ${question.question_id}`, () => {
    const html = renderToStaticMarkup(React.createElement(WorkspaceQuestionCard, {
      question, canAnswer: true, onAnswer: async () => {},
    }))
    for (const label of question.choices) assert.ok(html.includes(label), `missing option: ${label}`)
    if (question.choices.length) {
      assert.equal((html.match(/type="radio"/g) ?? []).length, question.choices.length + 1)
      assert.match(html, /기타 내용 직접 입력/)
      assert.doesNotMatch(html, /<textarea/)
    } else {
      assert.match(html, /<textarea/)
      assert.doesNotMatch(html, /type="radio"/)
    }
    assert.doesNotMatch(html, /근거:/)
    assert.ok(html.includes(question.policy.block_level === 'item' ? '항목별 필수 확인' : '최종 확정 전 필수 확인'))
    assert.match(html, /모름 · 확인 보류/)
  })
}
