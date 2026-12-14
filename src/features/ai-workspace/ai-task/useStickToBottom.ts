import { useEffect, useRef, type RefObject } from 'react'

const NEAR_BOTTOM_PX = 80

/**
 * 스크롤 영역에 내용이 늘어나면 맨 아래로 따라 내려간다 (채팅처럼).
 * 사용자가 위로 올려 읽고 있으면 따라가지 않고, 맨 아래 근처로 돌아오면 다시 따라간다.
 * forceKey가 바뀌면(예: 질문 전송) 위치와 상관없이 다시 따라가기 시작한다.
 */
export function useStickToBottom(ref: RefObject<HTMLElement | null>, forceKey?: unknown) {
  const stick = useRef(true)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    let lastHeight = el.scrollHeight
    let lastTop = el.scrollTop
    // 부드러운 자동 스크롤 도중에도 scroll 이벤트가 나므로, 위로 올린 경우에만 따라가기를 끈다
    const onScroll = () => {
      const top = el.scrollTop
      if (el.scrollHeight - top - el.clientHeight <= NEAR_BOTTOM_PX) stick.current = true
      else if (top < lastTop) stick.current = false
      lastTop = top
    }
    const onMutate = () => {
      const h = el.scrollHeight
      if (h > lastHeight && stick.current) el.scrollTo({ top: h, behavior: 'smooth' })
      lastHeight = h
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    const mo = new MutationObserver(onMutate)
    mo.observe(el, { childList: true, subtree: true, characterData: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      mo.disconnect()
    }
  }, [ref])

  useEffect(() => {
    if (!forceKey) return
    stick.current = true
    const el = ref.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [forceKey, ref])
}
