import { DocumentProtection } from '../protection/Protection'
import { Fragment, useCallback, useEffect, useState } from 'react'
import { FileText, Trash2, LayoutGrid, List, Search } from 'lucide-react'
import type { TrashDocument } from './api/documents'
import type { ProcessingStatusView } from './api/baselineDocs'
import { errorMessage } from '../../shared/api/client'
import { Modal } from '../../components/Modal'
import { aiState, baselineLabel, type Doc, dot, type Group, groupOf, groups, matchDoc, roleLabel, type Snapshot, type Source, type Version } from './baselineDocsModel'
import { Back, Example, Pill, useOnce } from './baselineDocsParts'
import { pendingOrder } from './autoRegisterLogic'
import { RecentReviews } from './DocumentReview'

/* 문서 / 보관함 */
const PAGE_SIZE = 10
export function ArchiveView({ data, source, canJudge, onRegister, onTrash, onDetail, onPreview: openPreview, onPreviewVersion, onReindexed, onDelete, onStop }: {
  data: Snapshot; source: Source; canJudge: boolean; onRegister: () => void; onTrash: () => void; onDetail: (id: string) => void; onPreview: (doc: Doc) => void
  onPreviewVersion: (doc: Doc, version: Version) => void; onReindexed: () => void; onDelete: (docs: Doc[]) => void; onStop: (docs: Doc[]) => void
}) {
  // 미리보기도 '열어 봄'으로 보고 배지를 지운다
  const onPreview = (x: Doc) => { openPreview(x); if (x.badge && x.latestVersionId) void source.markSeen(x.documentId, x.latestVersionId).then(onReindexed).catch(() => undefined) }
  // 버전이 여러 개인 문서는 펼쳐서 올라간 모든 버전(파일)을 본다
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [versionsOf, setVersionsOf] = useState<Record<string, Version[] | 'error'>>({})
  const expand = (x: Doc) => {
    setExpanded((s) => { const n = new Set(s); if (n.has(x.documentId)) n.delete(x.documentId); else n.add(x.documentId); return n })
    if (!versionsOf[x.documentId]) source.versions(x.documentId).then((v) => setVersionsOf((m) => ({ ...m, [x.documentId]: v }))).catch(() => setVersionsOf((m) => ({ ...m, [x.documentId]: 'error' })))
  }
  const allOpen = data.docs.length > 0 && data.docs.filter((x) => x.versionCount > 1).every((x) => expanded.has(x.documentId))
  const toggleAllVersions = () => {
    if (allOpen) setExpanded(new Set()); else data.docs.filter((x) => x.versionCount > 1).forEach((x) => { if (!expanded.has(x.documentId)) expand(x) })
  }
  const [query, setQuery] = useState('')
  // 목록에서 문서를 골라 삭제하거나, 고른 것 중 AI 처리가 끝나지 않은 문서를 다시 색인(추출 실패)·중단(대기)한다 (#59). 다시 색인은 최신 버전을 요청한다
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [onlyFailed, setOnlyFailed] = useState(false)
  // 새로 올라온 문서만 보기 — 내가 아직 안 본 최근 7일 안의 문서 (NEW·새 버전 배지, 설계 6.3)
  const [onlyNew, setOnlyNew] = useState(false)
  const newDocs = data.docs.filter((x) => x.badge)
  const [reindexing, setReindexing] = useState(false)
  const [reindexResults, setReindexResults] = useState<{ title: string; ok: boolean; message: string }[]>([])
  const failedDocs = data.docs.filter((x) => x.processing === 'FAILED' && x.latestVersionId)
  const incomplete = (x: Doc) => !!x.latestVersionId && x.type !== 'IMPACT_WORKBOOK' && x.processing !== 'READY' && x.processing !== 'STORED'
  const pickedAll = data.docs.filter((x) => picked.has(x.documentId))
  const pickedDocs = pickedAll.filter(incomplete)                       // 다시 색인 대상
  const pickedPending = pickedDocs.filter((x) => x.processing === 'PENDING')  // 중단 대상
  const pickedFailed = pickedDocs.filter((x) => x.processing === 'FAILED')    // 다시 색인 대상
  const pickedInBaseline = pickedAll.filter((x) => x.inBaseline)        // 이 문서가 있으면 삭제할 수 없다
  const deleteHint = !canJudge ? '문서 삭제는 이 프로젝트의 PM만 할 수 있어요.' : !pickedAll.length ? '목록에서 삭제할 문서를 선택해 주세요.'
    : pickedPending.length ? '처리 대기 중인 문서는 먼저 중단한 뒤 삭제할 수 있어요.'
    : pickedInBaseline.length ? `현재 기준선에 포함된 문서는 삭제할 수 없어요. 기준선에서 먼저 빼 주세요: ${pickedInBaseline.map((x) => x.title).join(', ')}` : undefined
  const allPicked = (list: Doc[]) => !!list.length && list.every((x) => picked.has(x.documentId))
  const pickAll = (list: Doc[], on: boolean) => setPicked((cur) => { const next = new Set(cur); list.forEach((x) => on ? next.add(x.documentId) : next.delete(x.documentId)); return next })
  const togglePick = (id: string) => setPicked((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const once = useOnce()
  const reindex = () => once(async () => {
    setReindexing(true); setReindexResults([])
    const out: { title: string; ok: boolean; message: string }[] = []
    for (const x of pickedFailed) {
      try { await source.retryIndex(x.documentId, x.latestVersionId!); out.push({ title: x.title, ok: true, message: '다시 색인을 요청했어요.' }) }
      catch (e) {
        const notRetryable = e instanceof Error && /NOT_RETRYABLE/.test(errorMessage(e))
        out.push({ title: x.title, ok: false, message: notRetryable ? '같은 파일로는 다시 해도 실패해요. 파일을 고쳐 새 버전으로 올려 주세요.' : errorMessage(e) })
      }
    }
    setReindexResults(out); setReindexing(false)
    setPicked((cur) => { const next = new Set(cur); out.forEach((r, i) => { if (r.ok) next.delete(pickedFailed[i].documentId) }); return next })
    if (out.some((r) => r.ok)) onReindexed()
  })
  const [group, setGroup] = useState<Group | '전체'>('전체')
  const [scope, setScope] = useState<'all' | 'in'>('all')
  const [grid, setGrid] = useState(false)
  const [page, setPage] = useState(0)
  // 색인 대기 순서 — 많이 올리면 작업 서버가 차례로 읽느라 오래 걸려서, 고장이 아니라 기다리는 중임을 알린다
  const order = pendingOrder(data.docs)
  const waitingCount = Object.keys(order).length
  const aiLabel = (x: Doc) => x.processing === 'PENDING' && order[x.documentId] ? `추출 대기 · 약 ${order[x.documentId]}번째` : aiState(x.processing)[0]
  const rows = data.docs.filter((x) => (group === '전체' || x.group === group) && (scope === 'all' || x.inBaseline) && (!onlyFailed || x.processing === 'FAILED') && (!onlyNew || !!x.badge) && matchDoc(x, query))
  // 필터·검색으로 가려진 문서는 선택에서 뺀다 (QA ABC-4: 안 보이는 문서가 삭제 대상에 남지 않게)
  const rowKey = rows.map((x) => x.documentId).join(',')
  useEffect(() => { const visible = new Set(rowKey.split(',')); setPicked((p) => [...p].every((id) => visible.has(id)) ? p : new Set([...p].filter((id) => visible.has(id)))) }, [rowKey])
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const shown = rows.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE)
  useEffect(() => { if (page >= pages) setPage(0) }, [page, pages])
  const reset = () => { setQuery(''); setGroup('전체'); setScope('all'); setOnlyFailed(false); setOnlyNew(false); setPage(0) }
  const relation = (x: Doc) => x.type === 'IMPACT_WORKBOOK' ? '해당 없음 · 영향 산정 자료' : x.inBaseline ? `현재 기준선 V${data.baseline?.no ?? '-'} 포함${data.baseline?.docs.find((b) => b.documentId === x.documentId)?.role === 'REFERENCE' ? ' · 참고용' : ''}` : '기준선 미포함'
  const sameFileNote = (x: Doc) => {
    if (!x.sameFiles?.length) return null
    if (x.processing === 'FAILED') {
      const ready = x.sameFiles.find((s) => s.processingStatus === 'READY')
      if (ready) return `동일 파일 정상본: ${ready.documentCode}${ready.includedInCurrentBaseline ? ' (현재 기준선 포함)' : ''}`
    }
    return `동일 파일 등록본: ${x.sameFiles.map((s) => `${s.documentCode}(${s.processingStatus === 'FAILED' ? '실패' : s.includedInCurrentBaseline ? '기준선' : '보관'})`).join(', ')}`
  }
  const approval = (x: Doc): [string, string] => x.type === 'OTHER' || x.type === 'IMPACT_WORKBOOK' ? ['해당 없음', 'muted'] : x.approval === 'APPROVED' ? [x.type === 'CONTRACT' || x.type === 'CHANGE_ORDER' ? '효력 확인됨' : '확인됨', 'ok'] : [x.type === 'CONTRACT' || x.type === 'CHANGE_ORDER' ? '효력 확인 필요' : '확인 필요', 'warn']
  const empty = !data.docs.length ? { title: '문서 보관함이 비어 있어요.', body: '프로젝트 문서를 등록하면 이곳에서 버전과 기준선 포함 여부를 관리할 수 있어요.', action: '문서 등록', run: onRegister }
    : scope === 'in' && !query && group === '전체' ? { title: '현재 기준선에 연결된 문서가 없습니다.', body: '다른 조건으로 문서를 찾아보세요.', action: '전체 문서 보기', run: reset }
    : { title: '조건에 맞는 문서가 없어요.', body: '검색어나 필터를 바꿔 보세요.', action: '필터 초기화', run: reset }
  return <>
    <div className="wv-bd__archive-head">
      <div><h2>문서 보관함</h2><p>저장된 문서입니다. 등록만으로 현재 기준선에 적용되지 않습니다.</p></div>
      <div className="wv-bd__head-actions">
        {!!pickedPending.length && <button type="button" disabled={!canJudge || reindexing}
          title={!canJudge ? '프로젝트 PM만 중단할 수 있어요.' : undefined}
          onClick={() => onStop(pickedPending)}>{`중단 (${pickedPending.length})`}</button>}
        <button type="button" disabled={!canJudge || !pickedFailed.length || reindexing}
          title={!canJudge ? '프로젝트 PM만 다시 색인할 수 있어요.' : !pickedFailed.length ? '선택한 문서 중 추출에 실패한 문서만 다시 색인해요. 대기 중인 문서는 중단할 수 있어요.' : undefined}
          onClick={() => void reindex()}>{reindexing ? '요청 중…' : `다시 색인${pickedFailed.length ? ` (${pickedFailed.length})` : ''}`}</button>
        <button type="button" className="is-delete" disabled={!!deleteHint || reindexing} title={deleteHint}
          onClick={() => onDelete(pickedAll)}>{`삭제${pickedAll.length ? ` (${pickedAll.length})` : ''}`}</button>
        <button type="button" onClick={onTrash}><Trash2 size={14} />휴지통</button>
        <button type="button" className="is-primary" disabled={!canJudge} title={canJudge ? undefined : '문서 등록은 이 프로젝트의 PM만 할 수 있어요.'} onClick={onRegister}>문서 등록</button>
      </div>
    </div>
    {!!reindexResults.length && <div className="wv-bd__reindex-result">{reindexResults.map((r) => <p key={r.title} className={r.ok ? '' : 'wv-bd__field-error'}><strong>{r.title}</strong> · {r.message}</p>)}</div>}
    <div className="wv-bd__filters">
      <label className="wv-bd__search is-inline"><Search size={16} /><input value={query} placeholder="문서 검색" onChange={(e) => { setQuery(e.target.value); setPage(0) }} /></label>
      <span className="wv-bd__filter-label">분류</span>
      {(['전체', ...groups.map((g) => g.group)] as (Group | '전체')[]).map((g) => <button type="button" key={g} className={`wv-bd__fchip${group === g ? ' is-selected' : ''}`} onClick={() => { setGroup(g); setPage(0) }}>{g}</button>)}
      <span className="wv-bd__gap" />
      <button type="button" className={`wv-bd__fchip${scope === 'all' ? ' is-selected' : ''}`} onClick={() => { setScope('all'); setPage(0) }}>모든 문서</button>
      <button type="button" className={`wv-bd__fchip${scope === 'in' ? ' is-selected' : ''}`} onClick={() => { setScope('in'); setPage(0) }}>현재 기준선 포함</button>
      {(!!newDocs.length || onlyNew) && <button type="button" className={`wv-bd__fchip${onlyNew ? ' is-selected' : ''}`} onClick={() => { setOnlyNew(!onlyNew); setPage(0) }}>새로 올라온 문서만 {newDocs.length}</button>}
      {!!failedDocs.length && <button type="button" className={`wv-bd__fchip${onlyFailed ? ' is-selected' : ''}`} onClick={() => { setOnlyFailed(!onlyFailed); setPage(0) }}>추출 실패 {failedDocs.length}</button>}
      <span className="wv-bd__count">문서 {rows.length}건</span>
      <button type="button" className={`wv-bd__icon${!grid ? ' is-selected' : ''}`} aria-label="목록 보기" onClick={() => setGrid(false)}><List size={16} /></button>
      <button type="button" className={`wv-bd__icon${grid ? ' is-selected' : ''}`} aria-label="카드 보기" onClick={() => setGrid(true)}><LayoutGrid size={16} /></button>
    </div>
    {waitingCount > 0 && <p className="wv-bd__hint">AI가 문서를 차례로 읽고 있어요 · 대기 {waitingCount}개. 한꺼번에 많이 올리면 시간이 걸려요. 다 읽은 문서부터 기준선에 넣을 수 있어요.</p>}
    {!rows.length ? <div className="wv-bd__empty"><div aria-hidden="true" /><h3>{empty.title}</h3><p>{empty.body}</p><button type="button" className="is-primary" onClick={empty.run}>{empty.action}</button></div>
      : grid ? <><div className="wv-bd__card-bar"><label className="wv-bd__card-all"><input type="checkbox" aria-label="이 페이지 문서 모두 선택" checked={allPicked(shown)} onChange={(e) => pickAll(shown, e.target.checked)} />이 페이지 문서 모두 선택</label>
          {data.docs.some((x) => x.versionCount > 1) && <button type="button" className="is-plain" onClick={toggleAllVersions}>{allOpen ? '모든 버전 접기' : '모든 버전 펼치기'}</button>}</div>
        <div className="wv-bd__cards">{shown.map((x) => <article key={x.documentId} className={picked.has(x.documentId) ? 'is-picked' : ''}>
          <label className="wv-bd__card-check"><input type="checkbox" aria-label={`${x.title} 선택`} checked={picked.has(x.documentId)} onChange={() => togglePick(x.documentId)} /><Pill tone="dark">{x.group}</Pill></label><h3>{x.title}<Badge doc={x} /></h3><p>{x.code} · V{x.latestNo ?? '-'} · {dot(x.createdAt)}{x.createdByName ? ` · ${x.createdByName}` : ''}</p><p>{relation(x)}</p>
          <div><Pill tone={approval(x)[1]}>{approval(x)[0]}</Pill><Pill tone={aiState(x.processing)[1]}>{aiLabel(x)}</Pill></div>
          {x.versionCount > 1 && (() => { const open = expanded.has(x.documentId), vs = versionsOf[x.documentId]
            return <section className="wv-bd__card-vers"><button type="button" className="wv-bd__ver-toggle" aria-expanded={open} onClick={() => expand(x)}>버전 {x.versionCount}개 {open ? '접기' : '모두 보기'}</button>
              {open && (!vs ? <p className="wv-bd__muted">버전 불러오는 중…</p> : vs === 'error' ? <p className="wv-bd__field-error">버전을 불러오지 못했어요.</p>
                : <ul>{vs.map((v) => <li key={v.id}><span><strong>V{v.no}</strong>{v.no === x.latestNo && <Pill tone="info">최신</Pill>}<small>{v.filename} · {dot(v.createdAt)}</small></span>
                  <Pill tone={aiState(v.processing)[1]}>{aiState(v.processing)[0]}</Pill><button type="button" onClick={() => onPreviewVersion(x, v)}>미리보기</button></li>)}</ul>)}</section> })()}
          <div><button type="button" onClick={() => onPreview(x)}>미리보기</button><button type="button" onClick={() => onDetail(x.documentId)}>상세</button></div></article>)}</div></>
      : <>{data.docs.some((x) => x.versionCount > 1) && <div className="wv-bd__ver-all"><button type="button" className="is-plain" onClick={toggleAllVersions}>{allOpen ? '모든 버전 접기' : '모든 버전 펼치기'}</button></div>}
        <div className="wv-bd__table-wrap"><table className="wv-bd__table is-archive">
          <thead><tr><th className="wv-bd__check"><input type="checkbox" aria-label="이 페이지 문서 모두 선택" disabled={!rows.length}
            checked={allPicked(shown)} onChange={(e) => pickAll(shown, e.target.checked)} /></th><th>문서</th><th>분류</th><th>버전</th><th>기준선 관계</th><th>승인·효력</th><th>AI 처리</th><th>등록</th><th aria-label="동작" /></tr></thead>
          <tbody>{shown.map((x) => { const open = expanded.has(x.documentId), vs = versionsOf[x.documentId]
            return <Fragment key={x.documentId}><tr className={open ? 'is-open' : undefined}>
            <td className="wv-bd__check"><input type="checkbox" aria-label={`${x.title} 선택`} checked={picked.has(x.documentId)} onChange={() => togglePick(x.documentId)} /></td>
            <td className="wv-bd__name is-icon"><FileText size={16} /><span>{x.title}<Badge doc={x} /><small>{x.code}</small></span></td>
            <td><Pill tone="dark">{x.group}</Pill><small className="wv-bd__sub">{x.subtype}</small></td>
            <td className="wv-bd__ver-cell"><span>V{x.latestNo ?? '-'}</span>{x.versionCount > 1
              ? <button type="button" className="wv-bd__ver-toggle" aria-expanded={open} onClick={() => expand(x)}>버전 {x.versionCount}개 {open ? '접기' : '모두 보기'}</button>
              : <small className="wv-bd__sub">버전 1개</small>}</td>
            <td>{relation(x)}{sameFileNote(x) && <small className="wv-bd__sub">{sameFileNote(x)}</small>}</td><td><Pill tone={approval(x)[1]}>{approval(x)[0]}</Pill></td><td><Pill tone={aiState(x.processing)[1]}>{aiLabel(x)}</Pill></td>
            <td>{dot(x.createdAt)}{x.createdByName && <small className="wv-bd__sub">{x.createdByName}</small>}</td>
            <td className="wv-bd__actions"><button type="button" onClick={() => onPreview(x)}>미리보기</button><button type="button" onClick={() => onDetail(x.documentId)}>상세</button></td>
          </tr>
            {open && (!vs ? <tr className="wv-bd__ver-row"><td /><td colSpan={8} className="wv-bd__none">버전 불러오는 중…</td></tr>
              : vs === 'error' ? <tr className="wv-bd__ver-row"><td /><td colSpan={8} className="wv-bd__field-error">버전을 불러오지 못했어요.</td></tr>
              : vs.map((v) => <tr key={v.id} className="wv-bd__ver-row"><td />
                <td className="wv-bd__name"><span>└ V{v.no}{v.no === x.latestNo && <Pill tone="info">최신</Pill>}<small>{v.filename}</small></span></td>
                <td /><td>V{v.no}</td>
                <td>{baselineLabel(v.baselineNos, data, '기준선 미포함')}</td>
                <td>{v.effective ? `${dot(v.effective)} 적용` : '—'}</td><td><Pill tone={aiState(v.processing)[1]}>{aiState(v.processing)[0]}</Pill></td>
                <td>{dot(v.createdAt)}{v.by && <small className="wv-bd__sub">{v.by}</small>}</td>
                <td className="wv-bd__actions"><button type="button" onClick={() => onPreviewVersion(x, v)}>미리보기</button></td></tr>))}
          </Fragment> })}</tbody>
        </table></div></>}
    {rows.length > PAGE_SIZE && <div className="wv-bd__pager"><span>전체 {rows.length}개 · 현재 {shown.length}개 표시</span>
      <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>이전</button>
      {Array.from({ length: pages }, (_, i) => <button type="button" key={i} className={i === page ? 'is-current' : 'is-plain'} aria-current={i === page ? 'page' : undefined} onClick={() => setPage(i)}>{i + 1}</button>)}
      <button type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>다음</button></div>}
  </>
}

/* 문서 삭제 — 현재 기준선에 포함된 문서는 기준선에서 먼저 빼야 한다 (BE와 같은 규칙) */
const deleteBlocked = (doc: Doc, canJudge: boolean) => !canJudge ? '문서 삭제는 이 프로젝트의 PM만 할 수 있어요.' : doc.inBaseline ? '현재 기준선에서 먼저 빼 주세요.' : undefined
/** 추출 대기 중이면 「중단」, 중단되거나 끝난 뒤에는 「삭제」 */
function DeleteButton({ doc, canJudge, onDelete, onStop }: { doc: Doc; canJudge: boolean; onDelete: (doc: Doc) => void; onStop: (doc: Doc) => void }) {
  if (doc.processing === 'PENDING' && doc.latestVersionId) return <button type="button" disabled={!canJudge} title={canJudge ? undefined : '프로젝트 PM만 중단할 수 있어요.'} onClick={() => onStop(doc)}>중단</button>
  const blocked = deleteBlocked(doc, canJudge)
  return <button type="button" className="is-delete" disabled={!!blocked} title={blocked} onClick={() => onDelete(doc)}>삭제</button>
}
export function DeleteModal({ docs, onClose, onConfirm }: { docs: Doc[]; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [saving, setSaving] = useState(false)
  const once = useOnce()
  return <Modal label="문서 삭제" onClose={onClose} className="wv-bd-modal is-small">
    <div className="wv-bd-modal__head"><h2>문서 삭제</h2></div>
    <p className="wv-bd-modal__label">{docs.length === 1 ? `${docs[0].title} (${docs[0].code})을 휴지통으로 옮길까요?` : `선택한 문서 ${docs.length}개를 휴지통으로 옮길까요?`}</p>
    <p className="wv-bd__muted">문서함에서 빠지고 AI 검색·검토·영향 산정에도 쓰이지 않아요. 휴지통에서 언제든 복원할 수 있어요.</p>
    <div className="wv-bd-modal__actions"><button type="button" onClick={onClose} disabled={saving}>취소</button>
      <button type="button" className="is-delete" disabled={saving} onClick={() => void once(async () => { setSaving(true); try { await onConfirm() } finally { setSaving(false) } })}>{saving ? '옮기는 중…' : '휴지통으로 옮기기'}</button></div>
  </Modal>
}

/* 문서함 / 휴지통 — 복원하거나 완전 삭제한다 */
export function TrashView({ source, canJudge, onBack, onChanged }: { source: Source; canJudge: boolean; onBack: () => void; onChanged: () => void }) {
  const [list, setList] = useState<TrashDocument[] | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState<'' | 'restore' | 'purge'>('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [purging, setPurging] = useState(false)
  const load = useCallback(() => { source.trash.list().then((l) => { setList(l); setPicked((p) => new Set([...p].filter((id) => l.some((x) => x.documentId === id)))) }).catch((e) => setError(errorMessage(e))) }, [source])
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 4000); return () => clearTimeout(t) }, [notice])
  useEffect(() => { load() }, [load])
  const rows = list || []
  const sel = rows.filter((x) => picked.has(x.documentId))
  const locked = sel.filter((x) => x.usedInBaselineHistory)
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const all = rows.length > 0 && rows.every((x) => picked.has(x.documentId))
  const once = useOnce()
  const act = (kind: 'restore' | 'purge') => once(async () => {
    setBusy(kind); setError('')
    const failed: string[] = []
    for (const x of sel) { try { await (kind === 'restore' ? source.trash.restore(x.documentId) : source.trash.purge(x.documentId)) } catch (e) { failed.push(`${x.documentTitle}: ${errorMessage(e)}`) } }
    const done = sel.length - failed.length
    if (done) setNotice(kind === 'restore' ? `문서 ${done}개를 문서함으로 복원했어요.` : `문서 ${done}개를 완전히 삭제했어요.`)
    if (failed.length) setError(`${kind === 'restore' ? '복원' : '완전 삭제'}하지 못한 문서가 있어요. ${failed.join(' / ')}`)
    setBusy(''); setPurging(false); setPicked(new Set()); load(); onChanged()
  })
  const pmHint = canJudge ? undefined : '프로젝트 PM만 복원하거나 완전 삭제할 수 있어요.'
  const noneHint = !sel.length ? '문서를 선택해 주세요.' : undefined
  const purgeHint = pmHint || noneHint || (locked.length ? `과거 기준선에 쓰인 문서는 판단 기록을 지키기 위해 완전 삭제할 수 없어요. 선택에서 빼 주세요: ${locked.map((x) => x.documentTitle).join(', ')}` : undefined)
  return <>
    <Back label="문서함" onClick={onBack} />
    <div className="wv-bd__archive-head">
      <div><h2>휴지통</h2><p>삭제한 문서예요. 복원하면 문서함으로 돌아가요. 완전 삭제하면 파일과 추출 내용까지 지워지고 되돌릴 수 없어요.</p></div>
      <div className="wv-bd__head-actions">
        {!source.live && <Example />}
        <button type="button" disabled={!!pmHint || !!noneHint || !!busy} title={pmHint || noneHint} onClick={() => void act('restore')}>
          {busy === 'restore' ? '복원 중…' : `복원${sel.length ? ` (${sel.length})` : ''}`}</button>
        <button type="button" className="is-delete" disabled={!!purgeHint || !!busy} title={purgeHint} onClick={() => setPurging(true)}>
          {`완전 삭제${sel.length ? ` (${sel.length})` : ''}`}</button>
      </div>
    </div>
    {notice && <p className="wv-bd__toast" role="status">{notice}</p>}
    {error && <p className="wv-bd__field-error">{error}</p>}
    {!!locked.length && <p className="wv-bd__warning">{purgeHint}</p>}
    <table className="wv-bd__table is-flat is-trash">
      <thead><tr><th className="wv-bd__check"><input type="checkbox" aria-label="휴지통 문서 모두 선택" disabled={!rows.length} checked={all}
        onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((x) => x.documentId)) : new Set())} /></th><th>문서</th><th>분류</th><th>버전</th><th>삭제한 날</th><th>완전 삭제</th></tr></thead>
      <tbody>{list === null ? <tr><td colSpan={6} className="wv-bd__none">{error ? <>휴지통을 불러오지 못했어요. <button type="button" className="wv-bd__retry" onClick={() => { setError(''); load() }}>다시 불러오기</button></> : '불러오는 중…'}</td></tr> : !rows.length ? <tr><td colSpan={6} className="wv-bd__none">휴지통이 비어 있어요.</td></tr>
        : rows.map((x) => <tr key={x.documentId} className={picked.has(x.documentId) ? 'is-picked' : undefined}>
          <td className="wv-bd__check"><input type="checkbox" aria-label={`${x.documentTitle} 선택`} checked={picked.has(x.documentId)} onChange={() => toggle(x.documentId)} /></td>
          <td className="wv-bd__name is-icon"><FileText size={16} /><span>{x.documentTitle}<small>{x.documentCode}</small></span></td>
          <td><Pill tone="dark">{groupOf(x.documentType)}</Pill></td><td>버전 {x.versionCount}개</td><td>{dot(x.deletedAt)}</td>
          <td>{x.usedInBaselineHistory ? <Pill tone="warn">불가 · 과거 기준선</Pill> : <Pill tone="ok">가능</Pill>}</td></tr>)}</tbody>
    </table>
    {purging && <Modal label="완전 삭제" onClose={() => setPurging(false)} className="wv-bd-modal is-small">
      <div className="wv-bd-modal__head"><h2>완전 삭제</h2></div>
      <p className="wv-bd-modal__label">{sel.length === 1 ? `${sel[0].documentTitle} (${sel[0].documentCode})을 완전히 삭제할까요?` : `선택한 문서 ${sel.length}개를 완전히 삭제할까요?`}</p>
      <p className="wv-bd__warning">버전 {sel.reduce((n, x) => n + x.versionCount, 0)}개의 원본 파일과 추출 내용이 모두 지워져요. 되돌릴 수 없어요.</p>
      <div className="wv-bd-modal__actions"><button type="button" onClick={() => setPurging(false)} disabled={!!busy}>취소</button>
        <button type="button" className="is-delete" disabled={!!busy} onClick={() => void act('purge')}>{busy ? '삭제 중…' : '완전 삭제'}</button></div>
    </Modal>}
  </>
}

/* 문서 / 상세 / 버전 기록 */
const stageLabel: Record<string, string> = { EXTRACT: '글자 추출', CHUNK: '조항 나누기', EMBED: '임베딩' }

export function DetailView({ doc, data, source, canJudge, onDelete, onStop, onBack, onNewVersion, onPreview, onCompare, onReindexed, onOpenReview }: {
  doc?: Doc; data: Snapshot; source: Source; canJudge: boolean; onDelete: (doc: Doc) => void; onStop: (doc: Doc) => void; onBack: () => void; onNewVersion: () => void; onOpenReview: (id: string) => void
  onPreview: (doc: Doc, version: Version) => void; onCompare: (versions: Version[]) => void; onReindexed: () => void
}) {
  const [versions, setVersions] = useState<Version[] | null>(null)
  // 추출 실패 버전의 이유·재시도 가능 여부 (#59)
  const [failure, setFailure] = useState<Record<string, ProcessingStatusView | 'error'>>({})
  const [retrying, setRetrying] = useState('')
  const [retryError, setRetryError] = useState('')
  // 상세를 열면 NEW·새 버전 배지를 내 화면에서 지운다 (설계 6.3)
  const badgeVersion = doc?.badge ? doc.latestVersionId : null
  useEffect(() => { if (doc && badgeVersion) void source.markSeen(doc.documentId, badgeVersion).then(onReindexed).catch(() => undefined) }, [badgeVersion])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!doc || !versions) return
    versions.filter((v) => v.processing === 'FAILED' && !(v.id in failure)).forEach((v) =>
      source.processing(doc.documentId, v.id).then((x) => setFailure((f) => ({ ...f, [v.id]: x }))).catch(() => setFailure((f) => ({ ...f, [v.id]: 'error' }))))
  }, [doc, versions, source]) // failure는 이미 받은 버전을 건너뛰는 데만 쓴다
  const reindex = async (v: Version) => {
    if (!doc) return
    setRetrying(v.id); setRetryError('')
    try {
      await source.retryIndex(doc.documentId, v.id)
      setVersions((list) => list && list.map((x) => x.id === v.id ? { ...x, processing: 'PENDING' } : x))
      setFailure((f) => { const next = { ...f }; delete next[v.id]; return next })   // 다시 실패하면 새 이유를 받는다
      onReindexed()
    } catch (e) { setRetryError(errorMessage(e)) } finally { setRetrying('') }
  }
  const [picked, setPicked] = useState<string[]>([])
  useEffect(() => { if (doc) source.versions(doc.documentId).then(setVersions).catch(() => setVersions([])) }, [doc, source])
  if (!doc) return <><Back label="문서 보관함" onClick={onBack} /><p className="wv-bd__none">문서를 찾을 수 없어요.</p></>
  const inBase = data.baseline?.docs.find((b) => b.documentId === doc.documentId)
  // 최대 개수를 넘기면 앞에 고른 버전을 몰래 빼지 않고 막는다 (QA F R8)
  const toggle = (id: string) => setPicked((p) => p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_DIFF_VERSIONS ? p : [...p, id])
  const pair = versions?.filter((v) => picked.includes(v.id)).sort((a, b) => a.no - b.no) || []
  // 비교 버튼이 꺼진 이유를 버튼 옆에 그대로 보여 준다
  const compareBlock = !versions || versions.length < 2 ? '버전이 1개라 비교할 수 없어요.'
    : pair.length < 2 ? '비교할 버전을 2개 이상 선택해 주세요.'
    : pair.some((v) => v.processing !== 'READY') ? '추출이 끝난 버전만 비교할 수 있어요. 추출 중이거나 실패한 버전을 빼 주세요.' : undefined
  const related = data.docs.filter((x) => x.documentId !== doc.documentId && x.group === doc.group).slice(0, 3)
  return <>
    <Back label="문서 보관함" onClick={onBack} />
    <div className="wv-bd__detail-head">
      <div><h2>{doc.title}<Pill tone="dark">{doc.group}</Pill></h2><p>{doc.subtype} · {doc.code} · V{doc.latestNo ?? '-'} · 버전 {versions?.length ?? doc.versionCount}개</p></div>
      <button type="button" disabled={!versions?.length} onClick={() => versions?.[0] && onPreview(doc, versions[0])}>미리보기</button>
      <DeleteButton doc={doc} canJudge={canJudge} onDelete={onDelete} onStop={onStop} />
      <button type="button" className="is-primary" disabled={doc.type === 'IMPACT_WORKBOOK' || !canJudge} title={!canJudge ? '새 버전 등록은 이 프로젝트의 PM만 할 수 있어요.' : undefined} onClick={onNewVersion}>새 버전 등록</button>
    </div>
    <div className="wv-bd__detail">
      <div>
        <section className="wv-bd__box"><h3>문서 정보</h3>
          <dl className="wv-bd__info">
            <div><dt>대분류</dt><dd>{doc.group}</dd></div><div><dt>세부 유형</dt><dd>{doc.subtype}</dd></div><div><dt>문서 ID</dt><dd>{doc.code}</dd></div>
            <div><dt>최신 버전</dt><dd>V{doc.latestNo ?? '-'} · 버전 {versions?.length ?? doc.versionCount}개</dd></div><div><dt>등록</dt><dd>{dot(doc.createdAt)}{doc.createdByName ? ` · ${doc.createdByName}` : ''}</dd></div><div><dt>원본 파일</dt><dd>{versions?.[0]?.filename || '—'}</dd></div>
            <div><dt>승인·효력 확인</dt><dd>{doc.approval === 'APPROVED' ? '확인됨' : '확인 필요'}</dd></div><div><dt>AI 근거 활용</dt><dd>{inBase ? roleLabel(inBase.role) : '기준선 미포함 · 사용 안 함'}</dd></div>
            <div><dt>추출·분석 상태</dt><dd>{aiState(doc.processing)[0]}</dd></div>
          </dl>
          <p className="wv-bd__muted">분류·기준선 포함·계약 효력·AI 근거 활용은 서로 다른 속성입니다. 분류를 계약서로 등록해도 효력이 승인되거나 기준선에 포함되지 않습니다.</p>
        </section>
        {doc && <RecentReviews source={source} documentId={doc.documentId} onOpen={onOpenReview} />}
        <section className="wv-bd__box"><div className="wv-bd__box-head"><h3>버전 기록</h3><small>문서 버전 ≠ 기준선 버전</small>
          <button type="button" className={pair.length >= 2 && !compareBlock ? 'is-primary' : ''} disabled={!!compareBlock} title={compareBlock} onClick={() => onCompare(pair)}>버전 비교</button></div>
          {versions && <p className={`wv-bd__compare-hint${versions.length < 2 ? ' is-muted' : ''}`}>{versions.length < 2
            ? '버전이 1개라 비교할 수 없어요. 이 문서의 새 버전을 등록하면(오른쪽 위 "새 버전 등록") 버전끼리 비교할 수 있어요.'
            : pair.length < 2 ? `비교할 버전을 왼쪽 체크박스로 2개 이상 골라 주세요. (선택 ${pair.length}개 / 최대 ${MAX_DIFF_VERSIONS}개)`
            : compareBlock || `V${pair.map((v) => v.no).join(' · V')}을 비교해요. 위의 버튼을 눌러 주세요.`}</p>}
          <table className="wv-bd__table is-flat is-versions"><thead><tr><th className="wv-bd__check" aria-label="비교 선택" /><th>버전</th><th>파일 · 등록·변경 메모</th><th>포함된 기준선</th><th aria-label="동작" /></tr></thead>
            <tbody>{!versions ? <tr><td colSpan={5} className="wv-bd__none">불러오는 중…</td></tr> : versions.map((v) => <tr key={v.id} className={picked.includes(v.id) ? 'is-picked' : undefined}>
              <td className="wv-bd__check"><input type="checkbox" aria-label={`V${v.no} 비교 선택`} checked={picked.includes(v.id)} onChange={() => toggle(v.id)} disabled={versions.length < 2 || (!picked.includes(v.id) && picked.length >= MAX_DIFF_VERSIONS)} title={!picked.includes(v.id) && picked.length >= MAX_DIFF_VERSIONS ? `한 번에 최대 ${MAX_DIFF_VERSIONS}개 버전까지 비교할 수 있어요. 다른 버전을 먼저 빼 주세요.` : undefined} /></td>
              <td>V{v.no}</td><td><span className="wv-bd__file-name" title={v.filename}>{v.filename}</span><small className="wv-bd__sub">{dot(v.createdAt)}{v.by ? ` · ${v.by}` : ''}{v.note ? ` · ${v.note}` : ''}{v.effective ? ` · ${dot(v.effective)} 적용` : ''}</small>
                {v.processing === 'READY' && <DocumentProtection key={doc.documentId+v.id} source={source} doc={doc.documentId} version={v.id}/>}</td>
              <td>{baselineLabel(v.baselineNos, data, '포함된 기준선 없음')}</td>
              <td className="wv-bd__actions"><button type="button" onClick={() => onPreview(doc, v)}>미리보기</button>
                {v.processing === 'FAILED' && (() => { const f = failure[v.id], can = f && f !== 'error' && f.retryable === true
                  return <button type="button" className="is-primary" disabled={!canJudge || !can || retrying === v.id}
                    title={!canJudge ? '프로젝트 PM만 다시 색인할 수 있어요.' : f === undefined ? '실패 이유를 확인하는 중이에요.' : can ? undefined : '같은 파일로는 다시 해도 실패해요. 새 버전으로 올려 주세요.'}
                    onClick={() => void reindex(v)}>{retrying === v.id ? '요청 중…' : '다시 색인'}</button> })()}</td></tr>)}</tbody></table>
          {versions?.some((v) => v.processing === 'FAILED') && <div className="wv-bd__fail-list">{versions.filter((v) => v.processing === 'FAILED').map((v) => { const f = failure[v.id]
            return <p key={v.id} className="wv-bd__field-error">V{v.no} 추출 실패 · {f === undefined ? '이유 확인 중…' : f === 'error' ? '실패 이유를 불러오지 못했어요.'
              : `${f.errorMessage || f.errorCode || '이유 없음'}${f.failedStage ? ` (${stageLabel[f.failedStage] || f.failedStage} 단계)` : ''} — ${f.retryable ? '다시 색인할 수 있어요.' : '같은 파일로는 다시 해도 실패해요. 파일을 고쳐 새 버전으로 올려 주세요.'}`}</p> })}
            {retryError && <p className="wv-bd__field-error">다시 색인하지 못했어요. {retryError}</p>}</div>}
          <p className="wv-bd__muted">새 파일은 등록할 때 '기존 문서의 새 버전'을 고른 경우에만 이 문서의 버전으로 묶입니다. 파일명이 같아도 자동으로 덮어쓰지 않습니다.</p>
        </section>
      </div>
      <aside>
        <section className="wv-bd__box"><h3>기준선 관계</h3><dl className="wv-bd__info is-single"><div><dt>현재 적용 기준선 V{data.baseline?.no ?? '-'}</dt><dd>{inBase ? `V${inBase.versionNo} 포함` : '포함되지 않음'}</dd></div>
          <div><dt>AI 판단 근거</dt><dd>{inBase ? roleLabel(inBase.role) : '—'}</dd></div></dl></section>
        <section className="wv-bd__box"><h3>AI 분석 상태</h3><dl className="wv-bd__info is-single"><div><dt>상태</dt><dd>{aiState(doc.processing)[0]}</dd></div></dl></section>
        <section className="wv-bd__box"><h3>관련 문서</h3><dl className="wv-bd__info is-single"><div><dt>같은 분류의 문서</dt><dd>{related.length ? related.map((x) => x.title).join(' · ') : '없음'}</dd></div></dl></section>
      </aside>
    </div>
  </>
}

/* 문서 / 버전 비교 / 변경 내용 — 원문 비교 기능이 아직 없어 예시 데이터 */
/* ───────── 문서 검토 결과 (BE #127 · AI #93) ───────── */
const MAX_DIFF_VERSIONS = 5

/** 보관함 NEW·새 버전 배지 (사용자별, 설계 6.3) */
function Badge({ doc }: { doc: Doc }) {
  if (!doc.badge) return null
  return doc.badge === 'NEW' ? <span className="wv-bd__badge is-new" title="최근 7일 안에 올라와 아직 열어 보지 않은 문서">NEW</span>
    : <span className="wv-bd__badge is-version" title="최근 7일 안에 새 버전이 올라와 아직 열어 보지 않은 문서">새 버전</span>
}
