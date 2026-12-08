/** 로컬 화면 배치 검증 전용. 로그인·실제 데이터·백엔드 동작을 검증하는 페이지가 아니다. */
import React, { useCallback, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { OverviewTab } from '../../src/features/projects/projectOverview'
import '../../src/app/styles'
if (!import.meta.env.DEV) throw new Error('Local visual fixture only')
function Preview() {
  const [action, setAction] = useState('')
  const attention = useCallback(() => {}, [])
  return <main className="wv-pd" style={{ display: 'block', minHeight: '100vh', maxWidth: 1600, margin: '0 auto', padding: '24px' }}>
    <p style={{ padding: 12, background: '#fffad9' }}>로컬 디자인 검증 · 예시 데이터 · 실제 API 및 소유권 변경은 실행하지 않습니다.</p>
    <p role="status">{action}</p>
    <OverviewTab projectId="demo" live={false} onAttention={attention}
      onRequests={() => setAction('프로젝트 요청 목록 선택')} onDocs={() => setAction('기준선 보기 선택')}
      onSource={item => setAction(`원문·항목 검토 선택: ${item.crNumber}`)} onAnalysis={item => setAction(`AI 상세 검토 선택: ${item.crNumber}`)} />
  </main>
}
createRoot(document.getElementById('root')!).render(<Preview />)
