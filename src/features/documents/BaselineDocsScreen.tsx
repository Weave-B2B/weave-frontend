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
import { Header } from './baselineDocsParts'
import { BaselineTrashView, BaselineView, DraftView, EmptyBaseline, HistoryView } from './BaselineViews'
import { RegisterPanel } from './DocumentRegister'
import { ArchiveView, DeleteModal, DetailView, TrashView } from './DocumentArchive'
import { AiReview, CompareView, DiffView, ReviewDetail, ReviewHistory } from './DocumentReview'
import { PreviewModal } from './PreviewModal'

/* ───────── 공통 틀 ───────── */
export type BaselineDocsProps = {
  project: BaselineDocsProject; live: boolean; memberName: string; roleLabel: string
  projectOptions: { id: string; name: string }[]; onSwitch: (projectId: string) => void
  /** 판단 근거 지정·변경·새 기준선 저장 권한 (프로젝트 PM 또는 회사 관리자) */
  canJudge: boolean
  /** 문서 등록·새 버전·삭제·복원·완전 삭제·다시 색인 권한 (서버 규칙: 프로젝트 PM만). 없으면 canJudge를 따른다 */
  canManageDocs?: boolean
  onHome: () => void; onSettings: () => void; onProject: () => void; onRequests: () => void
  /** 「개요」 탭: 프로젝트 상세의 개요로 이동 (#42) */ onOverview?: () => void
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
  const [preview, setPreview] = useState<Preview>(null)
  const [deleting, setDeleting] = useState<Doc[] | null>(null)

  const reload = useCallback(async () => { try { setData(await source.load()); setError('') } catch (e) { setError(errorMessage(e)) } }, [source])
  useEffect(() => { void reload() }, [reload])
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
    else if (page.kind === 'diff') content = <DiffView data={data} doc={data.docs.find((x) => x.documentId === page.documentId)} versions={page.versions} source={source} canJudge={props.canJudge} onBack={() => go({ kind: 'detail', documentId: page.documentId })} />
    else if (page.kind === 'reviews') content = <ReviewHistory source={source} onOpen={(id) => go({ kind: 'review', reviewId: id })} onBack={() => go({ kind: 'baseline' })} />
    else if (page.kind === 'review') content = <ReviewDetail key={page.reviewId} reviewId={page.reviewId} source={source} canJudge={props.canJudge} onBack={() => go({ kind: 'reviews' })} />
    else if (page.kind === 'compare') content = <CompareView data={data} source={source} draft={draft} targetId={page.targetId} setTarget={(id) => setPage({ kind: 'compare', targetId: id })}
      onBack={() => go({ kind: 'baseline' })} onAi={() => go({ kind: 'ai', step: 'confirm', base: page.targetId })} onDetail={(id) => go({ kind: 'detail', documentId: id })}
      onPreview={(x) => void openPreview(x.title, docLabel(data.docs, x.documentId, x.type)[1], x.documentId, x.documentVersionId)} />
    else if (page.kind === 'ai') content = <AiReview step={page.step} initialBase={page.base} data={data} draft={draft} source={source} canJudge={props.canJudge} setStep={(step) => setPage({ kind: 'ai', step, base: page.base })} onBack={() => go({ kind: 'compare', targetId: page.base || (draft ? 'draft' : data.baselines.find((b) => !b.current)?.id || '') })} onOpenReview={(id) => go({ kind: 'review', reviewId: id })} />
    else if (page.kind === 'draft' && draft) content = <DraftView draft={draft} setDraft={setDraft} panelOpen={!!panel} canJudge={props.canJudge}
      onLoad={() => setPanel({ tab: 'load', target: 'draft' })} onCancel={() => { setDraft(null); go({ kind: 'baseline' }) }}
      conflict={draftConflict} onSwap={(documentId) => setPanel({ tab: 'load', target: 'draft', swap: documentId })}
      onRestart={(keep) => {
        // 그 사이 바뀐 최신 기준선 위에서 다시 시작. keep이면 지금 변경안의 문서 구성을 그대로 가져간다
        if (!data.baseline && !keep) { setDraft(null); setDraftConflict(false); go({ kind: 'baseline' }); return }
        setDraft((d) => d && { from: data.baseline?.no || 0, items: keep ? d.items : data.baseline?.docs || [], effective: d.effective, baseId: data.baseline?.id ?? null })
        setDraftConflict(false)
      }}
      onSave={async () => {
        try {
          await source.saveDraft(draft.items.map((x) => ({ documentVersionId: x.documentVersionId, role: x.role })), draft.effective, undefined, draft.baseId)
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
        // 현재 기준선 문서를 그대로 담은 변경안으로 시작하고, 오른쪽에 '저장된 문서 불러오기'를 연다
        if (!draft) setDraft({ from: data.baseline?.no || 0, items: data.baseline?.docs || [], effective: today(), baseId: data.baseline?.id ?? null })
        go({ kind: 'draft' }); setPanel({ tab: 'load', target: 'draft' })
      }}
      onRole={(x, role) => run(() => source.setRole(x.documentVersionId, role), `${x.title}을 ${roleLabel(role)}으로 바꿨어요. 새 기준선 버전으로 기록돼요.`)}
      onRemove={(x) => run(() => source.remove(x.documentVersionId), `${x.title}을 기준선에서 뺐어요. 새 기준선 버전으로 기록돼요.`)}
      onPreview={(x) => void openPreview(x.title, docLabel(data.docs, x.documentId, x.type)[1], x.documentId, x.documentVersionId)} onDetail={(id) => go({ kind: 'detail', documentId: id })} />
  }

  return <AppFrame sidebar={{ active: '프로젝트', favorite: props.project.name, onFavorite: props.onProject }}><div className="wv-bd">
    <main className="wv-bd__main">
      <Header project={props.project} options={props.projectOptions} onSwitch={props.onSwitch} onHome={props.onHome} onAiJobs={() => go({ kind: 'reviews' })} onRequests={props.onRequests} onOverview={props.onOverview} />
      <div className="wv-bd__subtabs" role="tablist">
        <button type="button" role="tab" aria-selected={!docTab} className={!docTab ? 'is-selected' : ''} onClick={() => go(draft ? { kind: 'draft' } : { kind: 'baseline' })}>기준선</button>
        <button type="button" role="tab" aria-selected={docTab} className={docTab ? 'is-selected' : ''} onClick={() => go({ kind: 'archive' })}>문서함</button>
      </div>
      {!props.live && <p className="wv-bd__demo">미리보기 데이터예요. 로그인 후 프로젝트를 고르면 실제 문서와 기준선을 보여 줘요.</p>}
      {error && <p className="wv-bd__error" role="alert">{error}<button type="button" className="wv-bd__retry" onClick={() => { setError(''); void reload() }}>다시 불러오기</button><button type="button" onClick={() => setError('')} aria-label="닫기"><X size={14} /></button></p>}
      {notice && <p className="wv-bd__toast" role="status">{notice}</p>}
      <div className={`wv-bd__body${panel ? ' has-panel' : ''}`}>
        <section className="wv-bd__content">{content}</section>
        {panel && data && <RegisterPanel key={`${panel.target}-${panel.tab}-${panel.versionOf || ''}`} panel={panel} setPanel={setPanel} data={data} source={source} canJudge={props.canJudge}
          excluded={(panel.target === 'draft' ? draft?.items.map((x) => x.documentId) || [] : data.baseline?.docs.map((x) => x.documentId) || []).filter((id) => id !== panel.swap)}
          onRegister={async (files, target) => { const results = await source.register(files, target); await reload(); return results }}
          onPicked={async (picked) => {
            if (panel.target === 'draft') { setDraft((cur) => cur && { ...cur, items: [...cur.items.filter((x) => !picked.some((p) => p.documentId === x.documentId)), ...picked] }); setPanel(null); return }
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
  </div></AppFrame>
}
