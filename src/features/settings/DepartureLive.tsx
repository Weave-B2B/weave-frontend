/* 10-5-3·10-5-10·10-5-11·10-5-12 회원 탈퇴 · 회사 나가기 · 소유권 이전 (새 디자인).
 * 조건과 API는 기존 AccountDepartureSettings 와 같다: 이용 가능 여부(departure-options), 마지막 소유자 안내,
 * 이전 대상 없음 안내, 안내 확인 체크, 본인 확인(현재 비밀번호 또는 Google 확인) */
import { useEffect, useRef, useState } from 'react'
import { getDepartureOptions, leaveCompany, transferCompanyOwnership, withdrawAccount, type DepartureOptions, type DepartureProof, type MyProfile } from '../auth/api/auth'
import { errorMessage } from '../../shared/api/client'
import { plainError } from '../../shared/lib/plainError'
import { GoogleButton } from '../auth/pages/auth'
import { AlertTriangle, Info, XCircle } from 'lucide-react'
import { UtButton, UtModal } from '../../demo/ut56/ui'

type Action = DepartureProof['confirmation']
type Props = { companyId?: string; mode: 'account' | 'company'; onMembershipChanged: (profile: MyProfile) => void; onWithdrawn: () => void }

const COPY: Record<Action, { title: string; desc: string; warning?: string; note?: string; confirm: string }> = {
  WITHDRAW_ACCOUNT: { title: '회원 탈퇴', desc: '', warning: '모든 회사에서 나가고 로그인이 끝나요. 탈퇴한 계정은 복구할 수 없고, 다시 가입해도 이전 권한은 돌아오지 않아요.', note: '기존 업무와 감사 기록은 그대로 남아요.', confirm: '탈퇴하기' },
  LEAVE_COMPANY: { title: '회사 나가기', desc: '이 회사와 소속 프로젝트의 접근 권한이 해제돼요.', warning: '다시 참여하려면 새 초대가 필요해요. 마지막 소유자는 소유권을 먼저 이전해야 나갈 수 있어요.', confirm: '회사 나가기' },
  TRANSFER_OWNERSHIP: { title: '소유권 이전', desc: '선택한 구성원이 회사 소유자가 되고, 나는 관리자로 바뀌어요.', confirm: '소유권 이전' },
}

const GOOGLE_VERB: Record<Action, string> = { WITHDRAW_ACCOUNT: '탈퇴', LEAVE_COMPANY: '나가기', TRANSFER_OWNERSHIP: '이전' }

export function DepartureLive({ companyId, mode, onMembershipChanged, onWithdrawn }: Props) {
  const [options, setOptions] = useState<DepartureOptions | null>(null)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [action, setAction] = useState<Action | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    setLoadError('')
    getDepartureOptions(controller.signal).then((value) => { if (!controller.signal.aborted) setOptions(value) })
      .catch((reason) => { if (!controller.signal.aborted) setLoadError(plainError(errorMessage(reason))) })
    return () => controller.abort()
  }, [attempt, companyId])
  const member = options?.memberships.find((item) => item.companyId === companyId)
  const blocked = options?.memberships.filter((item) => item.lastOwner).map((item) => item.companyName).join(', ')
  // 10-5-17·18: 버튼 줄 위 Inline Warning(막힌 이유)·Info(이전 대상 없음)
  const notes: { tone: 'warning' | 'info'; text: string }[] = []
  if (options && mode === 'account' && !options.canWithdraw) notes.push({ tone: 'warning', text: `마지막 소유자인 회사(${blocked})의 소유권을 먼저 이전해 주세요. 해당 회사를 선택한 뒤 시스템 설정에서 이전할 수 있어요.` })
  if (options && mode === 'company' && member?.lastOwner) notes.push({ tone: 'warning', text: '마지막 소유자는 바로 나갈 수 없어요. 활성 구성원에게 소유권을 먼저 이전해 주세요.' })
  if (options && mode === 'company' && member?.lastOwner && !member.transferTargets.length) notes.push({ tone: 'info', text: '이전할 활성 구성원이 없어요. 팀 관리에서 구성원을 초대하고 수락을 기다려 주세요.' })
  const buttons = !options
    ? <UtButton size="sm" onClick={() => setAttempt((value) => value + 1)}>{loadError ? '이용 가능 여부 다시 확인' : '확인하는 중…'}</UtButton>
    : mode === 'account'
      ? <UtButton size="sm" variant="danger" disabled={!options.canWithdraw} onClick={() => setAction('WITHDRAW_ACCOUNT')}>회원 탈퇴</UtButton>
      : <>{member?.memberRole === 'OWNER' && <UtButton size="sm" disabled={!member.transferTargets.length} onClick={() => setAction('TRANSFER_OWNERSHIP')}>소유권 이전</UtButton>}
        <UtButton size="sm" variant="danger" disabled={!member?.canLeave} onClick={() => setAction('LEAVE_COMPANY')}>회사 나가기</UtButton></>
  return <>
    {notes.map((note) => <p key={note.text} className={`zr-inline-note ${note.tone} zs-full`} role={note.tone === 'warning' ? 'alert' : 'note'}>
      {note.tone === 'warning' ? <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" /> : <Info size={16} strokeWidth={1.5} aria-hidden="true" />}{note.text}</p>)}
    {buttons}
    {loadError && <p className="zs-error zs-full" role="alert">{loadError}</p>}
    {action && options && <DepartureDialog action={action} options={options} companyId={companyId} member={member}
      onClose={() => setAction(null)}
      onDone={(profile) => { setAction(null); if (action === 'WITHDRAW_ACCOUNT') onWithdrawn(); else { setOptions(null); setAttempt((value) => value + 1); if (profile) onMembershipChanged(profile) } }} />}
  </>
}

function DepartureDialog({ action, options, companyId, member, onClose, onDone }: {
  action: Action; options: DepartureOptions; companyId?: string; member?: DepartureOptions['memberships'][number]
  onClose: () => void; onDone: (profile: MyProfile | null) => void
}) {
  const [password, setPassword] = useState('')
  const [target, setTarget] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  const copy = COPY[action]
  const ready = confirmed && (action !== 'TRANSFER_OWNERSHIP' || !!target)
  const submit = async (idToken?: string): Promise<string | null> => {
    if (!ready || submitting.current) return '안내를 확인하고 동의해 주세요.'
    if (options.passwordRequired && !password) return '현재 비밀번호를 입력해 주세요.'
    submitting.current = true; setBusy(true); setError('')
    const proof: DepartureProof = { confirmation: action, ...(options.passwordRequired ? { currentPassword: password } : { idToken }) }
    try {
      if (action === 'WITHDRAW_ACCOUNT') { await withdrawAccount(proof); onDone(null) }
      else if (companyId) onDone(action === 'TRANSFER_OWNERSHIP' ? await transferCompanyOwnership(companyId, target, proof) : await leaveCompany(companyId, proof))
      return null
    } catch (reason) { const message = plainError(errorMessage(reason)); setError(message); return message }
    finally { submitting.current = false; setBusy(false) }
  }
  const danger = action !== 'TRANSFER_OWNERSHIP'
  return <UtModal title={{ WITHDRAW_ACCOUNT: '회원 탈퇴', LEAVE_COMPANY: '회사에서 나갈까요?', TRANSFER_OWNERSHIP: '소유권을 이전할까요?' }[action]} onClose={() => { if (!busy) onClose() }} width={400}
    footer={<><UtButton disabled={busy} onClick={onClose}>취소</UtButton>
      {options.passwordRequired ? <UtButton variant={danger ? 'danger' : 'primary'} disabled={busy || !ready || !password} onClick={() => void submit()}>{busy ? '처리하는 중…' : copy.confirm}</UtButton>
        : !ready && <UtButton variant={danger ? 'danger' : 'primary'} disabled>Google 확인 후 {GOOGLE_VERB[action]}</UtButton>}</>}>
    <div className="utp-modal-stack">
      {copy.desc && <p className="utp-muted">{copy.desc}</p>}
      {copy.warning && <p className="zr-inline-note warning"><AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />{copy.warning}</p>}
      {copy.note && <p className="zr-inline-note info"><Info size={16} strokeWidth={1.5} aria-hidden="true" />{copy.note}</p>}
      {action === 'TRANSFER_OWNERSHIP' && <label className="utp-field"><span>새 소유자</span>
        <select className="utp-select-field" value={target} disabled={busy} onChange={(event) => setTarget(event.target.value)}>
          <option value="">활성 구성원 선택</option>
          {member?.transferTargets.map((item) => <option key={item.companyMemberId} value={item.companyMemberId}>{item.memberName}</option>)}
        </select></label>}
      <label className="utp-check-line"><input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />안내와 권한 변경 내용을 확인했어요</label>
      {options.passwordRequired
        ? <label className="utp-field"><span>현재 비밀번호</span><input className="utp-select-field" type="password" autoComplete="current-password" maxLength={72} disabled={busy} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        // 10-5-19·20: 체크 전에는 안내와 비활성 버튼, 체크 뒤에는 기존 Google 본인 확인(GIS 버튼은 모양을 바꿀 수 없어 그 자리에 둔다)
        : ready && options.googleReauthenticationAvailable
          ? <GoogleButton text="signin_with" label={`Google 확인 후 ${GOOGLE_VERB[action]}`} onCredential={submit} />
          : <p className="zr-inline-note info"><Info size={16} strokeWidth={1.5} aria-hidden="true" />내용을 확인한 뒤 Google 계정으로 본인 인증해 주세요.</p>}
      {error && <p className="zr-inline-note danger" role="alert"><XCircle size={16} strokeWidth={1.5} aria-hidden="true" />{error}</p>}
    </div>
  </UtModal>
}
