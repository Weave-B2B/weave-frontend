/* 요청 분석의 오른쪽 Drawer (05-F9·F12 공통 틀). 바깥 누름·Esc로 닫고, 닫으면 연 자리로 초점을 돌려준다 */
import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function Drawer({ title, description, busy = false, onClose, footer, hint, children }: {
  title: string; description: string; busy?: boolean; onClose: () => void; footer: ReactNode; children: ReactNode
  /** 액션 바 바로 위 한 줄 안내 (버튼이 왜 막혔는지 등) */ hint?: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    panel.current?.focus()
    return () => previous?.focus?.()
  }, [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, busy])
  return <div className="ut-overlay lra-drawer-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
    <div ref={panel} className="lra-drawer" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
      <header>
        <div><h2>{title}</h2><p>{description}</p></div>
        <button type="button" className="ut-icon-button" aria-label="닫기" disabled={busy} onClick={onClose}><X size={20} strokeWidth={1.5} /></button>
      </header>
      <div className="lra-drawer-body">{children}</div>
      {hint && <p className="lra-drawer-hint" role="note">{hint}</p>}
      <footer>{footer}</footer>
    </div>
  </div>
}
