// Synthetic UI verification only. No live services or user session are used.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { RunDiagnosticsPanel } from '../../src/features/ai-workspace/ai-task/RunDiagnosticsPanel'

let mode = 'normal'
window.fetch = async () => {
  if (mode === 'denied') return new Response(JSON.stringify({ code: 'GLOBAL_FORBIDDEN', message: '권한 없음' }), { status: 403 })
  if (mode === 'network') throw new TypeError('Failed to fetch')
  return new Response(JSON.stringify({ runId: 'run-test', failures: mode === 'empty' ? [] : [
    { resultId: 'failure-2', stage: 'AGENT3', resultRevision: 2, occurredAt: '2026-12-15T09:31:00Z', code: 'TOOL_EXECUTION_FAILED',
      diagnostic: { diagnosticId: 'diagnostic-test', provider: 'openai', model: 'test-model', exceptionType: 'RuntimeError', rootCauseType: 'ValidationError',
        message: '구조화된 데이터의 스키마 검증에 실패했습니다.', exceptionChain: ['RuntimeError', 'ValidationError'],
        validationErrors: [{ type: 'float_parsing', location: ['estimates', 0, 'md'] }],
        frames: [{ file: 'app/agents/agent3/calculate.py', function: 'calculate', line: 42 }] } },
    { resultId: 'failure-1', stage: 'AGENT3', resultRevision: 1, occurredAt: '2026-12-15T09:28:00Z', code: 'TOOL_EXECUTION_FAILED', diagnostic: null },
  ] }), { headers: { 'Content-Type': 'application/json' } })
}
function Preview() {
  const [allowed, setAllowed] = useState(true)
  const [version, setVersion] = useState(0)
  return <main style={{ maxWidth: 840, margin: '40px auto', fontFamily: 'system-ui', padding: 16 }}>
    <h1>작업 상세 · 오류 진단 검증</h1>
    <button onClick={() => setAllowed(!allowed)}>{allowed ? '일반 멤버로 전환' : '관리자로 전환'}</button>
    <label>조회 결과<select aria-label="조회 결과" onChange={e => { mode = e.target.value; setVersion(version + 1) }}>
      <option value="normal">정상·과거 기록</option><option value="denied">권한 거부</option>
      <option value="empty">기록 없음</option><option value="network">서버 연결 오류</option></select></label>
    <RunDiagnosticsPanel projectId="p" requestId="r" runId="run-test" revision={version} allowed={allowed} />
  </main>
}
createRoot(document.getElementById('root')!).render(<Preview />)
