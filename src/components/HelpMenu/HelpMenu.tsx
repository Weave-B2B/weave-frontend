/* 도움말 메뉴 (Figma ZR 04 G5 2115:23198). GNB '?'와 사이드바 '도움말'이 같은 메뉴를 연다.
 * 이용 안내·키보드 단축키·새로 바뀐 점·문의하기는 아직 목적지가 없어 항목을 보이되 비활성 + '준비 중'으로 둔다. 다른 화면으로 보내지 않는다 */
import { useEffect, useRef } from 'react'
import { ExternalLink, FileText, Keyboard, Sparkles, type LucideIcon } from 'lucide-react'

const ITEMS: [LucideIcon, string][] = [[FileText, '이용 안내'], [Keyboard, '키보드 단축키'], [Sparkles, '새로 바뀐 점'], [ExternalLink, '문의하기']]

export function HelpMenu({ onClose, placement = 'gnb' }: { onClose: () => void; placement?: 'gnb' | 'sidebar' }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (ref.current?.contains(target) || target?.closest?.('[data-help-trigger]')) return
      onClose()
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', onKey) }
  }, [onClose])
  return <div ref={ref} className={`zr-help-menu ${placement}`} role="menu" aria-label="도움말">
    {ITEMS.map(([Icon, label]) => <button key={label} type="button" role="menuitem" className="zr-help-item" disabled aria-disabled="true">
      <Icon size={16} strokeWidth={1.5} aria-hidden="true" /><span>{label}</span><em>준비 중</em>
    </button>)}
    <p className="zr-help-foot">문의하기는 새 창에서 열려요</p>
  </div>
}
