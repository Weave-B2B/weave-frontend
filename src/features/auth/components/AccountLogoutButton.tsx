import { useRef, useState } from 'react'
import { errorMessage } from '../../../shared/api/client'

/** Available even before company verification; delegates server session revocation to the existing auth flow. */
export function AccountLogoutButton({ onLogout }: { onLogout: () => Promise<void> }) {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const leave = async () => {
    if (pending.current) return
    pending.current = true; setBusy(true); setError('')
    try { await onLogout() }
    catch (reason) { setError(errorMessage(reason)) }
    finally { pending.current = false; setBusy(false) }
  }
  return <div className="cv-account-logout"><button type="button" className="cv-logout" disabled={busy} onClick={() => void leave()}>{busy ? '로그아웃 중…' : '로그아웃'}</button>{error && <p role="alert">{error}</p>}</div>
}
