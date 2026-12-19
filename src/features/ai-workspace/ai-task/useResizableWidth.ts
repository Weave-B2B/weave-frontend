import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'

const KEY_STEP = 16

function readStored(storageKey: string, clamp: (w: number) => number): number | null {
  try {
    const v = Number(window.localStorage.getItem(storageKey))
    return Number.isFinite(v) && v > 0 ? clamp(v) : null
  } catch {
    return null
  }
}

/**
 * 사이드바 폭 조절. 왼쪽 경계 손잡이를 끌거나(←/→ 키) 조절하고, 더블클릭하면 기본 폭으로 돌아간다.
 * 폭은 브라우저에 저장해 다음에 열어도 유지한다. null이면 CSS 기본 폭을 쓴다.
 */
export function useResizableWidth(targetRef: RefObject<HTMLElement | null>, side: 'left' | 'right' = 'right') {
  const min = side === 'left' ? 272 : 288
  const max = side === 'left' ? 480 : 640
  const storageKey = side === 'left' ? 'wv.aitask.leftSidebarWidth' : 'wv.aitask.rightSidebarWidth'
  const clamp = (w: number) => Math.round(Math.min(max, Math.max(min, w)))
  const [width, setWidth] = useState<number | null>(() => readStored(storageKey, clamp))
  const drag = useRef<{ startX: number; startW: number } | null>(null)

  useEffect(() => {
    try {
      if (width == null) window.localStorage.removeItem(storageKey)
      else window.localStorage.setItem(storageKey, String(width))
    } catch {
      /* 저장 실패는 무시 (폭 조절은 그대로 동작) */
    }
  }, [width, storageKey])

  // 작업 영역이 좁을 때 본문이 지나치게 줄지 않도록 작업 영역 폭의 45%까지만 넓힌다
  const fit = (w: number) => {
    const parentW = targetRef.current?.parentElement?.getBoundingClientRect().width
    return clamp(parentW ? Math.min(w, parentW * 0.45) : w)
  }

  const currentWidth = () => width ?? targetRef.current?.getBoundingClientRect().width ?? min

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
    // 손잡이 위치에 따라 드래그 방향을 반영한다.
    setWidth(fit(drag.current.startW + (e.clientX - drag.current.startX) * (side === 'left' ? 1 : -1)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side])
  const endDrag = useCallback(() => {
    if (!drag.current) return
    drag.current = null
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }, [])
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'ArrowLeft') setWidth(fit(currentWidth() + (side === 'left' ? -KEY_STEP : KEY_STEP)))
    else if (e.key === 'ArrowRight') setWidth(fit(currentWidth() + (side === 'left' ? KEY_STEP : -KEY_STEP)))
    else return
    e.preventDefault()
  }

  return {
    width,
    handleProps: {
      role: 'separator' as const,
      'aria-orientation': 'vertical' as const,
      'aria-label': side === 'left' ? '요청 목록 폭 조절' : '사이드바 폭 조절',
      'aria-valuemin': min,
      'aria-valuemax': max,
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
