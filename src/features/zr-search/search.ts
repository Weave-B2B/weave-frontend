/* 전체 검색 (Figma ZR 04 G1·G2·G7·G7e). 전역 검색 API가 없어 기존 API로 찾는다:
 * 요청 = 워크스페이스 변경 요청 목록(서버 keyword 검색), 프로젝트 = 프로젝트 목록(이름·고객사), 문서 = 프로젝트별 문서 목록(결과 화면에서만, 제목).
 * 제안 기회는 서버가 없어 찾지 않고 '준비 중'으로 따로 표시한다. 0건과 섞지 않는다. 볼 수 있는 항목은 서버 권한 그대로다. */
import { listProjects, type ProjectListItem } from '../projects/api/projects'
import { listWorkspaceRequests } from '../requests/api/changeRequests'
import { listDocuments } from '../documents/api/documents'
import { inboxStatusLabel } from '../zr-request-analysis/LiveInbox'

export type HitKind = 'request' | 'project' | 'document'
export type Hit = { kind: HitKind; id: string; projectId: string; title: string; sub: string }
export const KIND_LABEL: Record<HitKind | 'opportunity', string> = { request: '요청', opportunity: '제안 기회', document: '문서', project: '프로젝트' }

const norm = (value: string) => value.trim().toLowerCase()
export const matchesProject = (p: Pick<ProjectListItem, 'projectName' | 'customerName'>, q: string) =>
  `${p.projectName} ${p.customerName || ''}`.toLowerCase().includes(norm(q))

export async function searchRequests(q: string, signal?: AbortSignal): Promise<Hit[]> {
  const items = await listWorkspaceRequests({ keyword: q.trim() }, signal)
  return items.map(({ request: r, projectName }) => ({ kind: 'request' as const, id: r.changeRequestId, projectId: r.projectId,
    title: `${r.crNumber} ${r.aiTitle || r.title}`, sub: [projectName || '프로젝트', inboxStatusLabel(r)].join(' · ') }))
}

export async function searchProjects(q: string, signal?: AbortSignal): Promise<{ hits: Hit[]; total: number; projects: ProjectListItem[] }> {
  const projects = await listProjects(signal)
  return { total: projects.length, projects, hits: projects.filter((p) => matchesProject(p, q))
    .map((p) => ({ kind: 'project' as const, id: p.projectId, projectId: p.projectId, title: p.projectName, sub: p.customerName || '고객사 미지정' })) }
}

/** 프로젝트별 문서 목록에서 제목·코드로 찾는다. 한꺼번에 4개 프로젝트씩. 실패한 프로젝트 이름을 돌려준다 */
export async function searchDocuments(q: string, projects: ProjectListItem[], signal?: AbortSignal): Promise<{ hits: Hit[]; failed: string[] }> {
  const key = norm(q)
  const hits: Hit[] = []
  const failed: string[] = []
  for (let i = 0; i < projects.length; i += 4) {
    if (signal?.aborted) break
    await Promise.all(projects.slice(i, i + 4).map(async (p) => {
      try {
        const docs = await listDocuments(p.projectId)
        for (const d of docs) if (`${d.documentTitle} ${d.documentCode}`.toLowerCase().includes(key)) hits.push({ kind: 'document', id: d.documentId, projectId: p.projectId,
          title: `${d.documentTitle}${d.latestVersion ? ` v${d.latestVersion.documentVersionNo}` : ''}`, sub: [p.projectName, d.includedInCurrentBaseline ? '현재 기준선' : '문서함'].join(' · ') })
      } catch { failed.push(p.projectName) }
    }))
  }
  return { hits, failed }
}

/* 최근 찾은 항목: 이 탭에서만 기억한다 (sessionStorage, 5개) */
const RECENT_KEY = 'zr.search.recent.v1'
export const readRecent = (): Hit[] => {
  try { const value = JSON.parse(window.sessionStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(value) ? value.filter((h) => h && typeof h.id === 'string' && typeof h.title === 'string').slice(0, 5) : [] } catch { return [] }
}
export const rememberHit = (hit: Hit) => {
  try { window.sessionStorage.setItem(RECENT_KEY, JSON.stringify([hit, ...readRecent().filter((h) => !(h.kind === hit.kind && h.id === hit.id))].slice(0, 5))) } catch { /* 기억 못 해도 이동은 한다 */ }
}

/** 결과 열기: 요청은 요청 분석, 프로젝트는 상세, 문서는 프로젝트 문서·기준선 탭 */
export const hitHash = (hit: Hit) => hit.kind === 'request'
  ? `/ai-analysis?project=${encodeURIComponent(hit.projectId)}&request=${encodeURIComponent(hit.id)}`
  : hit.kind === 'project' ? `/project?project=${encodeURIComponent(hit.id)}` : `/project?project=${encodeURIComponent(hit.projectId)}&tab=docs`
export const openHit = (hit: Hit) => { rememberHit(hit); window.location.hash = hitHash(hit) }
/* 검색어는 주소에 넣지 않는다 (주소에 원문·개인정보를 남기지 않음). 결과 화면의 검색어·종류는 이 탭에 기억해 뒤로 가기로 돌아온다 */
const LAST_KEY = 'zr.search.last.v1'
export type SearchTab = 'all' | HitKind | 'opportunity'
export const readLastSearch = (): { q: string; tab: SearchTab } => {
  try { const v = JSON.parse(window.sessionStorage.getItem(LAST_KEY) || '{}'); return { q: typeof v.q === 'string' ? v.q : '', tab: ['all', 'request', 'opportunity', 'document', 'project'].includes(v.tab) ? v.tab : 'all' } } catch { return { q: '', tab: 'all' } }
}
export const saveLastSearch = (q: string, tab: SearchTab) => { try { window.sessionStorage.setItem(LAST_KEY, JSON.stringify({ q, tab })) } catch { /* 기억 못 해도 검색은 한다 */ } }
export const openSearchResults = (q: string) => { saveLastSearch(q.trim(), 'all'); if (window.location.hash === '#/search') window.dispatchEvent(new Event('zr-search')); else window.location.hash = '/search' }
