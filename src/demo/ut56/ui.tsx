/* UT(56) 공통 부품 — 버튼·배지·분할 선택·탭·지표·모달·상태 안내·고정 바. 모양은 ut56.css의 .ut-* 클래스 */
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronRight, X } from 'lucide-react'

export function UtButton({ variant = 'secondary', size = 'md', className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md' }) {
  return <button type="button" {...rest} className={`ut-button ${variant} ${size} ${className}`.trim()} />
}

export type UtTone = 'neutral' | 'brand' | 'warning' | 'success' | 'danger'
export function UtBadge({ tone = 'neutral', children }: { tone?: UtTone; children: ReactNode }) {
  return <span className={`ut-badge ${tone}`}>{children}</span>
}

/** 둘 이상 중 하나를 고르는 분할 선택 (범위·기간 등) */
export function UtSegment<T extends string>({ label, value, options, onChange, size = 'md' }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (value: T) => void; size?: 'sm' | 'md' }) {
  return <div className={`ut-segment ${size}`} role="radiogroup" aria-label={label}>{options.map((option) => <button type="button" key={option.id} role="radio" aria-checked={option.id === value}
    className={option.id === value ? 'selected' : ''} onClick={() => onChange(option.id)}>{option.label}</button>)}</div>
}

export function UtTabs<T extends string>({ label, value, tabs, onChange }: { label: string; value: T; tabs: { id: T; label: string; count?: number }[]; onChange: (value: T) => void }) {
  return <div className="ut-tabs" role="tablist" aria-label={label}>{tabs.map((tab) => <button type="button" key={tab.id} role="tab" aria-selected={tab.id === value}
    className={tab.id === value ? 'selected' : ''} onClick={() => onChange(tab.id)}>{tab.label}{tab.count !== undefined && <span>{tab.count}</span>}</button>)}</div>
}

/** 지표 카드. value가 null이면 확인하지 못한 값이므로 0 대신 '확인 불가'를 보인다 */
export function UtMetric({ label, value, unit, description, onOpen }: { label: string; value: string | number | null; unit?: string; description?: ReactNode; onOpen?: () => void }) {
  const body = <>
    <span className="ut-metric-label">{label}{onOpen && <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />}</span>
    {value === null ? <span className="ut-metric-unknown">확인 불가</span> : <span className="ut-metric-value"><strong>{value}</strong>{unit && <small>{unit}</small>}</span>}
    {description && <span className="ut-metric-desc">{description}</span>}
  </>
  return onOpen ? <button type="button" className="ut-metric" onClick={onOpen}>{body}</button> : <div className="ut-metric">{body}</div>
}

export function UtSectionHeader({ title, count, description, actions }: { title: string; count?: number; description?: ReactNode; actions?: ReactNode }) {
  return <div className="ut-section-header">
    <div><h2>{title}{count !== undefined && <span>{count}</span>}</h2>{actions && <div className="ut-section-actions">{actions}</div>}</div>
    {description && <p>{description}</p>}
  </div>
}

/** 로딩·빈 목록·필터 0건·권한 제한·조회 실패 안내. action으로 복구 수단을 준다 */
export function UtState({ kind, title, description, action }: { kind: 'loading' | 'empty' | 'error' | 'restricted'; title: string; description?: ReactNode; action?: ReactNode }) {
  return <div className={`ut-state ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
    {kind === 'loading' && <span className="ut-spinner" aria-hidden="true" />}
    <strong>{title}</strong>{description && <p>{description}</p>}{action}
  </div>
}

export function UtModal({ title, onClose, footer, children, width = 440 }: { title: string; onClose: () => void; footer?: ReactNode; children: ReactNode; width?: number }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.() }
  }, [onClose])
  return <div className="ut-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={panel} className="ut-modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} style={{ width }}>
      <header><h2>{title}</h2><button type="button" className="ut-icon-button" aria-label="닫기" onClick={onClose}><X size={20} strokeWidth={1.5} /></button></header>
      <div className="ut-modal-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </div>
  </div>
}

/** 작업면 아래에 붙는 고정 액션 바. .ut-workspace 안에서 스크롤 영역 다음에 둔다 */
export function UtActionBar({ children }: { children: ReactNode }) {
  return <div className="ut-action-bar">{children}</div>
}

/** 저장 결과 등 짧은 알림. 화면이 상태로 들고 있다가 지운다 */
export function UtToast({ tone = 'neutral', children, onClose }: { tone?: 'neutral' | 'danger'; children: ReactNode; onClose?: () => void }) {
  return <div className={`ut-toast ${tone}`} role="status">{children}{onClose && <button type="button" aria-label="알림 닫기" onClick={onClose}><X size={16} strokeWidth={1.5} /></button>}</div>
}

/** 필터·정렬 선택. 버튼에는 prefix와 고른 값이 보이고, 누르면 목록이 열린다 */
export function UtSelect<T extends string>({ label, prefix, value, options, onChange, size = 'sm', align = 'right' }: {
  label: string; prefix?: string; value: T; options: { id: T; label: string }[]; onChange: (value: T) => void; size?: 'sm' | 'md'; align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); root.current?.querySelector('button')?.focus() } }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])
  const selected = options.find((option) => option.id === value)
  return <div className="ut-select" ref={root}>
    <button type="button" className={`ut-select-trigger ${size}`} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${selected?.label || ''}`} onClick={() => setOpen((current) => !current)}>
      <span>{prefix ? `${prefix}: ` : ''}{selected?.label || label}</span><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
    </button>
    {open && <ul className={`ut-select-menu ${align}`} role="listbox" aria-label={label}>{options.map((option) => <li key={option.id} role="option" aria-selected={option.id === value}>
      <button type="button" onClick={() => { onChange(option.id); setOpen(false) }}><span>{option.label}</span>{option.id === value && <Check size={16} strokeWidth={1.5} aria-hidden="true" />}</button>
    </li>)}</ul>}
  </div>
}
