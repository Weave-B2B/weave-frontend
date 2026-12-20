/* 문서·기준선 — Figma 05-1 / Dev Handoff v1.2 섹션 06 화면 (#/baseline-docs?project=<ID>).
 * 로그인 + 프로젝트가 있으면 백엔드와 연동하고, 로그인 전(화면 목록 미리보기)에는 Figma 예시 데이터로 그린다.
 * 문서 버전 비교·AI 다중 문서 검토는 BE #127 · AI #93 문서 검토 API로 실제 결과를 보여 준다(로그인 전 미리보기는 예시 결과).
 * 기존 프로젝트 상세의 "문서 기준" 탭(features/projects/projects.tsx)은 그대로 두고, 같은 API(features/documents/api/documents.ts)를 다시 쓴다. */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { ApiError, errorMessage } from '../../shared/api/client'
import { AppFrame } from '../../layouts/AppLayout'
import { type BaselineDocsProject, busy, type Doc, docLabel, type Draft, hashWithView, type Page, pageOf, type Panel, type Preview, readView, roleLabel, type Snapshot, viewOf } from './baselineDocsModel'
import { today } from '../../shared/lib/format'
import { demoSource, liveSource } from './baselineDocsSource'
import { applyRecommendation, changeReasonOf, loadingAi, mergeScoped, newSinceRecommend, sameAsCurrent as sameStart, saveInputs } from './baselineRecommendLogic'
import { BaselineTrashView, BaselineView, DraftView, EmptyBaseline, HistoryView } from './BaselineViews'
import { RegisterPanel } from './DocumentRegister'
import { ArchiveView, DeleteModal, DetailView, TrashView } from './DocumentArchive'
import { AiReview, CompareView, DiffView, ReviewDetail } from './DocumentReview'
import { PreviewModal } from './PreviewModal'

/* ───────── 공통 틀 ───────── */
export type DocsSubTab = 'baseline' | 'archive'
export type DocsSubTabs = { sub: DocsSubTab; subTabs: { id: DocsSubTab; label: string }[]; onSub: (sub: DocsSubTab) => void }
const docsSubTabs: { id: DocsSubTab; label: string }[] = [{ id: 'baseline', label: '기준선' }, { id: 'archive', label: '문서함' }]
export type BaselineDocsProps = {
  project: BaselineDocsProject; live: boolean; memberName: string; roleLabel: string
  /** 프로젝트 공통 상단(GNB·경로·머리말·탭). 문서 화면의 2단 탭(기준선·문서함)을 함께 넘긴다 */
  top: (sub: DocsSubTabs) => ReactNode
  /** 판단 근거 지정·변경·새 기준선 저장 권한 (프로젝트 PM 또는 회사 관리자) */
  canJudge: boolean
  /** 문서 등록·새 버전·삭제·복원·완전 삭제·다시 색인 권한 (서버 규칙: 프로젝트 PM만). 없으면 canJudge를 따른다 */
  canManageDocs?: boolean
  onProject: () => void
  /** 새 디자인 프로젝트 상세(문서·기준선 탭) 안에 끼울 때: 공용 틀(AppFrame) 없이 본문만 그린다 */
  embedded?: boolean
}

export function BaselineDocsScreen(props: BaselineDocsProps) {
  const source = useMemo(() => props.live ? liveSource(props.project.id) : demoSource(), [props.live, props.project.id])
  const [page, setPage] = useState<Page>(() => pageOf(readView()))
  const [data, setData] = useState<Snapshot | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [panel, setPanel] = useState<Panel>(null)
  // 변경안은 새로고침해도 남게 이 탭의 sessionStorage에 둔다 (QA E-4). 저장소를 못 쓰면 그냥 메모리에만
  const draftKey = `wv-bd-draft:${props.project.id}`
  const [draft, setDraft] = useState<Draft | null>(() => { try { const raw = sessionStorage.getItem(draftKey); return raw ? JSON.parse(raw) as Draft : null } catch { return null } })
  useEffect(() => { try { if (draft) sessionStorage.setItem(draftKey, JSON.stringify(draft)); else sessionStorage.removeItem(draftKey) } catch { /* 저장소 없음 */ } }, [draft, draftKey])
  useEffect(() => {
    if (!draft) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [draft])
  const [draftConflict, setDraftConflict] = useState(false)
  // 기준선 AI 추천 — 시작할 때(또는 새로고침으로 '추천 중'이 남았을 때)와 [전체 다시 추천] 때 받는다
  const recommendRun = useRef(0)
  const recommending = useRef(false)
  const startRecommend = useCallback((force: boolean) => {
    const run = ++recommendRun.current
    recommending.current = true
    setDraft((d) => d && { ...d, ai: { ...(d.ai || loadingAi()), state: 'loading', error: undefined } })
    source.recommend().then((rec) => {
      if (run !== recommendRun.current) return
      recommending.current = false
      const next = applyRecommendation(rec, today())
      setDraft((d) => {
        if (!d) return d
        // 기다리는 동안 사람이 이미 고쳤으면 고친 내용을 지키고 근거만 붙인다 ([전체 다시 추천]은 덮어쓴다)
        const touched = !force && !!d.ai && d.items.length > 0 && !sameStart(d.items, data?.baseline?.docs || [])
        return touched ? { ...d, ai: { ...next.ai, recommended: next.items } } : { ...d, items: next.items, effective: next.effective, ai: next.ai }
      })
    }).catch((e) => {
      if (run !== recommendRun.current) return
      recommending.current = false
      setDraft((d) => d && { ...d, ai: { ...(d.ai || loadingAi()), state: 'failed', error: errorMessage(e) } })
    })
  }, [source, data])
  const draftLoading = draft?.ai?.state === 'loading'
  useEffect(() => { if (draftLoading && data && !recommending.current) startRecommend(false) }, [draftLoading, data, startRecommend])
  const [preview, setPreview] = useState<Preview>(null)
  const [deleting, setDeleting] = useState<Doc[] | null>(null)

  const reload = useCallback(async () => { try { setData(await source.load()); setError('') } catch (e) { setError(errorMessage(e)) } }, [source])
  useEffect(() => { void reload() }, [reload])
  // 기준선을 작성하는 동안 다른 탭에서 문서함이 바뀔 수 있다 — 이 탭으로 돌아오면 다시 불러온다
  const drafting = page.kind === 'draft' && !!draft
  useEffect(() => { if (!drafting) return; const onFocus = () => void reload(); window.addEventListener('focus', onFocus); return () => window.removeEventListener('focus', onFocus) }, [drafting, reload])
  /** 문서 몇 개만 AI가 읽게 한다 — 직접 넣은 문서 확인(check), 새로 생긴 문서 추천(recommend) */
  const checkDocs = useCallback((ids: string[], mode: 'check' | 'recommend') => {
    if (!ids.length) return
    setDraft((d) => d && { ...d, ai: { ...(d.ai || { ...loadingAi(), state: 'done' }), checking: [...new Set([...(d.ai?.checking || []), ...ids])] } })
    source.recommend(ids).then((rec) => setDraft((d) => d && { ...d, ...mergeScoped(d, rec, ids, mode) }))
      .catch(() => setDraft((d) => d && d.ai ? { ...d, ai: { ...d.ai, checking: (d.ai.checking || []).filter((id) => !ids.includes(id)),
        notes: { ...d.ai.notes, ...Object.fromEntries(ids.map((id) => [id, { reason: null, check: 'AI가 확인하지 못했어요. 원문을 확인해 주세요.' }])) } } } : d))
  }, [source])
  const indexing = !!data && data.docs.some((x) => busy(x.processing))
  useEffect(() => { if (!indexing) return; const t = setInterval(() => void reload(), 5000); return () => clearInterval(t) }, [indexing, reload])
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 4000); return () => clearTimeout(t) }, [notice])
  const go = (next: Page) => {
    setPage(next); setPanel(null); window.scrollTo(0, 0)
    const hash = hashWithView(viewOf(next)); if (hash !== window.location.hash) window.history.pushState(null, '', hash)
  }
  useEffect(() => {
    const onPop = () => { const v = readView(); setPage((cur) => viewOf(cur) === (v || '') ? cur : pageOf(v)); setPanel(null) }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const run = async (action: () => Promise<unknown>, done: string) => { try { await action(); setNotice(done); await reload(); return true } catch (e) { setError(errorMessage(e)); return false } }
  // 기준선 채택: 고른 기준선의 문서 구성을 오늘부터 바로 적용한다. 서버에는 새 버전으로 기록돼 지난 판단의 근거가 바뀌지 않는다
  const adoptLock = useRef(false)
  const adopt = async (b: { id: string; no: number }) => {
    if (!data || adoptLock.current) return
    adoptLock.current = true
    try {
    const items = await source.baselineDocs(b.id)
    const alive = items.filter((x) => data.docs.some((d) => d.documentId === x.documentId))
    if (!alive.length) { setError(`V${b.no} 기준선의 문서가 모두 휴지통에 있어 채택할 수 없어요.`); return }
    const skipped = items.length - alive.length
    if (await run(() => source.saveDraft(alive, today(), `V${b.no} 기준선 채택`, data.baseline?.id ?? null),
      `V${b.no} 기준선을 채택했어요. 오늘부터 현재 기준선으로 적용돼요.${skipped ? ` 휴지통에 있는 문서 ${skipped}개는 빠졌어요.` : ''}`)) go({ kind: 'baseline' })
    else void reload()
    } finally { adoptLock.current = false }
  }
  const docTab = page.kind === 'archive' || page.kind === 'detail' || page.kind === 'diff' || page.kind === 'trash'
  // 추출 대기 중인 색인 중단 — 중단되면 추출 실패(다시 색인 가능)가 되고, 그때부터 삭제할 수 있다
  const stopDocs = async (docs: Doc[]) => {
    const failed: string[] = []
    for (const doc of docs) { try { await source.stopIndex(doc.documentId, doc.latestVersionId!) } catch (e) { failed.push(`${doc.title}: ${errorMessage(e)}`) } }
    await reload()
    if (failed.length) setError(`중단하지 못한 문서가 있어요. ${failed.join(' / ')}`)
    const done = docs.length - failed.length
    if (done) setNotice(docs.length === 1 ? `${docs[0].title}의 색인을 중단했어요.` : `문서 ${done}개의 색인을 중단했어요.`)
  }

  const openPreview = async (title: string, label: string, documentId: string, versionId?: string | null) => {
    try { const list = await source.versions(documentId); const v = list.find((x) => x.id === versionId) || list[0]; if (v) setPreview({ title, label: `V${v.no}${label ? ` · ${label}` : ''}`, fileObjectId: v.fileObjectId, filename: v.filename }) }
    catch (e) { setError(errorMessage(e)) }
  }

  const docPerm = props.canManageDocs ?? props.canJudge
  let content: ReactNode = error && !data ? <p className="wv-bd__loading">문서·기준선을 불러오지 못했어요. 위의 "다시 불러오기"를 눌러 주세요.</p> : <p className="wv-bd__loading">불러오는 중…</p>
  if (data) {
    if (page.kind === 'archive') content = <ArchiveView data={data} source={source} canJudge={docPerm} onReindexed={() => void reload()} onRegister={() => setPanel({ tab: 'new', target: 'baseline' })} onTrash={() => go({ kind: 'trash' })} onDetail={(id) => go({ kind: 'detail', documentId: id })}
      onDelete={(docs) => setDeleting(docs)} onStop={(docs) => void stopDocs(docs)} onPreview={(x) => void openPreview(x.title, x.subtype, x.documentId, x.latestVersionId)}
      onPreviewVersion={(x, v) => setPreview({ title: x.title, label: `V${v.no}`, fileObjectId: v.fileObjectId, filename: v.filename })} />
    else if (page.kind === 'history') content = <HistoryView data={data} source={source} canJudge={props.canJudge} onBack={() => go({ kind: 'baseline' })} onOpen={(id) => go({ kind: 'baseline', viewId: id })}
      onTrash={() => go({ kind: 'baselineTrash' })}
      onRevert={adopt}
      onDelete={async (b) => { await run(() => source.baselineTrash.remove(b.id), `V${b.no} 기준선을 휴지통으로 옮겼어요.`) }} />
    else if (page.kind === 'baselineTrash') content = <BaselineTrashView source={source} canJudge={props.canJudge} onBack={() => go({ kind: 'history' })} onChanged={() => void reload()} />
    else if (page.kind === 'trash') content = <TrashView source={source} canJudge={docPerm} onBack={() => go({ kind: 'archive' })} onChanged={() => void reload()} />
    else if (page.kind === 'detail') content = <DetailView key={page.documentId} onOpenReview={(id) => go({ kind: 'review', reviewId: id })} doc={data.docs.find((x) => x.documentId === page.documentId)} data={data} source={source} canJudge={docPerm} onReindexed={() => void reload()} onDelete={(doc) => setDeleting([doc])} onStop={(doc) => void stopDocs([doc])}
      onBack={() => go({ kind: 'archive' })} onNewVersion={() => setPanel({ tab: 'new', target: 'baseline', versionOf: page.documentId })}
      onPreview={(x, v) => setPreview({ title: x.title, label: `V${v.no}`, fileObjectId: v.fileObjectId, filename: v.filename })} onCompare={(versions) => go({ kind: 'diff', documentId: page.documentId, versions })} />
    else if (page.kind === 'diff') content = <DiffView data={data} doc={data.docs.find((x) => x.documentId === page.documentId)} versions={page.versions} source={source} canJudge={props.canJudge} onBack={() => go(page.back === 'draft' && draft ? { kind: 'draft' } : { kind: 'detail', documentId: page.documentId })} />
    else if (page.kind === 'review') content = <ReviewDetail key={page.reviewId} reviewId={page.reviewId} source={source} canJudge={props.canJudge} onBack={() => { if (window.history.length > 1) window.history.back(); else go({ kind: 'baseline' }) }} />
    else if (page.kind === 'compare') content = <CompareView data={data} source={source} draft={draft} targetId={page.targetId} setTarget={(id) => setPage({ kind: 'compare', targetId: id })}
      onBack={() => go({ kind: 'baseline' })} onAi={() => go({ kind: 'ai', step: 'confirm', base: page.targetId })} onDetail={(id) => go({ kind: 'detail', documentId: id })}
      onPreview={(x) => void openPreview(x.title, docLabel(data.docs, x.documentId, x.type)[1], x.documentId, x.documentVersionId)} />
    else if (page.kind === 'ai') content = <AiReview step={page.step} initialBase={page.base} data={data} draft={draft} source={source} canJudge={props.canJudge} setStep={(step) => setPage({ kind: 'ai', step, base: page.base })} onBack={() => go({ kind: 'compare', targetId: page.base || (draft ? 'draft' : data.baselines.find((b) => !b.current)?.id || '') })} onOpenReview={(id) => go({ kind: 'review', reviewId: id })} />
    else if (page.kind === 'draft' && draft) content = <DraftView draft={draft} setDraft={setDraft} current={data.baseline?.docs || []} source={source} panelOpen={!!panel} canJudge={props.canJudge}
      onLoad={() => { void reload(); setPanel({ tab: 'load', target: 'draft' }) }} onCancel={() => { recommendRun.current += 1; recommending.current = false; setDraft(null); go({ kind: 'baseline' }) }}
      conflict={draftConflict} onRecommend={() => startRecommend(true)} onCheck={checkDocs} library={data.docs}
      newDocs={newSinceRecommend(data.docs, draft.items, draft.ai).map((id) => data.docs.find((x) => x.documentId === id)!).map((x) => ({ documentId: x.documentId, title: x.title }))}
      onPreview={(x) => void openPreview(x.title, docLabel(data.docs, x.documentId, x.type)[1], x.documentId, x.documentVersionId)}
      onDiff={(documentId, versions) => go({ kind: 'diff', documentId, versions, back: 'draft' })}
      onRestart={(keep) => {
        // 그 사이 바뀐 최신 기준선 위에서 다시 시작. keep이면 지금 변경안의 문서 구성을 그대로 가져간다
        if (!data.baseline && !keep) { setDraft(null); setDraftConflict(false); go({ kind: 'baseline' }); return }
        setDraft((d) => d && { from: data.baseline?.no || 0, items: keep ? d.items : data.baseline?.docs || [], effective: d.effective, baseId: data.baseline?.id ?? null, ai: d.ai })
        setDraftConflict(false)
      }}
      onSave={async () => {
        try {
          const cur = data.baseline?.docs || []
          await source.saveDraft(saveInputs(draft.items, cur, draft.ai, draft.memos).map((i) => ({ documentVersionId: i.documentVersionId, role: i.judgmentRole, selectionReason: i.selectionReason })),
            draft.effective, changeReasonOf(draft.items, cur, draft.ai) || undefined, draft.baseId)
          setNotice(`기준선 V${(data.baseline?.no || 0) + 1}을 저장하고 현재 기준으로 적용했어요.`); setDraft(null); setDraftConflict(false); await reload(); go({ kind: 'baseline' })
        } catch (e) {
          if (e instanceof ApiError && e.code === 'PROJECT_BASELINE_OUTDATED') setDraftConflict(true)
          else setError(errorMessage(e))
          await reload()
        }
      }} />
    else if (!data.baseline?.docs.length && !(page.kind === 'baseline' && page.viewId)) content = <EmptyBaseline docCount={data.docs.length} onArchive={() => go({ kind: 'archive' })} onLoad={() => setPanel({ tab: 'load', target: 'baseline' })} />
    else content = <BaselineView key={page.kind === 'baseline' ? page.viewId || 'current' : 'current'} data={data} source={source} viewId={page.kind === 'baseline' ? page.viewId : undefined} canJudge={props.canJudge}
      onCurrent={() => go({ kind: 'baseline' })} onAdopt={adopt} onHistory={() => go({ kind: 'history' })} onCompare={() => go({ kind: 'compare', targetId: draft ? 'draft' : data.baselines[1]?.id || '' })}
      onNewVersion={() => {
        // 지금 기준선을 바로 보여 주고, AI 추천이 오면 그 위에 표시한다. 문서함은 더 불러올 때만 연다
        if (!draft) setDraft({ from: data.baseline?.no || 0, items: data.baseline?.docs || [], effective: today(), baseId: data.baseline?.id ?? null, ai: loadingAi() })
        go({ kind: 'draft' })
      }}
      onRole={(x, role) => run(() => source.setRole(x.documentVersionId, role), `${x.title}을 ${roleLabel(role)}으로 바꿨어요. 새 기준선 버전으로 기록돼요.`)}
      onRemove={(x) => run(() => source.remove(x.documentVersionId), `${x.title}을 기준선에서 뺐어요. 새 기준선 버전으로 기록돼요.`)}
      onPreview={(x) => void openPreview(x.title, docLabel(data.docs, x.documentId, x.type)[1], x.documentId, x.documentVersionId)} onDetail={(id) => go({ kind: 'detail', documentId: id })} />
  }

  const frame = (body: ReactNode) => props.embedded ? <>{body}</> : <AppFrame sidebar={{ active: '프로젝트', favorite: props.project.name, onFavorite: props.onProject }}>{body}</AppFrame>
  return frame(<div className={`wv-bd${props.embedded ? ' is-embedded' : ''}`}>
    <main className="wv-bd__main">
      {props.top({ sub: docTab ? 'archive' : 'baseline', subTabs: docsSubTabs, onSub: (next) => go(next === 'archive' ? { kind: 'archive' } : draft ? { kind: 'draft' } : { kind: 'baseline' }) })}
      {!props.live && <p className="wv-bd__demo">미리보기 데이터예요. 로그인 후 프로젝트를 고르면 실제 문서와 기준선을 보여 줘요.</p>}
      {error && <p className="wv-bd__error" role="alert">{error}<button type="button" className="wv-bd__retry" onClick={() => { setError(''); void reload() }}>다시 불러오기</button><button type="button" onClick={() => setError('')} aria-label="닫기"><X size={14} /></button></p>}
      {notice && <p className="wv-bd__toast" role="status">{notice}</p>}
      <div className={`wv-bd__body${panel ? ' has-panel' : ''}`}>
        <section className="wv-bd__content">{content}</section>
        {panel && data && <RegisterPanel key={`${panel.target}-${panel.tab}-${panel.versionOf || ''}`} panel={panel} setPanel={setPanel} data={data} source={source} canJudge={props.canJudge}
          excluded={(panel.target === 'draft' ? draft?.items.map((x) => x.documentId) || [] : data.baseline?.docs.map((x) => x.documentId) || []).filter((id) => id !== panel.swap)}
          onRegister={async (files, target) => { const results = await source.register(files, target); await reload(); return results }}
          onChanged={reload}
          onPicked={async (picked) => {
            if (panel.target === 'draft') {
              // 문서함에서 직접 고른 문서 — '직접'으로 표시하고, 지금 기준선에 없던 문서는 AI가 따로 읽어 확인한다
              const ids = picked.map((p) => p.documentId)
              setDraft((cur) => cur && { ...cur, items: [...cur.items.filter((x) => !ids.includes(x.documentId)), ...picked],
                ai: cur.ai && { ...cur.ai, manual: [...new Set([...cur.ai.manual, ...ids])] } })
              setPanel(null)
              checkDocs(ids.filter((id) => !data.baseline?.docs.some((b) => b.documentId === id)), 'check')
              return
            }
            if (await run(() => source.addToBaseline(picked.map((p) => ({ documentVersionId: p.documentVersionId, role: p.role }))), `${picked.length}개 문서를 현재 기준선에 추가했어요. 새 기준선 버전으로 기록돼요.`)) setPanel(null)
          }} />}
      </div>
    </main>
    {preview && <PreviewModal preview={preview} source={source} onClose={() => setPreview(null)} />}
    {deleting && <DeleteModal docs={deleting} onClose={() => setDeleting(null)}
      onConfirm={async () => {
        const failed: string[] = []
        for (const doc of deleting) { try { await source.deleteDocument(doc.documentId) } catch (e) { failed.push(`${doc.title}: ${errorMessage(e)}`) } }
        const done = deleting.length - failed.length
        setDeleting(null); await reload()
        if (failed.length) setError(`삭제하지 못한 문서가 있어요. ${failed.join(' / ')}`)
        if (done) { setNotice(deleting.length === 1 ? `${deleting[0].title}을 휴지통으로 옮겼어요.` : `문서 ${done}개를 휴지통으로 옮겼어요.`); if (page.kind !== 'archive') go({ kind: 'archive' }) }
      }} />}
  </div>)
}
