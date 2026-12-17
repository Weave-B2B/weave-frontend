// Explicit local integration run; never uses an LLM or an operating API key.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright-core'

const out = path.resolve(process.env.CLARIFIER_E2E_OUT ?? '../../outputs/clarifier-phase2-20261216/local-msa-e2e')
await mkdir(out, { recursive: true })
const base = 'http://localhost:18089'
const actor = '00000000-0000-0000-0000-0000000000b1'
const headers = { 'Content-Type': 'application/json', 'X-Internal-Token': 'contract-token', 'X-Actor-Member-Id': actor,
  'X-Run-Coordination-Features': 'answer-supplement-v1,clarification-policy-v1' }
const events = []
async function api(url, body) {
  const response = await fetch(base + url, { headers, method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined })
  const value = await response.json()
  events.push({ path: url, status: response.status })
  if (!response.ok) throw new Error(JSON.stringify(value))
  return value
}
async function view(id) { return api(`/internal/v1/runs/${id}/coordination`) }
async function commit(id, role, resultId) {
  const run = await view(id)
  const receipt = await api(`/internal/v1/runs/${id}/executions/acquire`, { agent_type: role,
    expected_state_revision: run.state.state_revision, operation_id: randomUUID(), lease_seconds: 600 })
  const upstream = (role === 'agent3' ? ['agent1', 'agent2'] : role === 'agent2' ? ['agent1'] : []).map((r) => run.state.agents[r].current_result_id)
  const payload = role === 'agent3' ? { status: 'NOT_REQUIRED', meta: { result_id: resultId }, estimates: [], needs: [],
    documents: { email: { body: '합성 범위 회신 초안 · 모델 호출 없음', impact_result_id: resultId, a2_result_id: upstream[1] } } } : { meta: { result_id: resultId } }
  await api(`/internal/v1/runs/${id}/executions/commit`, { agent_type: role, expected_state_revision: receipt.state_revision,
    operation_id: randomUUID(), result_id: resultId, execution_token: receipt.execution_token, execution_status: 'COMPLETED',
    upstream_result_ids: upstream, result_payload: payload, requested_run_status: 'RUNNING' })
}
async function seed(level) {
  const run = await api('/internal/v1/runs', { project_id: '00000000-0000-0000-0000-0000000000a1', change_request_id: randomUUID() })
  const id = run.run_id
  for (const role of ['agent1', 'agent2', 'agent3']) await commit(id, role, `fixed-${role}-${randomUUID()}`)
  const current = await view(id)
  const policy = { version: 'clarification-policy/1', action: 'ASK', block_level: level, answer_owner: 'pm',
    information_need: level === 'none' ? '내보내기 양식' : '공식 투입 등급', affected_outputs: ['effort', 'pricing'],
    affected_stages: ['agent3'], assumption_allowed: level === 'none', priority: 90 }
  const q = { question_id: 'stable-question', field: level === 'none' ? 'export_format' : 'rate_grade_be', slot: level === 'none' ? 'export_format' : 'rate_grade_be',
    gap_ids: ['stable-gap'], item_ids: ['item-one'], text: level === 'none' ? '내보내기 양식은 무엇인가요?' : '공식 투입 등급은 무엇인가요?',
    status: 'open', answer: null, stage: 'agent3', target: 'pm', choices: [], blocking: false, allow_other: true,
    reason: '답변에 따라 공수와 금액의 확정 조건이 달라집니다.', assumption_if_unknown: level === 'none' ? '기존 엑셀 양식 유지' : null, policy }
  const assumption = { gap_ids: q.gap_ids, item_ids: q.item_ids, stage: 'agent3', kind: 'unasked', text: level === 'none' ? '기존 양식을 가정하여 예비 분석을 진행합니다.' : '공식 등급 확인 전 금액 확정을 보류합니다.',
    slot: `gate:${level === 'none' ? 'ASSUME:none' : 'ASK:final_review'}:${q.slot}`, evidence: [],
    policy: { ...policy, action: level === 'none' ? 'ASSUME' : 'ASK', answer_owner: level === 'none' ? 'technical_owner' : 'pm' } }
  await api(`/internal/v1/runs/${id}/coordination`, { expected_state_revision: current.state.state_revision,
    operation_id: randomUUID(), state: { ...current.coordination, questions: [q], assumptions: [assumption] } })
  return { id, initial: await view(id) }
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1100, height: 900 } })
await page.route('**/__clarifier-e2e-api/**', async (route) => {
  const url = new URL(route.request().url())
  const response = await route.fetch({ url: base + url.pathname.replace('/__clarifier-e2e-api', '') })
  await route.fulfill({ response })
})
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
try {
  const optional = await seed('none')
  await page.goto(`http://localhost:5173/tests/fixtures/clarifier-e2e.html?run=${optional.id}`)
  await page.getByText('권장 확인', { exact: false }).waitFor()
  await page.getByRole('button', { name: '나중에 답변', exact: true }).click()
  await page.getByRole('button', { name: '답변 보완', exact: true }).waitFor()
  let saved = await view(optional.id)
  assert.equal(saved.coordination.questions[0].disposition, 'unknown')
  assert.equal(saved.coordination.questions[0].answer, '나중에 답변')
  assert.equal(saved.state.status, 'RUNNING')
  assert.ok(!Object.values(saved.state.agents).some((a) => a.stale))
  await page.reload()
  await page.getByText('가정을 표시하고 분석을 계속', { exact: false }).waitFor()
  await page.screenshot({ path: path.join(out, 'optional-unknown.png'), fullPage: true })
  await page.getByRole('button', { name: '답변 보완', exact: true }).click()
  await page.getByRole('textbox').fill('기존 양식 유지')
  await page.getByRole('button', { name: '보완 답변 저장', exact: true }).dblclick()
  await page.getByRole('group', { name: /질문:/ }).waitFor({ state: 'detached' })
  saved = await view(optional.id)
  assert.equal(saved.coordination.answers.length, 2)
  assert.equal(saved.coordination.questions[0].answer_history.length, 2)
  assert.ok(saved.state.agents.agent3.stale)
  assert.ok(!saved.state.agents.agent1.stale && !saved.state.agents.agent2.stale)
  assert.equal(saved.state.agents.agent1.current_result_id, optional.initial.state.agents.agent1.current_result_id)
  await page.getByRole('button', { name: '영향받는 단계 재분석' }).click()
  await page.getByText('고정 응답 재생으로', { exact: false }).waitFor()
  saved = await view(optional.id)
  assert.ok(!Object.values(saved.state.agents).some((a) => a.stale))
  await page.getByRole('button', { name: '최종 검토 요청', exact: true }).click()
  await page.getByText('최종 검토 요청됨', { exact: false }).waitFor()
  assert.equal((await view(optional.id)).state.status, 'WAITING_PM_REVIEW')

  const required = await seed('final_review')
  await page.goto(`http://localhost:5173/tests/fixtures/clarifier-e2e.html?run=${required.id}`)
  await page.getByText('최종 확정 전 필수 확인', { exact: false }).waitFor()
  await page.getByRole('button', { name: '모름 · 확인 보류', exact: true }).click()
  await page.getByRole('button', { name: '답변 보완', exact: true }).waitFor()
  assert.equal((await view(required.id)).state.status, 'RUNNING')
  await page.getByRole('button', { name: '최종 검토 요청', exact: true }).click()
  await page.getByText('Unconfirmed clarification', { exact: false }).waitFor()
  assert.equal((await view(required.id)).state.status, 'RUNNING')
  await page.screenshot({ path: path.join(out, 'final-confirmation-blocked.png'), fullPage: true })
  await page.getByRole('button', { name: '답변 보완', exact: true }).click()
  await page.getByRole('textbox').fill('중급')
  await page.getByRole('button', { name: '보완 답변 저장', exact: true }).click()
  await page.getByRole('group', { name: /질문:/ }).waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '영향받는 단계 재분석' }).click()
  await page.getByText('고정 응답 재생으로', { exact: false }).waitFor()
  await page.getByRole('button', { name: '최종 검토 요청', exact: true }).click()
  await page.getByText('최종 검토 요청됨', { exact: false }).waitFor()
  await page.screenshot({ path: path.join(out, 'final-review-ready.png'), fullPage: true })
  assert.equal((await view(required.id)).state.status, 'WAITING_PM_REVIEW')
  assert.deepEqual(errors, [])
  await writeFile(path.join(out, 'result.json'), JSON.stringify({ status: 'ok', scope: 'real_question_card_real_msa_http_postgres_fixed_upstream_and_reestimate',
    model_calls: { agent1: 0, agent2: 0, agent3: 0 }, paid_calls: 0, approval_performed: false,
    cases: { optional: optional.id, required: required.id }, events, browser_errors: errors }, null, 2))
  console.log(JSON.stringify({ status: 'ok', paid_calls: 0, artifacts: out }))
} catch (error) {
  await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true })
  await writeFile(path.join(out, 'failure.json'), JSON.stringify({ error: error.message, url: page.url(), errors,
    body: await page.locator('body').innerText(), events }, null, 2))
  throw error
} finally { await browser.close() }
