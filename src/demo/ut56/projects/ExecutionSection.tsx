import { useEffect, useState } from 'react'
import { AlertTriangle, Info } from 'lucide-react'
import { UtButton, UtModal, UtToast } from '../ui'
import { EXECUTION_ASSIGNEES, SCOPE_LABEL } from './data'
import { assigneeLabel, executionItems, type ExecutionView } from './execution'
import { projectCommands, type LinkableTask } from './source'
import { useProjects } from './state'
import { SectionHead, Tag } from './ui'

/** 작업·일정 탭의 '합의에서 온 실행 항목'. 실행 항목이 없으면 그리지 않는다 */
export function ExecutionSection() {
  const { records, execution, setExecution, faults } = useProjects()
  const items = executionItems(records.executions, execution)
  const [dialog, setDialog] = useState<'assign' | 'link' | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [failedOnce, setFailedOnce] = useState(false)
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 6000); return () => clearTimeout(timer) }, [toast])
  if (!items.length) return null
  const item = items[0]
  const assign = async (assignee: string) => {
    await projectCommands.assignExecution(item.id, assignee, faults.includes('exec-assign') && !failedOnce).catch((error) => { setFailedOnce(true); throw error })
    setExecution({ assignee })
    setDialog(null)
    setToast(`${assigneeLabel(assignee)}을 지정했어요 · 개요와 업무 현황의 할 일이 '연동 업무 연결'로 바뀌어요`)
  }

  return <section className="ut-section utp-section">
    <SectionHead title="합의에서 온 실행 항목" count={items.length} desc="합의가 기록된 항목이에요 · 담당과 연동 업무를 연결하면 작업 기록이 추가 합의로 쌓여요">
      <span className="utp-row">
        <UtButton size="sm" variant={item.assignee ? 'secondary' : 'primary'} onClick={() => setDialog('assign')}>{item.assignee ? '담당 바꾸기' : '담당 지정'}</UtButton>
        <UtButton size="sm" variant={item.assignee ? 'primary' : 'secondary'} disabled={!item.assignee} onClick={() => setDialog('link')}>연동 업무 연결</UtButton>
      </span>
    </SectionHead>
    <div className="ut-table-wrap"><div className="utp-table-scroll"><table className="ut-table utp-table">
      <thead><tr><th>실행 항목</th><th>상태</th><th>담당</th><th>연동 업무</th><th>귀속</th></tr></thead>
      <tbody>{items.map((row) => <tr key={row.id}>
        <td><span className="strong">{row.title}</span><small>{row.source}</small></td>
        <td className="nowrap"><Tag tone={row.status === '연결됨' ? 'success' : 'warning'}>{row.status}</Tag></td>
        <td className="nowrap">{assigneeLabel(row.assignee) || '미지정'}</td>
        <td className="nowrap"><span className="strong">{row.task || '미연결'}</span><small>연동 도구의 업무만</small></td>
        <td className="nowrap">{SCOPE_LABEL[row.scope]}</td>
      </tr>)}</tbody>
    </table></div></div>
    {dialog === 'assign' && <AssignDialog item={item} onSave={assign} onClose={() => setDialog(null)} />}
    {dialog === 'link' && <LinkDialog item={item} onClose={() => setDialog(null)} />}
    {toast && <UtToast onClose={() => setToast(null)}>{toast}</UtToast>}
  </section>
}

function AssignDialog({ item, onSave, onClose }: { item: ExecutionView; onSave: (assignee: string) => Promise<void>; onClose: () => void }) {
  const [choice, setChoice] = useState(item.assignee || EXECUTION_ASSIGNEES[0].id)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const save = () => {
    setSaving(true)
    onSave(choice).catch(() => { setFailed(true); setSaving(false) })
  }
  return <UtModal title="실행 담당 지정" onClose={saving ? () => {} : onClose} footer={<>
    <UtButton onClick={onClose} disabled={saving}>취소</UtButton>
    <UtButton variant="primary" onClick={save} disabled={saving} aria-busy={saving}>{saving ? '저장 중…' : failed ? '다시 시도' : '지정'}</UtButton>
  </>}>
    <p className="utp-dialog-sub">{item.requestId} {item.itemId} · {item.title}</p>
    {failed && <p className="utp-dialog-error" role="alert"><AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />저장하지 못했어요. 선택한 담당은 그대로예요. 다시 시도해 주세요.</p>}
    <div className="utp-radio-list" role="radiogroup" aria-label="실행 담당">{EXECUTION_ASSIGNEES.map((option) => <label key={option.id}>
      <input type="radio" name="assignee" value={option.id} checked={choice === option.id} disabled={saving} onChange={() => setChoice(option.id)} />
      <span><strong>{option.label}</strong><small>{option.note}</small></span>
    </label>)}</div>
  </UtModal>
}

function LinkDialog({ item, onClose }: { item: ExecutionView; onClose: () => void }) {
  const [tasks, setTasks] = useState<LinkableTask[] | null>(null)
  const load = () => { setTasks(null); projectCommands.linkableTasks(item.id).then(setTasks) }
  useEffect(load, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <UtModal title="연동 업무 연결" onClose={onClose} footer={<>
    <UtButton onClick={onClose}>닫기</UtButton>
    <UtButton variant="primary" onClick={load} disabled={tasks === null}>{tasks === null ? '불러오는 중…' : '다시 불러오기'}</UtButton>
  </>}>
    <p className="utp-dialog-sub">{item.requestId} {item.itemId} · {item.title} · 담당 {assigneeLabel(item.assignee)}</p>
    {tasks !== null && !tasks.length && <p className="utp-dialog-info"><Info size={16} strokeWidth={1.5} aria-hidden="true" />연결할 업무가 아직 없어요. 연동 도구에서 업무를 만든 뒤 다시 불러오면 여기서 고를 수 있어요. Zipper는 연동 도구에 업무를 만들거나 고치지 않아요.</p>}
  </UtModal>
}
