/* UT(56) 진입점 — #/ut/… 주소에서만 그린다. 로그인·실서비스 화면과 상태를 공유하지 않는다 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { UT_SHELL_RAIL_KEY, utRequestStatus, type UtRoute, type UtScreenProps } from './contract'
import { fallbackRoute, formatUtHash, isUtHash, isUtResetHash, parseUtHash } from './route'
import { useUtStore } from './store'
import { UtShell } from './UtShell'
import { UtHome } from './home'
import { UtProjects } from './projects'
import { UtRequests } from './requests'
import { estimateCrumb } from './requests/estimate/model'
import { UtOpportunities } from './opportunities'
import { UtAgreements } from './agreements'
import { UtBilling } from './billing'
import { track } from '../../shared/lib/analytics'

const readRoute = () => parseUtHash(window.location.hash)
const depthOf = () => Number((window.history.state as { ut56Depth?: number } | null)?.ut56Depth || 0)

export function UtApp() {
  const { snapshot, dispatch } = useUtStore()
  const [route, setRoute] = useState<UtRoute>(() => readRoute() || { screen: 'home' })
  const [resetting, setResetting] = useState(() => isUtResetHash(window.location.hash))
  // 사용 분석: UT 화면 이름만 보낸다 (app_area=ut 로 실서비스와 나뉜다)
  useEffect(() => { track('screen_viewed', { screen: route.screen }) }, [route.screen])

  const navigate = useCallback<UtScreenProps['navigate']>((next, options) => {
    const hash = formatUtHash(next)
    if (options?.replace) window.history.replaceState(window.history.state, '', hash)
    else if (hash !== window.location.hash) window.history.pushState({ ut56Depth: depthOf() + 1 }, '', hash)
    setRoute(next)
    setResetting(false)
  }, [])
  const back = useCallback(() => {
    if (depthOf() > 0) window.history.back()
    else navigate(fallbackRoute(readRoute() || { screen: 'home' }), { replace: true })
  }, [navigate])

  useEffect(() => {
    const sync = () => {
      // UT 밖 주소로 나가는 중이면 App이 기존 화면으로 바꾼다 (주소를 되돌리지 않는다)
      if (!isUtHash(window.location.hash)) return
      if (isUtResetHash(window.location.hash)) { setResetting(true); return }
      const next = readRoute()
      if (next) { setRoute(next); setResetting(false) } else navigate({ screen: 'home' }, { replace: true })
    }
    sync()
    window.addEventListener('popstate', sync)
    window.addEventListener('hashchange', sync)
    return () => { window.removeEventListener('popstate', sync); window.removeEventListener('hashchange', sync) }
  }, [navigate])

  const reset = useCallback(() => {
    dispatch({ type: 'reset' })
    try { localStorage.removeItem('ut56.sidebar.collapsed') } catch { /* 저장소를 못 써도 초기화는 계속한다 */ }
    window.history.replaceState(null, '', formatUtHash({ screen: 'home' }))
    setRoute({ screen: 'home' })
    setResetting(false)
    window.scrollTo(0, 0)
  }, [dispatch])

  // 진행자용 초기화: #/ut/reset 주소 또는 Alt+Shift+0
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.altKey && event.shiftKey && event.code === 'Digit0') { event.preventDefault(); setResetting(true) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const project = route.projectId ? snapshot.projects.find((item) => item.id === route.projectId) : undefined
  const request = route.requestId ? snapshot.requests.find((item) => item.id === route.requestId) : undefined
  const crumbs = useMemo(() => {
    if (route.screen === 'requests') {
      const owner = request ? snapshot.projects.find((item) => item.id === request.projectId) : undefined
      return request ? ['요청 분석', ...(owner ? [owner.name] : []), estimateCrumb(route) || request.id] : []
    }
    return []
  }, [route, request, snapshot.projects])
  useEffect(() => {
    const title = estimateCrumb(route) || (route.screen === 'home' ? '업무 현황' : route.screen === 'projects' ? project?.name || '프로젝트' : route.screen === 'opportunities' ? '제안 기회' : route.screen === 'agreements' ? '제안·합의' : route.screen === 'billing' ? '청구' : request ? `${request.id} ${request.title}` : '요청 분석')
    document.title = `${title} | Ziper`
  }, [route, project, request])

  const needsMe = snapshot.requests.filter((item) => utRequestStatus(item) === 'needs-me').length
  const props: UtScreenProps = { route, snapshot, navigate, dispatch, back }

  return <UtShell active={route.screen} crumbs={crumbs} requestCount={needsMe} onMenu={(screen) => navigate({ screen })}
    flags={snapshot.local} onFlag={(key, value) => dispatch({ type: 'setLocal', key, value })}
    forceRail={route.screen === 'requests' && snapshot.local[UT_SHELL_RAIL_KEY] === true}
    resetOpen={resetting} onReset={reset} onResetCancel={() => { if (isUtResetHash(window.location.hash)) navigate(route, { replace: true }); else setResetting(false) }}>
    {route.screen === 'home' && <UtHome {...props} />}
    {route.screen === 'projects' && <UtProjects {...props} />}
    {route.screen === 'requests' && <UtRequests {...props} />}
    {route.screen === 'opportunities' && <UtOpportunities {...props} />}
    {route.screen === 'agreements' && <UtAgreements {...props} />}
    {route.screen === 'billing' && <UtBilling {...props} />}
  </UtShell>
}
