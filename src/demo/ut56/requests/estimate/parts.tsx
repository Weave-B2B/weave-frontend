/* 산정·견적 화면 조각. UT 견적 화면과 실서비스 견적 화면이 같이 쓴다 */
import { Fragment, type ReactNode } from 'react'
import { ChevronLeft, CircleCheck, Info, TriangleAlert } from 'lucide-react'
import { UtButton } from '../../ui'

export function Header({ backLabel, onBack, title, badge, badgeTone = 'brand', meta, action }: { backLabel: string; onBack: () => void; title: string; badge: string; badgeTone?: string; meta: string; action?: ReactNode }) {
  return <>
    <div className="ute-back"><UtButton variant="ghost" size="sm" onClick={onBack}><ChevronLeft size={16} strokeWidth={1.5} />{backLabel}</UtButton></div>
    <header className="ute-header">
      <div>
        <h1>{title}<span className={`ut-badge ute-badge ${badgeTone}`}>{badge}</span></h1>
        <p>{meta}</p>
      </div>
      {action}
    </header>
  </>
}
export function Section({ id, title, desc, children }: { id: string; title: string; desc?: string; children: ReactNode }) {
  return <section className="ute-section" aria-labelledby={id}>
    <div className="ute-section-head"><h2 id={id}>{title}</h2>{desc && <p>{desc}</p>}</div>
    {children}
  </section>
}
export function Notice({ tone, title, children, role, actions }: { tone: 'positive' | 'warning' | 'danger' | 'info'; title: string; children?: ReactNode; role?: 'alert' | 'status'; actions?: ReactNode }) {
  const Icon = tone === 'positive' ? CircleCheck : tone === 'info' ? Info : TriangleAlert
  return <div className={`ute-notice ${tone}`} role={role}><Icon size={20} strokeWidth={1.5} aria-hidden /><div><strong>{title}</strong>{children && <p>{children}</p>}
    {actions && <div className="ute-notice-actions">{actions}</div>}</div></div>
}
export function Bar({ label, target, next, children }: { label: string; target: string; next: ReactNode; children: ReactNode }) {
  return <div className="ut-action-bar ute-bar">
    <div className="ute-bar-target"><span>{label}</span><strong>{target}</strong></div>
    <p className="ute-bar-next" role="status">{typeof next === 'string' ? next.split(' · ').map((part, i) => <Fragment key={i}>{i > 0 && ' · '}<span>{part}</span></Fragment>) : next}</p>
    {children}
  </div>
}
