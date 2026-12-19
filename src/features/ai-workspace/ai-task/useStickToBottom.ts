import { useEffect, useRef, type RefObject } from 'react'

const NEAR_BOTTOM_PX = 80

/**
 * 채팅 내용이 늘어나면 맨 아래로 따라 내려간다. 실행 로그 갱신은 스크롤을 움직이지 않는다.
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
    const onMutate = (mutations: MutationRecord[]) => {
      const chatChanged = mutations.some((mutation) => {
        const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement
        if (target?.closest('.wv-aitask-ws__right-chat')) return true
        return Array.from(mutation.addedNodes).some((node) =>
          node instanceof Element && (node.matches('.wv-aitask-ws__right-chat') || Boolean(node.querySelector('.wv-aitask-ws__right-chat'))),
        )
      })
      const h = el.scrollHeight
      if (chatChanged && h > lastHeight && stick.current) el.scrollTo({ top: h, behavior: 'smooth' })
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
