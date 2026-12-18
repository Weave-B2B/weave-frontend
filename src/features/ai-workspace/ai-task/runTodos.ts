import type { OrchestrationView, RunTodoDto } from '../api/workflow'

export const TODO_OWNER_LABELS: Record<RunTodoDto['owner'], string> = { ai: 'AI', pm: 'PM', client: '고객' }
export const TODO_STATUS_LABELS: Record<RunTodoDto['status'], string> = { done: '완료', pending: '남음', blocked: '막힘', rechecking: '재확인' }

/** 끝나지 않았고 PM이 이번 답장에서 빼지 않은 할 일 */
export function remainingTodos(todos: RunTodoDto[] | undefined, skipped: ReadonlySet<string> = new Set()) {
  return (todos ?? []).filter((todo) => todo.status !== 'done' && !skipped.has(todo.todo_id))
}

/** 답장 초안(하나로 합친 메일)이 있는지 */
export function hasReplyDraft(view: OrchestrationView | null | undefined) {
  return Boolean(view?.documents?.email?.body || view?.documents?.scope_reply?.body)
}
