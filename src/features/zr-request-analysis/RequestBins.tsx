/* 휴지통 (05-F13·F13d)과 제외된 메일 (05-F14). 기존 프로젝트 요청 목록과 같은 API로 복원·완전 삭제·되돌리기를 한다 */
import { useCallback, useEffect, useState } from 'react'
import { CircleAlert, Info, TriangleAlert } from 'lucide-react'
import { ApiError, userMessage } from '../../shared/api/client'
import { acceptIntake, listDismissedRequests, listRequestTrash, purgeChangeRequest, restoreChangeRequest } from '../requests/api/changeRequests'
import { UtModal } from '../../demo/ut56/ui'
import { Drawer } from './Drawer'

export type RequestBin = 'trash' | 'dismissed'
type Row = { id: string; title: string; meta: string; reason?: string | null; locked?: boolean; reviewVersionId?: string | null; itemCount?: number }

const day = (iso?: string | null) => { if (!iso) return ''; const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일` }
const meta = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ')
const PURGE_DENIED = '완전 삭제는 담당 PM이나 관리자만 할 수 있어요.'
const failText = (e: unknown, action: string) => e instanceof ApiError && e.status === 403 && action === '완전 삭제' ? PURGE_DENIED : `${action}하지 못했어요. ${userMessage(e)}`

export const trashRows = (items: Awaited<ReturnType<typeof listRequestTrash>>): Row[] => items.map((i) => ({
  id: i.changeRequestId, title: i.aiTitle || i.title, meta: meta(i.crNumber, day(i.deletedAt) && `${day(i.deletedAt)} 옮김`, i.requester), locked: i.usedInProposal,
}))
export const dismissedRows = (items: Awaited<ReturnType<typeof listDismissedRequests>>): Row[] => items.map((i) => ({
  id: i.changeRequestId, title: i.aiTitle || i.title, meta: meta(i.requester, day(i.receivedAt || i.createdAt) && `${day(i.receivedAt || i.createdAt)} 수신`, i.crNumber),
  reason: i.intake?.reason, reviewVersionId: i.reviewVersionId, itemCount: i.scopeSummary?.totalItems ?? 0,
}))

export function RequestBins({ projectId, projectName, bin, onSwitch, onClose, onChanged, canPurge = true }: {
  projectId: string; projectName: string; bin: RequestBin; onSwitch: (bin: RequestBin) => void; onClose: () => void; onChanged: () => void
  /** 완전 삭제 권한 (담당 PM·관리자). 모르면 true로 두고 서버 403에 안내한다 */ canPurge?: boolean
}) {
  const trash = bin === 'trash'
  const [rows, setRows] = useState<Row[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState('')
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [purging, setPurging] = useState<Row | null>(null)
  const load = useCallback(() => {
    setRows(null); setLoadError('')
    const request = trash ? listRequestTrash(projectId).then(trashRows) : listDismissedRequests(projectId).then(dismissedRows)
    request.then(setRows).catch((e) => setLoadError(userMessage(e)))
  }, [projectId, trash])
  useEffect(() => { setStatus(null); load() }, [load])

  const act = async (row: Row, action: '복원' | '완전 삭제' | '되돌리기') => {
    setBusy(row.id); setStatus(null)
    try {
      if (action === '복원') await restoreChangeRequest(projectId, row.id)
      else if (action === '완전 삭제') await purgeChangeRequest(projectId, row.id)
      else await acceptIntake(projectId, { id: row.id, reviewVersionId: row.reviewVersionId ?? null, itemCount: row.itemCount })
      setPurging(null)
      setStatus({ tone: 'ok', text: action === '완전 삭제' ? `'${row.title}' 요청을 완전히 삭제했어요.` : action === '복원' ? `'${row.title}' 요청을 수신함으로 복원했어요.` : `'${row.title}' 메일을 변경 요청으로 넣었어요.` })
      setRows((current) => current && current.filter((r) => r.id !== row.id))
      if (action !== '완전 삭제') onChanged()
    } catch (e) {
      setPurging(null)
      setStatus({ tone: 'error', text: failText(e, action) })
    } finally { setBusy('') }
  }

  const count = rows ? `${trash ? '요청' : '메일'} ${rows.length}개` : ''
  return <>
    <Drawer title={trash ? '휴지통' : '제외된 메일'} description={meta(projectName, count)} busy={!!busy || !!purging} onClose={onClose}
      footer={<>
        <button type="button" className="lra-link lra-bin-switch" disabled={!!busy} onClick={() => onSwitch(trash ? 'dismissed' : 'trash')}>{trash ? '제외된 메일 보기' : '휴지통 보기'}</button>
        <button type="button" className="ut-button secondary" disabled={!!busy} onClick={onClose}>닫기</button>
      </>}>
      <div className="lra-notice info" role="note"><Info size={20} strokeWidth={1.5} aria-hidden />
        <div>{trash && !canPurge ? <><strong>완전 삭제는 담당 PM 또는 관리자만 할 수 있어요</strong><p>복원은 할 수 있어요. 완전 삭제가 필요하면 담당 PM에게 요청해 주세요.</p></>
          : trash ? <><strong>복원하면 수신함으로 돌아가요</strong><p>항목과 판단 기록도 함께 돌아와요. 완전 삭제는 되돌릴 수 없어요.</p></>
          : <><strong>되돌리면 변경 요청으로 수신함에 들어가요</strong><p>항목이 없으면 AI 분석으로 항목을 나눌 수 있어요. 개인정보는 가린 채로 보여 줘요.</p></>}</div></div>
      {status && <p className={status.tone === 'ok' ? 'lra-note' : 'lra-error'} role={status.tone === 'ok' ? 'status' : 'alert'}>{status.tone === 'error' && <CircleAlert size={16} strokeWidth={1.5} aria-hidden />}{status.text}</p>}
      {loadError ? <div className="lra-bin-state"><p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{trash ? '휴지통을' : '제외된 메일을'} 불러오지 못했어요. {loadError}</p>
        <button type="button" className="ut-button secondary sm" onClick={load}>다시 불러오기</button></div>
        : rows === null ? <p className="lra-note" role="status">{trash ? '휴지통을' : '제외된 메일을'} 불러오는 중이에요</p>
        : !rows.length ? <p className="lra-note">{trash ? '휴지통이 비어 있어요.' : '제외된 메일이 없어요.'}</p>
        : <ul className="lra-bin" aria-label={trash ? '휴지통 요청' : '제외된 메일'}>{rows.map((row) => <li key={row.id}>
          <div><strong>{row.title}</strong><span>{row.meta}</span>{row.reason && <span>제외 사유 · {row.reason}</span>}
            {row.locked && <span className="lra-bin-lock">제안·합의에 쓰인 요청이라 완전 삭제할 수 없어요</span>}</div>
          {trash ? <>
            <button type="button" className="ut-button secondary sm" disabled={!!busy} aria-busy={busy === row.id} onClick={() => void act(row, '복원')}>복원</button>
            <button type="button" className="ut-button ghost sm" disabled={!!busy || row.locked || !canPurge} title={row.locked ? '제안·합의에 쓰인 요청은 완전 삭제할 수 없어요' : !canPurge ? PURGE_DENIED : undefined} onClick={() => { setStatus(null); setPurging(row) }}>완전 삭제</button>
          </> : <button type="button" className="ut-button secondary sm" disabled={!!busy} aria-busy={busy === row.id} onClick={() => void act(row, '되돌리기')}>되돌리기</button>}
        </li>)}</ul>}
    </Drawer>
    {purging && <PurgeConfirm row={purging} busy={busy === purging.id} onCancel={() => setPurging(null)} onConfirm={() => void act(purging, '완전 삭제')} />}
  </>
}

function PurgeConfirm({ row, busy, onCancel, onConfirm }: { row: Row; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const number = row.meta.split(' · ')[0] || row.title
  useEffect(() => { document.querySelector<HTMLButtonElement>('.lra-purge-cancel')?.focus() }, [])
  return <UtModal title={`${number}을 완전히 삭제할까요?`} width={480} onClose={() => { if (!busy) onCancel() }}
    footer={<>
      <button type="button" className="ut-button secondary lra-purge-cancel" disabled={busy} onClick={onCancel}>취소</button>
      <button type="button" className="ut-button danger" disabled={busy} aria-busy={busy} onClick={onConfirm}>{busy ? '삭제 중' : '완전 삭제'}</button>
    </>}>
    <p className="lra-dialog-text">요청, 원문, 항목, 판단 기록이 모두 지워지고 되돌릴 수 없어요.</p>
    <div className="lra-notice warning" role="note"><TriangleAlert size={20} strokeWidth={1.5} aria-hidden />
      <div><strong>삭제한 요청은 복원할 수 없어요</strong><p>나중에 필요할 수 있으면 휴지통에 그대로 두세요.</p></div></div>
  </UtModal>
}
