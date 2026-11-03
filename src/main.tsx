import React from 'react'
import ReactDOM from 'react-dom/client'
import DemoApp from './WorkflowApp'
import LiveWorkflowApp from './LiveWorkflowApp'
import DesignApp from './design/DesignApp'

// 기본: Figma 설계 데모(백엔드 없음) · ?live=1: 실제 API 연동 화면 · ?demo=1: 이전 샘플 화면
const params = new URLSearchParams(window.location.search)
const App = params.get('live') === '1' ? LiveWorkflowApp : params.get('demo') === '1' ? DemoApp : DesignApp
import './workflow.css'
import './overview.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)