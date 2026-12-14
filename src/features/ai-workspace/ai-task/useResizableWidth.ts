import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'

const STORAGE_KEY = 'wv.aitask.rightSidebarWidth'
const MIN = 288
const MAX = 640
const KEY_STEP = 16

const clamp = (w: number) => Math.round(Math.min(MAX, Math.max(MIN, w)))

function readStored(): number | null {
  try {
    const v = Number(window.localStorage.getItem(STORAGE_KEY))
    return Number.isFinite(v) && v > 0 ? clamp(v) : null
  } catch {
    return null
  }
}

/**
 * 우측 사이드바 폭 조절. 왼쪽 경계 손잡이를 끌거나(←/→ 키) 조절하고, 더블클릭하면 기본 폭으로 돌아간다.
 * 폭은 브라우저에 저장해 다음에 열어도 유지한다. null이면 CSS 기본 폭을 쓴다.
 */
export function useResizableWidth(targetRef: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState<number | null>(() => readStored())
  const drag = useRef<{ startX: number; startW: number } | null>(null)

  useEffect(() => {
    try {
      if (width == null) window.localStorage.removeItem(STORAGE_KEY)
      else window.localStorage.setItem(STORAGE_KEY, String(width))
    } catch {
      /* 저장 실패는 무시 (폭 조절은 그대로 동작) */
    }
  }, [width])

  // 작업 영역이 좁을 때 본문이 지나치게 줄지 않도록 작업 영역 폭의 45%까지만 넓힌다
  const fit = (w: number) => {
    const parentW = targetRef.current?.parentElement?.getBoundingClientRect().width
    return clamp(parentW ? Math.min(w, parentW * 0.45) : w)
  }

  const currentWidth = () => width ?? targetRef.current?.getBoundingClientRect().width ?? MIN

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { startX: e.clientX, startW: currentWidth() }
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [width],
  )
  const onPointerMove = useCallback((e: PointerEvent<HTMLElement>) => {
    if (!drag.current) return
    // 손잡이는 사이드바 왼쪽에 있으므로 왼쪽으로 끌수록 넓어진다
    setWidth(fit(drag.current.startW + (drag.current.startX - e.clientX)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const endDrag = useCallback(() => {
    if (!drag.current) return
    drag.current = null
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }, [])
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'ArrowLeft') setWidth(fit(currentWidth() + KEY_STEP))
    else if (e.key === 'ArrowRight') setWidth(fit(currentWidth() - KEY_STEP))
    else return
    e.preventDefault()
  }

  return {
    width,
    handleProps: {
      role: 'separator' as const,
      'aria-orientation': 'vertical' as const,
      'aria-label': '사이드바 폭 조절',
      'aria-valuemin': MIN,
      'aria-valuemax': MAX,
      'aria-valuenow': width ?? undefined,
      tabIndex: 0,
      title: '끌어서 폭 조절 · 더블클릭하면 기본 폭',
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onDoubleClick: () => setWidth(null),
      onKeyDown,
    },
  }
}
