import { useState } from 'react'
import { Field } from '../../components/Field'
import { Modal } from '../../components/Modal'
import { Slot } from '../../components/Slot'
import { today } from '../../shared/lib/format'
import { type ChangeRequest } from '../../shared/types/domain'
import { isAcceptedFile, uploadFile } from '../documents/api/documents'
import { ApiError } from '../../shared/api/client'
import { attachmentSize } from './requestAttachments'
import { createChangeRequest, channels } from './api/changeRequests'
import { getOrchestrationStatus, startOrchestration } from '../ai-workspace/api/workflow'
import { ATTACH_RULE, rejectReason, rejectedMessage, startAnalysisAfterRegister, withoutDuplicates } from './registerFlow'

const failMessage = (error: unknown) => error instanceof ApiError && error.status === 403 ? '이 프로젝트의 문서를 바꿀 권한이 없어요.'
  : error instanceof Error ? error.message : '처리하지 못했어요. 잠시 후 다시 시도해 주세요.'

/** projectOptions: 프로젝트가 정해지지 않은 화면(GNB 빠른 생성)에서 고를 프로젝트. onSave의 세 번째 값은 등록한 프로젝트 */
export function RequestCreateModal({ projectId: fixedProjectId, projectOptions, onClose, onSave }: { projectId?: string; projectOptions?: { id: string; name: string }[]; onClose: () => void; onSave: (request: ChangeRequest, analyze: boolean, projectId?: string) => void }) {
  const [chosenProject, setChosenProject] = useState('')
  const choosing = !fixedProjectId && !!projectOptions
  const projectId = fixedProjectId || (choosing ? chosenProject || undefined : undefined)
  const [channel, setChannel] = useState('이메일')
  const [text, setText] = useState('')
  const [files, setFiles] = useState<{ name: string; size: string; file?: File }[]>([])
  const [saving, setSaving] = useState<false | 'save' | 'analyze'>(false)
  /** 등록은 됐지만 분석 시작이 실패한 상태. 다시 누르면 요청이 두 번 생기므로 등록 버튼을 막고 이동만 남긴다 */
  const [registered, setRegistered] = useState<{ request: ChangeRequest; projectId: string; message: string } | null>(null)
  const [requester, setRequester] = useState('')
  const [team, setTeam] = useState('')
  const [date, setDate] = useState(today())
  const [error, setError] = useState('')
  /** 실제 연동은 문서와 같은 규칙(PDF · 50MB 이하)만 받는다 */
  const pick = (list: FileList | null, current: { name: string; size: string; file?: File }[] = []) => {
    const all = Array.from(list || [])
    const rejected = projectId ? all.filter((file) => !isAcceptedFile(file)).map((file) => ({ name: file.name, reason: rejectReason(file) || '받을 수 없는 파일' })) : []
    const valid = projectId ? all.filter(isAcceptedFile) : all
    const { added, duplicates } = withoutDuplicates(current.flatMap((f) => f.file ? [f.file] : []), valid)
    setError(rejectedMessage(rejected, duplicates))
    return added.map((file) => ({ name: file.name, size: attachmentSize(file.size).replace(/^ · /, ''), file }))
  }
  const save = async (analyze: boolean) => {
    if (choosing && !projectId) { setError('프로젝트를 선택해 주세요.'); return }
    if (!text.trim() && !files.length) { setError('요청 원문을 입력하거나 파일을 첨부해 주세요.'); return }
    const title = text.trim().split('\n')[0].slice(0, 40) || files[0].name
    if (projectId) {
      // BE는 원문이 필수다. 첨부는 저장소에 올린 뒤 fileObjectId로 넘긴다 (현재 PDF만 허용)
      if (!text.trim()) { setError('요청 원문을 입력해 주세요.'); return }
      setSaving(analyze ? 'analyze' : 'save'); setError('')
      try {
        const fileObjectIds: string[] = []
        for (const item of files) fileObjectIds.push(await uploadFile(projectId, item.file!, 'REQUEST_ATTACHMENT'))
        const who = [requester.trim(), team.trim() && `(${team.trim()})`].filter(Boolean).join(' ')
        const created = await createChangeRequest(projectId, { title, originalText: text.trim(), channel: channels.find(([label]) => label === channel)?.[1] || 'OTHER',
          requester: who || null, receivedAt: new Date(`${date}T09:00:00+09:00`).toISOString(), fileObjectIds })
        const request: ChangeRequest = { id: created.changeRequestId, number: created.crNumber, status: created.progressStatus, title, channel, owner: who || '미지정', date: date.slice(5).replace('-', '.'), reviewCount: 0, items: [] }
        const analysis = await startAnalysisAfterRegister(analyze, () => startOrchestration(projectId, created.changeRequestId),
          () => getOrchestrationStatus(projectId, created.changeRequestId).then((view) => view?.runId ? view.status : null))
        if (analysis && !analysis.started) { setRegistered({ request, projectId, message: analysis.message }); return }
        onSave(request, analyze, projectId)
      } catch (reason) { setError(failMessage(reason)) } finally { setSaving(false) }
      return
    }
    onSave({ id: `r-${Date.now()}`, title, channel, owner: requester || '미지정', date: date.slice(5).replace('-', '.'), reviewCount: 0, items: [] }, analyze)
  }
  return <Modal label="변경 요청 등록" onClose={onClose} className="wv-request-modal">
    <h2 className="wv-modal-title">변경 요청 등록</h2>
    <div className="wv-modal-form">
      {choosing && <Field label="프로젝트"><select value={chosenProject} onChange={(event) => { setChosenProject(event.target.value); setFiles([]) }}><option value="">선택</option>{projectOptions!.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>}
      <div className="wv-channel-tabs" role="tablist" aria-label="접수 채널">{['이메일', '회의 메모', '전화', '메신저', '기타'].map((value) => <button type="button" role="tab" aria-selected={channel === value} key={value} className={channel === value ? 'active' : ''} onClick={() => setChannel(value)}>{value}</button>)}</div>
      <label className="wv-source-box"><span className="wv-sr-only">요청 원문</span>{!text && <span className="wv-source-placeholder" aria-hidden="true"><Slot size={20} dark />원문을 입력하거나 붙여 넣어 주세요.</span>}<textarea value={text} onChange={(event) => { setText(event.target.value); if (event.target.value.trim() && /원문/.test(error)) setError('') }} /></label>
      <div className="wv-divider-label"><span>관련 자료(첨부)</span></div>
      {projectId && <p className="wv-field-hint">{ATTACH_RULE}. 첨부는 요청 화면에서 다시 볼 수 있고, AI 분석에는 아직 쓰이지 않아요.</p>}
      {files.length ? <div className="wv-attach-list">{files.map((file, index) => <span className="wv-attach" key={`${file.name}-${index}`}><Slot size={22} dark /><span><strong>{file.name}</strong><small>{file.size}</small></span><button type="button" aria-label={`${file.name} 삭제`} onClick={() => setFiles((list) => list.filter((_, position) => position !== index))}>×</button></span>)}<label className="wv-attach-more" aria-label="파일 더 첨부">+<input type="file" multiple onChange={(event) => { const picked = pick(event.target.files, files); setFiles((current) => [...current, ...picked]); event.target.value = '' }} /></label></div>
        : <label className="wv-attach-zone"><span aria-hidden="true">+</span><small>요청과 함께 전달받은 파일이 있다면 첨부해주세요.</small><input type="file" multiple onChange={(event) => { setFiles(pick(event.target.files)); event.target.value = '' }} /></label>}
      <fieldset className="wv-pair"><legend className="wv-field-label">요청자</legend><div><input aria-label="요청자 이름" placeholder="김서연" value={requester} onChange={(event) => setRequester(event.target.value)} maxLength={50} /><input aria-label="요청자 소속" placeholder="소속" value={team} onChange={(event) => setTeam(event.target.value)} maxLength={50} /></div></fieldset>
      <Field label="요청 일시"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
      {error && <p className="wv-field-error" role="alert">{error}</p>}
      {registered ? <>
        <p className="wv-field-error" role="alert">{registered.message}</p>
        <div className="wv-modal-actions"><button type="button" className="wv-primary" onClick={() => onSave(registered.request, false, registered.projectId)}>요청 화면으로 이동</button></div>
      </> : <div className="wv-modal-actions"><button type="button" className="wv-secondary" disabled={!!saving} aria-busy={saving === 'save'} onClick={() => void save(false)}>{saving === 'save' ? '등록 중…' : projectId ? '등록' : '임시 저장'}</button><button type="button" className="wv-primary" disabled={!!saving} aria-busy={saving === 'analyze'} onClick={() => void save(true)}>{saving === 'analyze' ? '등록하고 분석 시작 중…' : '등록하고 AI 분석'}</button></div>}
    </div>
  </Modal>
}
