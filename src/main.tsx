import React from 'react'
import ReactDOM from 'react-dom/client'
import './app/styles'
import App from './app/App'

// 화면은 App 하나다. 로그인 후 모든 화면이 백엔드와 연동되고, 로그인 전 '화면 목록'은 Figma 확인용 데모를 보여 준다
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
