import { useEffect, useState } from 'react'
import { getJudgments, type JudgmentHistoryDto, type ReviewDto } from './api/workflow'

type Judgments = Record<string, JudgmentHistoryDto['judgments']>
type ReviewItem = ReviewDto['items'][number]

/** 범위 판단 대상이 아닌 항목 유형 (서버 AgreementService.validateProposalSource와 같은 규칙) */
const NON_SCOPE_TYPES = new Set(['constraint', 'deadline', 'dependency'])

/**
 * 최종 승인(= 협의안 생성) 전에 담당자 판단이 빠졌거나 '불명확'인 항목을 찾는다.
 * 서버 규칙: 일정·제약·의존 항목은 제외, 질문 항목은 판단이 기록된 경우에만 대상.
 * 최신 판단은 목록의 첫 번째 값이다(서버가 최신순으로 준다).
 */
export function findPmJudgmentGaps(items: ReviewItem[], judgmentsByItem: Judgments) {
  const missing: ReviewItem[] = []
  const unclear: ReviewItem[] = []
  for (const item of items) {
    const type = item.itemType?.toLowerCase() ?? ''
    if (NON_SCOPE_TYPES.has(type)) continue
    const judgments = judgmentsByItem[item.requestItemId] ?? []
    if (type === 'question' && judgments.length === 0) continue
    const latest = judgments[0]
    if (!latest) missing.push(item)
    else if (latest.scopeStatus === 'UNCLEAR') unclear.push(item)
  }
  return { missing, unclear }
}

/** 최종 승인을 막는 이유 문구. 막을 이유가 없으면 null */
export function pmJudgmentBlockReason(items: ReviewItem[], judgmentsByItem: Judgments): string | null {
  const { missing, unclear } = findPmJudgmentGaps(items, judgmentsByItem)
  const names = (list: ReviewItem[]) => list.map((i) => i.content.split(' — ')[0]).join(', ')
  if (missing.length) return `담당자 판단이 필요한 항목이 ${missing.length}건 있습니다: ${names(missing)}`
  if (unclear.length) return `담당자 판단이 '불명확'인 항목이 ${unclear.length}건 있습니다: ${names(unclear)}`
  return null
}

/** 요청 항목별 담당자 판단 이력을 불러온다 (영향 산정 화면용). 불러오기 전에는 null */
export function useItemJudgments(projectId: string, items: ReviewItem[] | undefined, reloadKey?: unknown) {
  const [judgments, setJudgments] = useState<Judgments | null>(null)
  const ids = (items ?? []).map((i) => i.requestItemId).join(',')
  useEffect(() => {
    if (!projectId || !ids) { setJudgments(ids ? null : {}); return }
    const controller = new AbortController()
    Promise.all(ids.split(',').map(async (id) => {
      try { return [id, (await getJudgments(projectId, id, controller.signal)).judgments] as const }
      catch { return [id, []] as const }
    })).then((entries) => { if (!controller.signal.aborted) setJudgments(Object.fromEntries(entries)) })
    return () => controller.abort()
  }, [projectId, ids, reloadKey])
  return judgments
}
