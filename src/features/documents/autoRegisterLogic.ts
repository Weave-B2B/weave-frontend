import type { AutoResult, Doc } from './baselineDocsModel'

/* 문서 자동 등록 화면의 판단 로직 — 화면 없이 테스트할 수 있게 컴포넌트 밖에 둔다 (tests/document-auto-register.test.mjs) */

/** 한 번에 같이 처리하는 파일 수 */
export const PARALLEL = 3

/** 버전 메모에 남기는 초안·미승인 표시. 기준선에 넣을 때 이 표시로 경고한다 */
export const DRAFT_MARK = '초안·미승인 표시'
export const isDraftNote = (note: string | null | undefined) => !!note?.includes(DRAFT_MARK)

/** 등록을 누른 순간의 대기 카드. 처리 순서와 상관없이 올린 파일이 모두 카드로 남아야 한다 */
export const waitingCards = (files: { key: string; name: string; workbook: boolean }[]): AutoResult[] =>
  files.map((f) => ({ key: f.key, name: f.name, workbook: f.workbook, stage: 'waiting' }))

/** 새로 등록하면 이전 실패 카드만 지우고 나머지 결과는 남긴다 */
export const startResults = (cur: AutoResult[], waiting: AutoResult[]) => [...cur.filter((r) => r.stage !== 'failed'), ...waiting]

/** 최대 limit개씩 동시에 처리한다. 하나가 실패해도 나머지는 계속한다 */
export async function runPool<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items]
  const worker = async () => { for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item).catch(() => undefined) }
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker))
}

/** 확인 필요로 남은 결과 ([모두 맞아요] 대상) */
export const needsReview = (results: AutoResult[]) => results.filter((r) => r.stage === 'done' && r.review)

/** 수정에서 다른 문서로 옮긴 뒤 카드에 보일 제목 — 옮겨 간 문서의 이름 */
export const titleAfterFix = (out: AutoResult, link: 'new' | 'version', docs: Doc[]) =>
  link === 'version' ? docs.find((d) => d.documentId === out.documentId)?.title ?? out.title : out.title

export type TargetGroup = { label: string; docs: Doc[] }
/**
 * 옮길 문서 목록 — AI가 연결 후보로 본 문서, 같은 종류, 같은 분류, 나머지 순으로 묶는다.
 * 일정·공수 자료는 일정·공수 자료끼리만 옮길 수 있다. 지금 붙어 있는 문서는 새 버전으로 붙어 있을 때만 남긴다.
 */
export function moveTargetGroups(docs: Doc[], result: AutoResult, info: { group: string; label: string } | null): TargetGroup[] {
  const attached = (result.versionNo ?? 1) > 1
  const pool = docs.filter((d) => (d.type === 'IMPACT_WORKBOOK') === result.workbook && (attached || d.documentId !== result.documentId))
  const ai = result.judgment?.linkDocumentId
  const used = new Set<string>()
  const take = (label: string, test: (d: Doc) => boolean): TargetGroup => {
    const picked = pool.filter((d) => !used.has(d.documentId) && test(d))
    picked.forEach((d) => used.add(d.documentId))
    return { label, docs: picked }
  }
  return [
    take('AI 추천', (d) => !!ai && d.documentId === ai),
    take(info ? `같은 종류 (${info.label})` : '같은 종류', (d) => !!info && d.subtype === info.label),
    take(info ? `같은 분류 (${info.group})` : '같은 분류', (d) => !!info && d.group === info.group),
    take('다른 문서', () => true),
  ].filter((g) => g.docs.length)
}

/**
 * 색인 대기 순서 — 대기 중인 문서를 올린 순서로 센다. 처리 중인 문서가 있으면 그 뒤로 센다.
 * 작업 서버의 실제 순서와 조금 다를 수 있어 화면에는 '약'을 붙인다.
 */
export function pendingOrder(docs: Doc[]): Record<string, number> {
  const pending = docs.filter((d) => d.processing === 'PENDING' && d.type !== 'IMPACT_WORKBOOK')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.documentId.localeCompare(b.documentId))
  return Object.fromEntries(pending.map((d, i) => [d.documentId, i + 1]))
}
