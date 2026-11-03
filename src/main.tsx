import React from 'react'
import ReactDOM from 'react-dom/client'
import DemoApp from './WorkflowApp'
import LiveWorkflowApp from './LiveWorkflowApp'

const App = new URLSearchParams(window.location.search).get('demo') === '1' ? DemoApp : LiveWorkflowApp
import './workflow.css'
import './overview.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)