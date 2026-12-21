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

/**
 * 지금 서버는 직접 등록한 요청을 저장하면 AI 분석을 자동으로 시작한다(app.orchestration.auto-start 기본값).
 * 두 버튼 모두 분석이 시작되므로 그 사실을 그대로 안내한다. 정책이 바뀌면 이 문구만 고친다.
 */
export const REGISTER_ANALYSIS_NOTE = "등록하면 AI 분석이 자동으로 시작돼요(프로젝트 기준선·단가표가 없으면 시작되지 않아요). '등록하고 AI 분석'은 등록 뒤 요청 분석 화면으로 바로 이동해요."
