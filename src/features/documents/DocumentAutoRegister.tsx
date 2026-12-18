import { Result as ProtectionResult } from '../protection/Protection'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { AlertTriangle, CheckCircle2, FileText, Loader2, MinusCircle, Pencil, Plus, X, XCircle } from 'lucide-react'
import { MAX_FILE_BYTES, MAX_WORKBOOK_BYTES } from './api/documents'
import type { DocumentSubtype } from './api/baselineDocs'
import { errorMessage } from '../../shared/api/client'
import { Modal } from '../../components/Modal'
import { moveTargetGroups, needsReview, PARALLEL, runPool, startResults, titleAfterFix, waitingCards } from './autoRegisterLogic'
import { type AutoEdit, type AutoResult, type AutoStage, groups, isPdf, isWorkbook, size, type Snapshot, type Source, subtypeInfo } from './baselineDocsModel'

/* AI 자동 등록 — 파일만 고르면 AI가 종류·새 문서/새 버전·문서명을 맞춘다 (docs/document-auto-register.md 6.1·6.2) */

const stageText: Record<AutoStage, string> = {
  waiting: '대기 중', uploading: '올리는 중…', judging: 'AI 판단 중…', registering: '등록 중…', done: '등록됨', skipped: '등록 안 함', failed: '실패',
}
const running = (stage: AutoStage) => stage === 'uploading' || stage === 'judging' || stage === 'registering' || stage === 'waiting'
type Picked = { key: string; file: File; workbook: boolean }

export function AutoFiles({ data, source, onBusy, onClose, onChanged }: {
  data: Snapshot; source: Source; onBusy: (busy: boolean) => void; onClose: () => void; onChanged: () => Promise<void>
}) {
  const [files, setFiles] = useState<Picked[]>([])
  const [rejected, setRejected] = useState<string[]>([])
  const [results, setResults] = useState<AutoResult[]>([])
  const [sending, setSending] = useState(false)
  const [editing, setEditing] = useState<AutoResult | null>(null)
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { onBusy(sending) }, [sending, onBusy])
  // 파일을 고른 순간 같은 내용의 파일이 이미 있는지 확인한다. 등록 때 서버가 한 번 더 막는다
  const [dupes, setDupes] = useState<Record<string, string | null>>({})
  useEffect(() => {
    files.filter((f) => !(f.key in dupes)).forEach((f) => {
      setDupes((d) => ({ ...d, [f.key]: null }))
      void source.duplicateFile(f.file).then((message) => { if (message) setDupes((d) => ({ ...d, [f.key]: message })) })
    })
  }, [files, dupes, source])

  const add = (list: FileList | null) => {
    if (!list || sending) return
    const ok: Picked[] = [], bad: string[] = []
    for (const file of Array.from(list)) {
      const workbook = isWorkbook(file)
      if (!(workbook || isPdf(file))) { bad.push(`${file.name}: 지원하지 않는 파일이에요. PDF 또는 일정·공수 자료(XLSX)만 올릴 수 있어요.`); continue }
      if (file.size === 0) { bad.push(`${file.name}: 빈 파일(0바이트)이에요. 내용이 있는 파일을 골라 주세요.`); continue }
      if (file.size > (workbook ? MAX_WORKBOOK_BYTES : MAX_FILE_BYTES)) { bad.push(`${file.name}: ${workbook ? '10MB' : '50MB'}를 넘어요.`); continue }
      ok.push({ key: `${file.name}-${file.size}-${file.lastModified}`, file, workbook })
    }
    setRejected(bad)
    setFiles((cur) => [...cur, ...ok.filter((n) => !cur.some((c) => c.key === n.key))])
  }
  const update = (key: string, patch: Partial<AutoResult>) => setResults((cur) => cur.map((r) => r.key === key ? { ...r, ...patch } : r))
  const dupeCount = files.filter((f) => dupes[f.key]).length

  const submitting = useRef(false)
  const submit = async () => {
    if (!files.length || dupeCount || submitting.current) return
    submitting.current = true; setSending(true)
    const queue = [...files]
    // 대기 카드는 지금 만들어 둔다. 상태 갱신 함수는 나중에 실행되므로 그 안에서 queue를 읽으면 이미 꺼낸 파일이 빠진다
    const waiting = waitingCards(queue.map((f) => ({ key: f.key, name: f.file.name, workbook: f.workbook })))
    setResults((cur) => startResults(cur, waiting))
    setFiles([])
    await runPool(queue, PARALLEL, async (item) => {
      try {
        const out = await source.autoRegister(item.file, item.workbook, (stage) => update(item.key, { stage }))
        update(item.key, out)
      } catch (e) { update(item.key, { stage: 'failed', message: errorMessage(e) }) }
    })
    await onChanged().catch(() => undefined)
    setSending(false); submitting.current = false
  }
  // 결과를 확인했다고 남긴다 — 내 보관함 화면에서 NEW 배지가 사라진다
  const seen = (r: AutoResult) => { if (r.documentId && r.documentVersionId) void source.markSeen(r.documentId, r.documentVersionId).catch(() => undefined) }
  const confirm = (r: AutoResult) => { update(r.key, { review: false }); seen(r) }
  // 확인 필요 항목을 한 번에 맞다고 확인한다
  const confirmAll = () => needsReview(results).forEach(confirm)
  const finish = () => { results.filter((r) => r.stage === 'done').forEach(seen); void onChanged(); onClose() }

  const done = results.filter((r) => r.stage === 'done')
  const review = done.filter((r) => r.review).length
  const skipped = results.filter((r) => r.stage === 'skipped').length
  const failed = results.filter((r) => r.stage === 'failed').length
  const busy = results.some((r) => running(r.stage))
  const drop = (event: DragEvent) => { event.preventDefault(); setOver(false); add(event.dataTransfer.files) }

  return <div className="wv-bd__panel-body">
    <div className={`wv-bd__dropzone is-left${over ? ' is-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <strong>여기에 PDF·XLSX를 끌어다 놓거나 선택하세요.</strong><small>여러 개를 한 번에 올릴 수 있어요 · PDF 최대 50MB · 일정·공수 XLSX 최대 10MB</small>
      <button type="button" disabled={sending} onClick={() => input.current?.click()}><Plus size={16} />파일 선택</button>
      <input ref={input} type="file" multiple hidden accept=".pdf,.xlsx,application/pdf" onChange={(e) => { add(e.target.files); e.target.value = '' }} />
    </div>
    {rejected.map((m) => <p key={m} className="wv-bd__field-error">{m}</p>)}
    {files.length > 0 && <p className="wv-bd__label">선택한 파일 {files.length}개</p>}
    {files.map((f) => <div key={f.key} className="wv-bd__file">
      <FileText size={18} /><span><strong>{f.file.name}</strong><small>{f.workbook ? 'XLSX' : 'PDF'} · {size(f.file.size)}{dupes[f.key] ? ' · 이미 올라간 파일' : ''}</small></span>
      <button type="button" aria-label={`${f.file.name} 빼기`} disabled={sending} onClick={() => setFiles((cur) => cur.filter((x) => x.key !== f.key))}><X size={14} /></button>
      {dupes[f.key] && <p className="wv-bd__hint is-warning">{dupes[f.key]} 같은 파일은 다시 올리지 않아요.</p>}
    </div>)}
    {!results.length && <p className="wv-bd__hint">종류·버전·문서명은 AI가 문서 내용을 보고 맞춰요. 등록한 문서는 보관함에만 추가되고, 기준선에는 자동으로 들어가지 않아요.</p>}

    {results.length > 0 && <div className="wv-bd__auto-results" aria-live="polite">
      <div className="wv-bd__auto-summary"><p className="wv-bd__label">등록 결과 <span>{results.length}개 중 {done.length}개 등록{review ? ` · 확인 필요 ${review}개` : ''}{skipped ? ` · 등록 안 함 ${skipped}개` : ''}{failed ? ` · 실패 ${failed}개` : ''}</span></p>
        {review > 1 && <button type="button" disabled={busy} onClick={confirmAll}>확인 필요 {review}개 모두 맞아요</button>}</div>
      {results.map((r) => <ResultCard key={r.key} r={r} onEdit={() => setEditing(r)} onConfirm={() => confirm(r)} />)}
    </div>}

    <div className="wv-bd__panel-actions">
      {files.length > 0 || !results.length
        ? <><button type="button" disabled={sending} onClick={onClose}>취소</button>
          <button type="button" className="is-primary" disabled={sending || !files.length || !!dupeCount} title={dupeCount ? `이미 올라간 파일 ${dupeCount}개를 빼 주세요.` : undefined}
            onClick={() => void submit()}>{sending ? '등록 중…' : `${files.length ? `${files.length}개 ` : ''}등록`}</button></>
        : <><button type="button" className="is-primary" disabled={busy} onClick={finish}>완료</button></>}
    </div>
    {editing && <EditModal result={editing} data={data} onClose={() => setEditing(null)} onSave={async (edit) => {
      const out = await source.fixRegistration(editing, edit)
      // 다른 문서로 옮겼으면 카드 제목도 그 문서 이름으로 바꾼다
      out.title = titleAfterFix({ ...editing, ...out }, edit.link, data.docs)
      update(editing.key, out); seen({ ...editing, ...out }); setEditing(null); await onChanged().catch(() => undefined)
    }} />}
  </div>
}

function ResultCard({ r, onEdit, onConfirm }: { r: AutoResult; onEdit: () => void; onConfirm: () => void }) {
  const j = r.judgment
  const info = subtypeInfo(r.subtype ?? j?.documentSubtype)
  const icon = running(r.stage) ? <Loader2 size={16} className="is-spin" /> : r.stage === 'failed' ? <XCircle size={16} />
    : r.stage === 'skipped' ? <MinusCircle size={16} /> : r.review ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />
  const state = r.stage === 'done' ? (r.review ? 'is-review' : 'is-done') : `is-${r.stage}`
  return <div className={`wv-bd__auto-card ${state}`}>
    <div className="wv-bd__auto-head">{icon}
      <span><strong>{r.stage === 'done' || r.stage === 'skipped' ? r.title : r.name}</strong>
        <small>{r.stage === 'done' ? `${info ? `${info[0]} · ${info[1]}` : ''} · ${(r.versionNo ?? 1) > 1 ? `기존 문서의 V${r.versionNo}` : '새 문서 V1'}` : stageText[r.stage]}</small></span>
      {r.stage === 'done' && <button type="button" onClick={onEdit}><Pencil size={13} />수정</button>}
    </div>
    {(r.stage === 'done' || r.stage === 'skipped') && <small className="wv-bd__auto-file">올린 파일: {r.name}</small>}
    {r.stage === 'done' && r.review && <p className="wv-bd__hint is-warning">{j?.status === 'FAILED' ? (j.message ?? 'AI 판단에 실패했어요. 종류와 버전을 직접 확인해 주세요.')
      : `AI가 ${j && !j.linkConfident ? (j.subtypeConfident ? '새 문서/새 버전 연결을' : '종류와 새 문서/새 버전 연결을') : '종류를'} 확신하지 못했어요. 맞는지 확인해 주세요.`}
      <button type="button" onClick={onConfirm}>맞아요</button></p>}
    {j?.masking && <ProtectionResult title="문서 등록 판단" report={j.masking} texts={[r.name]}/>}
    {j?.reason && r.stage !== 'failed' && <small className="wv-bd__auto-reason is-oneline" title={j.reason}>AI 판단: {j.reason}{j.scanned ? ' (스캔 문서를 읽어서 판단)' : ''}</small>}
    {r.message && <small className={r.stage === 'failed' ? 'wv-bd__field-error' : 'wv-bd__auto-reason'}>{r.message}</small>}
  </div>
}

function EditModal({ result, data, onClose, onSave }: { result: AutoResult; data: Snapshot; onClose: () => void; onSave: (edit: AutoEdit) => Promise<void> }) {
  const attached = (result.versionNo ?? 1) > 1
  const [title, setTitle] = useState(result.title ?? '')
  const [subtype, setSubtype] = useState<DocumentSubtype>(result.subtype ?? 'UNCLASSIFIED')
  const [link, setLink] = useState<'new' | 'version'>(attached ? 'version' : 'new')
  const [target, setTarget] = useState<string>(attached ? result.documentId ?? '' : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const info = subtypeInfo(result.subtype)
  // AI 추천 → 같은 종류 → 같은 분류 → 다른 문서 순으로 묶어 보여 준다
  const targetGroups = moveTargetGroups(data.docs, result, info && { group: info[0], label: info[1] })
  const targets = targetGroups.flatMap((g) => g.docs)
  const moving = link === 'version' && target !== result.documentId
  const ok = link === 'new' ? !!title.trim() : !!target
  const save = async () => {
    setSaving(true); setError('')
    try { await onSave({ title: title.trim(), subtype, link, targetDocumentId: link === 'version' ? target : null }) } catch (e) { setError(errorMessage(e)); setSaving(false) }
  }
  return <Modal label="등록 정보 수정" onClose={onClose} className="wv-bd-modal">
    <div className="wv-bd-modal__head"><h2>등록 정보 수정</h2></div>
    <p className="wv-bd-modal__label">올린 파일: {result.name}</p>
    <label className={`wv-bd__radio${link === 'new' ? ' is-checked' : ''}`}><input type="radio" checked={link === 'new'} onChange={() => setLink('new')} /><span><strong>새 문서</strong><small>{attached ? '잘못 붙은 버전을 떼어 새 문서로 만들어요.' : '보관함에 별도 문서로 둬요.'}</small></span></label>
    <label className={`wv-bd__radio${link === 'version' ? ' is-checked' : ''}`}><input type="radio" checked={link === 'version'} disabled={!targets.length} onChange={() => setLink('version')} /><span><strong>기존 문서의 새 버전</strong><small>고른 문서의 버전 기록으로 옮기고 번호를 다시 매겨요.</small></span></label>
    {link === 'version' ? <label className="wv-bd__select">연결할 문서<select value={target} onChange={(e) => setTarget(e.target.value)}><option value="">문서 선택</option>
      {targetGroups.map((g) => <optgroup key={g.label} label={g.label}>{g.docs.map((d) => <option key={d.documentId} value={d.documentId}>{d.title} · {d.subtype} · 현재 V{d.latestNo ?? '-'}</option>)}</optgroup>)}</select>
      {moving && <small>이미 기준선에 들어간 버전은 옮길 수 없어요.</small>}</label>
      : <>
        <label className="wv-bd__select">문서명<input value={title} maxLength={500} onChange={(e) => setTitle(e.target.value)} /></label>
        {!result.workbook && <label className="wv-bd__select">종류<select value={subtype} onChange={(e) => setSubtype(e.target.value as DocumentSubtype)}>
          {groups.map((g) => <optgroup key={g.group} label={g.group}>{g.items.map(([label, , code]) => <option key={code} value={code}>{label}</option>)}</optgroup>)}</select></label>}
      </>}
    {error && <p className="wv-bd__field-error">{error}</p>}
    <div className="wv-bd-modal__actions"><button type="button" onClick={onClose} disabled={saving}>취소</button>
      <button type="button" className="is-primary" disabled={saving || !ok} onClick={() => void save()}>{saving ? '저장 중…' : '저장'}</button></div>
  </Modal>
}
