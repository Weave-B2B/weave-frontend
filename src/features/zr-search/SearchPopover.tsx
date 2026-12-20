/* GNB 검색 열림 (G1 입력 전 · 최근 찾은 항목, G2 입력 · 종류별 상위 결과). Enter = 결과 전체 보기(G7), ↑↓ 이동, Esc 닫기 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Folder, Inbox, Search } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import { KIND_LABEL, openHit, openSearchResults, readRecent, searchProjects, searchRequests, type Hit, type HitKind } from './search'

const ICON: Record<HitKind, typeof Inbox> = { request: Inbox, project: Folder, document: FileText }
const TOP = 3

export function SearchPopover({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('')
  const [state, setState] = useState<{ status: 'idle' } | { status: 'loading' } | { status: 'ready'; requests: Hit[]; projects: Hit[] } | { status: 'error'; message: string }>({ status: 'idle' })
  const [cursor, setCursor] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const recent = useMemo(() => readRecent(), [])

  useEffect(() => {
    const close = (event: PointerEvent) => { const t = event.target as Element | null; if (!ref.current?.contains(t) && !t?.closest?.('[data-search-trigger]')) onClose() }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [onClose])
  useEffect(() => {
    if (!q.trim()) { setState({ status: 'idle' }); return }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setState({ status: 'loading' })
      Promise.all([searchRequests(q, controller.signal), searchProjects(q, controller.signal)])
        .then(([requests, projects]) => { if (!controller.signal.aborted) { setState({ status: 'ready', requests, projects: projects.hits }); setCursor(0) } })
        .catch((error) => { if (!controller.signal.aborted) setState({ status: 'error', message: errorMessage(error) }) })
    }, 300)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [q])

  const groups: [HitKind, Hit[], number][] = state.status === 'ready' ? ([['request', state.requests.slice(0, TOP), state.requests.length], ['project', state.projects.slice(0, TOP), state.projects.length]] as [HitKind, Hit[], number][]).filter(([, hits]) => hits.length) : []
  const flat = q.trim() ? groups.flatMap(([, hits]) => hits) : recent
  const total = state.status === 'ready' ? state.requests.length + state.projects.length : 0
  const go = (hit: Hit) => { onClose(); openHit(hit) }
  const onKey = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); onClose() }
    else if (event.key === 'ArrowDown') { event.preventDefault(); setCursor((c) => Math.min(c + 1, Math.max(flat.length - 1, 0))) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setCursor((c) => Math.max(c - 1, 0)) }
    else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      if (q.trim()) { onClose(); openSearchResults(q) } else if (flat[cursor]) go(flat[cursor])
    }
  }
  const row = (hit: Hit, index: number) => { const Icon = ICON[hit.kind]; return <button key={`${hit.kind}:${hit.id}`} type="button" role="option" aria-selected={index === cursor}
    className={`zr-search-hit${index === cursor ? ' on' : ''}`} onMouseEnter={() => setCursor(index)} onClick={() => go(hit)}>
    <Icon size={16} strokeWidth={1.5} aria-hidden="true" /><span><strong>{hit.title}</strong><small>{KIND_LABEL[hit.kind]} · {hit.sub}</small></span>
  </button> }
  let index = 0
  return <div ref={ref} className="zr-search-pop" role="dialog" aria-label="전체 검색">
    <label className="zr-search-field"><Search size={16} strokeWidth={1.5} aria-hidden="true" />
      <input autoFocus value={q} placeholder="프로젝트·요청·기회·문서 찾기" aria-label="프로젝트·요청·기회·문서 찾기" role="combobox" aria-expanded={flat.length > 0} aria-controls="zr-search-list" onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} />
      <kbd>Esc</kbd></label>
    <div id="zr-search-list" role="listbox" aria-label="검색 결과" className="zr-search-list">
      {!q.trim() ? (recent.length ? <><p className="zr-search-group">최근 찾은 항목</p>{recent.map((hit) => row(hit, index++))}</> : null)
        : state.status === 'loading' || state.status === 'idle' ? <p className="zr-search-empty" role="status">찾는 중이에요</p>
        : state.status === 'error' ? <p className="zr-search-empty" role="alert">찾지 못했어요. {state.message}</p>
        : !groups.length ? <p className="zr-search-empty" role="status">요청·프로젝트에서 찾은 결과가 없어요. Enter로 문서까지 찾아봐요.</p>
        : groups.map(([kind, hits, count]) => <div key={kind}><p className="zr-search-group">{KIND_LABEL[kind]} {count}</p>{hits.map((hit) => row(hit, index++))}</div>)}
    </div>
    <p className="zr-search-foot">{q.trim() ? <>Enter &lsquo;{q.trim()}&rsquo; 결과 전체 보기{state.status === 'ready' ? ` ${total}건` : ''} · 볼 수 있는 결과만 보여요 · ↑↓ 이동 · Esc 닫기</> : '프로젝트·요청·문서에서 찾아요. 볼 수 있는 항목만 보여요 · 제안 기회는 준비 중'}</p>
  </div>
}
