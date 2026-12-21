/* 08-7-18~40 이전 기준선 · 기준선 휴지통 · 문서 휴지통 (문서·기준선 탭 안 새 디자인).
 * 목록·채택·삭제·복원·완전 삭제는 기존 문서 작업 공간(HistoryView·BaselineTrashView·TrashView)과 같은 API·조건을 쓴다 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import { plainError } from '../../shared/lib/plainError'
import { today } from '../../shared/lib/format'
import { UtButton, UtModal } from '../../demo/ut56/ui'
import { Drawer } from '../zr-request-analysis/Drawer'
import { liveSource } from '../documents/baselineDocsSource'
import type { BaselineOption, Snapshot, Source } from '../documents/baselineDocsModel'
import type { BaselineSummary } from '../documents/api/baselineDocs'
import type { TrashDocument } from '../documents/api/documents'
import { SectionHead, StateBox } from '../../demo/ut56/projects/ui'

type Note = { tone: 'success' | 'warning' | 'info' | 'danger'; text: string }
const ICON = { success: CheckCircle2, warning: AlertTriangle, info: Info, danger: XCircle }
export function InlineNote({ note, onClose }: { note: Note; onClose?: () => void }) {
  const Icon = ICON[note.tone]
  return <p className={`zr-inline-note ${note.tone}`} role={note.tone === 'danger' || note.tone === 'warning' ? 'alert' : 'status'}>
    <Icon size={16} strokeWidth={1.5} aria-hidden="true" />{note.text}{onClose && <button type="button" className="utp-text-button" onClick={onClose}>닫기</button>}</p>
}
/** 26. 12. 1. */
export const shortDot = (iso?: string | null) => { if (!iso) return '—'; const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? `${m[1].slice(2)}. ${Number(m[2])}. ${Number(m[3])}.` : iso }
const monthDay = (iso?: string | null) => { if (!iso) return ''; const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일` }
const label = (no: number) => `v${no}`
const fail = (e: unknown) => plainError(errorMessage(e))

/** 08-7-18 이전 기준선 */
export function PrevBaselines({ projectId, canJudge, onBack, onOpen, onChanged }: {
  projectId: string; canJudge: boolean; onBack: () => void; onOpen: (baselineId: string) => void; onChanged: () => void
}) {
  const source = useMemo<Source>(() => liveSource(projectId), [projectId])
  const [data, setData] = useState<Snapshot | null>(null)
  const [loadError, setLoadError] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [confirm, setConfirm] = useState<{ kind: 'adopt'; b: BaselineOption } | { kind: 'delete' } | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<Note | null>(null)
  const [bin, setBin] = useState<'baseline' | 'docs' | null>(null)
  const load = useCallback(() => { setLoadError(''); source.load().then((snap) => { setData(snap); setPicked((p) => new Set([...p].filter((id) => snap.baselines.some((b) => b.id === id)))) }).catch((e) => setLoadError(fail(e))) }, [source])
  useEffect(() => { load() }, [load])
  const list = data ? (data.baselines.length ? data.baselines : data.baseline ? [{ id: data.baseline.id, no: data.baseline.no, effective: data.baseline.effective, count: data.baseline.docs.length, current: true }] : []) : []
  const sel = list.filter((b) => picked.has(b.id))
  const locked = sel.filter((b) => b.current || b.blocked)
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const allPicked = list.length > 0 && list.every((b) => picked.has(b.id))

  // 채택할 기준선 문서 중 휴지통에 있는 것 (08-7-21)
  const [adoptDocs, setAdoptDocs] = useState<{ total: number; alive: { documentVersionId: string; role: string }[]; gone: string[] } | null>(null)
  const adoptId = confirm?.kind === 'adopt' ? confirm.b.id : null
  useEffect(() => {
    setAdoptDocs(null); if (!adoptId || !data) return
    source.baselineDocs(adoptId).then((items) => {
      const alive = items.filter((x) => data.docs.some((d) => d.documentId === x.documentId))
      setAdoptDocs({ total: items.length, alive: alive.map((x) => ({ documentVersionId: x.documentVersionId, role: x.role })), gone: items.filter((x) => !alive.includes(x)).map((x) => x.title) })
    }).catch(() => setAdoptDocs({ total: 0, alive: [], gone: [] }))
  }, [adoptId, source, data])

  const run = async () => {
    if (!confirm || busy || !data) return
    setBusy(true); setNote(null)
    try {
      if (confirm.kind === 'adopt') {
        const b = confirm.b
        const items = await source.baselineDocs(b.id)
        const alive = items.filter((x) => data.docs.some((d) => d.documentId === x.documentId))
        if (!alive.length) { setNote({ tone: 'warning', text: `${label(b.no)} 기준선의 문서가 모두 휴지통에 있어 채택할 수 없어요.` }); return }
        await source.saveDraft(alive.map((x) => ({ documentVersionId: x.documentVersionId, role: x.role })), today(), `V${b.no} 기준선 채택`, data.baseline?.id ?? null)
        const nextNo = Math.max(...list.map((x) => x.no)) + 1
        setNote({ tone: 'success', text: `${label(b.no)} 기준선을 다시 채택했어요. 새 번호 ${label(nextNo)}로 기록했고, 오늘부터 요청 판단·산정에 쓰여요.` })
      } else {
        const done: string[] = []; const failed: string[] = []
        for (const b of sel) { try { await source.baselineTrash.remove(b.id); done.push(label(b.no)) } catch (e) { failed.push(`${label(b.no)}: ${fail(e)}`) } }
        setNote(failed.length ? { tone: 'warning', text: `${done.length ? `${done.join(', ')} 기준선을 기준선 휴지통으로 옮겼어요. ` : ''}옮기지 못한 기준선이 있어요. ${failed.join(' / ')}` }
          : { tone: 'success', text: `${done.join(', ')} 기준선을 기준선 휴지통으로 옮겼어요. 기준선 휴지통에서 복원할 수 있어요.` })
      }
      setPicked(new Set()); load(); onChanged()
    } catch (e) { setNote({ tone: 'danger', text: `${confirm.kind === 'adopt' ? '기준선을 채택하지' : '기준선을 옮기지'} 못했어요. ${fail(e)}` }) }
    finally { setBusy(false); setConfirm(null) }
  }

  const blockedNote = locked.length ? `삭제할 수 없는 기준선이 있어요. 선택에서 빼 주세요: ${locked.map((b) => `${label(b.no)}(${b.current ? '현재 적용 중' : b.blocked})`).join(', ')}` : ''
  return <section className="ut-section utp-section">
    <SectionHead title="이전 기준선" count={data ? list.length : undefined} desc="지난 기준선을 열어 보거나 하나를 골라 다시 현재 기준선으로 채택해요. 버전 번호가 높다고 더 좋은 기준선은 아니에요.">
      <UtButton size="sm" onClick={onBack}>현재 기준선</UtButton>
      <UtButton size="sm" onClick={() => setBin('baseline')}>기준선 휴지통</UtButton>
      {canJudge && <UtButton size="sm" variant="danger" disabled={!sel.length || !!locked.length || busy} onClick={() => setConfirm({ kind: 'delete' })}>{`삭제${sel.length ? ` (${sel.length})` : ''}`}</UtButton>}
      {canJudge && <UtButton size="sm" variant="primary" disabled={sel.length !== 1 || sel[0]?.current || busy} onClick={() => setConfirm({ kind: 'adopt', b: sel[0] })}>기준선 채택</UtButton>}
    </SectionHead>
    {!canJudge && <InlineNote note={{ tone: 'info', text: '프로젝트 PM만 기준선을 삭제하거나 다시 채택할 수 있어요. 지난 기준선 열람은 할 수 있어요.' }} />}
    {canJudge && blockedNote && <InlineNote note={{ tone: 'warning', text: blockedNote }} />}
    {note && <InlineNote note={note} onClose={() => setNote(null)} />}
    <div className="ut-table-wrap"><div className="utp-table-scroll"><table className="ut-table utp-table">
      <thead><tr>{canJudge && <th className="utp-check"><input type="checkbox" aria-label="기준선 모두 선택" disabled={!list.length} checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(list.map((b) => b.id)))} /></th>}
        <th>기준선</th><th>포함 문서</th><th>상태</th><th>적용 기간</th></tr></thead>
      {data && <tbody>{list.map((b, i) => <tr key={b.id} className={`clickable${picked.has(b.id) ? ' is-selected' : ''}`} onClick={() => onOpen(b.id)}>
        {canJudge && <td className="utp-check" onClick={(event) => event.stopPropagation()}><input type="checkbox" aria-label={`${label(b.no)} 선택`} checked={picked.has(b.id)} onChange={() => toggle(b.id)} /></td>}
        <td><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); onOpen(b.id) }}>{label(b.no)}</button><small>{b.reason || '사유 없음'}</small></td>
        <td className="nowrap">문서 {b.count}개</td>
        <td className="nowrap">{b.current ? <span className="ut-badge success">현재 적용</span> : <span className="ut-badge">지난 버전</span>}{!b.current && b.blocked && <small>삭제 불가 · {b.blocked}</small>}</td>
        <td className="nowrap muted">{shortDot(b.effective)} ~ {b.current ? '현재' : shortDot(list[i - 1]?.effective)}</td>
      </tr>)}</tbody>}
    </table></div>
      {!data && !loadError && <StateBox kind="loading" title="이전 기준선을 불러오고 있어요" />}
      {loadError && <StateBox kind="error" title="이전 기준선을 불러오지 못했어요" desc="다시 불러오기 전에는 기준선이 없다고 보지 않아요." action="다시 불러오기" onAction={load} />}
      {data && !list.length && <StateBox kind="empty" title="아직 기준선이 없어요" desc="문서함의 문서로 첫 기준선을 만들 수 있어요." />}
    </div>
    {confirm?.kind === 'adopt' && <ConfirmDialog title={`${label(confirm.b.no)} 기준선을 다시 채택할까요?`} busy={busy} confirmLabel="채택" tone="primary"
      disabled={!adoptDocs || (adoptDocs.total > 0 && !adoptDocs.alive.length)} onCancel={() => setConfirm(null)} onConfirm={() => void run()}
      desc={`${label(confirm.b.no)}의 문서 ${adoptDocs ? adoptDocs.alive.length : confirm.b.count}개가 오늘부터 바로 현재 기준선으로 적용돼요.`}>
      <Notice tone="info" title={`기록에는 새 번호 ${label(Math.max(...list.map((x) => x.no)) + 1)}로 남아요`} body={`“${label(confirm.b.no)} 기준선 채택”으로 기록하고, 지난 기준선과 판단 기록은 그대로예요.`} />
      {adoptDocs && adoptDocs.gone.length > 0 && <Notice tone="warning" title={adoptDocs.alive.length ? `휴지통에 있는 문서 ${adoptDocs.gone.length}개는 빼고 채택돼요` : '이 기준선의 문서가 모두 휴지통에 있어 채택할 수 없어요'}
        body={`${adoptDocs.gone.join(', ')} · 문서 휴지통에서 먼저 복원하면 함께 채택할 수 있어요.`} />}
    </ConfirmDialog>}
    {confirm?.kind === 'delete' && <ConfirmDialog title={`${sel.map((b) => label(b.no)).join(', ')} 기준선을 휴지통으로 옮길까요?`} busy={busy} confirmLabel="휴지통으로 옮기기" tone="danger"
      onCancel={() => setConfirm(null)} onConfirm={() => void run()} desc="이전 기준선 목록에서 빠져요. 버전 번호는 다시 매기지 않고, 기준선 휴지통에서 복원할 수 있어요." />}
    {bin === 'baseline' && <BaselineTrashDrawer source={source} canJudge={canJudge} onSwitch={() => setBin('docs')} onClose={() => setBin(null)} onChanged={() => { load(); onChanged() }} />}
    {bin === 'docs' && <DocTrashDrawer source={source} canJudge={canJudge} onSwitch={() => setBin('baseline')} onClose={() => setBin(null)} onChanged={() => { load(); onChanged() }} />}
  </section>
}

function Notice({ tone, title, body }: { tone: 'info' | 'warning'; title: string; body: string }) {
  const Icon = tone === 'info' ? Info : AlertTriangle
  return <div className={`lra-notice ${tone}`} role="note"><Icon size={20} strokeWidth={1.5} aria-hidden /><div><strong>{title}</strong><p>{body}</p></div></div>
}

function ConfirmDialog({ title, desc, busy, confirmLabel, tone, disabled, onCancel, onConfirm, children }: {
  title: string; desc: string; busy: boolean; confirmLabel: string; tone: 'primary' | 'danger'; disabled?: boolean; onCancel: () => void; onConfirm: () => void; children?: React.ReactNode
}) {
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => { cancel.current?.focus() }, [])
  return <UtModal title={title} width={480} onClose={() => { if (!busy) onCancel() }}
    footer={<><button ref={cancel} type="button" className="ut-button secondary" disabled={busy} onClick={onCancel}>취소</button>
      <UtButton variant={tone} disabled={busy || disabled} onClick={onConfirm}>{busy ? '처리하는 중…' : confirmLabel}</UtButton></>}>
    <div className="utp-modal-stack"><p className="utp-muted">{desc}</p>{children}</div>
  </UtModal>
}

type BinRow = { id: string; title: string; meta: string; lockedText?: string }
function BinDrawer({ kind, rows, loadError, canJudge, onReload, onRestore, onPurge, onSwitch, onClose }: {
  kind: 'baseline' | 'docs'; rows: BinRow[] | null; loadError: string; canJudge: boolean
  onReload: () => void; onRestore: (row: BinRow) => Promise<void>; onPurge: (row: BinRow) => Promise<void>; onSwitch: () => void; onClose: () => void
}) {
  const baseline = kind === 'baseline'
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState<Note | null>(null)
  const [purging, setPurging] = useState<BinRow | null>(null)
  const act = async (row: BinRow, action: 'restore' | 'purge') => {
    setBusy(row.id); setNote(null)
    try {
      if (action === 'restore') await onRestore(row); else await onPurge(row)
      setNote({ tone: 'success', text: action === 'restore' ? `${row.title}${baseline ? '을 이전 기준선 목록으로' : '를 문서함으로'} 복원했어요.` : `${row.title}${baseline ? '을' : '를'} 완전히 삭제했어요.` })
    } catch (e) { setNote({ tone: 'danger', text: `${row.title}${baseline ? '을' : '를'} ${action === 'restore' ? '복원하지' : '완전히 삭제하지'} 못했어요. 잠시 후 다시 시도해 주세요.` }); console.warn(fail(e)) }
    finally { setBusy(''); setPurging(null) }
  }
  const count = rows ? `${baseline ? '기준선' : '문서'} ${rows.length}개` : loadError ? `${baseline ? '기준선' : '문서'} 수 확인 불가` : ''
  return <>
    <Drawer title={baseline ? '기준선 휴지통' : '문서 휴지통'} description={count} busy={!!busy || !!purging} onClose={onClose}
      footer={<><button type="button" className="lra-link lra-bin-switch" disabled={!!busy} onClick={onSwitch}>{baseline ? '문서 휴지통 보기' : '기준선 휴지통 보기'}</button>
        <button type="button" className="ut-button secondary" disabled={!!busy} onClick={onClose}>닫기</button></>}>
      <Notice tone="info" title={baseline ? '복원하면 이전 기준선 목록으로 돌아가요' : '복원하면 문서함으로 돌아가요'}
        body={baseline ? '완전 삭제해도 문서는 문서함에 남아요.' : '휴지통에 있는 문서는 AI 검색·검토·영향 산정에 쓰이지 않아요. 완전 삭제하면 파일과 추출 내용까지 지워져요.'} />
      {!canJudge && <Notice tone="info" title="복원과 완전 삭제는 프로젝트 PM만 할 수 있어요" body="휴지통 목록은 볼 수 있어요. 필요하면 담당 PM에게 요청해 주세요." />}
      {note && <InlineNote note={note} />}
      {loadError ? <div className="lra-bin-state"><StateBox kind="error" title={`${baseline ? '기준선 휴지통' : '문서 휴지통'}을 불러오지 못했어요`} desc="휴지통이 비어 있다고 보지 않아요." action="다시 시도" onAction={onReload} /></div>
        : rows === null ? <StateBox kind="loading" title="휴지통을 불러오고 있어요" />
        : !rows.length ? <StateBox kind="empty" title="휴지통이 비어 있어요" />
        : <ul className="lra-bin" aria-label={baseline ? '기준선 휴지통' : '문서 휴지통'}>{rows.map((row) => <li key={row.id}>
          <div><strong>{row.title}</strong><span>{row.meta}</span>{row.lockedText && <span className="lra-bin-lock">{row.lockedText}</span>}</div>
          <button type="button" className="ut-button secondary sm" disabled={!canJudge || !!busy} aria-busy={busy === row.id} onClick={() => void act(row, 'restore')}>복원</button>
          <button type="button" className="ut-button ghost sm" disabled={!canJudge || !!busy || !!row.lockedText} onClick={() => { setNote(null); setPurging(row) }}>완전 삭제</button>
        </li>)}</ul>}
    </Drawer>
    {purging && <ConfirmDialog title={`${purging.title}${baseline ? '을' : '를'} 완전히 삭제할까요?`} busy={busy === purging.id} confirmLabel="완전 삭제" tone="danger"
      onCancel={() => setPurging(null)} onConfirm={() => void act(purging, 'purge')}
      desc={baseline ? '기준선 기록이 지워지고 되돌릴 수 없어요.' : '파일과 추출 내용까지 지워지고 되돌릴 수 없어요.'}>
      <Notice tone="warning" title={baseline ? '문서는 문서함에 남아요' : '삭제한 문서는 복원할 수 없어요'} body={baseline ? '이 기준선에 들어 있던 문서는 지워지지 않아요.' : '나중에 필요할 수 있으면 휴지통에 그대로 두세요.'} />
    </ConfirmDialog>}
  </>
}

/** 08-7-27~32 · 39 기준선 휴지통 */
function BaselineTrashDrawer({ source, canJudge, onSwitch, onClose, onChanged }: { source: Source; canJudge: boolean; onSwitch: () => void; onClose: () => void; onChanged: () => void }) {
  const [rows, setRows] = useState<BinRow[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => { setRows(null); setError(''); source.baselineTrash.list().then((list: BaselineSummary[]) => setRows(list.map((x) => ({
    id: x.baselineId, title: `${label(x.baselineVersionNo)} 기준선`,
    meta: [`${shortDot(x.baselineEffectiveDate)} 적용`, `문서 ${x.documentCount}개`, monthDay(x.deletedAt) && `${monthDay(x.deletedAt)} 삭제`].filter(Boolean).join(' · '),
    lockedText: x.deleteBlockedReason ? '판단·합의에 쓰인 기준선이라 완전 삭제할 수 없어요' : undefined,
  })))).catch((e) => setError(fail(e))) }, [source])
  useEffect(() => { load() }, [load])
  return <BinDrawer kind="baseline" rows={rows} loadError={error} canJudge={canJudge} onReload={load} onSwitch={onSwitch} onClose={onClose}
    onRestore={async (row) => { await source.baselineTrash.restore(row.id); setRows((r) => r && r.filter((x) => x.id !== row.id)); onChanged() }}
    onPurge={async (row) => { await source.baselineTrash.purge(row.id); setRows((r) => r && r.filter((x) => x.id !== row.id)) }} />
}

const TYPE_LABEL: Record<string, string> = { CONTRACT: '계약', SOW: '과업', REQUIREMENT: '요구사항', SCHEDULE_WORKLOAD: '일정·공수', IMPACT_WORKBOOK: '일정·공수', MEETING: '회의록', OTHER: '기타' }
/** 08-7-33~38 · 40 문서 휴지통 */
function DocTrashDrawer({ source, canJudge, onSwitch, onClose, onChanged }: { source: Source; canJudge: boolean; onSwitch: () => void; onClose: () => void; onChanged: () => void }) {
  const [rows, setRows] = useState<BinRow[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => { setRows(null); setError(''); source.trash.list().then((list: TrashDocument[]) => setRows(list.map((x) => ({
    id: x.documentId, title: x.documentTitle,
    meta: [TYPE_LABEL[x.documentType] || x.documentType, `버전 ${x.versionCount}개`, monthDay(x.deletedAt) && `${monthDay(x.deletedAt)} 삭제`].filter(Boolean).join(' · '),
    lockedText: x.usedInBaselineHistory ? '지난 기준선에 쓰인 문서라 완전 삭제할 수 없어요' : undefined,
  })))).catch((e) => setError(fail(e))) }, [source])
  useEffect(() => { load() }, [load])
  return <BinDrawer kind="docs" rows={rows} loadError={error} canJudge={canJudge} onReload={load} onSwitch={onSwitch} onClose={onClose}
    onRestore={async (row) => { await source.trash.restore(row.id); setRows((r) => r && r.filter((x) => x.id !== row.id)); onChanged() }}
    onPurge={async (row) => { await source.trash.purge(row.id); setRows((r) => r && r.filter((x) => x.id !== row.id)) }} />
}
