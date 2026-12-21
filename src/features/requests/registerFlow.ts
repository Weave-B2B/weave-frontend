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

/**
 * 등록만 할 때는 분석을 시작하지 않는다. '등록하고 AI 분석'일 때만 등록이 성공한 뒤 기존 시작 API를 한 번 부른다.
 * 서버 자동 시작이 켜져 있으면 같은 요청의 Run을 서버가 다시 쓰므로(기존 Run 확인) 두 번 실행되지 않는다.
 * 시작이 실패해도 등록은 그대로 두고, 요청 화면의 'AI 분석 시작'으로 다시 시작하도록 안내한다.
 */
export async function startAnalysisAfterRegister(analyze: boolean, start: () => Promise<unknown>, hasRun?: () => Promise<boolean>): Promise<AnalysisStart> {
  if (!analyze) return null
  try {
    await start()
    return { started: true }
  } catch (reason) {
    // 서버 자동 시작이 먼저 Run을 만들고 실행 중이면 시작 요청이 충돌할 수 있다. 이미 실행이 있으면 시작된 것으로 본다
    if (hasRun && await hasRun().catch(() => false)) return { started: true }
    const detail = reason instanceof Error && reason.message ? ` (${reason.message})` : ''
    return { started: false, message: `요청은 등록했지만 AI 분석을 시작하지 못했어요${detail}. 요청 화면의 'AI 분석 시작'으로 다시 시작해 주세요.` }
  }
}
