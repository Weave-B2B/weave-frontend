/* Figma "Login & Sign up (v0.4)" · "⭐ Projects (확인용)" 화면 공통 모듈 — 타입·공통 UI, 로그인 전 '화면 목록' 미리보기용 데모 데이터 */
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'

export type Screen =
  | 'login' | 'signup-profile' | 'signup-verify' | 'signup-password'
  | 'password-reset' | 'password-reset-sent' | 'password-new'
  | 'onboarding' | 'onboarding-workspace' | 'onboarding-profile' | 'onboarding-invite' | 'onboarding-projects' | 'onboarding-invitation'
  | 'home' | 'project' | 'requests' | 'ai-analysis' | 'impact-estimate' | 'ai-task-judgment' | 'baseline-docs'
  | 'settings-rate-cards' | 'settings-profile' | 'settings-company' | 'settings-team' | 'settings-permission' | 'settings-integration' | 'settings-security'

export type DocRole = '기준 적용' | '검토 중' | '참고'
export type ProjectDoc = {
  id: string; title: string; type: string; version: string; role: DocRole; registered: string; pending?: boolean
  /** 실제 연동(로그인 상태)일 때만 채워진다. id는 문서 버전 ID */
  documentId?: string; effective?: string | null; processing?: string; approved?: boolean
}
export type RequestItem = { title: string; scope: '범위 외' | '범위 내' | '판단 보류'; status: '검토 필요' | '내부 검토 중' | '고객 협의' }
export type ChangeRequest = {
  id: string; title: string; channel: string; owner: string; date: string; items: RequestItem[]; reviewCount: number
  /** 실제 연동일 때만: 요청 번호·진행 상태·AI가 뽑은 항목 수 (항목 내용은 AI 분석 화면에서 본다) */
  number?: string; status?: string; itemCount?: number; createdAt?: string; originalText?: string
  /** 원문 출처 목록(수신함 카드 속성 행)과 최근 AI 범위 분석 상태(null = 분석 전) */
  sources?: { channel: string; receivedAt: string }[]; analysis?: string | null
}
export type Project = {
  id: string; name: string; client: string; role: string; manager: string; start: string; end: string; amount: number
  delay?: string; impactMd: string; impactAmount: string; status: '준비 중' | '진행 중' | '완료' | '취소'; mine: boolean
  baselineNo: number; docs: ProjectDoc[]; requests: ChangeRequest[]
  /** 실제 연동일 때만: 프로젝트 목록 API의 집계 (null = 아직 집계되지 않음) */
  stats?: { requestCount: number; needsReview: number | null; additionalMd: number | null; additionalAmount: number | null; scheduleDays: number | null }
}

type Nav = { screen: Screen; go: (screen: Screen) => void }
export const NavContext = createContext<Nav>({ screen: 'login', go: () => undefined })
export const useNav = () => useContext(NavContext)

export const won = (value: number) => value.toLocaleString('ko-KR')
export const today = () => new Date().toISOString().slice(0, 10)
export const shortDate = (value: string) => value ? value.slice(2).replace(/-/g, '.') : '00.00.00'

/** Figma에서 아이콘 자리로 쓰인 흰 사각형 */
export function Slot({ size = 20, dark = false }: { size?: number; dark?: boolean }) {
  return <span className={`wv-slot${dark ? ' dark' : ''}`} style={{ width: size, height: size }} aria-hidden="true" />
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return <label className="wv-field"><span className="wv-field-label">{label}</span>{children}{hint && <small className="wv-field-hint">{hint}</small>}{error && <small className="wv-field-error">{error}</small>}</label>
}

/** 배경을 어둡게 깔고 가운데에 띄우는 모달. Esc·바깥 클릭으로 닫고 포커스를 안에 가둔다. */
export function Modal({ label, onClose, className = '', children }: { label: string; onClose: () => void; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose); close.current = onClose
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    ref.current?.querySelector<HTMLElement>('input:not([type=hidden]), textarea, button')?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current()
      if (event.key !== 'Tab' || !ref.current) return
      const items = Array.from(ref.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not([type=hidden]), textarea, select'))
      const first = items[0], last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', onKey); previous?.focus() }
  }, [])
  return <div className="wv-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={ref} className={`wv-modal ${className}`} role="dialog" aria-modal="true" aria-label={label}>{children}</div>
  </div>
}

/** ⋮ 버튼과 작은 메뉴. 바깥을 누르면 닫힌다. */
export function MoreMenu({ open, onToggle, items, label = '더보기' }: { open: boolean; onToggle: (open: boolean) => void; items: { label: string; onClick: () => void; danger?: boolean }[]; label?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) onToggle(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open, onToggle])
  return <span className="wv-more" ref={ref}>
    <button type="button" className="wv-more-button" aria-label={label} aria-expanded={open} onClick={(event) => { event.stopPropagation(); onToggle(!open) }}>⋮</button>
    {open && <span className="wv-more-menu" role="menu">{items.map((item) => <button type="button" role="menuitem" key={item.label} className={item.danger ? 'danger' : ''} onClick={(event) => { event.stopPropagation(); onToggle(false); item.onClick() }}>{item.label}</button>)}</span>}
  </span>
}

export const initialProjects = (): Project[] => {
  const docs: ProjectDoc[] = [
    { id: 'd1', title: '모노마켓 기능명세서', type: '기능명세', version: 'V1.2', role: '기준 적용', registered: '10.24' },
    { id: 'd2', title: '모노마켓 구축 SOW', type: '과업범위', version: 'V1.1', role: '검토 중', registered: '09.15' },
    { id: 'd3', title: '모노마켓 견적서', type: '견적서', version: 'V1.0', role: '참고', registered: '09.01' },
    { id: 'd4', title: '고객 검수 회신.eml', type: '승인 증빙', version: '-', role: '참고', registered: '8.31' },
  ]
  const items: RequestItem[] = [
    { title: 'R1. 별점(5점) 리뷰 작성', scope: '범위 외', status: '검토 필요' },
    { title: 'R2. 텍스트 리뷰 작성', scope: '범위 내', status: '내부 검토 중' },
    { title: 'R3. 작성 리뷰 조회', scope: '판단 보류', status: '검토 필요' },
  ]
  const requests: ChangeRequest[] = [
    { id: 'r1', title: '상품 상세 리뷰 기능 추가 요청', channel: '이메일', owner: '김서윤', date: '10.24', items, reviewCount: 2 },
    ...['B', 'C', 'D', 'E'].map((key) => ({ id: `r${key}`, title: `원문 ${key}`, channel: '이메일', owner: '김서윤', date: '10.24', items: items.slice(0, 1), reviewCount: 1 })),
  ]
  const base = { role: 'SI 업체', manager: '김민준', amount: 0, impactMd: '+24MD', status: '진행 중' as const, baselineNo: 4, docs, requests }
  return [
    { ...base, id: 'p1', name: '모노마켓 커머스 구축', client: '모노마켓', start: '2026-09-01', end: '2026-11-27', delay: '+78D지연 예상', impactAmount: '+000,000,000', mine: true },
    { ...base, id: 'p2', name: '모노마켓 구축', client: '모노마켓', start: '2026-09-01', end: '2026-11-27', impactAmount: '+000,000,000', mine: true },
    { ...base, id: 'p3', name: '루트픽 구축', client: '루비콘', start: '2026-09-01', end: '2026-11-27', delay: '+78D지연 예상', impactAmount: '+000,000,000', mine: false },
    { ...base, id: 'p4', name: '오브리빙 구축', client: '오브젝트', start: '2026-09-01', end: '2026-11-27', impactAmount: '-000,000,000', mine: false },
    { ...base, id: 'p5', name: '산타리아 구축', client: '산타바바라', start: '2026-09-01', end: '2026-11-27', delay: '+78D지연 예상', impactAmount: '-000,000,000', mine: false },
  ]
}
