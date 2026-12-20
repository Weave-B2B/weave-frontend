/* UT(56) 해시 라우트 — #/ut/<화면>?projectId=&requestId=&itemId=&opportunityId=&tab=&from= */
import { UT_FROM_KEYS, type UtFrom, type UtRoute, type UtScreen } from './contract'

const SCREENS: UtScreen[] = ['home', 'projects', 'requests', 'opportunities', 'agreements', 'billing']
const PARAMS = ['projectId', 'requestId', 'itemId', 'opportunityId', 'tab'] as const

export const isUtHash = (hash: string) => /^#\/?ut(\/|\?|$)/.test(hash)
export const isUtResetHash = (hash: string) => /^#\/?ut\/reset(\?|$)/.test(hash)

/** 모르는 화면이면 null (호출한 쪽이 업무 현황으로 바로잡는다) */
export const parseUtHash = (hash: string): UtRoute | null => {
  const [path, query = ''] = hash.replace(/^#\/?ut\/?/, '').split('?')
  const screen = (path || 'home') as UtScreen
  if (!SCREENS.includes(screen)) return null
  const params = new URLSearchParams(query)
  const route: UtRoute = { screen }
  for (const key of PARAMS) { const value = params.get(key); if (value) route[key] = value }
  const from = params.get('from') as UtFrom | null
  if (from && UT_FROM_KEYS.includes(from)) route.from = from
  return route
}

export const formatUtHash = (route: UtRoute) => {
  const params = new URLSearchParams()
  for (const key of PARAMS) { const value = route[key]; if (value) params.set(key, value) }
  if (route.from) params.set('from', route.from)
  const query = params.toString()
  return `#/ut/${route.screen}${query ? `?${query}` : ''}`
}

/** 뒤로 갈 기록이 없을 때(주소로 바로 연 경우) 돌아갈 곳 */
export const fallbackRoute = (route: UtRoute): UtRoute => {
  const project = route.projectId
  switch (route.from) {
    case 'home': return { screen: 'home' }
    case 'projects': return { screen: 'projects' }
    case 'requests': return { screen: 'requests' }
    case 'billing': return { screen: 'billing', ...(route.tab ? { tab: route.tab } : {}) }
    case 'agreements': return { screen: 'agreements' }
    case 'opportunities': return route.opportunityId ? { screen: 'opportunities', opportunityId: route.opportunityId } : { screen: 'opportunities' }
    case 'project-overview': return project ? { screen: 'projects', projectId: project, tab: 'overview' } : { screen: 'projects' }
    case 'project-requests': return project ? { screen: 'projects', projectId: project, tab: 'requests' } : { screen: 'projects' }
    case 'project-work': return project ? { screen: 'projects', projectId: project, tab: 'work' } : { screen: 'projects' }
  }
  if (route.screen === 'requests' && route.requestId) return { screen: 'requests' }
  if (route.screen === 'projects' && route.projectId) return { screen: 'projects' }
  if (route.screen === 'opportunities' && route.opportunityId) return { screen: 'opportunities' }
  return { screen: 'home' }
}
