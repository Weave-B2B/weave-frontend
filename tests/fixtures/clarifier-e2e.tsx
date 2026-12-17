// Isolated test page; real component + real local MSA coordination endpoints.
// The literal token is accepted only by ContractServerLauncherTest.
import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { WorkspaceQuestionCard, ClarificationAssumptions } from '../../src/features/ai-workspace/ai-task/WorkspaceQuestionCard'
import type { OrchestrationQuestionDto, AssumptionDto } from '../../src/features/ai-workspace/api/workflow'

const params = new URLSearchParams(location.search)
const runId = params.get('run')!
// Test-only same-origin proxy provided by the Playwright runner. Internal
// service headers intentionally remain disallowed by production browser CORS.
const base = '/__clarifier-e2e-api'
const headers = { 'Content-Type': 'application/json', 'X-Internal-Token': 'contract-token',
  'X-Actor-Member-Id': '00000000-0000-0000-0000-0000000000b1', 'X-Run-Coordination-Features': 'answer-supplement-v1,clarification-policy-v1' }
type Run = { state: { state_revision: number; status: string; agents: Record<string, { current_result_id: string; stale: boolean }> };
  coordination: { questions: OrchestrationQuestionDto[]; assumptions: AssumptionDto[] } }
async function api(path: string, value?: unknown) {
  const response = await fetch(`${base}/internal/v1/runs/${runId}${path}`, { headers, method: value ? 'POST' : 'GET', body: value ? JSON.stringify(value) : undefined })
  const data = await response.json()
  if (!response.ok) throw new Error(data.message ?? `HTTP ${response.status}`)
  return data
}
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable)
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, stable(v)])) : value
}
function App() {
  const [run, setRun] = useState<Run | null>(null)
  const [notice, setNotice] = useState('')
  const refresh = async () => { const latest = await api('/coordination'); setRun(latest); return latest as Run }
  useEffect(() => { void refresh().catch((error) => setNotice(error.message)) }, [])
  const answer = async (q: OrchestrationQuestionDto, text: string, disposition: 'provided' | 'unknown') => {
    const latest = await refresh()
    await api('/question-answers', { expected_state_revision: latest.state.state_revision, operation_id: crypto.randomUUID(),
      question_id: q.question_id, answer: text, answered_by: 'pm', disposition, supplement: q.status === 'resolved' && q.disposition === 'unknown' })
    await refresh()
  }
  const reestimate = async () => {
    try {
      const current = await refresh()
      const ids = ['agent1', 'agent2'].map((r) => current.state.agents[r].current_result_id)
      const receipt = await api('/executions/acquire', { agent_type: 'agent3', expected_state_revision: current.state.state_revision,
        operation_id: crypto.randomUUID(), lease_seconds: 600 })
      const id = `offline-a3-${crypto.randomUUID()}`
      await api('/executions/commit', { agent_type: 'agent3', expected_state_revision: receipt.state_revision,
        operation_id: crypto.randomUUID(), execution_token: receipt.execution_token, execution_status: 'COMPLETED',
        upstream_result_ids: ids, result_id: id, requested_run_status: 'RUNNING', result_payload: {
          status: 'NOT_REQUIRED', meta: { result_id: id }, estimates: [], needs: [],
          documents: { email: { body: '합성 계약 테스트의 범위 회신 초안', impact_result_id: id, a2_result_id: ids[1] } } } })
      await refresh()
      setNotice('고정 응답 재생으로 영향받는 산정 단계만 재분석했습니다. 실제 모델 호출 0회')
    } catch (error) { setNotice((error as Error).message) }
  }
  const finalReview = async () => {
    try {
      const current = await refresh()
      const result = await api(`/results/${current.state.agents.agent3.current_result_id}`)
      const documents = result.result_payload.documents
      const bytes = new TextEncoder().encode(JSON.stringify(stable(documents)))
      const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).map((v) => v.toString(16).padStart(2, '0')).join('')
      await api('/final-review-requests', { expected_state_revision: current.state.state_revision, operation_id: crypto.randomUUID(),
        bundle: { result_ids: Object.fromEntries(Object.entries(current.state.agents).map(([r, a]) => [r, a.current_result_id])), document_fingerprint: fingerprint } })
      await refresh()
      setNotice('최종 검토 요청됨 · 승인하지 않음')
    } catch (error) { setNotice((error as Error).message) }
  }
  return <main style={{ maxWidth: 720, margin: '30px auto', fontFamily: 'sans-serif' }}>
    <h1>질문 흐름 로컬 통합 검증</h1>
    <p>실제 질문 컴포넌트·MSA 저장소 / 상류 결과와 재분석 응답은 고정 Fixture</p>
    <p data-testid="run-status">상태: {run?.state.status}</p>
    {run?.coordination.questions.filter((q) => q.status === 'open' || q.disposition === 'unknown').map((q) =>
      <WorkspaceQuestionCard key={`${q.question_id}-${q.status}-${q.answer}`} question={q} canAnswer onAnswer={(text, disposition) => answer(q, text, disposition)} />)}
    <ClarificationAssumptions assumptions={run?.coordination.assumptions ?? []} />
    <button onClick={() => void refresh()}>서버 상태 다시 읽기</button>
    <button onClick={() => void reestimate()}>영향받는 단계 재분석</button>
    <button onClick={() => void finalReview()}>최종 검토 요청</button>
    <p role="status">{notice}</p>
    <details><summary>검증 상태</summary><pre data-testid="coordination-json">{JSON.stringify(run, null, 2)}</pre></details>
  </main>
}
createRoot(document.getElementById('clarifier-e2e')!).render(<App />)
