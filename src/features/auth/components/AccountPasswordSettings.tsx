import { useEffect, useRef, useState } from 'react'
import { changeAccountPassword, getPasswordSettings, type PasswordSettings } from '../api/auth'
import { errorMessage } from '../../../shared/api/client'

export function usePasswordSettings(enabled: boolean) {
 const [settings, setSettings] = useState<PasswordSettings | null>(null)
 const [error, setError] = useState('')
 const [attempt, setAttempt] = useState(0)
 useEffect(() => {
  const controller = new AbortController()
  setSettings(null); setError('')
  if (enabled) getPasswordSettings(controller.signal).then(value => { if (!controller.signal.aborted) setSettings(value) })
   .catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)) })
  return () => controller.abort()
 }, [enabled, attempt])
 return { settings, error, enabled, reload: () => setAttempt(value => value + 1) }
}

export function AccountPasswordSettings({ state, onChanged }: { state: ReturnType<typeof usePasswordSettings>; onChanged: () => void }) {
 const [open, setOpen] = useState(false)
 const [busy, setBusy] = useState(false)
 const [error, setError] = useState('')
 const [values, setValues] = useState({ currentPassword: '', newPassword: '', newPasswordConfirmation: '' })
 const submitting = useRef(false)
 const clear = () => { setValues({ currentPassword: '', newPassword: '', newPasswordConfirmation: '' }); setError(''); setOpen(false) }
 if (!state.enabled) return <small>로그인 후 비밀번호 설정을 확인할 수 있습니다.</small>
 if (state.error) return <span role="alert">{state.error} <button type="button" className="wv-text" onClick={state.reload}>다시 확인</button></span>
 if (!state.settings) return <small role="status">계정 정보를 확인하고 있어요.</small>
 if (!state.settings.passwordChangeAllowed) return <small>{state.settings.provider === 'GOOGLE' ? 'Google 계정은 Google에서 비밀번호를 관리해요.' : '이 계정의 비밀번호는 외부 로그인 제공자에서 관리해요.'}</small>
 const submit = async () => {
  if (submitting.current) return
  if (values.newPassword !== values.newPasswordConfirmation) { setError('새 비밀번호와 확인 값이 일치하지 않습니다.'); return }
  if (values.newPassword.length < 12 || new TextEncoder().encode(values.newPassword).length > 72 || !/[A-Za-z]/.test(values.newPassword) || !/[0-9]/.test(values.newPassword) || !/[^A-Za-z0-9]/.test(values.newPassword)) {
   setError('새 비밀번호는 12자 이상이며 영문·숫자·특수문자를 포함하고 UTF-8 기준 72바이트 이하여야 합니다.'); return
  }
  submitting.current = true; setBusy(true); setError('')
  try { await changeAccountPassword(values); clear(); onChanged() }
  catch (reason) { setError(errorMessage(reason)) }
  finally { submitting.current = false; setBusy(false) }
 }
 return <div className="pw-password-controls">
  {!open ? <button type="button" className="wv-link-red" onClick={() => setOpen(true)}>비밀번호 변경</button>
   : <form className="pw-change-form" aria-label="비밀번호 변경" aria-busy={busy} onSubmit={event => { event.preventDefault(); void submit() }}>
    <p>비밀번호를 변경하면 모든 기기에서 로그아웃됩니다.</p>
    <label>현재 비밀번호<input type="password" autoComplete="current-password" required maxLength={72} disabled={busy} value={values.currentPassword} onChange={event => setValues(value => ({ ...value, currentPassword: event.target.value }))} /></label>
    <label>새 비밀번호<input type="password" autoComplete="new-password" required minLength={12} maxLength={72} disabled={busy} value={values.newPassword} onChange={event => setValues(value => ({ ...value, newPassword: event.target.value }))} /></label>
    <label>새 비밀번호 확인<input type="password" autoComplete="new-password" required minLength={12} maxLength={72} disabled={busy} value={values.newPasswordConfirmation} onChange={event => setValues(value => ({ ...value, newPasswordConfirmation: event.target.value }))} /></label>
    <small>12자 이상 · 영문, 숫자, 특수문자 포함 · UTF-8 기준 72바이트 이하</small>
    {error && <p role="alert">{error}</p>}
    <div className="pw-change-actions"><button className="cv-secondary" type="button" disabled={busy} onClick={clear}>취소</button><button className="cv-primary" type="submit" disabled={busy}>{busy ? '변경 중…' : '변경하고 다시 로그인'}</button></div>
   </form>}
 </div>
}
