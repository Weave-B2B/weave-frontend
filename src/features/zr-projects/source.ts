/* 새 디자인 프로젝트 화면의 데이터 입구 (실서비스). 기존 프로젝트 API만 부르고, 실패나 미지원 값을 예시 값으로 채우지 않는다 */
import { exportProjects, getCustomers, getProjectList, setProjectFavorite, type ProjectListResponse, type ProjectListSort, type ProjectListTab } from '../projects/api/projects'

export type LiveListQuery = { tab: ProjectListTab; mine: boolean; keyword: string; customer: string; sort: ProjectListSort; page: number }
export const LIST_PAGE_SIZE = 20
export const initialListQuery: LiveListQuery = { tab: 'IN_PROGRESS', mine: false, keyword: '', customer: '', sort: 'RECENTLY_VIEWED', page: 0 }

export const liveProjectSource = {
  list: (query: LiveListQuery, signal?: AbortSignal): Promise<ProjectListResponse> => getProjectList({
    scope: query.mine ? 'MINE' : 'ALL', tab: query.tab, keyword: query.keyword.trim() || undefined, customerName: query.customer || undefined,
    sort: query.sort, page: query.page, size: LIST_PAGE_SIZE,
  }, signal),
  customers: (mine: boolean, signal?: AbortSignal) => getCustomers(mine ? 'MINE' : 'ALL', signal).then((response) => response.customers),
  setFavorite: setProjectFavorite,
  exportCsv: (query: LiveListQuery) => exportProjects({ scope: query.mine ? 'MINE' : 'ALL', tab: query.tab, keyword: query.keyword.trim() || undefined, customerName: query.customer || undefined, sort: query.sort }),
}
