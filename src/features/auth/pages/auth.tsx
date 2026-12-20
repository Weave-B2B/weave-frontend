/* Figma "Login & Sign up (v0.4)" — 로그인·회원가입·비밀번호 재설정·온보딩
 * 로그인·회원가입·비밀번호 재설정은 백엔드 인증 API(api/auth.ts)와 연동. 온보딩은 아직 데모 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import { flagOn } from '../../../shared/lib/featureFlags'
import { errorMessage } from '../../../shared/api/client'
import { loadGoogleIdentity, setGoogleCredentialHandler, type Invitation } from '../api/auth'
import { Field } from '../../../components/Field'
import { useNav, type Screen } from '../../../shared/navigation'

function BrandPanel() {
  return <div className="wv-auth-brand">
    <div><h1>Brand<br />Message</h1><p>복잡한 변경을<br />함께 결정하는 공간.</p></div>
    <div className="wv-auth-brand-card">
      <span className="wv-tag">하나의 기준</span>
      <strong>문서에서 근거를 찾고,<br />결정까지 이어가세요.</strong>
      <ol><li>01. 기준 문서</li><li>02. 검토</li><li>03. 결정</li></ol>
    </div>
  </div>
}

/* 인증 v3 (스위치 auth) — Figma ZR 10 로그인 2114:3 · 회원가입 2114:338 · 재설정 2114:500.
 * 좌측 Brand Section, 우측 Auth Card(Header → Body: Main · 남는 공간 · Footer). 기능·API는 기존과 같다 */
function BrandV3() {
  return <div className="zr-a3-brand">
    <div className="zr-a3-msg"><span>Ziper</span><h1>복잡한 변경을<br />함께 결정하는 공간</h1><p>요청 원문, 계약 근거, 담당자 판단을 한곳에서 확인합니다.</p></div>
    <div className="zr-a3-info">
      <div className="zr-a3-info-head"><span className="zr-a3-badge">하나의 기준</span><strong>문서에서 근거를 찾고,<br />결정까지 이어가세요.</strong></div>
      <hr />
      <ol className="zr-a3-steps"><li>01. 기준 문서</li><li aria-hidden="true">→</li><li>02. 검토</li><li aria-hidden="true">→</li><li>03. 결정</li></ol>
    </div>
  </div>
}

export function AuthV3({ title, description, onSubmit, footer, eyebrow, children }: { title: string; description: ReactNode; onSubmit?: (event: FormEvent<HTMLFormElement>) => void; footer?: ReactNode; eyebrow?: ReactNode; children: ReactNode }) {
  const body = <><div className="zr-a3-main">{children}</div><div className="zr-a3-flex" />{footer && <div className="zr-a3-foot">{footer}</div>}</>
  return <main className="wv-auth-page zr-a3-page"><div className="zr-a3-layout"><BrandV3 />
    <section className="zr-a3-card" aria-labelledby="zr-a3-title">
      <header className="zr-a3-head">{eyebrow}<h2 id="zr-a3-title">{title}</h2>{description !== '' && <p>{description}</p>}</header>
      {onSubmit ? <form className="zr-a3-body" onSubmit={onSubmit}>{body}</form> : <div className="zr-a3-body">{body}</div>}
    </section>
  </div></main>
}

/** footer: 새 디자인(v3)에서만 카드 하단에 두는 되돌아가기 링크. 기존 화면에는 영향 없다 */
function AuthCard({ title, description, footer, children }: { title: string; description: ReactNode; footer?: ReactNode; children: ReactNode }) {
  if (flagOn('auth')) return <AuthV3 title={title} description={description} footer={footer}>{children}</AuthV3>
  return <main className="wv-auth-page"><section className="wv-auth-card"><BrandPanel /><div className="wv-auth-form"><h2>{title}</h2>{description !== '' && <p className="wv-auth-desc">{description}</p>}{children}</div></section></main>
}

/** 서버 요청 화면 공통: 진행 중 여부와 오류 메시지. action이 문자열을 돌려주면 그 문구를 오류로 보여 준다 */
type Action = () => Promise<string | null>
function useRequest() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (action: Action, onDone?: () => void) => {
    if (busy) return
    setBusy(true); setError('')
    try { const message = await action(); if (message) setError(message); else onDone?.() }
    catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }
  return { busy, error, setError, run }
}

/** Google 브랜드 가이드의 "Google로 계속하기" 버튼 형태.
 * Google 로그인 팝업은 Google 공식 버튼(GIS)을 눌러야만 열리므로, 디자인 버튼 위에 공식 버튼을 투명하게 같은 크기로 겹친다.
 * 공식 버튼에서 받은 ID Token은 onCredential로 넘겨 백엔드(/api/v1/auth/google)가 검증한다 */
export function GoogleButton({ label, text, onCredential }: { label: string; text: 'signin_with' | 'signup_with'; onCredential: (idToken: string) => Promise<string | null> }) {
  const wrap = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const handler = useRef(onCredential)
  handler.current = onCredential
  const [ready, setReady] = useState(false)
  const { busy, error, setError, run } = useRequest()
  const runRef = useRef(run)
  runRef.current = run
  useEffect(() => {
    let alive = true
    let observer: ResizeObserver | null = null
    setGoogleCredentialHandler((idToken) => { void runRef.current(() => handler.current(idToken)) })
    loadGoogleIdentity().then((id) => {
      const box = overlay.current
      if (!alive || !box || !wrap.current) return
      box.innerHTML = ''
      id.renderButton(box, { type: 'standard', theme: 'outline', size: 'large', text, width: 400, locale: 'ko' })
      // 공식 버튼의 실제 크기 → 디자인 버튼 크기로 늘린다 (transform은 클릭 위치 계산에도 적용됨)
      const fit = () => { if (wrap.current && box.offsetWidth && box.offsetHeight) box.style.transform = `scale(${wrap.current.offsetWidth / box.offsetWidth}, ${wrap.current.offsetHeight / box.offsetHeight})` }
      observer = new ResizeObserver(fit)
      observer.observe(wrap.current); observer.observe(box)
      fit(); setReady(true)
    }).catch((reason) => { if (alive) setError(errorMessage(reason)) })
    return () => { alive = false; observer?.disconnect(); setGoogleCredentialHandler(null) }
  }, [text, setError])
  return <>
    <div ref={wrap} style={{ position: 'relative' }} aria-busy={busy}>
      <button type="button" className="wv-google" tabIndex={ready ? -1 : 0} onClick={() => setError(ready ? '' : 'Google 로그인을 준비하고 있어요. 잠시 후 다시 눌러 주세요.')}>
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
        {busy ? 'Google 계정을 확인하고 있어요…' : error && ready && flagOn('auth') ? 'Google로 다시 시도' : label}
      </button>
      <div ref={overlay} aria-label={label} style={{ position: 'absolute', top: 0, left: 0, opacity: 0.001, transformOrigin: '0 0', display: ready ? 'block' : 'none' }} />
    </div>
    {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
  </>
}

function OrDivider() { return <div className="wv-or"><span>또는</span></div> }

export function LoginScreen({ onLogin, onGoogle }: { onLogin: (email: string, password: string) => Promise<string | null>; onGoogle: (idToken: string) => Promise<string | null> }) {
  const { go } = useNav()
  const { busy, error, run } = useRequest()
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (!event.currentTarget.reportValidity()) return; const data = new FormData(event.currentTarget); void run(() => onLogin(String(data.get('email')).trim().toLowerCase(), String(data.get('password')))) }
  // 새 디자인(스위치 auth) v3: 입력 → 로그인 → Google, 하단에 가입·비밀번호 찾기. 기능은 그대로
  if (flagOn('auth')) return <AuthV3 title="만나서 반가워요" description="업무용 이메일로 로그인하세요." onSubmit={submit}
    footer={<><button type="button" className="zr-a3-outline" onClick={() => go('signup-profile')}>새 계정 만들기</button><button type="button" className="zr-a3-link" onClick={() => go('password-reset')}>비밀번호 찾기</button></>}>
    <div className="zr-a3-fields">
      {error && <p className="zr-a3-inline zr-a3-danger" role="alert"><TriangleAlert size={16} strokeWidth={1.5} aria-hidden="true" />{error}</p>}
      <Field label="이메일"><input type="email" name="email" placeholder="username@company.com" autoComplete="username" required /></Field>
      <Field label="비밀번호"><input type="password" name="password" placeholder="••••••••••••" autoComplete="current-password" required /></Field>
    </div>
    <div className="zr-a3-actions">
      <button className="zr-a3-cta" type="submit" disabled={busy}>로그인</button>
      <GoogleButton label="Google 계정으로 로그인" text="signin_with" onCredential={onGoogle} />
    </div>
  </AuthV3>
  return <AuthCard title="만나서 반가워요" description="업무용 이메일로 로그인하세요.">
    <form className="wv-auth-fields wv-tight" onSubmit={(event) => { event.preventDefault(); if (!event.currentTarget.reportValidity()) return; const data = new FormData(event.currentTarget); void run(() => onLogin(String(data.get('email')).trim().toLowerCase(), String(data.get('password')))) }}>
      <GoogleButton label="Google 계정으로 로그인" text="signin_with" onCredential={onGoogle} />
      <OrDivider />
      <Field label="이메일"><input type="email" name="email" placeholder="username@company.com" autoComplete="username" required /></Field>
      <Field label="비밀번호"><input type="password" name="password" placeholder="••••••••••••" autoComplete="current-password" required /></Field>
      {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
      <button className="wv-primary wv-block" type="submit" disabled={busy}>로그인</button>
      <div className="wv-auth-links"><button type="button" className="wv-outline" onClick={() => go('signup-profile')}>새 계정 만들기</button><button type="button" className="wv-text" onClick={() => go('password-reset')}>비밀번호 찾기</button></div>
    </form>
  </AuthCard>
}

export function SignupProfileScreen({ onEmail, onGoogle }: { onEmail: (name: string, email: string) => Promise<string | null>; onGoogle: (idToken: string) => Promise<string | null> }) {
  const { go } = useNav()
  const { busy, error, run } = useRequest()
  const submitSignup = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (!event.currentTarget.reportValidity()) return; const data = new FormData(event.currentTarget); void run(() => onEmail(String(data.get('name')).trim(), String(data.get('email')).trim().toLowerCase()), () => go('signup-verify')) }
  if (flagOn('auth')) return <AuthV3 title="함께 시작해요" description="계정을 만들고 프로젝트의 기준을 정리하세요" onSubmit={submitSignup}
    footer={<button type="button" className="zr-a3-link" onClick={() => go('login')}>로그인으로 돌아가기</button>}>
    <div className="zr-a3-fields">
      <Field label="이름"><input name="name" placeholder="사용자 이름" autoComplete="name" required maxLength={50} /></Field>
      <Field label="이메일"><input type="email" name="email" placeholder="username@company.com" autoComplete="email" required /></Field>
      {error && <p className="wv-field-error" role="alert">{error}</p>}
    </div>
    <div className="zr-a3-actions">
      <button className="zr-a3-cta" type="submit" disabled={busy}>이메일 인증하기</button>
      <GoogleButton label="Google 계정으로 가입하기" text="signup_with" onCredential={onGoogle} />
    </div>
  </AuthV3>
  return <AuthCard title="함께 시작해요" description="계정을 만들고 프로젝트의 기준을 정리하세요">
    <form className="wv-auth-fields wv-tight" onSubmit={(event) => { event.preventDefault(); if (!event.currentTarget.reportValidity()) return; const data = new FormData(event.currentTarget); void run(() => onEmail(String(data.get('name')).trim(), String(data.get('email')).trim().toLowerCase()), () => go('signup-verify')) }}>
      <GoogleButton label="Google 계정으로 가입하기" text="signup_with" onCredential={onGoogle} />
      <OrDivider />
      <Field label="이름"><input name="name" placeholder="사용자 이름" autoComplete="name" required maxLength={50} /></Field>
      <Field label="이메일"><input type="email" name="email" placeholder="username@company.com" autoComplete="email" required /></Field>
      {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
      <button className="wv-primary wv-block" type="submit" disabled={busy}>이메일 인증하기</button>
      <button type="button" className="wv-text wv-center" onClick={() => go('login')}>로그인으로 돌아가기</button>
    </form>
  </AuthCard>
}

export function SignupVerifyScreen({ email, onVerify, onResend }: { email: string; onVerify: (code: string) => Promise<string | null>; onResend: () => Promise<string | null> }) {
  const { go } = useNav()
  const [code, setCode] = useState(['', '', '', '', '', ''])
  const [notice, setNotice] = useState('')
  const { busy, error, run } = useRequest()
  const refs = useRef<(HTMLInputElement | null)[]>([])
  const setDigit = (index: number, value: string) => {
    const digits = value.replace(/\D/g, '')
    if (digits.length > 1) { // 붙여넣기: 6자리를 한 번에 채운다
      const next = [...code]; digits.slice(0, 6 - index).split('').forEach((digit, offset) => { next[index + offset] = digit }); setCode(next)
      refs.current[Math.min(index + digits.length, 5)]?.focus(); return
    }
    setCode((current) => current.map((item, position) => position === index ? digits : item))
    if (digits && index < 5) refs.current[index + 1]?.focus()
  }
  // 새 디자인(v3): 6칸 대신 입력 1개 (붙여넣기·자동 채움 지원). 인증 호출은 같다
  if (flagOn('auth')) {
    const value = code.join('')
    return <AuthV3 title="이메일을 확인해 주세요" description={`${email || 'username@company.com'}으로 보낸 인증번호를 입력하세요.`}
      onSubmit={(event) => { event.preventDefault(); setNotice(''); if (value.length === 6) void run(() => onVerify(value), () => go('signup-password')); else setNotice('인증번호 6자리를 모두 입력해 주세요.') }}
      footer={<button type="button" className="zr-a3-link" onClick={() => go('signup-profile')}>다른 이메일로 가입</button>}>
      <div className="zr-a3-fields">
        <Field label="인증번호"><input name="code" placeholder="000000" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={value}
          onChange={(event) => { const digits = event.target.value.replace(/\D/g, '').slice(0, 6); setCode(Array.from({ length: 6 }, (_, index) => digits[index] || '')) }} /></Field>
        {(error || notice) && <p className={error ? 'zr-a3-inline zr-a3-danger' : 'zr-a3-inline'} role={error ? 'alert' : 'status'}>{error || notice}</p>}
      </div>
      <div className="zr-a3-actions">
        <button className="zr-a3-cta" type="submit" disabled={busy || value.length !== 6}>인증 완료</button>
        <button type="button" className="zr-a3-sub" disabled={busy} onClick={() => { setNotice(''); void run(onResend, () => setNotice('인증 메일을 다시 보냈어요.')) }}>인증 메일 다시 보내기</button>
      </div>
    </AuthV3>
  }
  return <AuthCard title="이메일을 확인해 주세요" description={`${email || 'username@company.com'}으로 보낸 인증번호를 입력하세요.`}
    footer={<button type="button" className="zr-a3-link" onClick={() => go('signup-profile')}>다른 이메일로 가입</button>}>
    <form className="wv-auth-fields" onSubmit={(event) => { event.preventDefault(); setNotice(''); if (code.join('').length === 6) void run(() => onVerify(code.join('')), () => go('signup-password')); else setNotice('인증번호 6자리를 모두 입력해 주세요.') }}>
      <fieldset className="wv-code"><legend className="wv-field-label">인증번호 6자리</legend><div>{code.map((digit, index) => <input key={index} ref={(node) => { refs.current[index] = node }} aria-label={`인증번호 ${index + 1}번째 자리`} inputMode="numeric" autoComplete={index === 0 ? 'one-time-code' : 'off'} value={digit} onChange={(event) => setDigit(index, event.target.value)} onKeyDown={(event) => { if (event.key === 'Backspace' && !digit && index > 0) refs.current[index - 1]?.focus() }} />)}</div></fieldset>
      <p className="wv-notice" role="status">{error || notice}</p>
      <button className="wv-primary wv-block wv-push" type="submit" disabled={busy}>인증 완료</button>
      <button type="button" className="wv-text wv-center" disabled={busy} onClick={() => { setNotice(''); void run(onResend, () => setNotice('인증 메일을 다시 보냈어요.')) }}>인증 메일 다시 보내기</button>
    </form>
  </AuthCard>
}

const passwordRule = (value: string) => value.length >= 12 && /[A-Za-z]/.test(value) && /\d/.test(value) && /[^A-Za-z0-9]/.test(value)

export function SignupPasswordScreen({ onCreated }: { onCreated: (password: string) => Promise<string | null> }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [terms, setTerms] = useState(false)
  const { busy, error, run } = useRequest()
  const mismatch = confirm.length > 0 && password !== confirm
  return <AuthCard title="정보를 입력해 주세요." description="계정을 만든 후 워크스페이스에 참여할 수 있어요.">
    <form className="wv-auth-fields" onSubmit={(event) => { event.preventDefault(); if (passwordRule(password) && !mismatch && confirm && terms) void run(() => onCreated(password)) }}>
      <Field label="비밀번호" hint="최소 12자 / 영문·숫자 / 특수문자 포함"><input type="password" autoComplete="new-password" placeholder={flagOn('auth') ? '비밀번호' : undefined} value={password} onChange={(event) => setPassword(event.target.value)} required aria-invalid={password.length > 0 && !passwordRule(password)} /></Field>
      <Field label="비밀번호 확인" error={mismatch ? '비밀번호가 일치하지 않습니다.' : undefined}><input type="password" autoComplete="new-password" placeholder={flagOn('auth') ? '비밀번호를 한 번 더' : undefined} value={confirm} onChange={(event) => setConfirm(event.target.value)} required aria-invalid={mismatch} /></Field>
      <div className="wv-checks"><label><input type="checkbox" checked={terms} onChange={(event) => setTerms(event.target.checked)} required />[필수] 이용약관 및 개인정보 수집·이용에 동의</label><label><input type="checkbox" />[선택] 마케팅 정보 수신 동의</label></div>
      {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
      <button className="wv-primary wv-block" type="submit" disabled={busy || !passwordRule(password) || mismatch || !confirm || !terms}>동의하고 계정 만들기</button>
    </form>
  </AuthCard>
}

export function PasswordResetScreen({ onRequest }: { onRequest: (email: string) => Promise<string | null> }) {
  const { go } = useNav()
  const { busy, error, run } = useRequest()
  const submitReset = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (!event.currentTarget.reportValidity()) return; const email = String(new FormData(event.currentTarget).get('email')).trim().toLowerCase(); void run(() => onRequest(email), () => go('password-reset-sent')) }
  if (flagOn('auth')) return <AuthV3 title="비밀번호 재설정" description="가입한 이메일로 재설정 링크를 보내드려요." onSubmit={submitReset}
    footer={<button type="button" className="zr-a3-link" onClick={() => go('login')}>로그인으로 돌아가기</button>}>
    <div className="zr-a3-fields">
      <Field label="이메일"><input type="email" name="email" placeholder="username@company.com" autoComplete="email" required /></Field>
      {error && <p className="wv-field-error" role="alert">{error}</p>}
    </div>
    <div className="zr-a3-actions"><button className="zr-a3-cta" type="submit" disabled={busy}>재설정 링크 보내기</button></div>
  </AuthV3>
  return <AuthCard title="비밀번호 재설정" description="가입한 이메일로 재설정 링크를 보내드려요.">
    <form className="wv-auth-fields" onSubmit={(event) => { event.preventDefault(); if (!event.currentTarget.reportValidity()) return; const email = String(new FormData(event.currentTarget).get('email')).trim().toLowerCase(); void run(() => onRequest(email), () => go('password-reset-sent')) }}>
      <Field label="이메일"><input type="email" name="email" placeholder="pm@company.com" autoComplete="email" required /></Field>
      {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
      <button className="wv-primary wv-block wv-push" type="submit" disabled={busy}>재설정 링크 보내기</button>
      <button type="button" className="wv-text wv-center" onClick={() => go('login')}>로그인으로 돌아가기</button>
    </form>
  </AuthCard>
}

export function PasswordResetSentScreen({ onResend }: { onResend: () => Promise<string | null> }) {
  const { go } = useNav()
  const [notice, setNotice] = useState('')
  const { busy, error, run } = useRequest()
  if (flagOn('auth')) return <AuthV3 title="메일을 확인해 주세요" description={<>가입한 이메일이라면 재설정 링크를 보냈어요.<br />메일이 오지 않으면 스팸함을 확인하거나 다시 받아 주세요.</>}
    footer={<button type="button" className="zr-a3-link" onClick={() => go('login')}>로그인으로 돌아가기</button>}>
    {(error || notice) && <p className={error ? 'zr-a3-inline zr-a3-danger' : 'zr-a3-inline'} role={error ? 'alert' : 'status'}>{error || notice}</p>}
    <button className="zr-a3-cta zr-a3-cta-outline" type="button" disabled={busy} onClick={() => { setNotice(''); void run(onResend, () => setNotice('재설정 메일을 다시 보냈어요.')) }}>메일 다시 받기</button>
  </AuthV3>
  return <AuthCard title="메일을 보냈어요" description="받은 메일에서 비밀번호 재설정을 이어가세요."
    footer={<button type="button" className="zr-a3-link" onClick={() => go('login')}>로그인으로 돌아가기</button>}>
    <div className="wv-auth-fields">
      <div className="wv-info-box"><strong>메일이 도착하지 않았나요?</strong><span>스팸함을 확인하거나 아래에서 다시 보내기를 눌러주세요.</span></div>
      {/* 메일의 일회용 링크(#/password-new?token=...)로 새 비밀번호 화면에 들어간다 */}
      <p className="wv-notice" role="status">{error || notice}</p>
      <button className={flagOn('auth') ? 'wv-primary wv-block wv-push zr-a3-outline-cta' : 'wv-primary wv-block wv-push'} type="button" disabled={busy} onClick={() => { setNotice(''); void run(onResend, () => setNotice('재설정 메일을 다시 보냈어요.')) }}>재설정 링크 다시 보내기</button>
    </div>
  </AuthCard>
}

export function PasswordNewScreen({ onReset }: { onReset: (password: string) => Promise<string | null> }) {
  const { go } = useNav()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const { busy, error, run } = useRequest()
  const mismatch = confirm.length > 0 && password !== confirm
  return <AuthCard title="새 비밀번호 설정" description="계정에 사용할 새 비밀번호를 입력하세요.">
    <form className="wv-auth-fields" onSubmit={(event) => { event.preventDefault(); if (passwordRule(password) && password === confirm) void run(() => onReset(password), () => go('login')) }}>
      <Field label="새 비밀번호" hint="최소 12자 / 영문·숫자 / 특수문자 포함"><input type="password" autoComplete="new-password" placeholder={flagOn('auth') ? '새 비밀번호' : '••••••••••••'} value={password} onChange={(event) => setPassword(event.target.value)} required /></Field>
      <Field label="새 비밀번호 확인" error={mismatch ? '비밀번호가 일치하지 않습니다.' : undefined}><input type="password" autoComplete="new-password" placeholder={flagOn('auth') ? '한 번 더' : '••••••••••••'} value={confirm} onChange={(event) => setConfirm(event.target.value)} required /></Field>
      {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
      <button className="wv-primary wv-block wv-push" type="submit" disabled={busy || !passwordRule(password) || password !== confirm}>비밀번호 변경 후 로그인</button>
    </form>
  </AuthCard>
}

/* ───────── 온보딩 ───────── */
const steps = ['워크스페이스 생성', '프로필 설정', '팀원 초대', '프로젝트 생성']

function OnboardCard({ title, description, step, aside, children }: { title: string; description: string; step?: number; aside?: ReactNode; children: ReactNode }) {
  // 새 디자인(스위치 auth, Figma 10-9): 인증 화면과 같은 왼쪽 소개 + 오른쪽 카드. 단계 표시는 제목 위, 보조 안내는 입력 아래
  if (flagOn('auth')) return <AuthV3 title={title} description={description}
    eyebrow={step !== undefined ? <ol className="zr-ob-steps" aria-label="온보딩 단계">{steps.map((label, index) => <li key={label} className={index === step ? 'current' : index < step ? 'done' : ''} aria-current={index === step ? 'step' : undefined}>{index + 1}. {label}</li>)}</ol> : undefined}>
    {children}{aside && <div className="zr-ob-aside">{aside}</div>}
  </AuthV3>
  return <main className="wv-auth-page"><section className="wv-auth-card wv-onboard-card">
    <div className="wv-onboard-intro"><div><h1>{title}</h1><p>{description}</p></div>
      {(step !== undefined || aside) && <div className="wv-onboard-foot">{aside}{step !== undefined && <ol className="wv-steps">{steps.map((label, index) => <li key={label} className={index === step ? 'current' : ''} aria-current={index === step ? 'step' : undefined}>{label}</li>)}</ol>}</div>}
    </div>
    <div className="wv-auth-form">{children}</div>
  </section></main>
}

function OnboardActions({ onSkip, label = '다음' }: { onSkip?: () => void; label?: string }) {
  if (flagOn('auth')) return <div className="zr-ob-actions"><button type="submit" className="zr-a3-cta">{label}</button>{onSkip && <button type="button" className="zr-a3-link" onClick={onSkip}>건너뛰기</button>}</div>
  return <div className="wv-onboard-actions">{onSkip && <button type="button" className="wv-text" onClick={onSkip}>건너뛰기</button>}<button type="submit" className="wv-primary">{label}</button></div>
}

export function OnboardingScreen() {
  const { go } = useNav()
  if (flagOn('auth')) return <AuthV3 title="어떻게 시작하시겠어요?" description="새로운 작업 공간을 만들거나, 팀에서 보낸 초대를 통해 시작할 수 있어요.">
    <div className="zr-ob-choices">
      <div className="zr-ob-choice"><strong>새 워크스페이스</strong><p>회사 정보를 등록하고 프로젝트를 관리할 작업 공간을 만들어 보세요.</p><button type="button" className="zr-a3-cta" onClick={() => go('onboarding-workspace')}>워크스페이스 생성</button></div>
      <div className="zr-ob-choice"><strong>초대받고 시작</strong><p>팀에서 보낸 초대를 확인하고 기존 워크스페이스에 참여하세요.</p><button type="button" className="zr-a3-outline" onClick={() => go('onboarding-invitation')}>초대 확인하기</button></div>
    </div>
  </AuthV3>
  return <main className="wv-auth-page"><section className="wv-auth-card wv-choice-card">
    <div className="wv-choice-head"><h1>어떻게 시작하시겠어요?</h1><p>새로운 작업 공간을 만들거나, 팀에서 보낸 초대를 통해 시작할 수 있어요.</p></div>
    <div className="wv-choice-grid">
      <div><strong>새 워크스페이스</strong><p>회사 정보를 등록하고 프로젝트를 관리할 작업 공간을 만들어 보세요.</p><button className="wv-primary wv-block" onClick={() => go('onboarding-workspace')}>워크스페이스 생성</button></div>
      <div><strong>초대받고 시작</strong><p>팀에서 보낸 초대를 확인하고 기존 워크스페이스에 참여하세요.</p><button className="wv-secondary wv-block" onClick={() => go('onboarding-invitation')}>초대 확인하기</button></div>
    </div>
  </section></main>
}

/* Figma 주석: 수행사/발주사는 접근 권한이 아니라 사용 목적이며, 관계는 프로젝트마다 달라질 수 있다. 이메일 도메인만으로 관리자 권한을 주지 않는다. */
export function OnboardingWorkspaceScreen({ onWorkspace }: { onWorkspace: (name: string, purpose: string) => Promise<string | null> }) {
  const { go } = useNav()
  const { busy, error, run } = useRequest()
  return <OnboardCard title="워크스페이스 생성" description="본인이 속한 회사명과 사용 목적을 알려주세요." step={0}>
    <form className="wv-auth-fields wv-fill" onSubmit={(event) => { event.preventDefault(); if (!event.currentTarget.reportValidity() || busy) return; const data = new FormData(event.currentTarget); void run(() => onWorkspace(String(data.get('workspace')).trim(), String(data.get('purpose'))), () => go('onboarding-profile')) }}>
      <Field label="워크스페이스 이름"><input name="workspace" placeholder="픽셀웍스" required maxLength={50} /></Field>
      <Field label="주로 어떤 업무에 사용하시나요?"><select name="purpose" defaultValue="고객사 프로젝트 관리"><option>고객사 프로젝트 관리</option><option>발주 프로젝트 관리</option><option>사내 프로젝트 관리</option></select></Field>
      {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
      <OnboardActions onSkip={() => go('onboarding-profile')} />
    </form>
  </OnboardCard>
}

/* Figma 주석: 이 화면은 삭제될 수 있다. 생성자에게 소유자 권한을 주는 것은 서버 규칙이며, 여기서 고른 직무/직책으로 승인 권한을 판단하지 않는다. */
export function OnboardingProfileScreen() {
  const { go } = useNav()
  return <OnboardCard title="어떤 업무를 담당하시나요?" description="직무와 직책은 맞춤 안내를 위한 정보에요." step={1}>
    <form className="wv-auth-fields wv-fill" onSubmit={(event) => { event.preventDefault(); go('onboarding-invite') }}>
      <Field label="주요 업무"><select defaultValue="기획 및 제작"><option>기획 및 제작</option><option>개발</option><option>디자인</option><option>영업</option><option>경영 지원</option></select></Field>
      <Field label="직무"><select defaultValue="프로젝트 매니저 (PM)"><option>프로젝트 매니저 (PM)</option><option>프로덕트 오너 (PO)</option><option>개발자</option><option>디자이너</option><option>기타</option></select></Field>
      <OnboardActions onSkip={() => go('onboarding-invite')} />
    </form>
  </OnboardCard>
}

/* Figma 주석: MVP는 PM이 고객 승인 결과를 수동 기록하고, 발주사 계정을 직접 초대하는 기능은 확장 단계. */
export function OnboardingInviteScreen({ onInvite }: { onInvite: (rows: { email: string; role: string }[]) => Promise<string | null> }) {
  const { go } = useNav()
  const [rows, setRows] = useState([{ email: '', role: '관리자' }])
  const { busy, error, run } = useRequest()
  return <OnboardCard title="팀원을 초대해 보세요." description="함께 프로젝트를 관리할 팀원을 이메일로 초대할 수 있어요." step={2}
    aside={<div className="wv-onboard-aside"><strong>고객사 담당자도 초대할 수 있나요?</strong><span>고객사 담당자는 필요한 프로젝트에만 접근하도록 별도로 초대할 수 있어요.</span></div>}>
    <form className="wv-auth-fields wv-fill" onSubmit={(event) => { event.preventDefault(); if (!event.currentTarget.reportValidity() || busy) return; const filled = rows.filter((row) => row.email.trim()); if (!filled.length) { go('onboarding-projects'); return } void run(() => onInvite(filled), () => go('onboarding-projects')) }}>
      <div className="wv-invite-head"><h2>초대할 팀원</h2><p className="wv-auth-desc">입력한 이메일로 초대 안내를 보냅니다. 팀원은 나중에도 초대할 수 있어요.</p></div>
      <div className="wv-invite-rows">{rows.map((row, index) => <div className="wv-invite-row" key={index}>
        <Field label={index === 0 ? '이메일 주소' : ''}><input type="email" aria-label={`초대할 팀원 ${index + 1} 이메일`} placeholder="username@company.com" value={row.email} onChange={(event) => setRows((current) => current.map((item, position) => position === index ? { ...item, email: event.target.value } : item))} /></Field>
        <Field label={index === 0 ? '워크스페이스 권한' : ''}><select aria-label={`초대할 팀원 ${index + 1} 권한`} value={row.role} onChange={(event) => setRows((current) => current.map((item, position) => position === index ? { ...item, role: event.target.value } : item))}><option>관리자</option><option>구성원</option></select></Field>
      </div>)}</div>
      <button type="button" className="wv-text wv-right" onClick={() => setRows((current) => [...current, { email: '', role: '구성원' }])}>초대할 팀원 추가</button>
      {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
      <OnboardActions onSkip={() => go('onboarding-projects')} />
    </form>
  </OnboardCard>
}

/* Figma 주석: 고객사 이름 등록만으로 외부 고객에게 접근 권한이 생기지 않는다. 완료 후 계약서 업로드·유효 기준선 지정·변경 요청 등록으로 이동. */
export function OnboardingProjectsScreen({ onCreate }: { onCreate: (project: { name: string; client: string; role: string }) => Promise<string | null> }) {
  const [role, setRole] = useState<'수행사' | '발주사'>('수행사')
  const { busy, error, run } = useRequest()
  return <OnboardCard title="첫 프로젝트를 등록해 보세요" description="프로젝트를 등록하고 계약 문서와 변경 요청을 한 곳에서 관리해 보세요." step={3}>
    <form className="wv-auth-fields wv-fill" onSubmit={(event) => { event.preventDefault(); if (!event.currentTarget.reportValidity()) return; const data = new FormData(event.currentTarget); void run(() => onCreate({ name: String(data.get('name')).trim(), client: String(data.get('client')).trim(), role })) }}>
      <Field label="프로젝트명"><input name="name" placeholder="모노마켓 커머스 구축" required maxLength={100} /></Field>
      <fieldset className="wv-segment"><legend className="wv-field-label">회사의 역할</legend><div>{(['수행사', '발주사'] as const).map((value) => <button type="button" key={value} aria-pressed={role === value} className={role === value ? 'selected' : ''} onClick={() => setRole(value)}>{value}</button>)}</div></fieldset>
      <Field label="고객사 / 수행사 이름"><input name="client" placeholder="모노마켓" required maxLength={100} /></Field>
      {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
      <button className={flagOn('auth') ? 'zr-a3-cta' : 'wv-primary wv-block wv-push'} type="submit" disabled={busy}>프로젝트 생성</button>
    </form>
  </OnboardCard>
}

const roleLabels: Record<string, [string, string]> = {
  OWNER: ['Owner', '소유자'], ADMIN: ['Admin', '관리자'], COMPANY_ADMIN: ['Admin', '관리자'], PM: ['PM', '프로젝트 매니저'], APPROVER: ['Approver', '승인자'], MEMBER: ['Member', '일반 구성원'],
}

/** 내 이메일로 온 초대를 불러와 보여 주고, 고른 워크스페이스에 참여한다 */
export function OnboardingInvitationScreen({ load, onJoin }: { load: () => Promise<Invitation[]>; onJoin: (invitation: Invitation) => Promise<string | null> }) {
  const { go } = useNav()
  const [invitations, setInvitations] = useState<Invitation[] | null>(null)
  const [selected, setSelected] = useState('')
  const { busy, error, setError, run } = useRequest()
  useEffect(() => {
    let alive = true
    load().then((items) => { if (alive) { setInvitations(items); setSelected(items[0]?.companyMemberId || '') } })
      .catch((reason) => { if (alive) { setInvitations([]); setError(errorMessage(reason)) } })
    return () => { alive = false }
  }, [load, setError])
  const invitation = invitations?.find((item) => item.companyMemberId === selected)
  const [roleCode, roleName] = roleLabels[invitation?.memberRole?.toUpperCase() || ''] || ['Member', '일반 구성원']
  return <OnboardCard title="초대 내용을 확인해 주세요" description="초대 정보를 확인한 후 참여할 수 있어요">
    <div className="wv-auth-fields wv-fill">
      <Field label="초대 유형"><select defaultValue="팀원으로 참여"><option>팀원으로 참여</option></select></Field>
      {invitations && invitations.length > 1 && <Field label="워크스페이스"><select value={selected} onChange={(event) => setSelected(event.target.value)}>{invitations.map((item) => <option key={item.companyMemberId} value={item.companyMemberId}>{item.companyName}</option>)}</select></Field>}
      {invitation
        ? <div className="wv-invite-card"><strong>{invitation.companyName} 워크스페이스 초대</strong><p>{invitation.companyName} 워크스페이스의 팀원으로 참여하세요.<br />초대받은 프로젝트에서 공유된 자료를 확인할 수 있어요.</p><span>Workspace {roleCode} · {roleName}</span></div>
        : <p className="wv-notice" role="status">{invitations === null ? '초대를 확인하고 있어요…' : `${error ? '' : '받은 초대가 없어요. 초대한 분께 가입한 이메일 주소로 초대해 달라고 요청하거나, 새 워크스페이스를 만들어 주세요.'}`}</p>}
      {error && <p className="wv-field-error wv-left" role="alert">{error}</p>}
      {invitation
        ? <button className={flagOn('auth') ? 'zr-a3-cta' : 'wv-primary wv-block wv-push'} type="button" disabled={busy} onClick={() => void run(() => onJoin(invitation))}>팀 워크스페이스 참여하기</button>
        : <button className={flagOn('auth') ? 'zr-a3-outline' : 'wv-secondary wv-block wv-push'} type="button" onClick={() => go('onboarding')}>시작 방법 다시 선택하기</button>}
    </div>
  </OnboardCard>
}

export const authScreens: Screen[] = ['login', 'signup-profile', 'signup-verify', 'signup-password', 'password-reset', 'password-reset-sent', 'password-new']
