import { useEffect, useState } from 'react'
import { Sparkles, X } from 'lucide-react'

export interface SpotlightConfig {
  targetSelector: string
  title: string
  itemLabel: string | null
  description: string
  badge?: string
}

interface BoxRect {
  top: number
  left: number
  width: number
  height: number
}

const PADDING = 8

export function SpotlightOverlay({
  spotlight,
  onClose,
}: {
  spotlight: SpotlightConfig
  onClose: () => void
}) {
  const [rect, setRect] = useState<BoxRect | null>(null)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  useEffect(() => {
    let disposed = false
    let rafId = 0
    let retryTimer = 0
    let settleTimer = 0
    let targetEl: Element | null = null
    let settled = false

    const toBoxRect = (r: DOMRect): BoxRect => ({
      top: r.top - PADDING,
      left: r.left - PADDING,
      width: r.width + PADDING * 2,
      height: r.height + PADDING * 2,
    })

    const measure = () => {
      if (disposed || !targetEl || !settled) return
      const r = targetEl.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) return
      setRect(toBoxRect(r))
    }

    const reveal = () => {
      if (disposed || settled || !targetEl) return
      settled = true
      const r = targetEl.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        setRect(toBoxRect(r))
      }
    }

    const attach = (attemptsLeft: number) => {
      if (disposed) return
      const el = document.querySelector(spotlight.targetSelector)
      if (!el) {
        if (attemptsLeft > 0) {
          retryTimer = window.setTimeout(() => attach(attemptsLeft - 1), 60)
        } else {
          onClose()
        }
        return
      }
      targetEl = el
      const initialRect = el.getBoundingClientRect()
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })

      let prevTop = initialRect.top
      let prevLeft = initialRect.left
      let stableFrames = 0
      const startedAt = performance.now()

      const waitForSettle = () => {
        if (disposed || settled || !targetEl) return
        const r = targetEl.getBoundingClientRect()
        const moved = Math.abs(r.top - prevTop) > 0.5 || Math.abs(r.left - prevLeft) > 0.5
        prevTop = r.top
        prevLeft = r.left

        if (moved) {
          stableFrames = 0
        } else {
          stableFrames += 1
        }

        const elapsed = performance.now() - startedAt
        // 스크롤이 6프레임 연속(~100ms) 멈춰 있거나 최대 750ms가 지나면 최종 위치로 확정
        if ((elapsed > 120 && stableFrames >= 6) || elapsed >= 750) {
          reveal()
          return
        }
        rafId = requestAnimationFrame(waitForSettle)
      }

      rafId = requestAnimationFrame(waitForSettle)
      settleTimer = window.setTimeout(reveal, 800)
    }

    attach(10)

    const onViewportChange = () => measure()
    window.addEventListener('scroll', onViewportChange, true)
    window.addEventListener('resize', onViewportChange)

    return () => {
      disposed = true
      cancelAnimationFrame(rafId)
      clearTimeout(retryTimer)
      clearTimeout(settleTimer)
      window.removeEventListener('scroll', onViewportChange, true)
      window.removeEventListener('resize', onViewportChange)
    }
  }, [spotlight.targetSelector, onClose])

  if (!rect) return null

  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1200
  const placeBelow = rect.top < 150 && rect.top + rect.height + 150 < viewportH
  const calloutTop = placeBelow
    ? Math.min(viewportH - 140, rect.top + rect.height + 14)
    : Math.max(16, rect.top - 132)
  const calloutLeft = Math.max(16, Math.min(viewportW - 356, rect.left))

  return (
    <div
      className="wv-aitask-spotlight"
      role="dialog"
      aria-modal="true"
      aria-label={`${spotlight.title} 위치 안내`}
      onClick={onClose}
    >
      <div
        className="wv-aitask-spotlight__hole"
        style={{
          top: `${rect.top}px`,
          left: `${rect.left}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`,
        }}
      />
      <div
        className="wv-aitask-spotlight__callout"
        style={{
          top: `${calloutTop}px`,
          left: `${calloutLeft}px`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="wv-aitask-spotlight__callout-head">
          <span className="wv-aitask-spotlight__badge">
            <Sparkles size={13} aria-hidden="true" />
            <span>{spotlight.badge || '참고한 근거 위치'}</span>
          </span>
          <button
            type="button"
            className="wv-aitask-spotlight__close"
            aria-label="안내 닫기"
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </div>
        <strong className="wv-aitask-spotlight__title">
          {spotlight.title}
          {spotlight.itemLabel ? ` · ${spotlight.itemLabel}` : ''}
        </strong>
        <p className="wv-aitask-spotlight__desc">{spotlight.description}</p>
        <div className="wv-aitask-spotlight__foot">
          <span>바탕을 누르거나 ESC로 닫기</span>
          <button type="button" className="wv-aitask__btn is-primary" onClick={onClose}>
            확인
          </button>
        </div>
      </div>
    </div>
  )
}
