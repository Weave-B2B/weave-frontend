/** 변경 요청 등록 창의 첨부 고르기·등록 후 분석 시작 규칙. 화면과 떼어 테스트한다 */

export const ATTACH_RULE = 'PDF · 파일당 50MB 이하'
const MAX_BYTES = 52_428_800

export type PickedFile = { name: string; size: number }

/** 거절 사유를 파일마다 돌려준다. 사유가 없으면 받을 수 있는 파일이다 */
export function rejectReason(file: PickedFile & { type?: string }): string {
  if (!file.size) return '빈 파일'
  if (file.size > MAX_BYTES) return '50MB 초과'
  if (!(file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) || /\.xlsx$/i.test(file.name)) return 'PDF가 아님'
  return ''
}

/** 이미 고른 파일과 이름·크기가 같으면 한 번만 둔다 */
export function withoutDuplicates<T extends PickedFile>(current: T[], incoming: T[]): { added: T[]; duplicates: string[] } {
  const seen = new Set(current.map((f) => `${f.name}\u0000${f.size}`))
  const added: T[] = []
  const duplicates: string[] = []
  for (const file of incoming) {
    const key = `${file.name}\u0000${file.size}`
    if (seen.has(key)) { duplicates.push(file.name); continue }
    seen.add(key)
    added.push(file)
  }
  return { added, duplicates }
}

export function rejectedMessage(rejected: { name: string; reason: string }[], duplicates: string[]): string {
  const parts = rejected.map((r) => `${r.name}(${r.reason})`)
  const lines = []
  if (parts.length) lines.push(`첨부하지 않은 파일: ${parts.join(', ')}. ${ATTACH_RULE}만 첨부할 수 있어요.`)
  if (duplicates.length) lines.push(`이미 첨부한 파일: ${duplicates.join(', ')}`)
  return lines.join(' ')
}

export type AnalysisStart = { started: true } | { started: false; message: string } | null

/** 실행이 살아 있거나 끝까지 간 상태. 실패·취소·중단·알 수 없는 상태는 시작 성공으로 보지 않는다 */
const LIVE_RUN = new Set(['ready', 'queued', 'running', 'retrying', 'waiting', 'waiting_input', 'waiting_final_review', 'completed'])
const RUN_LABEL: Record<string, string> = { error: '실패', failed: '실패', cancelled: '취소됨', canceled: '취소됨', stopped: '중단됨', aborted: '중단됨' }

export function runStartedFromStatus(status: string | null | undefined): boolean {
  return !!status && LIVE_RUN.has(status)
}

/**
 * 등록만 할 때는 분석을 시작하지 않는다. '등록하고 AI 분석'일 때만 등록이 성공한 뒤 기존 시작 API를 한 번 부른다.
 * 시작 요청이 실패하면 실행 상태를 조회한다. 서버 자동 시작으로 이미 대기·실행 중이면 시작된 것으로 보고,
 * 실행이 없거나 실패·취소·중단 상태면 등록은 유지하고 다시 시작하도록 안내한다.
 */
export async function startAnalysisAfterRegister(analyze: boolean, start: () => Promise<unknown>, runStatus?: () => Promise<string | null>): Promise<AnalysisStart> {
  if (!analyze) return null
  try {
    await start()
    return { started: true }
  } catch (reason) {
    const status = runStatus ? await runStatus().catch(() => null) : null
    if (runStartedFromStatus(status)) return { started: true }
    const state = status ? ` · 현재 실행 상태: ${RUN_LABEL[status] ?? status}` : ''
    const detail = reason instanceof Error && reason.message ? ` (${reason.message}${state})` : state ? ` (${state.slice(3)})` : ''
    return { started: false, message: `요청은 등록했지만 AI 분석을 시작하지 못했어요${detail}. 요청 화면의 'AI 분석 시작'으로 다시 시작해 주세요.` }
  }
}
