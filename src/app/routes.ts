/* 해시 라우트 — 주소의 #/화면이름?쿼리 를 읽는다 (라우터 라이브러리 없음) */
import type { Screen } from '../shared/navigation'
import type { AiStep } from '../demo/legacyAi'
import type { AiTaskSubview } from '../features/ai-workspace'
import { screens } from '../demo/ScreenCatalog'

export const allScreens = screens.flatMap((group) => group.items.map(([id]) => id)).concat(['settings-integration', 'settings-security', 'billing', 'opportunities', 'agreements', 'search', 'ai-runs'])
export const readHash = (): Screen => readHashOf(window.location.hash)
/** 주소 조각(#/home?…)의 화면 이름 */
export const readHashOf = (hash: string): Screen => {
  const raw = hash.replace(/^#\/?/, '').split('?')[0] as Screen
  // 비어 있으면 로그인(로그인 상태면 홈으로 보낸다), 모르는 화면 이름이면 안내 화면
  return allScreens.includes(raw) ? raw : raw ? 'not-found' : 'login'
}
export const readQuery = () => new URLSearchParams(window.location.hash.split('?')[1] || '')
/** 실제 AI 분석 대상 (로그인 상태). 주소에 없으면 null */
export type AnalysisTarget = { projectId: string; requestId: string; impact: boolean }
export const readTarget = (): AnalysisTarget | null => {
  const current = readHash()
  if (current !== 'ai-analysis' && current !== 'impact-estimate' && current !== 'ai-task-judgment' && current !== 'reply-mail') return null
  const params = readQuery()
  const projectId = params.get('project'), requestId = params.get('request')
  return projectId && requestId ? { projectId, requestId, impact: params.get('view') === 'impact' } : null
}
export const readAiSubview = (): AiTaskSubview => {
  const raw = readQuery().get('subview')
  return raw === 'orchestration' || raw === 'runs' || raw === 'logs' || raw === 'chat' ? raw : 'workspace'
}
export const readReplyDraftKind = () => readQuery().get('draft') || null
export const readImpactEstimateTab = (): 'estimate' | 'proposal' | 'budget' | 'settlement' => {
  const raw = readQuery().get('tab')
  return raw === 'proposal' || raw === 'budget' || raw === 'settlement' ? raw : 'estimate'
}
export const readImpactGuide = () => readQuery().get('guide') || null
export const readStep = (): AiStep => {
  const step = readQuery().get('step')
  return (step === 'impact' || step === 'result' || step === 'analyzing') ? step : 'ready'
}
/** 비밀번호 재설정 메일의 링크(#/password-new?token=...)에서 토큰을 읽는다 */
export const readResetToken = () => new URLSearchParams(window.location.hash.split('?')[1] || '').get('token') || ''
