import { useCallback, useRef, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'

/** 같은 순간의 연타로 같은 요청이 여러 번 나가지 않게 막는다. 상태(useState)는 다음 렌더에야 바뀌므로 ref로 잠근다 (QA D-4 등) */
export function useOnce() {
  const lock = useRef(false)
  return useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (lock.current) return undefined
    lock.current = true
    try { return await fn() } finally { lock.current = false }
  }, [])
}
export const Pill = ({ tone, children }: { tone: string; children: ReactNode }) => <span className={`wv-bd__pill is-${tone}`}>{children}</span>
export const Back = ({ label, onClick }: { label: string; onClick: () => void }) => <button type="button" className="wv-bd__back" onClick={onClick}><ArrowLeft size={14} />{label}</button>
export const Example = () => <span className="wv-bd__example">예시 데이터</span>
