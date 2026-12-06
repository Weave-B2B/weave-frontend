import { useEffect, useRef } from 'react'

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
