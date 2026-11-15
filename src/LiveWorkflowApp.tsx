import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, FileText, FolderKanban, ListChecks, Plus, RefreshCw, Settings2, X } from 'lucide-react'
import { ProjectsScreen, ProjectScreen, DocumentsScreen, ProjectCreateDialog, BaselineDocumentPicker, BaselineHistoryDialog, Dialog, Field, type Project, type ProjectDocument, type BaselineVersion, type ChangeRequest } from './WorkflowApp'
import { errorMessage, setDevelopmentContext, type DevelopmentContext } from './api/client'
import * as workflow from './api/workflow'
import './live-workflow.css'

type Screen = 'projects' | 'project' | 'documents' | 'requests' | 'request'
type Modal = 'project' | 'document' | 'baseline' | 'history' | 'request' | null
type LiveDocument = ProjectDocument & { versionId: string; approved: boolean; included: boolean }
const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
const contextKey = 'weave.development-context'
function storedContext(): DevelopmentContext | null {
  if (!import.meta.env.DEV) return null
  try {
    const saved = sessionStorage.getItem(contextKey)
    const value = saved ? JSON.parse(saved) : { companyId: import.meta.env.VITE_DEV_COMPANY_ID, memberId: import.meta.env.VITE_DEV_MEMBER_ID, role: import.meta.env.VITE_DEV_MEMBER_ROLE || 'PM' }
    return value && isUuid(value.companyId) && isUuid(value.memberId) && ['ADMIN', 'PM', 'MEMBER'].includes(value.role) ? value : null
  } catch { return null }
}
function storedIds(company: string): string[] {
  try { const ids: unknown = JSON.parse(localStorage.getItem(`weave.project-ids.${company}`) || '[]'); return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && isUuid(id)) : [] } catch { return [] }
}
function rememberProject(company: string, id: string) {
  try { localStorage.setItem(`weave.project-ids.${company}`, JSON.stringify([...new Set([...storedIds(company), id])])) } catch { /* storage is optional */ }
}

export default function LiveWorkflowApp() {
  const [context, setContext] = useState<DevelopmentContext | null>(storedContext)
  const [settings, setSettings] = useState(!context)
  const [screen, setScreen] = useState<Screen>('projects')
  const [projects, setProjects] = useState<Project[]>([])
  const [projectId, setProjectId] = useState('')
  const [documents, setDocuments] = useState<LiveDocument[]>([])
  const [baselines, setBaselines] = useState<BaselineVersion[]>([])
  const [baselineIds, setBaselineIds] = useState<string[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [requests, setRequests] = useState<ChangeRequest[]>([])
  const [requestId, setRequestId] = useState('')
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState<Modal>(null)
  const [notice, setNotice] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const mutationLock = useRef(false)
  const [reload, setReload] = useState(0)
  const project = projects.find((item) => item.id === projectId)

  useEffect(() => {
    setDevelopmentContext(context)
    setProjects([]); setProjectId(''); setScreen('projects'); setDocuments([]); setBaselines([]); setRequests([]); setErrors({}); setModal(null)
    if (!context) { setLoading(false); return }
    const controller = new AbortController()
    setLoading(true)
    // No GET /projects exists in the current backend. Restore IDs only; always fetch their data from the server.
    const defaults = import.meta.env.DEV && context.companyId === import.meta.env.VITE_DEV_COMPANY_ID
      ? String(import.meta.env.VITE_DEV_PROJECT_IDS || '').split(',').map((id) => id.trim()).filter(isUuid) : []
    const ids = [...new Set([...storedIds(context.companyId), ...defaults])]
    Promise.allSettled(ids.map((id) => workflow.getProject(id, controller.signal))).then((results) => {
      if (controller.signal.aborted) return
      setProjects(results.flatMap((result) => result.status === 'fulfilled' ? [workflow.projectModel(result.value)] : []))
      const failed = results.filter((result) => result.status === 'rejected')
      setErrors(failed.length ? { projects: `${failed.length}개 프로젝트 조회 실패: ${errorMessage((failed[0] as PromiseRejectedResult).reason)}` } : {})
      setLoading(false)
    })
    return () => controller.abort()
  }, [context])

  useEffect(() => {
    if (!projectId || !context) return
    const controller = new AbortController()
    setLoading(true); setDocuments([]); setBaselines([]); setBaselineIds([]); setSelectedIds([]); setRequests([]); setErrors({})
    const tasks = [workflow.getProject(projectId, controller.signal), workflow.getDocuments(projectId, controller.signal), workflow.getBaselines(projectId, controller.signal), workflow.getRequests(projectId, controller.signal)] as const
    Promise.allSettled(tasks).then(([detail, docs, history, changes]) => {
      if (controller.signal.aborted) return
      const nextErrors: Record<string, string> = {}
      if (detail.status === 'fulfilled') setProjects((current) => current.map((item) => item.id === projectId ? { ...workflow.projectModel(detail.value), documents: docs.status === 'fulfilled' ? docs.value.length : 0 } : item))
      else nextErrors.project = errorMessage(detail.reason)
      if (docs.status === 'fulfilled') setDocuments(docs.value)
      else nextErrors.documents = errorMessage(docs.reason)
      if (history.status === 'fulfilled') { setBaselines(history.value.history); setBaselineIds(history.value.ids); setSelectedIds(history.value.ids) }
      else nextErrors.baselines = errorMessage(history.reason)
      if (changes.status === 'fulfilled') setRequests(changes.value)
      else nextErrors.requests = errorMessage(changes.reason)
      setErrors(nextErrors); setLoading(false)
    })
    return () => controller.abort()
  }, [projectId, context, reload])

  const run = async (action: () => Promise<void>) => {
    if (mutationLock.current) return
    mutationLock.current = true; setBusy(true); setNotice('')
    try { await action() } catch (error) { setNotice(errorMessage(error)) }
    finally { mutationLock.current = false; setBusy(false) }
  }
  const closeModal = useCallback(() => { if (!mutationLock.current) setModal(null) }, [])
  const refresh = () => setReload((value) => value + 1)
  const openProject = (id: string) => { setProjectId(id); setScreen('project'); setNotice('') }
  const configure = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const value: DevelopmentContext = { companyId: String(data.get('companyId')).trim(), memberId: String(data.get('memberId')).trim(), role: data.get('role') as DevelopmentContext['role'] }
    if (!isUuid(value.companyId) || !isUuid(value.memberId)) { setNotice('회사 ID와 구성원 ID는 UUID 형식으로 입력해 주세요.'); return }
    try { sessionStorage.setItem(contextKey, JSON.stringify(value)) } catch { /* memory still works */ }
    setContext(value); setSettings(false); setNotice('')
  }
  const createProject = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = new FormData(event.currentTarget)
    void run(async () => {
      const created = await workflow.createProject(data)
      if (context) rememberProject(context.companyId, created.projectId)
      // POST has committed. Close the form before GET so a failed refresh cannot cause duplicate creation.
      setModal(null)
      try {
        const detail = await workflow.getProject(created.projectId)
        // 역할·담당자·계약 금액은 생성 API에 아직 필드가 없어 화면 목록에만 반영한다.
        const createdModel = { ...workflow.projectModel(detail), role: String(data.get('role')).trim(), manager: String(data.get('manager')).trim(), amount: Number(data.get('amount')) }
        setProjects((current) => [createdModel, ...current.filter((item) => item.id !== created.projectId)])
        openProject(created.projectId)
      } catch (error) { setNotice(`프로젝트가 생성되었습니다. ID: ${created.projectId}. 상세 조회 실패: ${errorMessage(error)}`) }
    })
  }
  const openById = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const id = String(new FormData(event.currentTarget).get('projectId')).trim()
    if (!isUuid(id)) { setNotice('프로젝트 UUID를 입력해 주세요.'); return }
    void run(async () => {
      const value = await workflow.getProject(id)
      if (context) rememberProject(context.companyId, id)
      setProjects((current) => [workflow.projectModel(value), ...current.filter((item) => item.id !== id)])
      openProject(id)
    })
  }

  return <div className={`workspace-shell live-shell ${screen === 'projects' ? 'overview-shell' : ''}`}>
    <div className="live-connection-bar"><span>{import.meta.env.DEV ? '로컬 API 연동 · 로그인 생략' : '백엔드 API'}{context ? ` · ${context.role}` : ''}</span><button onClick={() => setSettings((value) => !value)} disabled={busy}><Settings2 size={14} />연결 설정</button><a href="?demo=1">디자인 데모</a></div>
    {settings && <section className="live-connection-panel"><h2>로그인 없이 로컬 백엔드 연결</h2>{import.meta.env.DEV ? <><p>백엔드 local 프로필에 등록된 테스트 회사와 구성원의 ID를 입력하세요. 실제 Google 인증을 대신하는 개발 전용 설정입니다.</p><form onSubmit={configure}><Field label="회사 ID"><input name="companyId" defaultValue={context?.companyId} placeholder="회사 UUID" required /></Field><Field label="구성원 ID"><input name="memberId" defaultValue={context?.memberId} placeholder="회사 구성원 UUID" required /></Field><Field label="회사 역할"><select name="role" defaultValue={context?.role || 'PM'}><option>ADMIN</option><option>PM</option><option>MEMBER</option></select></Field><button className="primary-button" disabled={busy} type="submit">설정 적용</button></form><p>설정 적용은 인증 성공을 의미하지 않습니다. 실제 API 응답에서 권한을 확인합니다.</p></> : <p>운영 환경에서는 Google 로그인 후 사용자·회사 정보를 연결해야 합니다. 개발 인증 헤더는 전송하지 않습니다.</p>}</section>}
    {notice && <div className="live-notice" role="alert"><span>{notice}</span><button onClick={() => setNotice('')} aria-label="알림 닫기"><X size={16} /></button></div>}
    {screen === 'projects' ? <main className="workspace-main">
      {context && <form className="live-open-project" onSubmit={openById}><label htmlFor="open-project-id">기존 프로젝트 열기</label><input id="open-project-id" name="projectId" placeholder="프로젝트 UUID" required /><button className="secondary-button" disabled={busy}>열기</button><small>현재 백엔드에 전체 목록 API가 없어 ID로 열거나 새로 생성합니다.</small></form>}
      {loading && <p className="live-state" role="status">프로젝트를 불러오는 중입니다.</p>}
      {errors.projects && <p className="live-error" role="alert">{errors.projects}</p>}
      <ProjectsScreen live projects={projects} requests={[]} search={search} setSearch={setSearch} onOpen={openProject} onCreate={() => context ? setModal('project') : setSettings(true)} />
    </main> : project && <>
      <aside className="app-sidebar"><button className="wordmark" onClick={() => { setScreen('projects'); setProjectId('') }}>Brand Message</button><p className="live-project-name">{project.name}</p>{([{ id: 'projects', label: '전체 프로젝트', icon: FolderKanban }, { id: 'project', label: '프로젝트 개요', icon: FolderKanban }, { id: 'documents', label: '문서 · 기준선', icon: FileText }, { id: 'requests', label: '변경 요청', icon: ListChecks }] as const).map((item) => <button key={item.id} className={`side-link ${screen === item.id ? 'active' : ''}`} onClick={() => { setScreen(item.id); if (item.id === 'projects') setProjectId('') }}><item.icon size={17} />{item.label}</button>)}</aside>
      <main className="workspace-main"><header className="workspace-topbar"><span>{project.name}</span><button className="secondary-button" disabled={loading || busy} onClick={refresh}><RefreshCw size={14} />새로고침</button></header>
        {loading && <p className="live-state" role="status">서버 데이터를 불러오는 중입니다.</p>}
        {Object.entries(errors).map(([key, message]) => <div key={key} className="live-error" role="alert"><strong>{{ project: '프로젝트', documents: '문서', baselines: '기준선', requests: '변경 요청' }[key]} 조회 실패</strong><p>{message}</p>{key === 'requests' && <small>현재 백엔드의 변경 요청 API는 인증 구성원 request attribute 연결이 필요합니다.</small>}<button onClick={refresh} disabled={loading}>다시 시도</button></div>)}
        {!loading && screen === 'project' && !errors.project && <ProjectScreen baselineCount={baselines.length} unavailable={Object.keys(errors)} project={project} baseline={baselines.find((value) => value.version === project.baseline)} documents={documents} baselineIds={baselineIds} requests={requests} onDocuments={() => setScreen('documents')} onRequests={() => setScreen('requests')} onNewRequest={() => setModal('request')} onOpenRequest={(id) => { setRequestId(id); setScreen('request') }} onEditBaseline={() => setModal('baseline')} onNewBaseline={() => setModal('baseline')} />}
        {!loading && screen === 'documents' && !errors.documents && <DocumentsScreen appliedBaselineIds={baselineIds} project={project} baseline={baselines.find((value) => value.version === project.baseline)} documents={documents} baselineIds={selectedIds} setBaselineIds={setSelectedIds} onUpload={() => setModal('document')} onSetBaseline={() => setModal('baseline')} onHistory={() => setModal('history')} />}
        {!loading && screen === 'requests' && <section className="page-wrap"><div className="live-section-heading"><h1>변경 요청</h1><button className="primary-button" onClick={() => setModal('request')}><Plus size={16} />요청 등록</button></div>{!errors.requests && (requests.length ? requests.map((request) => <button className="live-request-row" key={request.id} onClick={() => { setRequestId(request.id); setScreen('request') }}><span>{request.number}</span><strong>{request.title}</strong><span>{request.status}</span><small>{request.received}</small></button>) : <p className="live-state">등록된 변경 요청이 없습니다.</p>)}</section>}
        {screen === 'request' && <LiveRequestDetail key={requestId} projectId={projectId} requestId={requestId} onBack={() => setScreen('requests')} />}
      </main>
    </>}
    {modal === 'project' && <ProjectCreateDialog backendMode onClose={closeModal} onSubmit={createProject} />}
    {modal === 'document' && project && <Dialog title="문서 등록" kicker={project.name} onClose={closeModal} submitLabel="업로드하고 문서 등록" onSubmit={(event) => {
      event.preventDefault(); const data = new FormData(event.currentTarget)
      void run(async () => { await workflow.uploadDocument(projectId, data); setModal(null); setNotice('문서를 등록했습니다. 색인 상태는 새로고침으로 확인할 수 있습니다.'); refresh() })
    }}><Field label="문서명"><input name="title" required maxLength={500} /></Field><div className="form-two"><Field label="문서 유형"><select name="type">{Object.entries(workflow.documentTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field><Field label="승인 상태"><select name="approval"><option value="DRAFT">초안</option><option value="APPROVED">승인 완료</option></select></Field></div><Field label="적용일"><input name="effective" type="date" /></Field><Field label="PDF 파일 (최대 50MB)"><input name="file" type="file" accept="application/pdf,.pdf" required /></Field><p className="dialog-hint">파일 저장소 업로드와 문서 등록이 모두 완료된 뒤 목록에 반영합니다.</p></Dialog>}
    {modal === 'baseline' && project && <BaselineDocumentPicker project={project} documents={documents.filter((item) => item.approved && item.versionId)} initialIds={selectedIds.filter((id) => documents.some((item) => item.id === id && item.approved))} onClose={closeModal} onSave={(ids, effective, reason) => { void run(async () => {
      const versions = ids.map((id) => documents.find((item) => item.id === id)?.versionId)
      if (versions.some((id) => !id)) throw new Error('문서의 버전 정보를 다시 불러와 주세요.')
      await workflow.createBaseline(projectId, versions as string[], effective, reason); setModal(null); setNotice('새 기준선을 저장했습니다.'); refresh()
    }) }} />}
    {modal === 'history' && project && <BaselineHistoryDialog project={project} baselines={baselines} onClose={closeModal} />}
    {modal === 'request' && project && <Dialog title="변경 요청 등록" kicker={project.name} submitLabel="요청 등록" onClose={closeModal} onSubmit={(event) => {
      event.preventDefault(); const data = new FormData(event.currentTarget)
      void run(async () => {
        const created = await workflow.createRequest(projectId, data)
        const review = await workflow.createReview(projectId, created.changeRequestId)
        await workflow.decomposeReview(projectId, created.changeRequestId, review.reviewVersionId)
        setModal(null)
        setRequestId(created.changeRequestId)
        setScreen('request')
        refresh()
      })
    }}><Field label="요청 제목"><input name="title" required maxLength={500} /></Field><div className="form-two"><Field label="요청자"><input name="requester" maxLength={500} /></Field><Field label="우선순위"><select name="priority"><option value="NORMAL">보통</option><option value="HIGH">높음</option><option value="LOW">낮음</option></select></Field></div><div className="form-two"><Field label="접수 경로"><select name="channel"><option value="EMAIL">이메일</option><option value="MEETING">미팅</option><option value="MESSENGER">메신저</option><option value="OTHER">기타</option></select></Field><Field label="접수 일시"><input name="receivedAt" type="datetime-local" required defaultValue={new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)} /></Field></div><Field label="요청 원문"><textarea name="originalText" rows={5} required /></Field></Dialog>}
    {busy && <div className="live-busy" role="status" aria-live="polite">서버에 저장 중입니다…</div>}
  </div>
}

function LiveRequestDetail({ projectId, requestId, onBack }: { projectId: string; requestId: string; onBack: () => void }) {
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof workflow.getRequest>> | null>(null)
  const [items, setItems] = useState<{ id: string | null; content: string; kind: string; sourceId: string | null; sourceStart: number | null; sourceEnd: number | null }[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [reason, setReason] = useState('')
  const lock = useRef(false)
  const [judgment, setJudgment] = useState<{ itemId: string; scope: string } | null>(null)
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError(''); setDetail(null)
    workflow.getRequest(projectId, requestId, controller.signal).then((value) => {
      if (controller.signal.aborted) return
      setDetail(value); setRevision(value.review?.itemRevision || 0)
      setItems(value.review?.items.map((item) => ({ id: item.requestItemId, kind: item.itemType, content: item.content, sourceId: item.requestSourceId, sourceStart: item.sourceStart, sourceEnd: item.sourceEnd })) || [])
      setLoading(false)
    }).catch((error) => { if (!controller.signal.aborted) { setError(errorMessage(error)); setLoading(false) } })
    return () => controller.abort()
  }, [projectId, requestId, reload])
  const run = async (action: () => Promise<void>) => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(''); setMessage('')
    try { await action() } catch (error) { setError(errorMessage(error)) } finally { lock.current = false; setBusy(false) }
  }
  return <section className="page-wrap"><button className="back-link" onClick={onBack}><ArrowLeft size={15} />변경 요청 목록</button>{loading && <p role="status">변경 요청을 불러오는 중입니다.</p>}{error && <div className="live-error" role="alert">{error}<button disabled={busy} onClick={() => setReload((value) => value + 1)}>다시 조회</button></div>}{message && <p role="status">{message}</p>}{detail && <><h1>{detail.model.title}</h1><p>{detail.model.number} · {detail.model.status}</p><section className="content-section"><h2>요청 원문</h2>{detail.value.sources.map((source) => <article key={source.requestSourceId}><p>{source.requester || '요청자 미지정'} · {source.channel} · {source.receivedAt}</p><p className="live-original">{source.originalText}</p></article>)}</section><section className="content-section"><h2>요청 항목 검토</h2><p>Agent 1이 요청 원문을 분석하여 항목을 채웁니다. 항목을 직접 수정하거나 추가할 수 있습니다.</p>{!detail.review ? <button className="primary-button" disabled={busy} onClick={() => { void run(async () => { const review = await workflow.createReview(projectId, requestId); await workflow.decomposeReview(projectId, requestId, review.reviewVersionId); setReload((value) => value + 1) }) }}>검토 버전 생성</button> : <form onSubmit={(event) => {
    event.preventDefault()
    void run(async () => {
      const saved = await workflow.saveItems(projectId, requestId, detail.review!.reviewVersionId, { expectedItemRevision: revision, reason: reason.trim(), items: items.map((item) => ({ requestItemId: item.id, itemType: item.kind, content: item.content.trim(), requestSourceId: item.sourceId, sourceStart: item.sourceStart, sourceEnd: item.sourceEnd, predecessorItemIds: [] })) })
      setDetail((current) => current ? { ...current, review: saved } : current); setRevision(saved.itemRevision); setItems(saved.items.map((item) => ({ id: item.requestItemId, kind: item.itemType, content: item.content, sourceId: item.requestSourceId, sourceStart: item.sourceStart, sourceEnd: item.sourceEnd }))); setMessage('서버에 요청 항목을 저장했습니다.'); setReason('')
    })
  }}><fieldset disabled={busy || detail.review.reviewStatus !== 'DRAFT'} className="live-item-fieldset">{items.map((item, index) => <article className="live-edit-item" key={item.id || `new-${index}`}><div><label>항목 유형<input required maxLength={30} value={item.kind} onChange={(event) => setItems((current) => current.map((value, position) => position === index ? { ...value, kind: event.target.value } : value))} /></label><button type="button" onClick={() => setItems((current) => current.filter((_, position) => position !== index))}>삭제</button></div><textarea aria-label={`요청 항목 ${index + 1}`} required value={item.content} onChange={(event) => setItems((current) => current.map((value, position) => position === index ? { ...value, content: event.target.value } : value))} /></article>)}<button className="secondary-button" type="button" onClick={() => setItems((current) => [...current, { id: null, content: '', kind: 'CHANGE', sourceId: detail.value.sources[0]?.requestSourceId || null, sourceStart: null, sourceEnd: null }])}><Plus size={14} />항목 추가</button><Field label="변경 사유"><input required value={reason} onChange={(event) => setReason(event.target.value)} /></Field><button type="submit" className="primary-button">요청 항목 저장</button></fieldset>{detail.review.reviewStatus !== 'DRAFT' && <p>이 검토 버전은 {detail.review.reviewStatus} 상태로 수정할 수 없습니다.</p>}</form>}</section>{Boolean(detail.review?.items.length) && <section className="content-section"><h2>범위 판단</h2><p>서버에 저장된 항목에 대해 판단과 사유를 기록합니다.</p>{detail.review!.items.map((item) => <article className="live-judgment" key={item.requestItemId}><strong>{item.content}</strong><div>{[{ value: 'IN_SCOPE', label: '범위 내' }, { value: 'UNCLEAR', label: '추가 확인' }, { value: 'OUT_OF_SCOPE', label: '범위 외' }].map((scope) => <button key={scope.value} className="secondary-button" disabled={busy} onClick={() => setJudgment({ itemId: item.requestItemId, scope: scope.value })}>{scope.label}</button>)}</div></article>)}</section>}</>}{judgment && <Dialog title="범위 판단 저장" kicker={judgment.scope} onClose={() => !busy && setJudgment(null)} submitLabel="판단 저장" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); void run(async () => { await workflow.saveJudgment(projectId, judgment.itemId, judgment.scope, String(data.get('reason')).trim()); setJudgment(null); setMessage('범위 판단을 서버에 저장했습니다.') }) }}><Field label="판단 사유"><textarea name="reason" required rows={4} /></Field></Dialog>}{busy && <div className="live-busy" role="status">서버에 저장 중입니다…</div>}</section>
}

// Authentication is deliberately separate from the workflow. Google login can later
// call setApiSession() in api/client.ts before mounting the authenticated workspace.
