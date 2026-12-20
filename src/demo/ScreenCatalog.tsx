/* 로그인 전 '화면 목록' — Figma 화면을 바로 열어 보기 위한 개발용 도구. 상태와 화면 이동은 App이 넘겨 준다 */
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { Screen } from '../shared/navigation'
import type { PrimaryTab } from '../layouts/ProjectLayout'
import type { DrawerMode } from './legacyAi'

/** 화면 목록. 세 번째 값이 있으면 프로젝트 상세의 그 탭으로 연다 */
export const screens: { group: string; items: [Screen, string, PrimaryTab?][] }[] = [
  { group: '로그인 · 회원가입', items: [['login', '로그인'], ['signup-profile', '회원가입 1 · 이름/이메일'], ['signup-verify', '회원가입 2 · 이메일 인증'], ['signup-password', '회원가입 3 · 비밀번호'], ['password-reset', '비밀번호 재설정'], ['password-reset-sent', '재설정 메일 발송'], ['password-new', '새 비밀번호 설정']] },
  { group: '온보딩', items: [['onboarding', '시작 방법 선택'], ['onboarding-workspace', '워크스페이스 생성'], ['onboarding-profile', '프로필 설정'], ['onboarding-invite', '팀원 초대'], ['onboarding-projects', '첫 프로젝트 등록'], ['onboarding-invitation', '초대 확인']] },
  { group: '프로젝트', items: [['home', '프로젝트 홈'], ['project', '프로젝트 상세 · 개요', 'overview'], ['project', '프로젝트 상세 · 변경 요청', 'requests'], ['baseline-docs', '프로젝트 상세 · 문서']] },
  { group: 'AI 분석', items: [['requests', '변경 요청 (통합 수신함)'], ['ai-task-judgment', 'AI 작업 및 판단'], ['impact-estimate', '영향·견적'], ['reply-mail', '고객 회신 메일'], ['ai-analysis', 'AI 분석 (이전 화면)']] },
  { group: '설정', items: [['settings-profile', '개인 설정'], ['settings-company', '시스템 설정'], ['settings-team', '팀 관리'], ['settings-permission', '권한 설정'], ['settings-rate-cards', '단가·산정']] },
]

export function ScreenCatalog({ containerRef, open, setOpen, screen, currentTab, onScreen, onPanel, onLegacyReview, onDevScreen, onReset }: {
  containerRef: RefObject<HTMLDivElement | null>; open: boolean; setOpen: Dispatch<SetStateAction<boolean>>
  screen: Screen; currentTab: PrimaryTab | null
  onScreen: (id: Screen, tab?: PrimaryTab) => void; onPanel: (mode: DrawerMode) => void; onLegacyReview: () => void; onDevScreen: (hash: string) => void; onReset: () => void
}) {
  return <div className="wv-index" ref={containerRef}>
      <button type="button" className="wv-index-toggle" aria-expanded={open} onClick={() => setOpen((open) => !open)}>화면 목록</button>
      {open && <nav className="wv-index-panel" aria-label="화면 목록">
        {screens.map((group) => <section key={group.group}><h2>{group.group}</h2>{group.items.map(([id, label, tab]) => {
          const current = screen === id && (!tab || (currentTab || 'overview') === tab)
          return <button type="button" key={label} aria-current={current ? 'page' : undefined} className={current ? 'current' : ''} onClick={() => {
            onScreen(id, tab)
            setOpen(false)
          }}>{label}</button>
        })}</section>)}
        <section><h2>AI 패널</h2>{([['home', '첫 화면'], ['items', '요청 항목'], ['summary', '요약']] as [DrawerMode, string][]).map(([mode, label]) => <button type="button" key={mode} onClick={() => { onPanel(mode); setOpen(false) }}>{label}</button>)}
          {/* 연결 흐름에서 빠진 이전 화면: 요청을 누르면 바로 AI 작업 및 판단으로 간다 */}
          <button type="button" onClick={() => { onLegacyReview(); setOpen(false) }}>요청 원문 검토 (이전 화면)</button></section>
        <section><h2>AI 개발자 화면</h2>{([['신규 요청', '#/analysis'], ['문서 기준', '#/projects'], ['변경 요청', '#/requests']] as const).map(([label, hash]) => <button type="button" key={label} onClick={() => {
          setOpen(false)
          onDevScreen(hash)
        }}>{label}</button>)}</section>
        <section><h2>UT (56)</h2><button type="button" onClick={() => { setOpen(false); window.location.hash = '/ut/home' }}>UT 시작 화면 · 업무 현황</button></section>
        <button type="button" className="wv-index-reset" onClick={() => { setOpen(false); onReset() }}>로그아웃하고 처음으로</button>
      </nav>}
    </div>
}
