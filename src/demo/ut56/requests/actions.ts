/* 판단 저장·AI 대화·재분석 UT 예시 — 실제 서버·AI를 부르지 않고, 고객에게 아무것도 보내지 않는다 */
import { UT_NOW, type UtAction } from '../contract'
import { getLocal, itemKey, patchLocal, type AiRun, type ChatMessage } from './local'
import { aiReply, needsNote, responseLabel, type Response } from './detail'
import type { UtRequest, UtRequestItem } from '../contract'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const loadedAt = Date.now()
/** 기준 시각에 이 화면을 연 뒤 흐른 시간을 더한다 (대화·실행 기록 표시용) */
export const virtualNow = () => new Date(Date.parse(UT_NOW) + (Date.now() - loadedAt)).toISOString()

/** 진행자 오류 시험: 주소에 ?utFault=save,unknown,history,ai,chat,review,link,register,estimate,est-review,quote,agree 를 붙이면 각각 한 번씩 실패한다 */
const faults = new Set<string>()
export const readFaults = (hash: string) => {
  const raw = new URLSearchParams(hash.split('?')[1] || '').get('utFault')
  raw?.split(',').map((f) => f.trim()).filter(Boolean).forEach((f) => faults.add(f))
}
if (typeof window !== 'undefined') readFaults(window.location.hash)
export const takeFault = (name: string) => faults.delete(name)

export type Judgment = { requestId: string; itemIds: string[]; response: Response; note?: string; eventId: string }
export type SaveResult = 'saved' | 'failed' | 'unknown'

const toAction = (j: Judgment): UtAction => j.response === 'hold'
  ? { type: 'holdItems', eventId: j.eventId, requestId: j.requestId, itemIds: j.itemIds, reason: j.note?.trim() || '' }
  : { type: 'judgeItems', eventId: j.eventId, requestId: j.requestId, itemIds: j.itemIds, judgment: { response: j.response, label: responseLabel[j.response], note: j.note?.trim() || undefined } }

export const newEventId = () => uid('ev')

/** 응답을 잃었지만 저장은 된 판단. 상태 확인 때 반영된다 */
let lost: Judgment | null = null

/** forceFail: 진행자 설정의 '판단 저장 실패'가 켜져 있으면 저장하지 않고 실패한다 */
export const saveJudgment = async (j: Judgment, dispatch: (action: UtAction) => void, forceFail = false): Promise<SaveResult> => {
  if (needsNote.includes(j.response) && !j.note?.trim()) return 'failed'
  await wait(700)
  if (forceFail || takeFault('save')) return 'failed'
  if (takeFault('unknown')) { lost = j; return 'unknown' }
  dispatch(toAction(j))
  return 'saved'
}

/** 결과를 모를 때 다시 저장하기 전에 실제로 저장됐는지 확인한다 */
export const checkJudgment = async (eventId: string, dispatch: (action: UtAction) => void) => {
  await wait(400)
  if (lost?.eventId === eventId) { dispatch(toAction(lost)); lost = null; return true }
  return false
}

export const cancelHold = (requestId: string, itemId: string, dispatch: (action: UtAction) => void) =>
  dispatch({ type: 'cancelHold', eventId: uid('ev'), requestId, itemIds: [itemId] })

export const loadHistory = async () => { await wait(300); return !takeFault('history') }

const asking = new Set<string>()
export const isAsking = (key: string) => asking.has(key)
export const DRAFT_PROMPT = '이 근거로 고객에게 물어볼 질문 초안을 만들어 줘'

/** 응답은 질문한 요청·항목의 대화에만 붙인다. 다른 항목으로 옮겨 가도 그 항목 대화에 섞이지 않는다 */
export const askAi = async (request: UtRequest, item: UtRequestItem, prompt: string, retry = false) => {
  const key = itemKey(request.id, item.id)
  const text = prompt.trim()
  if (asking.has(key) || !text) return
  asking.add(key)
  const append = (message: ChatMessage) => patchLocal((local) => ({ chats: { ...local.chats, [key]: [...(local.chats[key] || []), message] } }))
  if (!retry) append({ id: uid('m'), role: 'user', text, at: virtualNow() })
  else patchLocal(() => ({}))
  await wait(1200)
  asking.delete(key)
  if (takeFault('chat')) { append({ id: uid('m'), role: 'ai', text: '답변을 만들지 못했어요. 보낸 질문과 이전 답변은 그대로 있어요.', at: virtualNow(), failed: true, prompt: text }); return }
  append({ id: uid('m'), role: 'ai', ...aiReply(request, item, text), at: virtualNow() })
}

export const runningFor = (requestId: string) => getLocal().runs.find((r) => r.requestId === requestId && r.status === 'running')

const putRun = (run: AiRun) => patchLocal((local) => ({ runs: local.runs.some((r) => r.id === run.id) ? local.runs.map((r) => r.id === run.id ? run : r) : [run, ...local.runs] }))

/** 재분석은 원문을 다시 읽기만 한다. 판단·처리 결과·산정은 바꾸지 않고, 실패하면 이전 결과를 그대로 둔다 */
export const rerun = async (requestId: string, itemId?: string, forceFail = false) => {
  if (runningFor(requestId)) return
  const run: AiRun = { id: uid('run'), requestId, itemId, status: 'running', startedAt: virtualNow() }
  putRun(run)
  await wait(1800)
  if (forceFail || takeFault('ai')) { putRun({ ...run, status: 'failed', endedAt: virtualNow(), note: '이전 결과 유지' }); return }
  putRun({ ...run, status: 'done', endedAt: virtualNow(), note: itemId ? '이전 분석과 같아요 · 판단은 바꾸지 않았어요' : '이전 분석과 다른 점 1건 · 판단은 바꾸지 않았어요' })
}
