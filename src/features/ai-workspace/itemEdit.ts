/* 요청 항목 편집 (기존 요청 상세와 새 요청 분석이 함께 쓴다). 서버는 항목 전체와 변경 사유를 받고, itemRevision으로 동시 수정을 막는다 */
import * as workflow from './api/workflow'
import { ITEM_TYPE_LABELS } from './itemScope'

export type EditItem = { id: string | null; content: string; kind: string; changeKind: string | null; sourceId: string | null; sourceStart: number | null; sourceEnd: number | null }
type ReviewItem = workflow.ReviewDto['items'][number]
export const toEdit = (item: ReviewItem): EditItem => ({ id: item.requestItemId, kind: item.itemType, changeKind: item.changeKind ?? null, content: item.content, sourceId: item.requestSourceId, sourceStart: item.sourceStart, sourceEnd: item.sourceEnd })
export const itemTypes = ITEM_TYPE_LABELS
export const changeKinds: Record<string, string> = { feature_add: '기능 추가', feature_change: '기능 변경', ui_content: '화면·콘텐츠', non_functional: '비기능' }
export const isFunction = (kind: string) => kind.trim().toLowerCase() === 'function'
export const itemTypeName = (kind: string, changeKind?: string | null) => (isFunction(kind) && changeKind && changeKinds[changeKind]) || itemTypes[kind.trim().toLowerCase()] || ''
export const newItem = (sourceId: string | null): EditItem => ({ id: null, content: '', kind: 'function', changeKind: 'feature_add', sourceId, sourceStart: null, sourceEnd: null })

export const saveEditedItems = (projectId: string, requestId: string, review: Pick<workflow.ReviewDto, 'reviewVersionId'>, revision: number, reason: string, list: EditItem[]) =>
  workflow.saveItems(projectId, requestId, review.reviewVersionId, {
    expectedItemRevision: revision, reason: reason.trim(),
    items: list.map((item) => ({ requestItemId: item.id, itemType: item.kind, changeKind: isFunction(item.kind) ? item.changeKind : null, content: item.content.trim(), requestSourceId: item.sourceId, sourceStart: item.sourceStart, sourceEnd: item.sourceEnd, predecessorItemIds: [] })),
  })
