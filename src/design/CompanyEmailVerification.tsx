import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { errorMessage } from '../shared/api/client'
import { confirmCompanyVerification, getCompanyVerification, sendCompanyVerification, type CompanyVerificationStatus } from '../api/companyVerification'
import './company-verification.css'
import { AccountLogoutButton } from '../features/auth/components/AccountLogoutButton'
import { useProjectAccess } from '../features/projects/ProjectAccessNotice'

type View = 'required' | 'form' | 'code' | null
const readView = (): View => {
 const value = new URLSearchParams(window.location.hash.split('?')[1] || '').get('company-verification')
 return value === 'required' || value === 'form' || value === 'code' ? value : null
}
const AccessContext = createContext<{ status: CompanyVerificationStatus | null; open: () => void; start: () => void } | null>(null)
export const useCompanyEmailVerification = () => useContext(AccessContext)

function VerificationBrand() {
 return <section className="cv-brand" aria-label="Weave 소개">
  <div className="cv-brand-heading"><span className="cv-logo" aria-hidden="true">✣</span>
   <h1>복잡한 변경을<br />함께 결정하는 공간</h1>
   <p>요청 원문, 계약 근거, 담당자 판단을 한곳에서 확인합니다.</p>
  </div>
  <div className="cv-brand-card"><span>하나의 기준</span><h2>문서에서 근거를 찾고,<br />결정까지 이어가세요.</h2>
   <ol><li>01. 기준 문서</li><li aria-hidden="true">→</li><li>02. 검토</li><li aria-hidden="true">→</li><li>03. 결정</li></ol>
  </div>
 </section>
}

export function CompanyEmailVerification({ companyId, userName, workspace, children, onLogout }: {
 companyId: string | null; userName: string; workspace: string; children: ReactNode; onLogout?: () => Promise<void>
}) {
 const [status, setStatus] = useState<CompanyVerificationStatus | null>(null)
 const [view, setView] = useState<View>(readView)
 const [error, setError] = useState('')
 const [notice, setNotice] = useState('')
 const [busy, setBusy] = useState(false)
 const [code, setCode] = useState(['', '', '', '', '', ''])
 const [seconds, setSeconds] = useState(0)
 const digitRefs = useRef<(HTMLInputElement | null)[]>([])
 const returnHash = useRef('#/home')
 const submitting = useRef(false)
 const [input, setInput] = useState({ companyName: '', name: '', email: '', businessRegistrationNumber: '' })
 const navigate = (next: Exclude<View, null>) => {
  if (!readView()) returnHash.current = window.location.hash || '#/home'
  window.location.hash = `/settings-company?company-verification=${next}`
  window.scrollTo(0, 0)
 }
 const open = () => { setError(''); setNotice(''); navigate('form') }
 const start = () => { setError(''); setNotice(''); navigate('required') }
 const close = () => {
  if (submitting.current) return
  if (status) sessionStorage.setItem(`wv-company-verification-seen-${status.companyMemberId}`, 'true')
  window.location.hash = returnHash.current
 }
 useEffect(() => {
  const handler = () => { setView(readView()); setError(''); setNotice('') }
  window.addEventListener('hashchange', handler)
  return () => window.removeEventListener('hashchange', handler)
 }, [])
 useEffect(() => {
  const controller = new AbortController()
  setStatus(null); setError(''); setNotice(''); setCode(['', '', '', '', '', ''])
  if (!companyId) return () => controller.abort()
  getCompanyVerification(controller.signal).then(value => {
   if (controller.signal.aborted) return
   setStatus(value)
   setInput({ companyName: value.companyName || '', name: value.name || '', email: value.email || '', businessRegistrationNumber: value.businessRegistrationNumber || '' })
   // Email verification status is independent of project permissions; no automatic work-screen redirect.
  }).catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)) })
  return () => controller.abort()
 }, [companyId])
 useEffect(() => {
  const update = () => setSeconds(status?.resendAvailableAt ? Math.max(0, Math.ceil((Date.parse(status.resendAvailableAt) - Date.now()) / 1000)) : 0)
  update(); const timer = window.setInterval(update, 1000)
  return () => window.clearInterval(timer)
 }, [status?.resendAvailableAt])
 const run = async (action: () => Promise<CompanyVerificationStatus>, after: (value: CompanyVerificationStatus) => void) => {
  if (submitting.current) return
  submitting.current = true; setBusy(true); setError(''); setNotice('')
  try { const value = await action(); setStatus(value); after(value) }
  catch (reason) { setError(errorMessage(reason)) }
  finally { submitting.current = false; setBusy(false) }
 }
 const send = () => run(() => sendCompanyVerification({ ...input, companyName: input.companyName.trim(), name: input.name.trim(), email: input.email.trim() }), () => {
  setCode(['', '', '', '', '', '']); navigate('code'); setNotice('회사 이메일로 인증번호를 보냈습니다.')
 })
 const confirm = () => run(() => confirmCompanyVerification(code.join('')), value => {
  sessionStorage.setItem(`wv-company-verification-seen-${value.companyMemberId}`, 'true')
  window.location.hash = returnHash.current
 })
 const setDigit = (index: number, value: string) => {
  const digits = value.replace(/[^0-9]/g, '')
  if (digits.length > 1) {
   setCode(current => { const next = [...current]; [...digits.slice(0, 6 - index)].forEach((digit, offset) => { next[index + offset] = digit }); return next })
   digitRefs.current[Math.min(5, index + digits.length)]?.focus()
  } else {
   setCode(current => current.map((digit, position) => position === index ? digits : digit))
   if (digits && index < 5) digitRefs.current[index + 1]?.focus()
  }
 }
 const messages = <div className="cv-messages"><p role="alert">{error}</p><p role="status">{notice}</p></div>
 const field = (label: string, key: keyof typeof input, placeholder: string, type = 'text', maxLength = 255) => <label className="cv-form-row">
  <span>{label}</span><input type={type} required maxLength={maxLength} disabled={busy} value={input[key]} placeholder={placeholder}
   inputMode={key === 'businessRegistrationNumber' ? 'numeric' : undefined}
   pattern={key === 'businessRegistrationNumber' ? '[0-9]{10}' : undefined}
   onChange={event => setInput(value => ({ ...value, [key]: key === 'businessRegistrationNumber' ? event.target.value.replace(/[^0-9]/g, '').slice(0, 10) : event.target.value }))} />
 </label>

 let content: ReactNode = children
 if (companyId && view === 'form') content = <main className="cv-settings">
  <div className="cv-settings-heading"><h1>설정</h1>{onLogout && <AccountLogoutButton onLogout={onLogout} />}</div><div className="cv-settings-grid">
   <aside className="cv-settings-side"><section><small>프로필</small><div className="cv-profile"><span className="cv-avatar" />{userName}</div></section>
    <section><small>회사 정보</small><span className="cv-company-logo" /><span>{workspace}</span></section></aside>
   <div><nav className="cv-settings-tabs" aria-label="설정 메뉴">
    <button type="button" onClick={() => { window.location.hash = '/settings-profile' }}>개인 설정</button><button type="button" aria-current="page">시스템 설정</button>
    <button type="button" onClick={() => { window.location.hash = '/settings-integration' }}>외부 연동</button><button type="button" onClick={() => { window.location.hash = '/settings-security' }}>보안</button>
   </nav><section className="cv-settings-card"><h2>회사 정보 · 이메일 인증</h2>
    <form onSubmit={event => { event.preventDefault(); void send() }}>
     {field('회사명', 'companyName', '회사명을 입력해 주세요')}
     {field('이름', 'name', '이름을 입력해 주세요', 'text', 100)}
     {field('회사 이메일', 'email', '회사 이메일을 입력해 주세요', 'email', 320)}
     {field('사업자등록번호', 'businessRegistrationNumber', '사업자등록번호를 입력해 주세요', 'text', 12)}
     <p className="cv-form-helper">네 항목을 입력하고 회사 이메일 인증을 요청해 주세요.</p>
     {messages}<div className="cv-form-actions"><button className="cv-primary" type="submit" disabled={busy || !status || seconds > 0}>{busy ? '인증 요청 중…' : seconds > 0 ? `${seconds}초 후 다시 요청` : '인증 요청'}</button>
      <button className="cv-secondary" type="button" disabled={busy} onClick={close}>돌아가기</button></div>
    </form></section></div></div>
 </main>
 else if (companyId && (view === 'required' || view === 'code')) content = <main className="cv-auth-page"><div className="cv-auth-layout"><VerificationBrand />
  <section className="cv-auth-card" aria-label={view === 'code' ? '회사 이메일 확인' : '회사 이메일 인증 필요'}>
   {view === 'required' ? <><h2>회사 이메일 인증이 필요합니다</h2><p className="cv-description">소속 회사의 이메일을 확인해 주세요.</p>
    <div className="cv-restricted-note"><strong>회사 이메일 미인증</strong><p>프로젝트는 부여된 역할과 권한에 따라 이용할 수 있습니다.</p></div>
    <button className="cv-primary" type="button" onClick={open}>회사 이메일 인증 시작</button>
    <button className="cv-secondary" type="button" onClick={close}>요청한 화면으로 돌아가기</button>
   </> : <><h2>회사 이메일 확인</h2><p className="cv-description">회사 이메일로 보낸 인증번호를 입력하세요.</p><p className="cv-email">{status?.email}</p>
    <form onSubmit={event => { event.preventDefault(); if (code.join('').length === 6) void confirm() }}>
     <fieldset className="cv-code" disabled={busy}><legend>인증번호 6자리</legend><div>{code.map((digit, index) => <input key={index} ref={node => { digitRefs.current[index] = node }}
      aria-label={`회사 인증번호 ${index + 1}번째 자리`} inputMode="numeric" autoComplete={index === 0 ? 'one-time-code' : 'off'} value={digit}
      onChange={event => setDigit(index, event.target.value)} onPaste={event => { event.preventDefault(); setDigit(index, event.clipboardData.getData('text')) }}
      onKeyDown={event => { if (event.key === 'Backspace' && !digit && index > 0) digitRefs.current[index - 1]?.focus() }} />)}</div></fieldset>
     {messages}<button type="submit" className="cv-primary" disabled={busy || code.join('').length !== 6}>{busy ? '확인 중…' : '인증 완료'}</button>
     <button type="button" className="cv-resend" disabled={busy || seconds > 0} onClick={() => void run(() => sendCompanyVerification(input), () => { setCode(['', '', '', '', '', '']); setNotice('인증 메일을 다시 보냈습니다.') })}>{seconds > 0 ? `인증 메일 다시 보내기 · ${seconds}초` : '인증 메일 다시 보내기'}</button>
     <button type="button" className="cv-secondary cv-edit" disabled={busy} onClick={open}>회사 정보 수정</button>
    </form>
   </>}
   {onLogout && <AccountLogoutButton onLogout={onLogout} />}
  </section></div></main>
 return <AccessContext.Provider value={{ status, open, start }}>{content}</AccessContext.Provider>
}

/** GNB 아래의 공통 안내 한 줄. 실제 프로젝트 역할과 회사 인증 상태를 함께 표시합니다. */
export function CompanyVerificationNotice() {
 const verification = useCompanyEmailVerification()
 const access = useProjectAccess()
 const readOnly = access?.readOnly === true
 const unverified = verification?.status?.verified === false
 if (!readOnly && !unverified) return null
 return <aside className="cv-readonly-banner cv-company-notice" aria-label={readOnly ? '프로젝트 읽기 전용 안내' : '회사 이메일 인증 안내'}>
  <strong>{readOnly ? '읽기 전용 · 조회 가능, 변경 제한' : '회사 이메일 미인증'}</strong>
  {unverified && <button type="button" onClick={verification!.start}>회사 이메일 인증</button>}
  <p>{readOnly
   ? '이 프로젝트에서는 조회만 할 수 있습니다. 변경이 필요하면 프로젝트 관리자에게 권한을 요청해 주세요.'
   : '회사 이메일을 인증해 주세요. 프로젝트는 부여된 역할과 권한에 따라 이용할 수 있습니다.'}</p>
 </aside>
}
