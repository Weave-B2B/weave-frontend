// Read-only rendering of a preserved model result. No API calls or answer writes.
import React from 'react'
import { createRoot } from 'react-dom/client'
import '../../src/app/styles'
import { WorkspaceQuestionCard, ClarificationAssumptions } from '../../src/features/ai-workspace/ai-task/WorkspaceQuestionCard'
import type { AssumptionDto, OrchestrationQuestionDto } from '../../src/features/ai-workspace/api/workflow'
import result from './slack-result-preview.json'

const questions = result.coordination.questions as OrchestrationQuestionDto[]
const assumptions = result.coordination.assumptions as AssumptionDto[]
function App() {
  return <main style={{ maxWidth: 880, margin: '32px auto', padding: '0 24px 30px', fontSize: 14, lineHeight: 1.65 }}>
    <header style={{ marginBottom: 22 }}>
      <p style={{ color: '#536578', fontSize: 12 }}>저장된 평가 결과 재현 · {result.source_version} · Luna · 추가 호출 0회</p>
      <h1 style={{ fontSize: 25, margin: '8px 0' }}>Slack 연동 요청 · 개선 버전 실제 결과</h1>
      <p style={{ color: '#536578', margin: 0 }}>실제 화면 컴포넌트에 저장된 질문·가정 데이터를 그대로 표시합니다.</p>
    </header>
    <section style={{ padding: '16px 20px', borderRadius: 12, background: '#edf3fa', marginBottom: 20 }} aria-label="요청 원문">
      <strong>요청 원문</strong><p style={{ margin: '6px 0 0' }}>{result.message}</p>
    </section>
    <section style={{ padding: '16px 20px', border: '1px solid #b8c9de', borderRadius: 12, marginBottom: 20 }} aria-label="실제 질문 결과">
      <h2 style={{ fontSize: 19, margin: 0 }}>표시되는 질문 {questions.length}개</h2>
      <p style={{ margin: '6px 0 0' }}>이 실행에서는 사용자 답변 대신 아래 가정을 기록했습니다. 질문 카드와 답변 버튼은 표시되지 않습니다.</p>
    </section>
    {questions.map((q) => <WorkspaceQuestionCard key={q.question_id} question={q} canAnswer={false} onAnswer={async () => {}} />)}
    <ClarificationAssumptions assumptions={assumptions} />
    <aside style={{ marginTop: 22, padding: '16px 20px', borderRadius: 12, background: '#fff7e8', border: '1px solid #ecd19a' }}>
      <strong>질문 없음 ≠ 분석 완료</strong>
      <p style={{ margin: '6px 0 0' }}>저장된 실행은 추가 근거가 필요한 상태에서 대기했습니다. 견적·문서·최종 검토 완료 결과는 없습니다.</p>
      <p style={{ margin: '6px 0 0' }}>수동 선택과 자동 수집은 고객이 정할 범위입니다. 수동 선택으로 가정하고 질문을 생략한 판단은 검토가 필요합니다.</p>
    </aside>
    <details style={{ marginTop: 18, color: '#536578', fontSize: 12 }}><summary>재현 범위와 원본 정보</summary>
      <p>Agent 1·2: 합성 고정 결과, 실제 모델 호출 없음. 당시 Gate·Supervisor: Luna. 운영 환경 전체 실행 결과가 아닙니다.</p>
      <p>현재 질문창 컴포넌트 + v7 저장 응답. v7.2 전체 재실행으로 표시하지 않습니다. 답변 저장·서버 변경은 수행하지 않습니다.</p>
      <p>원래 실행 비용: {result.original_cost_krw.toFixed(2)}원 · 이번 표시 비용: 0원</p>
      <p style={{ overflowWrap: 'anywhere' }}>{result.source_file}</p>
    </details>
  </main>
}
createRoot(document.getElementById('slack-preview')!).render(<App />)
