import { useEffect, useRef, useState } from 'react'
import { getGoogleAccountLinkStatus, linkGoogleAccount, type GoogleAccountLinkStatus } from '../api/auth'
import { errorMessage } from '../../../shared/api/client'
import { GoogleButton } from '../pages/auth'

/** 계정 연결은 로그인 상태에서도 현재 비밀번호 확인이 필요하다. Google 토큰은 저장하지 않는다. */
export function GoogleAccountLink() {
  const [status, setStatus] = useState<GoogleAccountLinkStatus | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    setError(''); setStatus(null)
    getGoogleAccountLinkStatus(controller.signal).then(value => { if (!controller.signal.aborted) setStatus(value) })
      .catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)) })
    return () => controller.abort()
  }, [attempt])
  async function connect(idToken: string): Promise<string | null> {
    if (submitting.current) return 'Google 계정을 연결하고 있어요.'
    if (!password) return '현재 비밀번호를 입력해 주세요.'
    submitting.current = true; setBusy(true)
    try {
      await linkGoogleAccount(idToken, password)
      setPassword(''); setOpen(false); setStatus({ linked: true, passwordLoginAvailable: true })
      return null
    } catch (reason) { return errorMessage(reason) }
    finally { submitting.current = false; setBusy(false) }
  }
  if (error && !status) return <span role="alert">{error} <button type="button" className="wv-text" onClick={() => setAttempt(value => value + 1)}>다시 확인</button></span>
  if (!status) return <small role="status">Google 계정 연결 상태를 확인하고 있어요.</small>
  if (status.linked) return <span role="status">Google 계정 연결 완료 · 이메일·비밀번호로도 로그인할 수 있습니다.</span>
  if (!status.passwordLoginAvailable) return <small>이메일·비밀번호 계정에서 연결할 수 있습니다.</small>
  if (!open) return <button type="button" className="wv-outline" onClick={() => setOpen(true)}>Google 계정 연결</button>
  return <div className="pw-change-form" aria-label="Google 계정 연결" aria-busy={busy}>
    <p>현재 비밀번호를 입력하고, 이 계정과 같은 이메일의 Google 계정을 선택해 주세요. 기존 이메일 로그인은 유지됩니다.</p>
    <label>현재 비밀번호<input type="password" autoComplete="current-password" maxLength={72} disabled={busy} value={password} onChange={event => setPassword(event.target.value)} /></label>
    {password ? <GoogleButton label="연결할 Google 계정 선택" text="signin_with" onCredential={connect} /> : <button type="button" className="wv-secondary" disabled>현재 비밀번호를 입력해 주세요</button>}
    <button type="button" className="wv-text" disabled={busy} onClick={() => { setPassword(''); setOpen(false) }}>취소</button>
  </div>
}
