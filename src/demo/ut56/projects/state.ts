import { createContext, useContext } from 'react'
import type { UtProjectTab, UtRequest, UtRoute, UtSnapshot } from '../contract'
import { emptyFilter, type ListFilter, type ListSort, type ProjectView, type RequestFilter, type WorkSort } from './model'
import type { WorkScope } from './data'
import type { ProjectAccess, ProjectRecords } from './source'
import type { ExecutionState } from './execution'

export type ListView = 'basic' | 'revenue'
/** 탭 사이 이동에서 돌아갈 곳. 주소의 from 키로 담을 수 없는 프로젝트 내부 출처만 여기에 둔다 */
export type DetailOrigin = 'list-revenue' | UtProjectTab
export type ProjectsMemory = {
  /** beforeHome: 업무 현황에서 연 조건을 적용하기 전의 보기·조건. 다른 경로로 다시 열면 되돌린다 */
  list: { view: ListView; filter: ListFilter; sort: ListSort; focusId?: string; beforeHome?: { view: ListView; filter: ListFilter } }
  detail: {
    origin?: DetailOrigin
    originItemId?: string
    requestFilter: RequestFilter
    requestQuery: string
    focusId?: string
    scrollTop?: number
    workView: 'recent' | 'all'
    workScope: WorkScope
    workSort: WorkSort
    workPage: number
  }
}
export const MEMORY_KEY = 'projects.memory'
export const initialMemory = (): ProjectsMemory => ({
  list: { view: 'basic', filter: emptyFilter, sort: 'name' },
  detail: { requestFilter: 'all', requestQuery: '', workView: 'recent', workScope: 'base', workSort: 'latest', workPage: 1 },
})

export type ProjectsContext = {
  route: UtRoute
  snapshot: UtSnapshot
  projects: ProjectView[]
  requests: UtRequest[]
  /** 주소의 프로젝트 기록. 프로젝트가 없으면 빈 기록 */
  records: ProjectRecords
  access: ProjectAccess
  /** 실행 항목 진행 상태와 그 저장 */
  execution: ExecutionState
  setExecution: (patch: { assignee?: string; task?: string }) => void
  memory: ProjectsMemory
  update: (patch: (memory: ProjectsMemory) => ProjectsMemory) => void
  go: (next: Omit<UtRoute, 'screen'> & { screen?: UtRoute['screen'] }, options?: { replace?: boolean }) => void
  back: () => void
  openRequest: (requestId: string, itemId?: string) => void
  setFavorite: (projectId: string, favorite: boolean) => void
  faults: string[]
  retry: (fault: string) => void
  retrying: string | null
  scroller: () => HTMLElement | null
}
export const Ctx = createContext<ProjectsContext | null>(null)
export const useProjects = () => {
  const value = useContext(Ctx)
  if (!value) throw new Error('UtProjects context missing')
  return value
}
