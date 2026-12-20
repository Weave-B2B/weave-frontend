/* 행·하단 바 [처리] 메뉴 (실서비스). 대응 7종 저장은 서버가 없어 모두 '준비 중'으로 고를 수 없다.
 * 범위 판단(범위 내·범위 밖·판단 보류)은 항목 상세에서 저장되므로, 항목이 하나면 그 자리로 보내는 동작만 둔다 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { responseLabel, responseOrder } from '../../demo/ut56/requests/detail'

export type ProcessMenuState = { keys: string[]; labels: string[]; from: 'bar' | 'row'; trigger: HTMLElement }

export const UNSUPPORTED_SINGLE = '항목별 대응 저장은 서버 준비 중이에요. 범위 판단(범위 내·범위 밖·판단 보류)은 항목 상세에서 저장돼요. 요청 전체의 대응 전략(유상 변경합의·맞교환·무상 지원)은 분석이 끝난 뒤 최종 검토에서 정해요.'
export const UNSUPPORTED_MULTI = '여러 항목을 한 번에 처리하는 기능은 서버 준비 중이에요. 항목을 하나씩 열어 범위 판단을 저장해 주세요.'

export function UnsupportedProcessMenu({ menu, onJudge, onClose }: { menu: ProcessMenuState; onJudge: (key: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number }>({ right: 0 })
  const multi = menu.keys.length > 1
  useLayoutEffect(() => {
    const rect = menu.trigger.getBoundingClientRect()
    const right = Math.max(8, window.innerWidth - rect.right)
    const height = ref.current?.offsetHeight ?? 0
    // 아래에 안 들어가면 위로, 위에도 안 들어가면 화면 안에 맞춘다
    setPos(menu.from !== 'bar' && rect.bottom + 4 + height <= window.innerHeight - 8 ? { top: rect.bottom + 4, right }
      : rect.top - 8 - height >= 8 ? { bottom: window.innerHeight - rect.top + 8, right } : { top: Math.max(8, window.innerHeight - 8 - height), right })
    ;(ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? ref.current)?.focus()
  }, [menu.trigger, menu.from])
  useEffect(() => {
    const onDown = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node) && !menu.trigger.contains(event.target as Node)) onClose() }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [menu.trigger, onClose])
  const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); onClose() } }
  return <div ref={ref} className="utr-process lra-process" role="menu" aria-label="처리" aria-describedby="lra-process-note" tabIndex={-1} style={pos} onKeyDown={onKey}>
    <p className="utr-process-target">대상 {menu.keys.length}개 항목 · {menu.labels.join(', ')}</p>
    <p className="lra-process-note" id="lra-process-note">{multi ? UNSUPPORTED_MULTI : UNSUPPORTED_SINGLE}</p>
    {responseOrder.map((r, index) => [index === 5 && <hr key="hr" />,
      <button key={r} type="button" role="menuitem" disabled aria-disabled>{responseLabel[r]} · 준비 중</button>])}
    {!multi && <><hr /><button type="button" role="menuitem" onClick={() => onJudge(menu.keys[0])}>항목 상세에서 범위 판단</button></>}
  </div>
}
