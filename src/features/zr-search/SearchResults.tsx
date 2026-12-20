/* 검색 결과 전체 (G7) · 결과 없음 (G7e). 검색어·선택한 종류는 이 탭에 기억해 원본을 연 뒤 뒤로 가면 그대로 돌아온다.
 * 제안 기회는 서버가 없어 '준비 중'으로 표시하고 0건과 섞지 않는다 */
import { useEffect, useState } from 'react'
import { errorMessage } from '../../shared/api/client'
import { ZrPage } from '../../layouts/ZrPage'
import { UtButton, UtState } from '../../demo/ut56/ui'
import { KIND_LABEL, openHit, readLastSearch, saveLastSearch, searchDocuments, searchProjects, searchRequests, type Hit, type SearchTab } from './search'

type Load = { status: 'loading' } | { status: 'ready'; requests: Hit[]; projects: Hit[]; documents: Hit[]; docFailed: string[]; projectTotal: number } | { status: 'error'; message: string }
const TONE: Record<Hit['kind'], string> = { request: 'brand', document: 'neutral', project: 'neutral' }

export function SearchResults({ onBack, onSearch }: { onBack: () => void; onSearch: () => void }) {
  const [{ q, tab }, setLast] = useState(readLastSearch)
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  // 다른 곳에서 새로 찾으면(같은 화면에서 GNB 검색 Enter) 다시 읽는다
  useEffect(() => { const sync = () => setLast(readLastSearch()); window.addEventListener('hashchange', sync); window.addEventListener('zr-search', sync); return () => { window.removeEventListener('hashchange', sync); window.removeEventListener('zr-search', sync) } }, [])
  useEffect(() => {
    if (!q.trim()) return
    const controller = new AbortController()
    setLoad({ status: 'loading' })
    void (async () => {
      const [requests, projects] = await Promise.all([searchRequests(q, controller.signal), searchProjects(q, controller.signal)])
      const docs = await searchDocuments(q, projects.projects, controller.signal)
      if (!controller.signal.aborted) setLoad({ status: 'ready', requests, projects: projects.hits, documents: docs.hits, docFailed: docs.failed, projectTotal: projects.total })
    })().catch((error) => { if (!controller.signal.aborted) setLoad({ status: 'error', message: errorMessage(error) }) })
    return () => controller.abort()
  }, [q, attempt])
  const pick = (next: SearchTab) => { saveLastSearch(q, next); setLast({ q, tab: next }) }
  const clear = () => { saveLastSearch('', 'all'); setLast({ q: '', tab: 'all' }); onSearch() }

  const ready = load.status === 'ready' ? load : null
  const all = ready ? [...ready.requests, ...ready.documents, ...ready.projects] : []
  const counts = { all: all.length, request: ready?.requests.length ?? 0, document: ready?.documents.length ?? 0, project: ready?.projects.length ?? 0 }
  const shown = tab === 'all' ? all : tab === 'opportunity' ? [] : all.filter((h) => h.kind === tab)
  const chips: [SearchTab, string][] = [['all', `전체 ${counts.all}`], ['request', `요청 ${counts.request}`], ['opportunity', '제안 기회 준비 중'], ['document', `문서 ${counts.document}`], ['project', `프로젝트 ${counts.project}`]]

  return <ZrPage onBack={onBack} className="zr-search-page">
    {!q.trim() ? <UtState kind="empty" title="찾을 말을 입력해 주세요" description="위쪽 검색에서 프로젝트·요청·문서를 찾을 수 있어요." action={<UtButton variant="secondary" size="sm" onClick={onSearch}>검색 열기</UtButton>} />
      : <>
        <header className="ut-page-header"><div>
          <h1 className="ut-page-title">&lsquo;{q}&rsquo; 검색 결과</h1>
          <p className="ut-page-desc">{ready ? `${counts.all}건 · 볼 수 있는 프로젝트 ${ready.projectTotal}개에서 찾았어요` : load.status === 'loading' ? '찾는 중이에요' : ''}</p>
        </div></header>
        <div className="zr-search-chips" role="tablist" aria-label="결과 종류">
          {chips.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} disabled={!ready} onClick={() => pick(id)}>{label}</button>)}
        </div>
        {ready && ready.docFailed.length > 0 && <p className="zr-search-note" role="status">{ready.docFailed.slice(0, 3).join(', ')}{ready.docFailed.length > 3 ? ` 외 ${ready.docFailed.length - 3}개` : ''} 프로젝트의 문서를 불러오지 못했어요. 보이는 문서는 불러온 것만이에요.</p>}
        {load.status === 'loading' ? <UtState kind="loading" title="찾는 중이에요" />
          : load.status === 'error' ? <UtState kind="error" title="검색하지 못했어요" description={load.message} action={<UtButton variant="secondary" size="sm" onClick={() => setAttempt((n) => n + 1)}>다시 시도</UtButton>} />
          : tab === 'opportunity' ? <UtState kind="empty" title="제안 기회 검색은 준비 중이에요" description="제안 기회를 저장하는 서버 기능이 아직 없어요. 0건이라는 뜻은 아니에요." />
          : !shown.length ? <UtState kind="empty" title="찾는 결과가 없어요" description="다른 낱말로 찾거나, 볼 수 없는 프로젝트의 항목은 결과에 나오지 않아요" action={<UtButton variant="secondary" size="sm" onClick={clear}>검색어 지우기</UtButton>} />
          : <><ul className="zr-search-results" aria-label="검색 결과">
            {shown.map((hit) => <li key={`${hit.kind}:${hit.id}`}>
              <span className={`ut-badge ${TONE[hit.kind]}`}>{KIND_LABEL[hit.kind]}</span>
              <button type="button" className="zr-search-result" onClick={() => openHit(hit)}><strong>{hit.title}</strong><small>{hit.sub}</small></button>
              <button type="button" className="zr-search-open" onClick={() => openHit(hit)} aria-label={`${hit.title} 열기`}>열기</button>
            </li>)}
          </ul><p className="zr-search-note">원본을 연 뒤 뒤로 가면 이 결과와 검색어, 선택한 종류로 돌아와요</p></>}
      </>}
  </ZrPage>
}
