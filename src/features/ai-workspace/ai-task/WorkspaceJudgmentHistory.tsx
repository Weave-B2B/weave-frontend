import { useEffect, useState } from 'react'
import type { JudgmentHistoryDto } from '../api/workflow'
import { PM_SCOPE_LABELS } from './AiTaskOverlays'
import type { MergedWorkspaceItem } from './workspaceItem'

export interface WorkspaceJudgmentHistoryProps {
  mergedItems: MergedWorkspaceItem[]
  judgmentsByItem: Record<string, JudgmentHistoryDto['judgments']>
  openHistorySignal: number
}

/** 담당자 판단 이력 — 판단 선택은 요청 항목 줄(⋮)에서 하고, 이력은 아래 카드에서 펼쳐 본다 */
export function WorkspaceJudgmentHistory({ mergedItems, judgmentsByItem, openHistorySignal }: WorkspaceJudgmentHistoryProps) {
  const [historyOpen, setHistoryOpen] = useState(false)

  useEffect(() => {
    if (openHistorySignal > 0) setHistoryOpen(true)
  }, [openHistorySignal])

  return (
    <section className="wv-aitask__card wv-aitask-ws__history-card" aria-label="담당자 판단 이력">
      <div className="wv-aitask-ws__req-judgment-bar">
        <div>
          <h2>담당자 판단 이력</h2>
          <p className="wv-aitask__muted-caption">서버에 확정 저장된 담당자 판단 기록을 최신 버전 순으로 표시합니다.</p>
        </div>
        <button type="button" className="wv-aitask__btn is-secondary" aria-expanded={historyOpen} onClick={() => setHistoryOpen((prev) => !prev)}>
          {historyOpen ? '판단 이력 접기' : '판단 이력 보기'}
        </button>
      </div>

      {historyOpen && (
        <ul className="wv-aitask-ws__history-list">
          {mergedItems.map((item) => {
            const latest = item.requestItemId ? judgmentsByItem[item.requestItemId]?.[0] : undefined
            return (
              <li key={item.key} className="wv-aitask-ws__history-item">
                <strong>
                  {item.displayNo} · {item.text}
                </strong>
                <span>
                  {latest
                    ? `v${latest.version} · ${PM_SCOPE_LABELS[latest.scopeStatus]} (${latest.judgedAt.slice(0, 16).replace('T', ' ')})`
                    : '미검토 · 최초 상태'}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
