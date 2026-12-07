import { useEffect, useRef, useState } from 'react'
import { getDepartureOptions, leaveCompany, transferCompanyOwnership, withdrawAccount, type DepartureOptions, type DepartureProof, type MyProfile } from '../api/auth'
import { errorMessage } from '../../../shared/api/client'
import { GoogleButton } from '../pages/auth'

type Props = { companyId?: string; mode: 'account' | 'company'; onMembershipChanged: (profile: MyProfile) => void; onWithdrawn: () => void }
export function AccountDepartureSettings({ companyId, mode, onMembershipChanged, onWithdrawn }: Props) {
  const [options, setOptions] = useState<DepartureOptions | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [action, setAction] = useState<DepartureProof['confirmation'] | null>(null)
  const [password, setPassword] = useState('')
  const [target, setTarget] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  useEffect(() => {
    const abort = new AbortController()
    getDepartureOptions(abort.signal).then(value => { if (!abort.signal.aborted) { setOptions(value); setError('') } })
      .catch(reason => { if (!abort.signal.aborted) setError(errorMessage(reason)) })
    return () => abort.abort()
  }, [attempt, companyId])
  const member = options?.memberships.find(item => item.companyId === companyId)
  const blocked = options?.memberships.filter(item => item.lastOwner).map(item => item.companyName).join(', ')
  const title = action === 'TRANSFER_OWNERSHIP' ? '소유권 이전' : mode === 'account' ? '회원 탈퇴' : '회사 나가기'
  function close() { setAction(null); setPassword(''); setConfirmed(false); setTarget(''); setError('') }
  async function submit(idToken?: string): Promise<string | null> {
    if (!action || !confirmed || submitting.current) return '안내를 확인하고 동의해 주세요.'
    if (options?.passwordRequired && !password) return '현재 비밀번호를 입력해 주세요.'
    if (action === 'TRANSFER_OWNERSHIP' && !target) return '새 소유자를 선택해 주세요.'
    submitting.current = true; setBusy(true); setError('')
    const proof: DepartureProof = { confirmation: action, ...(options?.passwordRequired ? { currentPassword: password } : { idToken }) }
    try {
      if (action === 'WITHDRAW_ACCOUNT') { await withdrawAccount(proof); onWithdrawn() }
      else if (companyId) {
        const profile = action === 'TRANSFER_OWNERSHIP' ? await transferCompanyOwnership(companyId, target, proof) : await leaveCompany(companyId, proof)
        close(); setOptions(null); setAttempt(value => value + 1); onMembershipChanged(profile)
      }
      return null
    } catch (reason) { const message = errorMessage(reason); setError(message); return message }
    finally { submitting.current = false; setBusy(false) }
  }
  return <section className="account-departure" aria-label={mode === 'account' ? '회원 탈퇴' : '회사 멤버십 관리'}>
    <h2>{mode === 'account' ? '회원 탈퇴' : '회사 멤버십 관리'}</h2>
    <p>{mode === 'account' ? '모든 회사에서 나가고 로그인 세션이 종료됩니다. 기존 업무·감사 기록은 보존됩니다. 같은 이메일로 재가입해도 이전 회사·프로젝트 권한은 복구되지 않습니다.' : '이 회사와 소속 프로젝트의 접근 권한만 해제됩니다. 계정과 다른 회사의 권한은 유지됩니다.'}</p>
    {error && <p role="alert" className="wv-field-error">{error}</p>}
    {!options ? <button type="button" className="wv-outline" onClick={() => setAttempt(value => value + 1)}>이용 가능 여부 다시 확인</button> : <>
      {mode === 'account' && !options.canWithdraw && <p>마지막 소유자인 회사({blocked})의 소유권을 먼저 이전해 주세요. 해당 회사를 선택한 뒤 시스템 설정에서 이전할 수 있습니다.</p>}
      {mode === 'company' && member?.lastOwner && <p>마지막 소유자는 바로 나갈 수 없습니다. 활성 구성원에게 소유권을 먼저 이전해 주세요.</p>}
      {mode === 'company' && member?.memberRole === 'OWNER' && <button type="button" className="wv-outline" disabled={!member.transferTargets.length} onClick={() => { close(); setAction('TRANSFER_OWNERSHIP') }}>소유권 이전</button>}
      {mode === 'company' && member?.lastOwner && !member.transferTargets.length && <p>이전할 활성 구성원이 없습니다. 팀 관리에서 구성원을 초대하고 수락을 기다려 주세요.</p>}
      <button type="button" className="wv-outline" disabled={mode === 'account' ? !options.canWithdraw : !member?.canLeave} onClick={() => { close(); setAction(mode === 'account' ? 'WITHDRAW_ACCOUNT' : 'LEAVE_COMPANY') }}>{mode === 'account' ? '회원 탈퇴' : '회사 나가기'}</button>
    </>}
    {action && <div className="account-departure-confirm" aria-label={`${title} 확인`} aria-busy={busy}>
      <h3>{title} 확인</h3>
      <p>{action === 'TRANSFER_OWNERSHIP' ? '선택한 구성원이 회사 소유자가 되고, 본인은 관리자로 변경됩니다.' : action === 'LEAVE_COMPANY' ? `${member?.companyName || '선택한 회사'}의 접근 권한이 해제됩니다. 다시 참여하려면 새 초대가 필요합니다.` : '탈퇴한 계정은 복구할 수 없습니다. 재가입은 새 계정이며 기존 데이터에 대한 권한은 자동 복구되지 않습니다.'}</p>
      {action === 'TRANSFER_OWNERSHIP' && <label>새 소유자<select disabled={busy} value={target} onChange={event => setTarget(event.target.value)}><option value="">선택해 주세요</option>{member?.transferTargets.map(item => <option key={item.companyMemberId} value={item.companyMemberId}>{item.memberName}</option>)}</select></label>}
      <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.target.checked)} />안내와 권한 변경 내용을 확인했습니다.</label>
      {options?.passwordRequired && <label>현재 비밀번호<input type="password" autoComplete="current-password" maxLength={72} disabled={busy} value={password} onChange={event => setPassword(event.target.value)} /></label>}
      {options?.passwordRequired ? <button type="button" className="wv-primary" disabled={busy || !confirmed || !password || (action === 'TRANSFER_OWNERSHIP' && !target)} onClick={() => { void submit() }}>{busy ? '처리 중…' : `${title} 확정`}</button> : confirmed && options?.googleReauthenticationAvailable && (action !== 'TRANSFER_OWNERSHIP' || target) ? <GoogleButton text="signin_with" label={`Google 확인 후 ${title}`} onCredential={submit} /> : <p>내용을 확인한 뒤 Google 계정으로 본인 인증해 주세요.</p>}
      <button type="button" className="wv-text" disabled={busy} onClick={close}>취소</button>
    </div>}
  </section>
}
