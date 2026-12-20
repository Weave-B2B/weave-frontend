/* 요청 단위 기존 기능 (실서비스): 휴지통으로 옮기기, 메일 자동 수집 요청의 분류 확인(제외·변경요청으로 확정).
 * 기존 프로젝트 요청 목록·통합 수신함과 같은 API를 쓴다 */
import { useEffect, useRef, useState } from 'react'
import { ArchiveRestore, CircleAlert, ExternalLink, FileText, Mail, MailX, MoreHorizontal, Trash2 } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import { acceptIntake, deleteChangeRequest, dismissIntake, type ChangeRequestIntake } from '../requests/api/changeRequests'
import { MailMaskingBadge } from '../requests/MailMaskingBadge'
import { UtModal } from '../../demo/ut56/ui'

/** 요청 메뉴 (05-F2): 기존 요청 상세, 항목 편집, 회신 메일, 휴지통·제외된 메일 (05-F13·F14), 휴지통으로 옮기기 */
export function RequestMenu({ projectId, requestId, crNumber, onRemoved, onUseLegacy, onEditItems, editItemsBlock, onReplyMail, onBin }: {
  projectId: string; requestId: string; crNumber: string; onRemoved: () => void
  onUseLegacy: () => void; onEditItems?: () => void; editItemsBlock?: string; onReplyMail?: () => void; onBin: (bin: 'trash' | 'dismissed') => void
}) {
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const anchor = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => { if (!anchor.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', onKey) }
  }, [open])
  const remove = async () => {
    setSaving(true); setError('')
    try { await deleteChangeRequest(projectId, requestId); setConfirm(false); onRemoved() }
    catch (e) { setError(errorMessage(e)) }
    finally { setSaving(false) }
  }
  return <div className="utr-menu-anchor" ref={anchor}>
    <button type="button" className="ut-icon-button" aria-label="요청 메뉴" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}><MoreHorizontal size={20} strokeWidth={1.5} /></button>
    {open && <div className="utr-popover lra-menu" role="menu" aria-label="요청 메뉴">
      <button type="button" role="menuitem" onClick={() => { setOpen(false); onUseLegacy() }}><ExternalLink size={16} strokeWidth={1.5} aria-hidden />기존 요청 상세로 보기</button>
      {onEditItems && <button type="button" role="menuitem" disabled={!!editItemsBlock} title={editItemsBlock || undefined} onClick={() => { setOpen(false); onEditItems() }}><FileText size={16} strokeWidth={1.5} aria-hidden />항목 편집</button>}
      {onReplyMail && <button type="button" role="menuitem" onClick={() => { setOpen(false); onReplyMail() }}><Mail size={16} strokeWidth={1.5} aria-hidden />회신 메일 초안</button>}
      <button type="button" role="menuitem" onClick={() => { setOpen(false); onBin('trash') }}><ArchiveRestore size={16} strokeWidth={1.5} aria-hidden />휴지통 보기</button>
      <button type="button" role="menuitem" onClick={() => { setOpen(false); onBin('dismissed') }}><MailX size={16} strokeWidth={1.5} aria-hidden />제외된 메일 보기</button>
      <button type="button" role="menuitem" className="is-danger" onClick={() => { setOpen(false); setError(''); setConfirm(true) }}><Trash2 size={16} strokeWidth={1.5} aria-hidden />휴지통으로 옮기기</button>
    </div>}
    {confirm && <UtModal title={`${crNumber}을 휴지통으로 옮길까요?`} width={440} onClose={() => { if (!saving) setConfirm(false) }}
      footer={<>
        <button type="button" className="ut-button secondary" disabled={saving} onClick={() => setConfirm(false)}>취소</button>
        <button type="button" className="ut-button danger" disabled={saving} aria-busy={saving} onClick={() => void remove()}>{saving ? '옮기는 중' : '휴지통으로 옮기기'}</button>
      </>}>
      <p className="lra-dialog-text">요청 메뉴의 휴지통 보기에서 복원하거나 완전히 삭제할 수 있어요.</p>
      {error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />휴지통으로 옮기지 못했어요. {error}</p>}
    </UtModal>}
  </div>
}

/** 메일 자동 수집 요청의 분류 결과. 실행이 시작되기 전에만 제외·확정을 고를 수 있다 (기존 요청 목록 Drawer와 같은 규칙) */
export function IntakeNotice({ projectId, requestId, reviewVersionId, itemCount, intake, started, onDismissed, onAccepted }: {
  projectId: string; requestId: string; reviewVersionId: string | null; itemCount: number; intake: ChangeRequestIntake; started: boolean
  onDismissed: () => void; onAccepted: () => void
}) {
  const [busy, setBusy] = useState<'dismiss' | 'accept' | null>(null)
  const [error, setError] = useState('')
  const run = async (action: 'dismiss' | 'accept') => {
    setBusy(action); setError('')
    try {
      if (action === 'dismiss') { await dismissIntake(projectId, requestId); onDismissed() }
      else { await acceptIntake(projectId, { id: requestId, reviewVersionId, itemCount }); onAccepted() }
    } catch (e) { setError(`${action === 'dismiss' ? '요청을 제외하지 못했어요.' : '변경요청으로 확정하지 못했어요.'} ${errorMessage(e)}`) }
    finally { setBusy(null) }
  }
  return <div className={`lra-notice ${intake.reviewRequired ? 'warning' : ''} lra-intake`} role="status">
    <MailMaskingBadge status={intake.maskingStatus} reason={intake.reason} />
    <div>
      <strong>{intake.reviewRequired ? '메일 자동 분류 결과를 확인해 주세요' : '메일에서 자동으로 등록한 요청이에요'}</strong>
      {intake.reason && <p>분류 근거 · {intake.reason}</p>}
      {error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{error}</p>}
    </div>
    {!started && <div className="lra-intake-actions">
      <button type="button" className="ut-button secondary sm" disabled={!!busy} aria-busy={busy === 'dismiss'} onClick={() => void run('dismiss')}>제외</button>
      {intake.reviewRequired && <button type="button" className="ut-button primary sm" disabled={!!busy} aria-busy={busy === 'accept'} onClick={() => void run('accept')}>변경요청으로 확정</button>}
    </div>}
  </div>
}
