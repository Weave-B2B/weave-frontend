/* 요청 분석(실서비스) 화면 값 — 수신함 접힘·보기·검색·AI 패널·요청별 선택과 펼침.
 * 요청을 바꾸면 화면이 다시 그려지므로 모듈에 두고, 새로고침해도 이어지도록 세션 저장소에 함께 둔다 */
import { useSyncExternalStore } from 'react'
import type { StageMark } from './requestStage'

export type LiveInboxTab = 'all' | 'needs-me' | 'waiting'
export type LiveUi = {
  inboxOpen: boolean
  aiOpen: boolean
  tab: LiveInboxTab
  query: string
  /** 수신함 정렬. 기존 통합 수신함과 같은 두 가지 */
  sort: 'NEWEST' | 'OLDEST'
  /** 수신함에서 고른 프로젝트. 비면 지금 연 요청의 프로젝트 */
  projectId: string
  inboxScroll: number
  /** 요청별 체크한 항목 키 */
  selection: Record<string, string[]>
  /** 요청별 하단 바 대상 항목 키 */
  target: Record<string, string>
  /** 요청/항목 키별 펼침 */
  expanded: Record<string, boolean>
  /** 요청별 연 견적 버전(proposalVersionId). 비면 요청 상세 */
  quote: Record<string, string>
  /** 마지막으로 읽은 수신함의 내 확인 필요 수. 접힌 수신함 열기 칩에 보인다 */
  needsMe: number | null
  /** 지금 연 요청의 단계(상세 맨 위와 같은 이름). 수신함의 같은 요청 카드가 그대로 쓴다 */
  stage: { id: string; mark: StageMark } | null
  /** 목록 응답에만 오는 요청 AI 제목. 상세 제목이 수신함 카드와 같게 보이도록 쓴다 */
  aiTitles: Record<string, string>
  /** AI 어시스턴트 탭 */
  aiTab: 'chat' | 'runs'
  /** 저장 전 확인 질문 답(질문 ID별). AI 어시스턴트를 닫았다 열어도 남는다 */
  answers: Record<string, { choice: string; text: string }>
  /** 요청별 AI 대화 입력 중인 글 */
  chatDraft: Record<string, string>
}

const STORAGE_KEY = 'zr.requestAnalysis.ui'
export const defaultLiveUi = (): LiveUi => ({ inboxOpen: true, aiOpen: false, tab: 'all', query: '', sort: 'NEWEST', projectId: '', inboxScroll: 0, selection: {}, target: {}, expanded: {}, quote: {}, needsMe: null, stage: null, aiTitles: {}, aiTab: 'chat', answers: {}, chatDraft: {} })

const read = (): LiveUi => {
  try {
    const stored = typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(STORAGE_KEY)
    return { ...defaultLiveUi(), ...(stored ? JSON.parse(stored) as Partial<LiveUi> : {}) }
  } catch { return defaultLiveUi() }
}

let value: LiveUi | null = null
const listeners = new Set<() => void>()
export const getLiveUi = () => (value ??= read())

export const patchLiveUi = (fn: (current: LiveUi) => Partial<LiveUi>) => {
  value = { ...getLiveUi(), ...fn(getLiveUi()) }
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value)) } catch { /* 저장소를 못 쓰면 이 탭에서만 유지한다 */ }
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const useLiveUi = () => useSyncExternalStore(subscribe, getLiveUi, getLiveUi)
