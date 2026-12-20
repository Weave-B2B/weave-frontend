/* 표 행 선택 체크박스 (요청 분석 UT·실서비스 공용). mixed면 누를 때 모두 해제한다 */
import { Minus } from 'lucide-react'

export function Checkbox({ checked, mixed, label, onChange }: { checked: boolean; mixed?: boolean; label: string; onChange: (on: boolean) => void }) {
  return <label className={`utr-check${checked || mixed ? ' on' : ''}`}>
    <input type="checkbox" checked={checked} aria-checked={mixed ? 'mixed' : checked} aria-label={label} onChange={(e) => onChange(mixed ? false : e.target.checked)} />
    <span aria-hidden>{mixed ? <Minus size={14} strokeWidth={2.5} /> : checked ? <svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 7.2l2.6 2.6L11 4.4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg> : null}</span>
  </label>
}
