import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { ChevronDown, ChevronUp, Eye, FileText, Plus, Search, X } from 'lucide-react'
import { MAX_FILE_BYTES, MAX_WORKBOOK_BYTES, type DocumentType, type JudgmentRole } from './api/documents'
import type { DocumentSubtype } from './api/baselineDocs'
import { errorMessage } from '../../shared/api/client'
import { Modal } from '../../components/Modal'
import { AutoFiles } from './DocumentAutoRegister'
import { isDraftNote, pendingOrder } from './autoRegisterLogic'
import { type BaseDoc, aiState, baselineLabel, type Doc, docStem, dot, type Group, groupOf, groups, guessCategory, isPdf, isWorkbook, judgeable, judgeHint, type NewFile, type Panel, type RegisterResult, roleLabel, size, type Snapshot, type Source, subtypeInfo, type Version } from './baselineDocsModel'

/* 문서 등록 패널 — 새 파일 등록 / 저장된 문서 불러오기 */
export function RegisterPanel({ panel, setPanel, data, source, canJudge, excluded, onRegister, onPicked, onChanged }: {
  panel: NonNullable<Panel>; setPanel: (panel: Panel) => void; data: Snapshot; source: Source; canJudge: boolean; excluded: string[]
  onRegister: (files: NewFile[], target: { mode: 'new' } | { mode: 'version'; documentId: string }) => Promise<RegisterResult[]>; onPicked: (picked: BaseDoc[]) => Promise<void> | void
  /** 자동 등록·수정 뒤 보관함 다시 불러오기 */
  onChanged: () => Promise<void>
}) {
  // AI 자동 등록이 기본 탭이고, 지금 화면은 '직접 등록' 탭으로 남긴다 (설계 9장 3). 특정 문서의 새 버전 등록은 직접 등록만
  const [how, setHow] = useState<'auto' | 'direct'>(panel.versionOf ? 'direct' : 'auto')
  // 등록 중에는 닫지 않는다 — 닫으면 결과를 볼 곳이 없어진다 (QA ABC-5)
  const [busy, setBusy] = useState(false)
  const close = useCallback(() => { if (!busy) setPanel(null) }, [busy, setPanel])
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey) }, [close])
  return <aside className="wv-bd__panel" aria-label="문서 등록">
    {/* 들어온 곳에 맞는 한 가지만 보여 준다: 문서함 '문서 등록'은 새 파일, 새 기준선 만들기의 '저장된 문서 불러오기'는 보관함 문서 */}
    <div className="wv-bd__panel-head"><h2>{panel.tab === 'load' ? '저장된 문서 불러오기' : panel.versionOf ? '새 버전 등록' : '새 파일 등록'}</h2><button type="button" aria-label="패널 닫기" disabled={busy} title={busy ? '등록이 끝날 때까지 기다려 주세요.' : undefined} onClick={close}><X size={18} /></button></div>
    <p className="wv-bd__panel-note">{panel.tab === 'load'
      ? '문서함에 저장된 문서에서 골라 기준선에 넣어요. 새 파일은 문서함에서 먼저 등록해 주세요.'
      : '등록한 문서는 문서함에 추가됩니다. 현재 기준선에는 자동으로 포함되지 않고, 분류를 계약서로 골라도 효력이 승인되지 않습니다.'}</p>
    {panel.tab === 'new' && !panel.versionOf && <div className="wv-bd__tabs" role="tablist" aria-label="등록 방식">
      {([['auto', 'AI 자동 등록'], ['direct', '직접 등록']] as const).map(([key, label]) => <button type="button" role="tab" key={key} aria-selected={how === key}
        className={how === key ? 'is-selected' : ''} disabled={busy} onClick={() => setHow(key)}>{label}</button>)}</div>}
    {/* 탭을 오가도 올린 내용이 남도록 두 탭을 모두 붙여 두고 안 보이는 쪽만 숨긴다 */}
    {panel.tab === 'new' ? <>
      {!panel.versionOf && <div hidden={how !== 'auto'}><AutoFiles data={data} source={source} onBusy={setBusy} onClose={() => setPanel(null)} onChanged={onChanged} /></div>}
      <div hidden={how !== 'direct' && !panel.versionOf}><NewFiles data={data} source={source} versionOf={panel.versionOf} onBusy={setBusy} onClose={() => setPanel(null)} onLoad={(registered) => setPanel({ ...panel, tab: 'load', preselect: registered })} onRegister={onRegister} /></div>
    </>
      : <LoadDocuments data={data} source={source} canJudge={canJudge} excluded={excluded} draft={panel.target === 'draft'} focus={panel.swap ? [panel.swap] : panel.preselect || []} swapping={!!panel.swap} onPick={onPicked} onCancel={() => setPanel(null)} />}
  </aside>
}

function CategoryModal({ onPick, onClose }: { onPick: (label: string, type: DocumentType, subtype: DocumentSubtype) => void; onClose: () => void }) {
  return <Modal label="문서 분류 선택" onClose={onClose} className="wv-bd-modal is-category">
    <div className="wv-bd-modal__head"><h2>문서 분류 선택</h2></div>
    <p className="wv-bd-modal__label">분류는 문서의 성격만 나타냅니다. 기준선 포함, 계약 효력, AI 근거 활용은 등록 후 따로 확인합니다.</p>
    {groups.map((g) => <section key={g.group} className="wv-bd-modal__group"><h3>{g.group}{g.note && <small>{g.note}</small>}</h3>
      <div>{g.items.map(([label, type, code]) => <button type="button" key={label} onClick={() => onPick(label, type, code)}>{label}</button>)}</div></section>)}
    <div className="wv-bd-modal__actions"><button type="button" onClick={onClose}>취소</button></div>
  </Modal>
}

function NewFiles({ data, source, versionOf, onBusy, onClose, onLoad, onRegister }: {
  data: Snapshot; source: Source; versionOf?: string; onBusy: (busy: boolean) => void; onClose: () => void; onLoad: (registered: string[]) => void
  onRegister: (files: NewFile[], target: { mode: 'new' } | { mode: 'version'; documentId: string }) => Promise<RegisterResult[]>
}) {
  const [files, setFiles] = useState<NewFile[]>([])
  const [mode, setMode] = useState<'new' | 'version'>(versionOf ? 'version' : 'new')
  const [target, setTarget] = useState(versionOf || '')
  const [rejected, setRejected] = useState<string[]>([])
  const [results, setResults] = useState<RegisterResult[] | null>(null)
  const [picking, setPicking] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  useEffect(() => { onBusy(sending) }, [sending, onBusy])
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const add = (list: FileList | null) => {
    if (!list || sending) return
    const ok: NewFile[] = [], bad: string[] = []
    for (const file of Array.from(list)) {
      const workbook = isWorkbook(file)
      if (!(workbook || isPdf(file))) { bad.push(`${file.name}: 지원하지 않는 파일이에요. PDF 또는 일정·공수 자료(XLSX)만 올릴 수 있어요.`); continue }
      if (file.size === 0) { bad.push(`${file.name}: 빈 파일(0바이트)이에요. 내용이 있는 파일을 골라 주세요.`); continue }
      if (file.size > (workbook ? MAX_WORKBOOK_BYTES : MAX_FILE_BYTES)) { bad.push(`${file.name}: ${workbook ? '10MB' : '50MB'}를 넘어요.`); continue }
      const guess = workbook ? null : guessCategory(file.name)
      ok.push({ key: `${file.name}-${file.size}-${file.lastModified}`, file, title: file.name.replace(/\.(pdf|xlsx)$/i, ''),
        label: workbook ? '일정·공수 자료' : guess?.label || '', type: workbook ? 'IMPACT_WORKBOOK' : guess?.type || '',
        subtype: workbook ? 'IMPACT_WORKBOOK' : guess?.subtype || null, note: '', workbook, auto: !!guess })
    }
    setRejected(bad); setResults(null)
    if (ok.some((file) => file.workbook)) setMode('new')
    setFiles((cur) => [...cur, ...ok.filter((n) => !cur.some((c) => c.key === n.key))])
  }
  const versionTargets = data.docs.filter((x) => x.type !== 'IMPACT_WORKBOOK')
  const hasWorkbook = files.some((file) => file.workbook)
  const completed = !!results?.length && results.every((result) => result.ok)
  const canContinueToBaseline = completed && results.some((result) => !result.workbook)
  const ready = files.length > 0 && (mode === 'version'
    ? !hasWorkbook && versionTargets.some((doc) => doc.documentId === target) && files.length === 1
    : files.every((file) => file.type && file.title.trim()))
  // 파일을 고른 순간 같은 내용의 파일이 이미 있는지 확인한다 (QA M2). 등록 때 서버가 한 번 더 막는다
  const [dupes, setDupes] = useState<Record<string, string | null>>({})
  useEffect(() => {
    files.filter((f) => !(f.key in dupes)).forEach((f) => {
      setDupes((d) => ({ ...d, [f.key]: null }))
      void source.duplicateFile(f.file).then((message) => { if (message) setDupes((d) => ({ ...d, [f.key]: message })) })
    })
  }, [files, dupes, source])
  const dupeCount = files.filter((f) => dupes[f.key]).length
  const blocker = dupeCount ? `이미 올라간 파일 ${dupeCount}개를 빼 주세요.` : !files.length ? '파일과 문서 분류를 선택해야 등록할 수 있습니다.' : mode === 'version' ? (!target ? '연결할 문서를 선택해 주세요.' : files.length > 1 ? '새 버전은 파일 하나씩 등록해요.' : '')
    : files.some((f) => !f.workbook && !f.type) ? '파일마다 문서 분류를 선택해 주세요.' : ''
  // 연타 방지: 상태(sending)는 다음 렌더에야 바뀌므로 같은 순간의 두 번째 클릭은 ref로 막는다 (QA ABC-2)
  const submitting = useRef(false)
  const submit = async () => {
    if (!ready || sending || submitting.current) return
    submitting.current = true
    setSending(true)
    const out = await onRegister(files, mode === 'version' ? { mode: 'version', documentId: target } : { mode: 'new' }).catch((e) => files.map((f) => ({ key: f.key, name: f.file.name, workbook: f.workbook, ok: false, message: errorMessage(e) })))
    setSending(false); submitting.current = false
    setResults((previous) => [...(previous ?? []).filter((result) => result.ok), ...out])
    const failed = new Set(out.filter((result) => !result.ok).map((result) => result.key))
    setFiles((current) => current.filter((file) => failed.has(file.key)))
  }
  const drop = (event: DragEvent) => { event.preventDefault(); setOver(false); add(event.dataTransfer.files) }
  return <div className="wv-bd__panel-body">
    <p className="wv-bd__label">파일</p>
    <p><a href={`${import.meta.env.BASE_URL}templates/impact-workbook-template.xlsx`} download>일정·공수 및 단가표 양식 다운로드</a></p>
    <div className={`wv-bd__dropzone is-left${over ? ' is-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <strong>파일을 드래그하거나 선택하세요.</strong><small>PDF 최대 50MB · 일정·공수 XLSX 최대 10MB</small>
      <button type="button" disabled={sending} onClick={() => input.current?.click()}><Plus size={16} />파일 선택</button>
      <small>등록 후 추출 상태를 확인할 수 있습니다.</small>
      <input ref={input} type="file" multiple hidden accept=".pdf,.xlsx,application/pdf" onChange={(e) => { add(e.target.files); e.target.value = '' }} />
    </div>
    {rejected.map((m) => <p key={m} className="wv-bd__field-error">{m}</p>)}
    {files.map((f) => <div key={f.key} className="wv-bd__file">
      <FileText size={18} /><span><strong>{f.file.name}</strong><small>{f.workbook ? 'XLSX' : 'PDF'} · {size(f.file.size)} · {dupes[f.key] ? '이미 올라간 파일' : '등록 대기'}</small></span>
      <button type="button" aria-label={`${f.file.name} 빼기`} disabled={sending} onClick={() => setFiles((cur) => cur.filter((x) => x.key !== f.key))}><X size={14} /></button>
      {dupes[f.key] && <p className="wv-bd__hint is-warning">{dupes[f.key]} 같은 파일은 다시 올리지 않아요.</p>}
      <input className="wv-bd__file-note" value={f.note} maxLength={1000} aria-label={`${f.file.name} 메모`} placeholder="등록·변경 메모 (선택)"
        onChange={(e) => setFiles((cur) => cur.map((x) => x.key === f.key ? { ...x, note: e.target.value } : x))} />
      {mode === 'new' && <div className="wv-bd__file-meta">
        <input value={f.title} aria-label="문서명" placeholder="문서명" onChange={(e) => setFiles((cur) => cur.map((x) => x.key === f.key ? { ...x, title: e.target.value } : x))} />
        <button type="button" className={f.type ? '' : 'is-empty'} disabled={f.workbook} onClick={() => setPicking(f.key)}>{f.workbook ? '금액·견적 · 일정·공수 자료' : f.type ? `${subtypeInfo(f.subtype ?? undefined)?.[0] || groupOf(f.type)} · ${f.label}` : '분류를 선택하세요'}<ChevronDown size={14} /></button>
        {f.auto && <small className="wv-bd__auto">파일 이름으로 자동 선택 · 맞지 않으면 바꿔 주세요</small>}
      </div>}
      {mode === 'new' && !f.workbook && !dupes[f.key] && (() => {
        const same = versionTargets.find((x) => docStem(x.title) === docStem(f.file.name) || docStem(x.title) === docStem(f.title))
        return same && <p className="wv-bd__hint is-suggest">보관함에 같은 문서 <strong>{same.title}</strong>(현재 V{same.latestNo ?? '-'})가 있어요.
          {files.length === 1 ? <button type="button" onClick={() => { setMode('version'); setTarget(same.documentId) }}>새 버전으로 올리기</button>
            : ' 새 버전으로 올리려면 이 파일만 남기고 "기존 문서의 새 버전"을 고르세요.'}</p>
      })()}
    </div>)}
    <p className="wv-bd__label">등록 대상</p>
    <label className={`wv-bd__radio${mode === 'new' ? ' is-checked' : ''}`}><input type="radio" checked={mode === 'new'} onChange={() => setMode('new')} /><span><strong>새 문서로 등록</strong><small>보관함에 별도 문서로 추가합니다.</small></span></label>
    <label className={`wv-bd__radio${mode === 'version' ? ' is-checked' : ''}`}><input type="radio" checked={mode === 'version'} onChange={() => setMode('version')} disabled={hasWorkbook || !versionTargets.length} /><span><strong>기존 문서의 새 버전</strong><small>선택한 문서의 버전 기록에 추가합니다.</small></span></label>
    {mode === 'version' && <label className="wv-bd__select">연결할 문서<select value={target} onChange={(e) => setTarget(e.target.value)}><option value="">문서 선택</option>
      {versionTargets.map((x) => <option key={x.documentId} value={x.documentId}>{x.title} · 현재 V{x.latestNo ?? '-'}</option>)}</select>
      <small>파일명이 같아도 자동으로 덮어쓰거나 새 버전으로 확정하지 않습니다. 대상 문서와 버전 번호를 확인하세요.</small></label>}
    {mode === 'version' && target && (() => {
      const doc = versionTargets.find((x) => x.documentId === target); if (!doc) return null
      const next = (doc.latestNo ?? 0) + 1
      const fileNo = (f: NewFile) => { const m = /[-_ ]?v(\d+)(?:\.\d+)*(?:\s*\(.*\))?$/i.exec(f.file.name.replace(/\.[a-z0-9]+$/i, '')); return m ? Number(m[1]) : null }
      const odd = files.map((f) => ({ f, n: fileNo(f) })).filter((x) => x.n != null && x.n !== next)
      return <p className={`wv-bd__hint${odd.length ? ' is-warning' : ''}`}>{files.length === 1 ? `V${next}로 등록돼요.` : `V${next}부터 차례로 등록돼요.`}
        {odd.map(({ f, n }) => <span key={f.key}> 파일 이름은 v{n}인데 V{next}로 붙어요. {n! > next ? '빠진 버전이 없는지' : '이미 올린 버전이 아닌지'} 확인해 주세요.</span>)}</p>
    })()}
    {(hasWorkbook || results?.some((result) => result.workbook)) && <p className="wv-bd__hint">일정·공수 자료는 Agent 3의 일정 영향 산정에만 사용됩니다. 기준선에 포함하거나 임베딩하지 않습니다.</p>}
    {(files.some((file) => !file.workbook) || results?.some((result) => !result.workbook)) && <p className="wv-bd__hint">PDF의 AI 근거 활용은 내용 추출이 끝난 뒤 기준선에 넣을 때 고릅니다.</p>}
    {results && <div className="wv-bd__results"><p className="wv-bd__label">등록 결과 <span>{results.filter((r) => r.ok).length}건 등록됨{results.some((r) => !r.ok) ? ` · ${results.filter((r) => !r.ok).length}건 실패` : ''}</span></p>
      {results.map((r) => <p key={r.key} className={r.ok ? '' : 'is-failed'}><strong>{r.name}</strong>{r.message}</p>)}</div>}
    {blocker && !results && <p className="wv-bd__muted">{blocker}</p>}
    <div className={`wv-bd__panel-actions${completed && !canContinueToBaseline ? ' is-single' : ''}`}>
      {(!completed || canContinueToBaseline) && <button type="button" onClick={canContinueToBaseline ? () => onLoad((results || []).filter((r) => r.ok && !r.workbook && r.documentId).map((r) => r.documentId!)) : onClose}>{canContinueToBaseline ? '기준선에 넣기' : '취소'}</button>}
      {completed && !canContinueToBaseline ? <button type="button" className="is-primary" onClick={onClose}>완료</button>
        : <button type="button" className="is-primary" disabled={sending || !ready || !!dupeCount} title={dupeCount ? blocker : undefined} onClick={() => void submit()}>{sending ? '등록 중…' : results?.some((r) => !r.ok) ? '다시 시도' : `${files.length > 1 ? `${files.length}개 ` : ''}문서 등록`}</button>}
    </div>
    {picking && <CategoryModal onClose={() => setPicking(null)} onPick={(label, type, subtype) => { setFiles((cur) => cur.map((x) => x.key === picking ? { ...x, label, type, subtype, auto: false } : x)); setPicking(null) }} />}
  </div>
}

function LoadDocuments({ data, source, canJudge, excluded, draft, focus = [], swapping = false, onPick, onCancel }: { data: Snapshot; source: Source; canJudge: boolean; excluded: string[]; draft: boolean; focus?: string[]; swapping?: boolean; onPick: (picked: BaseDoc[]) => Promise<void> | void; onCancel: () => void }) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState<Group | '전체'>('전체')
  const [open, setOpen] = useState<string | null>(swapping ? focus[0] ?? null : null)
  const [versions, setVersions] = useState<Record<string, Version[] | 'error'>>({})
  // 방금 등록한 문서는 최신 버전으로 미리 골라 둔다 (QA E-6). 버전 바꾸기로 열었으면 그 문서의 버전 목록을 연다 (QA E-5)
  const [picked, setPicked] = useState<Record<string, { versionId: string; versionNo: number; role: JudgmentRole }>>(() => swapping ? {} : Object.fromEntries(
    focus.map((id) => data.docs.find((x) => x.documentId === id)).filter((x): x is Doc => !!x && !!x.latestVersionId && x.processing === 'READY' && !excluded.includes(x.documentId) && x.type !== 'IMPACT_WORKBOOK')
      .map((x) => [x.documentId, { versionId: x.latestVersionId!, versionNo: x.latestNo ?? 1, role: (judgeable(x.type) ? 'BASELINE' : 'REFERENCE') as JudgmentRole }])))
  const [confirmFirst, setConfirmFirst] = useState(false)
  const [preview, setPreview] = useState<{ documentId: string; version: Version; url: string | null | 'loading' | 'error' } | null>(null)
  const [adding, setAdding] = useState(false)
  const waitingOrder = pendingOrder(data.docs)
  const list = data.docs.filter((x) => x.type !== 'IMPACT_WORKBOOK' && (group === '전체' || x.group === group) && x.title.toLowerCase().includes(query.trim().toLowerCase()))
  const loadVersions = async (doc: Doc) => {
    try { const vs = await source.versions(doc.documentId); setVersions((v) => ({ ...v, [doc.documentId]: vs })) } catch { setVersions((v) => ({ ...v, [doc.documentId]: 'error' })) }
  }
  // 미리 골라 둔 문서도 버전 메모(초안 표시)를 읽어 둔다
  useEffect(() => { Object.keys(picked).forEach((id) => { const d = data.docs.find((x) => x.documentId === id); if (d) void loadVersions(d) }) }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (swapping && focus[0]) { const d = data.docs.find((x) => x.documentId === focus[0]); if (d) void loadVersions(d) } }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  const check = (doc: Doc, on: boolean) => { if (on && versions[doc.documentId] === undefined) void loadVersions(doc); setPicked((p) => {
    const next = { ...p }
    if (on && doc.latestVersionId && doc.processing === 'READY') next[doc.documentId] = { versionId: doc.latestVersionId, versionNo: doc.latestNo || 1, role: canJudge && judgeable(doc.type) ? 'BASELINE' : 'REFERENCE' }
    else delete next[doc.documentId]
    return next
  }) }
  const showPreview = async (doc: Doc, version: Version) => {
    if (preview?.version.id === version.id) { setPreview(null); return }
    setPreview({ documentId: doc.documentId, version, url: 'loading' })
    try { setPreview({ documentId: doc.documentId, version, url: await source.previewUrl(version.fileObjectId) }) } catch { setPreview({ documentId: doc.documentId, version, url: 'error' }) }
  }
  const selected = Object.entries(picked).flatMap(([documentId, choice]): BaseDoc[] => {
    const doc = data.docs.find((item) => item.documentId === documentId)
    if (!doc || excluded.includes(documentId)) return []
    const loaded = versions[documentId]
    const processing = choice.versionId === doc.latestVersionId ? doc.processing
      : Array.isArray(loaded) ? loaded.find((v) => v.id === choice.versionId)?.processing : undefined
    if (processing !== 'READY') return []
    return [{ documentId, documentVersionId: choice.versionId, title: doc.title, type: doc.type, versionNo: choice.versionNo, role: choice.role, processing }]
  })
  const count = selected.length
  // 자동 등록 때 표지에서 초안·미승인 표시를 찾은 버전은 기준선에 넣기 전에 알린다 (버전 메모에 남겨 둔 표시를 읽는다)
  const draftPicked = selected.filter((x) => { const vs = versions[x.documentId]; return Array.isArray(vs) && isDraftNote(vs.find((v) => v.id === x.documentVersionId)?.note) })
  const hasUnavailableSelection = count < Object.keys(picked).length
  return <div className="wv-bd__panel-body">
    <p className="wv-bd__muted">색인이 완료된 문서만 기준선에 추가할 수 있어요.{Object.keys(waitingOrder).length ? ` 지금 ${Object.keys(waitingOrder).length}개를 AI가 차례로 읽고 있어요. 다 읽으면 고를 수 있어요.` : ''}</p>
    <label className="wv-bd__search"><input value={query} placeholder="문서 검색" onChange={(e) => setQuery(e.target.value)} /><Search size={18} /></label>
    <div className="wv-bd__chips">{(['전체', ...groups.map((g) => g.group)] as (Group | '전체')[]).map((g) => <button type="button" key={g} className={group === g ? 'is-selected' : ''} onClick={() => setGroup(g)}>{g}</button>)}</div>
    {!list.length ? <p className="wv-bd__none">{data.docs.length ? '조건에 맞는 문서가 없어요.' : '보관함에 저장된 문서가 없어요. 새 파일을 먼저 등록해 주세요.'}</p>
      : <ul className="wv-bd__saved">{list.map((doc) => {
        const blocked = excluded.includes(doc.documentId), vs = versions[doc.documentId], sel = picked[doc.documentId]
        return <li key={doc.documentId} className={`${open === doc.documentId ? 'is-open' : ''}${sel ? ' is-checked' : ''}`}>
          <div className="wv-bd__saved-head">
            <input type="checkbox" aria-label={`${doc.title} 선택`} disabled={blocked || !doc.latestVersionId || (!sel && doc.processing !== 'READY')} checked={!!sel} onChange={(e) => check(doc, e.target.checked)} />
            <span><strong>{doc.title}</strong><small>{sel ? `V${sel.versionNo} 선택` : `V${doc.latestNo ?? '-'}`} · {doc.subtype}{blocked ? ' · 이미 포함됨' : ''}{doc.latestVersionId && doc.processing !== 'READY' ? ` · ${aiState(doc.processing)[0]}${waitingOrder[doc.documentId] ? ` 약 ${waitingOrder[doc.documentId]}번째` : ''}` : ''}</small></span>
            <button type="button" onClick={() => { setOpen(open === doc.documentId ? null : doc.documentId); void loadVersions(doc) }} aria-expanded={open === doc.documentId}>버전 보기{open === doc.documentId ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</button>
          </div>
          {open === doc.documentId && <div className="wv-bd__versions">
            {vs === undefined ? <p>불러오는 중…</p> : vs === 'error' ? <p className="wv-bd__field-error">버전 목록을 불러오지 못했어요.</p>
              : vs.map((v, index) => {
                const processing = v.id === doc.latestVersionId ? doc.processing : v.processing
                return <div key={v.id} className="wv-bd__version-row">
                  <label><input type="radio" name={`v-${doc.documentId}`} disabled={blocked || processing !== 'READY'} checked={sel?.versionId === v.id}
                    onChange={() => setPicked((p) => ({ ...p, [doc.documentId]: { versionId: v.id, versionNo: v.no, role: p[doc.documentId]?.role || (canJudge && judgeable(doc.type) ? 'BASELINE' : 'REFERENCE') } }))} />
                    <span><strong>V{v.no}{index === 0 && <em>최신</em>}</strong><small>{dot(v.createdAt)} 등록{v.by ? ` · ${v.by}` : ''}{v.baselineNos.length ? ` · ${baselineLabel(v.baselineNos, data, '')}` : ''}{v.note ? ` · ${v.note}` : ''}{processing !== 'READY' ? ` · ${aiState(processing)[0]}` : ''}</small></span></label>
                  <button type="button" className="wv-bd__preview-btn" onClick={() => void showPreview(doc, v)}><Eye size={14} />미리보기</button>
                </div>
              })}
          </div>}
          {sel && <div className="wv-bd__role"><span>AI 사용 방식</span>
            {(['BASELINE', 'REFERENCE'] as JudgmentRole[]).map((role) => { const blocked = role === 'BASELINE' && (!canJudge || !judgeable(doc.type))
              return <button type="button" key={role} className={sel.role === role ? 'is-selected' : ''} disabled={blocked} title={blocked ? (canJudge ? '회의·보고·참고 문서는 참고용으로만 넣을 수 있어요.' : judgeHint) : undefined}
                onClick={() => setPicked((p) => ({ ...p, [doc.documentId]: { ...sel, role } }))}>{roleLabel(role)}</button> })}</div>}
          {preview?.documentId === doc.documentId && <div className="wv-bd__preview">
            <div><strong>{doc.subtype} V{preview.version.no} 미리보기</strong><button type="button" aria-label="미리보기 닫기" onClick={() => setPreview(null)}><X size={16} /></button></div>
            {preview.url === 'loading' ? <p>불러오는 중…</p> : preview.url === 'error' ? <p className="wv-bd__field-error">문서를 불러오지 못했어요. 권한이 없거나 파일을 찾을 수 없어요.</p>
              : preview.url ? <iframe title={`${doc.title} 미리보기`} src={preview.url} /> : <p>실제 서비스에서는 이 영역에 해당 버전의 PDF 원문을 표시합니다.</p>}
          </div>}
        </li>
      })}</ul>}
    {!!draftPicked.length && <p className="wv-bd__warning">초안·미승인 표시가 있는 문서가 있어요: {draftPicked.map((x) => `${x.title} V${x.versionNo}`).join(', ')}. 확정본인지 확인한 뒤 넣어 주세요.</p>}
    {hasUnavailableSelection && <p className="wv-bd__warning">색인이 완료되지 않은 선택 항목을 해제해 주세요.</p>}
    {confirmFirst && !draft && !data.baseline && <p className="wv-bd__warning" ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>첫 기준선 V1이 오늘부터 바로 현재 기준선으로 적용되고, 판단 근거 문서는 확정본으로 처리돼요. 맞으면 위 버튼을 한 번 더 눌러 주세요.</p>}
    {confirmFirst && !draft && data.baseline && <p className="wv-bd__warning" ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>선택한 {count}개 문서를 더한 기준선 V{data.baseline.no + 1}이 오늘부터 바로 현재 기준선으로 적용돼요. 지금 기준선 V{data.baseline.no}은 이전 기준선으로 남아요. 맞으면 위 버튼을 한 번 더 눌러 주세요.</p>}
    <div className="wv-bd__panel-foot"><span>{count ? `${count}개 선택됨` : '문서와 버전을 선택해 주세요'}</span>
      {count ? <button type="button" className="is-primary" disabled={adding || hasUnavailableSelection} onClick={async () => {
        // 첫 기준선과 현재 기준선에 추가는 바로 새 기준선으로 적용되므로 한 번 확인한다 (QA E-7, N-2)
        if (!draft && !confirmFirst) { setConfirmFirst(true); return }
        setAdding(true)
        await onPick(selected)
        setAdding(false)
      }}>{draft ? (swapping ? '이 버전으로 바꾸기' : '새 기준선에 추가') : !data.baseline ? (confirmFirst ? `첫 기준선 V1으로 적용` : `선택된 ${count}개로 첫 기준선 만들기`) : (confirmFirst ? `기준선 V${data.baseline.no + 1}으로 적용` : `선택된 ${count}개 기준선에 추가`)}</button> : <button type="button" className="is-primary" onClick={onCancel}>취소</button>}</div>
  </div>
}
