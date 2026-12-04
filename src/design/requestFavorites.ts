/* 요청 즐겨찾기 — 서버(회사 구성원별)에 저장한다. 목록 응답의 favorite이 기준이고,
 * 누른 직후에는 화면 값(override)을 먼저 바꾼 뒤 저장한다. 프로젝트 수신함과 통합 수신함이 같은 값을 보도록 구독형으로 둔다.
 * 데모(로그인 전)는 화면 값만 바꾼다. 키는 `${projectId}:${requestId}` */
import { useSyncExternalStore } from 'react'
import { setChangeRequestFavorite } from '../api/changeRequests'
/** 즐겨찾기에 필요한 값만 — 수신함 요청(ChangeRequest)과 AI 화면 목록 항목이 함께 쓴다 */
type FavoriteTarget = { id: string; favorite?: boolean }

try { localStorage.removeItem('wv-request-favorites') } catch { /* 예전 브라우저 저장값 정리 */ }

const listeners = new Set<() => void>()
let overrides: ReadonlyMap<string, boolean> = new Map()

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const put = (key: string, value: boolean) => {
  const next = new Map(overrides); next.set(key, value); overrides = next
  listeners.forEach((listener) => listener())
}

export const favoriteKey = (projectId: string, requestId: string) => `${projectId}:${requestId}`

/** 화면에서 바꾼 즐겨찾기 값 (서버 값보다 우선) */
/** 세 번째 인자: 서버 렌더링(테스트의 renderToString 등)에서도 같은 값을 쓴다 */
export const useFavoriteOverrides = () => useSyncExternalStore(subscribe, () => overrides, () => overrides)

export const isFavorite = (values: ReadonlyMap<string, boolean>, projectId: string, request: FavoriteTarget) =>
  values.get(favoriteKey(projectId, request.id)) ?? request.favorite ?? false

/** 즐겨찾기 전환. 저장에 실패하면 원래 값으로 되돌린다 */
export function toggleFavorite(projectId: string, request: FavoriteTarget, current: boolean, live: boolean) {
  const key = favoriteKey(projectId, request.id)
  put(key, !current)
  if (live) setChangeRequestFavorite(projectId, request.id, !current).catch(() => put(key, current))
}

/** 즐겨찾기를 앞으로 올린다. 각 그룹 안에서는 받은 순서(정렬 기준)를 그대로 지킨다 */
export function favoritesFirst<T>(list: T[], favorite: (item: T) => boolean) {
  return [...list.filter(favorite), ...list.filter((item) => !favorite(item))]
}
