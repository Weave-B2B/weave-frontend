/* UT(56) 세션 저장소 — 시드에서 시작해 판단·이력·복귀 상태를 한 곳에서 갱신한다.
 * sessionStorage에 두어 새로고침에는 유지되고, 새 세션(새 탭)이나 초기화에서는 시드로 돌아간다 */
import { useCallback, useSyncExternalStore } from 'react'
import { UT_ME, UT_NOW, type UtAction, type UtRequest, type UtSnapshot } from './contract'
import { createSeed } from './seed'

const KEY = 'ut56.snapshot.v1'

const load = (): UtSnapshot => {
  try {
    const raw = sessionStorage.getItem(KEY)
    const saved = raw ? JSON.parse(raw) as UtSnapshot : null
    if (saved && Array.isArray(saved.requests) && Array.isArray(saved.projects) && Array.isArray(saved.history)) return { ...saved, agreements: Array.isArray(saved.agreements) ? saved.agreements : [] }
  } catch { /* 저장값을 읽지 못하면 시드로 시작한다 */ }
  return createSeed()
}

const seedHistoryCount = createSeed().history.length
/** 세션에서 남긴 기록은 기준 시각에서 1분씩 뒤로 찍는다 (순서 확인용) */
const nextStamp = (snapshot: UtSnapshot) => new Date(Date.parse(UT_NOW) + (snapshot.history.length - seedHistoryCount + 1) * 60_000).toISOString()

const updateItems = (snapshot: UtSnapshot, requestId: string, itemIds: string[], change: (item: UtRequest['items'][number]) => UtRequest['items'][number]) => {
  const target = snapshot.requests.find((request) => request.id === requestId)
  const ids = target ? itemIds.filter((id) => target.items.some((item) => item.id === id)) : []
  if (!target || !ids.length) return null
  const requests = snapshot.requests.map((request) => request.id !== requestId ? request
    : { ...request, unread: false, items: request.items.map((item) => ids.includes(item.id) ? change(item) : item) })
  return { requests, ids }
}

export function reduce(snapshot: UtSnapshot, action: UtAction): UtSnapshot {
  switch (action.type) {
    case 'judgeItems': case 'holdItems': case 'cancelHold': {
      if (snapshot.appliedEvents.includes(action.eventId)) return snapshot
      const result = action.type === 'judgeItems' ? updateItems(snapshot, action.requestId, action.itemIds, (item) => ({ ...item, status: 'decided', judgment: action.judgment, holdReason: undefined }))
        : action.type === 'holdItems' ? updateItems(snapshot, action.requestId, action.itemIds, (item) => ({ ...item, status: 'held', holdReason: action.reason, judgment: undefined }))
        : updateItems(snapshot, action.requestId, action.itemIds.filter((id) => snapshot.requests.find((request) => request.id === action.requestId)?.items.find((item) => item.id === id)?.status === 'held'),
          (item) => ({ ...item, status: 'needs-judgment', holdReason: undefined }))
      if (!result) return snapshot
      const entry = {
        id: `H-${String(snapshot.history.length + 1).padStart(3, '0')}`, at: nextStamp(snapshot), actor: UT_ME, requestId: action.requestId, itemIds: result.ids,
        kind: action.type === 'judgeItems' ? 'judge' as const : action.type === 'holdItems' ? 'hold' as const : 'cancel-hold' as const,
        label: action.type === 'judgeItems' ? action.judgment.label : action.type === 'holdItems' ? '보류' : '보류 취소',
        note: action.type === 'judgeItems' ? action.judgment.note : action.type === 'holdItems' ? action.reason : undefined,
      }
      return { ...snapshot, requests: result.requests, history: [entry, ...snapshot.history], appliedEvents: [...snapshot.appliedEvents, action.eventId] }
    }
    case 'recordAgreement':
      if (snapshot.appliedEvents.includes(action.eventId)) return snapshot
      return { ...snapshot, agreements: [action.record, ...snapshot.agreements], appliedEvents: [...snapshot.appliedEvents, action.eventId] }
    case 'linkOpportunity':
      if (snapshot.appliedEvents.includes(action.eventId) || snapshot.requests.some((request) => request.id === action.request.id)) return snapshot
      return { ...snapshot, requests: [action.request, ...snapshot.requests], appliedEvents: [...snapshot.appliedEvents, action.eventId] }
    case 'markRead':
      return snapshot.requests.some((request) => request.id === action.requestId && request.unread)
        ? { ...snapshot, requests: snapshot.requests.map((request) => request.id === action.requestId ? { ...request, unread: false } : request) } : snapshot
    case 'setFavorite':
      return { ...snapshot, projects: snapshot.projects.map((project) => project.id === action.projectId ? { ...project, favorite: action.favorite } : project) }
    case 'saveReturn':
      return { ...snapshot, returnState: { ...snapshot.returnState, [action.key]: action.state } }
    case 'clearReturn': {
      if (!(action.key in snapshot.returnState)) return snapshot
      const { [action.key]: _removed, ...rest } = snapshot.returnState
      return { ...snapshot, returnState: rest }
    }
    case 'setLocal':
      return { ...snapshot, local: { ...snapshot.local, [action.key]: action.value } }
    case 'reset':
      return createSeed()
  }
}

let current = load()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const getSnapshot = () => current

export function dispatchUt(action: UtAction) {
  const next = reduce(current, action)
  if (next === current) return
  current = next
  try {
    if (action.type === 'reset') sessionStorage.removeItem(KEY)
    else sessionStorage.setItem(KEY, JSON.stringify(current))
  } catch { /* 저장하지 못해도 이번 방문 동안은 유지된다 */ }
  listeners.forEach((listener) => listener())
}

export function useUtStore() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const dispatch = useCallback((action: UtAction) => dispatchUt(action), [])
  return { snapshot, dispatch }
}
