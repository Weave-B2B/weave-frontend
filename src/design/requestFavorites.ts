/* 요청 즐겨찾기 — 백엔드 API가 없어 브라우저(localStorage)에 저장한다. 키는 `${projectId}:${requestId}`.
 * 프로젝트 수신함과 통합 수신함이 같은 값을 보도록 구독형으로 둔다 */
import { useSyncExternalStore } from 'react'

const KEY = 'wv-request-favorites'
const listeners = new Set<() => void>()
let value: ReadonlySet<string> = (() => {
  try { return new Set<string>(JSON.parse(localStorage.getItem(KEY) || '[]')) } catch { return new Set<string>() }
})()

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

export const favoriteKey = (projectId: string, requestId: string) => `${projectId}:${requestId}`

export function toggleFavorite(key: string) {
  const next = new Set(value)
  if (next.has(key)) next.delete(key); else next.add(key)
  value = next
  try { localStorage.setItem(KEY, JSON.stringify([...next])) } catch { /* 저장 못 해도 이번 방문 동안은 유지 */ }
  listeners.forEach((listener) => listener())
}

export const useRequestFavorites = () => useSyncExternalStore(subscribe, () => value)

/** 즐겨찾기를 앞으로 올린다. 각 그룹 안에서는 받은 순서(정렬 기준)를 그대로 지킨다 */
export function favoritesFirst<T>(list: T[], isFavorite: (item: T) => boolean) {
  return [...list.filter(isFavorite), ...list.filter((item) => !isFavorite(item))]
}
