/* 화면 이동 — Screen 이름과 현재 화면·이동 함수를 나누는 컨텍스트 */
import { createContext, useContext } from 'react'

export type Screen =
  | 'login' | 'signup-profile' | 'signup-verify' | 'signup-password'
  | 'password-reset' | 'password-reset-sent' | 'password-new'
  | 'onboarding' | 'onboarding-workspace' | 'onboarding-profile' | 'onboarding-invite' | 'onboarding-projects' | 'onboarding-invitation'
  | 'home' | 'project' | 'requests' | 'ai-analysis' | 'impact-estimate' | 'ai-task-judgment' | 'reply-mail' | 'baseline-docs' | 'billing' | 'opportunities' | 'agreements' | 'not-found' | 'search' | 'ai-runs'
  | 'settings-rate-cards' | 'settings-profile' | 'settings-company' | 'settings-team' | 'settings-permission' | 'settings-integration' | 'settings-security'

type Nav = { screen: Screen; go: (screen: Screen) => void }
export const NavContext = createContext<Nav>({ screen: 'login', go: () => undefined })
export const useNav = () => useContext(NavContext)
