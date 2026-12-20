import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { utFlag, type UtScreenProps } from '../contract'
import { toProjectView } from './model'
import { Ctx, initialMemory, MEMORY_KEY, type ProjectsContext, type ProjectsMemory } from './state'
import { ProjectList } from './ProjectList'
import { ProjectDetail } from './ProjectDetail'
import { projectSource } from './source'
import { EXECUTION_KEY, executionState, storedExecution } from './execution'

/** 진행자 시험용 실패 상황: 주소 앞부분의 ?utFault=work,budget,requests,work-scope */
const readFaults = () => new URLSearchParams(window.location.search).get('utFault')?.split(',').filter(Boolean) || []
/** 진행자 시험용 상태: ?utState=agreed(합의 기록됨),cost(원가 권한 있음) */
const readStates = () => new URLSearchParams(window.location.search).get('utState')?.split(',') || []

export function UtProjects({ route, snapshot, navigate, dispatch, back }: UtScreenProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const saved = snapshot.local[MEMORY_KEY] as ProjectsMemory | undefined
  const memory = useMemo(() => saved ? { list: { ...initialMemory().list, ...saved.list }, detail: { ...initialMemory().detail, ...saved.detail } } : initialMemory(), [saved])
  const memoryRef = useRef(memory)
  memoryRef.current = memory
  const [cleared, setCleared] = useState<string[]>([])
  const [retrying, setRetrying] = useState<string | null>(null)
  const workLogFail = utFlag(snapshot, 'facilitator.workLogFail')
  useEffect(() => { if (workLogFail) setCleared((current) => current.filter((fault) => fault !== 'work')) }, [workLogFail])
  const faults = useMemo(() => [...readFaults(), ...(workLogFail ? ['work'] : [])].filter((fault) => !cleared.includes(fault)), [cleared, workLogFail])

  const update = useCallback((patch: (current: ProjectsMemory) => ProjectsMemory) => {
    const next = patch(memoryRef.current)
    memoryRef.current = next
    dispatch({ type: 'setLocal', key: MEMORY_KEY, value: next })
  }, [dispatch])

  const go = useCallback<ProjectsContext['go']>((next, options) => {
    const { screen = 'projects', ...rest } = next
    navigate({ screen, ...rest }, options)
  }, [navigate])

  const openRequest = useCallback((requestId: string, itemId?: string) => {
    const scrollTop = scrollRef.current?.scrollTop
    update((current) => ({ ...current, detail: { ...current.detail, focusId: requestId, scrollTop } }))
    dispatch({ type: 'saveReturn', key: 'projects', state: { projectId: route.projectId, tab: route.tab || 'overview', focusId: requestId, scrollTop } })
    navigate({ screen: 'requests', projectId: route.projectId, requestId, itemId, from: route.tab === 'requests' ? 'project-requests' : route.tab === 'work' ? 'project-work' : 'project-overview' })
  }, [dispatch, navigate, route.projectId, route.tab, update])

  const retry = useCallback((fault: string) => {
    setRetrying(fault)
    setTimeout(() => { setCleared((current) => [...current, fault]); setRetrying(null) }, 500)
  }, [])

  // 요청 화면에서 돌아오면 떠날 때의 스크롤 위치로 한 번만 되돌린다
  useEffect(() => {
    const saved = snapshot.returnState.projects as { projectId?: string; tab?: string; scrollTop?: number } | undefined
    if (!saved) return
    if (saved.projectId === route.projectId && (saved.tab || 'overview') === (route.tab || 'overview') && saved.scrollTop !== undefined)
      requestAnimationFrame(() => { if (scrollRef.current) scrollRef.current.scrollTop = saved.scrollTop! })
    dispatch({ type: 'clearReturn', key: 'projects' })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const context: ProjectsContext = {
    route, snapshot, memory, update, go, back, openRequest, faults, retry, retrying,
    projects: useMemo(() => snapshot.projects.map(toProjectView), [snapshot.projects]),
    requests: snapshot.requests,
    records: projectSource.records(route.projectId || ''),
    execution: { ...executionState(snapshot), agreed: storedExecution(snapshot).agreed || readStates().includes('agreed') },
    access: projectSource.access(route.projectId || '', readStates().includes('cost')),
    setExecution: (patch) => dispatch({ type: 'setLocal', key: EXECUTION_KEY, value: { ...storedExecution(snapshot), agreed: readStates().includes('agreed') || undefined, ...patch } }),
    setFavorite: (projectId, favorite) => dispatch({ type: 'setFavorite', projectId, favorite }),
    scroller: () => scrollRef.current,
  }

  return <Ctx.Provider value={context}>
    <section className="ut-workspace">
      <div className="ut-scroll" ref={scrollRef}>
        <div className="ut-page">{route.projectId ? <ProjectDetail key={route.projectId} /> : <ProjectList />}</div>
      </div>
    </section>
  </Ctx.Provider>
}
