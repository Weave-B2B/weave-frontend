/* 요청 분석 화면 전용 값(필터·선택·초안·AI 대화·실행 기록) — 공통 저장소의 snapshot.local['requests.ui']에 함께 둔다.
 * 비동기 응답이 최신 값 위에 쌓이도록 모듈에 현재 값을 들고, 바뀔 때마다 setLocal로 공통 저장소에 넘긴다 */
import { useSyncExternalStore } from 'react'
import type { UtAction, UtSnapshot } from '../contract'
import type { CitationKind, Response } from './detail'

export const LOCAL_KEY = 'requests.ui'

export type InboxTab = 'all' | 'needs-me' | 'waiting'
export type ChatMessage = { id: string; role: 'ai' | 'user'; text: string; at: string; citations?: CitationKind[]; draft?: string; failed?: boolean; prompt?: string }
export type AiRun = { id: string; requestId: string; itemId?: string; status: 'running' | 'done' | 'failed'; startedAt: string; endedAt?: string; note?: string }

export type RequestsLocal = {
  tab: InboxTab
  query: string
  project: string
  inboxOpen: boolean
  aiOpen: boolean
  aiTab: 'chat' | 'runs'
  /** 요청별 체크한 항목 */
  selection: Record<string, string[]>
  /** 요청별 하단 바 대상 항목 */
  target: Record<string, string>
  /** 요청별 고른 대응(확정 전) */
  pending: Record<string, Response | undefined>
  /** 요청/항목 키별 펼침 */
  expanded: Record<string, boolean>
  /** 요청/항목 키별 AI 입력 초안 */
  drafts: Record<string, string>
  chats: Record<string, ChatMessage[]>
  runs: AiRun[]
  inboxScroll: number
}

export const defaultLocal = (): RequestsLocal => ({
  tab: 'all', query: '', project: 'all', inboxOpen: true, aiOpen: false, aiTab: 'chat',
  selection: {}, target: {}, pending: {}, expanded: { 'CR-042/R-2': true }, drafts: {}, chats: {}, runs: [], inboxScroll: 0,
})

export const itemKey = (requestId: string, itemId: string) => `${requestId}/${itemId}`

let value: RequestsLocal | null = null
let written = false
let send: ((action: UtAction) => void) | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

/** 화면을 그릴 때마다 공통 저장소와 맞춘다. 진행자 초기화로 값이 사라졌으면 기본값으로 돌아간다 */
export const bindLocal = (snapshot: UtSnapshot, dispatch: (action: UtAction) => void) => {
  send = dispatch
  const stored = snapshot.local[LOCAL_KEY] as RequestsLocal | undefined
  if (value === null) { value = { ...defaultLocal(), ...stored }; written = !!stored; return }
  if (!stored && written) { value = defaultLocal(); written = false; queueMicrotask(notify) }
}

export const getLocal = () => (value ??= defaultLocal())

export const patchLocal = (fn: (current: RequestsLocal) => Partial<RequestsLocal>) => {
  const current = getLocal()
  value = { ...current, ...fn(current) }
  written = true
  send?.({ type: 'setLocal', key: LOCAL_KEY, value })
  notify()
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const useRequestsLocal = () => useSyncExternalStore(subscribe, getLocal, getLocal)
