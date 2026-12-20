import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronsUpDown, ChevronDown, ChevronRight, RotateCcw } from 'lucide-react'
import { UtBadge, UtButton, UtSectionHeader, UtState, type UtTone } from '../ui'
import { hours, type ProjectView } from './model'
import type { InfoCard } from './data'

export type Tone = UtTone
export const Tag = ({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) => <UtBadge tone={tone}>{children}</UtBadge>

/** Guide R57: 새 디자인 실서비스 틀(GNB .zr-gnb)이 있으면 경로를 GNB 왼쪽에 두고, 제목은 목록 화면과 같은 자리에서 시작한다.
 * UT 화면처럼 그 GNB가 없으면 지금처럼 제목 위에 둔다 */
export function PageHeader({ crumbs, title, desc, action }: { crumbs?: { label: string; onClick?: () => void }[]; title: string; desc?: ReactNode; action?: ReactNode }) {
  const [gnb, setGnb] = useState<Element | null>(null)
  const self = useRef<HTMLElement>(null)
  useLayoutEffect(() => { setGnb(self.current?.closest('.wv-pd-main')?.querySelector(':scope > .zr-gnb') || null) }, [])
  const nav = crumbs && <nav className={gnb ? 'zr-gnb-crumbs' : 'ut-breadcrumb'} aria-label="경로">{crumbs.map((crumb, index) => <span key={`${crumb.label}-${index}`} className="utp-crumb">
    {index > 0 && <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />}
    {crumb.onClick ? <button type="button" onClick={crumb.onClick}>{crumb.label}</button> : <span aria-current="page">{crumb.label}</span>}
  </span>)}</nav>
  return <header className="ut-page-header" ref={self}>
    <div>
      {nav && (gnb ? createPortal(nav, gnb) : nav)}
      <h1 className="ut-page-title">{title}</h1>
      {desc && <p className="ut-page-desc">{desc}</p>}
    </div>
    {action && <div className="ut-page-actions">{action}</div>}
  </header>
}

export const SectionHead = ({ title, count, desc, children }: { title: string; count?: number; desc?: ReactNode; children?: ReactNode }) =>
  <UtSectionHeader title={title} count={count} description={desc} actions={children} />

/** 지표 카드. 값이 숫자가 아닌 상태 문구(확인 필요·미확인 등)도 그대로 보인다 */
export function Metric({ label, value, unit, desc, muted, onClick, children }: { label: ReactNode; value?: ReactNode; unit?: string; desc?: ReactNode; muted?: boolean; onClick?: () => void; children?: ReactNode }) {
  const body = <>
    <span className="ut-metric-label">{label}{onClick && <i aria-hidden="true">›</i>}</span>
    {value !== undefined && (muted ? <span className="ut-metric-unknown">{value}</span> : <span className="ut-metric-value"><strong>{value}</strong>{unit && <small>{unit}</small>}</span>)}
    {children}
    {desc && <span className="ut-metric-desc">{desc}</span>}
  </>
  return onClick ? <button type="button" className="ut-metric" onClick={onClick}>{body}</button> : <div className="ut-metric">{body}</div>
}

export function StateBox({ kind, title, desc, action, onAction }: { kind: 'error' | 'empty' | 'locked' | 'loading'; title: string; desc?: ReactNode; action?: string; onAction?: () => void }) {
  return <UtState kind={kind === 'locked' ? 'restricted' : kind} title={title} description={desc}
    action={action && onAction ? <UtButton size="sm" onClick={onAction}>{kind === 'error' && <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />}{action}</UtButton> : undefined} />
}

/** 바깥을 누르거나 Esc로 닫히는 작은 메뉴 */
export function usePopover() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    const onDown = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown) }
  }, [open])
  return { open, setOpen, ref }
}

export function SortMenu<T extends string>({ value, options, onChange, icon = true }: { value: T; options: { id: T; label: string }[]; onChange: (value: T) => void; icon?: boolean }) {
  const { open, setOpen, ref } = usePopover()
  const current = options.find((option) => option.id === value) || options[0]
  return <div className="utp-popover-wrap" ref={ref}>
    <UtButton aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
      {icon && <ChevronsUpDown size={16} strokeWidth={1.5} aria-hidden="true" />}{current.label}<ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
    </UtButton>
    {open && <div className="utp-popover right" role="menu">{options.map((option) =>
      <button key={option.id} type="button" role="menuitemradio" aria-checked={option.id === value} onClick={() => { onChange(option.id); setOpen(false) }}>{option.label}</button>)}</div>}
  </div>
}

export function Pager({ current, pages, total, onChange }: { current: number; pages: number; total: string; onChange: (page: number) => void }) {
  const start = Math.max(1, Math.min(current - 2, pages - 4))
  const numbers = Array.from({ length: Math.min(5, pages) }, (_, index) => start + index)
  return <div className="utp-pager">
    <span>{total}</span>
    <nav aria-label="쪽 이동">
      <button type="button" disabled={current === 1} onClick={() => onChange(1)}>처음</button>
      <button type="button" disabled={current === 1} onClick={() => onChange(current - 1)}>이전</button>
      {numbers.map((page) => <button key={page} type="button" aria-label={`${page}쪽`} aria-current={page === current ? 'page' : undefined} onClick={() => onChange(page)}>{page}</button>)}
      <button type="button" disabled={current === pages} onClick={() => onChange(current + 1)}>다음</button>
      <button type="button" disabled={current === pages} onClick={() => onChange(pages)}>마지막</button>
    </nav>
  </div>
}

/** 기준 범위 실제·계획·계획 대비. 작업·일정과 예산·정산이 같은 값을 쓴다 */
export function BaseSummary({ project }: { project: ProjectView }) {
  return <div className="utp-metrics three">
    <Metric label="기준 범위 실제 투입" value={project.actualHours ?? '기록 없음'} muted={project.actualHours === null} unit="h" desc={project.actualNote} />
    <Metric label="기준 범위 계획 공수" value={project.plannedHours ?? '미확인'} muted={project.plannedHours === null} unit="h" desc={project.planNote} />
    <Metric label="계획 대비" value={project.ratio ?? (project.noCompare ? '비교 안 함' : '비교할 수 없음')} unit="%" muted={project.ratio === null}
      desc={project.ratio !== null ? `기록 기준 잔여 ${hours(project.plannedHours! - project.actualHours!)} · 12. 3. 기록 기준` : project.compareNote} />
  </div>
}

export function Cards({ cards }: { cards: InfoCard[] }) {
  return <div className="utp-split even">{cards.map((card) => <article key={card.title} className="utp-card">
    <h3>{card.title}</h3>
    <dl className="utp-dl">{card.rows.map(([label, value]) => <div key={label} style={{ display: 'contents' }}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {card.note && <p className="utp-note">{card.note}</p>}
  </article>)}</div>
}
