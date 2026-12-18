import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { OrchestrationView } from '../api/workflow'
import { TODO_OWNER_LABELS, TODO_STATUS_LABELS, hasReplyDraft, remainingTodos } from './runTodos'

const COLLAPSED_COUNT = 6

/** 오케스트레이션 할 일 카드 (#208). 원문 카드와 같은 구성: 아바타 · 테두리 박스 · 펼침 버튼 */
export function WorkspaceTodoCard({ view, onOpenReplyMail }: {
  view: OrchestrationView | null
  onOpenReplyMail?: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const todos = view?.todos ?? []
  if (todos.length === 0) return null
  const remaining = remainingTodos(todos).length
  const shown = expanded ? todos : todos.slice(0, COLLAPSED_COUNT)

  return (
    <section className="wv-aitask__card wv-aitask-ws__source-card wv-aitask-ws__todo-card" aria-label="할 일">
      <div className="wv-aitask-ws__source-main">
        <span className="wv-aitask-ws__avatar" aria-hidden="true">AI</span>
        <div className="wv-aitask-ws__source-box">
          <div className="wv-aitask-ws__todo-head">
            <strong>할 일 {todos.length - remaining}/{todos.length}</strong>
            {onOpenReplyMail && (
              <button type="button" className="wv-aitask__btn is-secondary" disabled={!hasReplyDraft(view)} onClick={onOpenReplyMail}>
                고객 회신 메일 작성
              </button>
            )}
          </div>
          <ul className="wv-aitask-ws__todo-list">
            {shown.map((todo) => (
              <li key={todo.todo_id} className={`is-${todo.status}`}>
                <span className="wv-aitask-ws__todo-status">{TODO_STATUS_LABELS[todo.status] ?? todo.status}</span>
                <span className="wv-aitask-ws__todo-title">{todo.title}</span>
                <span className="wv-aitask-ws__todo-owner">{TODO_OWNER_LABELS[todo.owner] ?? todo.owner}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {todos.length > COLLAPSED_COUNT && (
        <button type="button" className="wv-aitask-ws__expand-btn" aria-expanded={expanded} onClick={() => setExpanded((prev) => !prev)}>
          <span>{expanded ? '접기' : '전체 보기'}</span>
          {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      )}
    </section>
  )
}
