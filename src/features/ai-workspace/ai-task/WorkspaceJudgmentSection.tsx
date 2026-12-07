import { useEffect, useState, type RefObject } from 'react'
import type { JudgmentHistoryDto } from '../api/workflow'
import { PM_SCOPE_LABELS, type PmScopeChoice } from './AiTaskOverlays'
import type { ResolvedContractEvidence } from './contractEvidence'
import { aiScopeText, type MergedWorkspaceItem } from './workspaceItem'

export interface WorkspaceJudgmentSectionProps {
  judgmentSectionRef: RefObject<HTMLElement | null>
  mergedItems: MergedWorkspaceItem[]
  judgmentsByItem: Record<string, JudgmentHistoryDto['judgments']>
  draftChoices: Record<string, PmScopeChoice>
  canAnalyze: boolean
  savingItemId: string | null
  openHistorySignal: number
  onOpenEvidenceOverlay: (evidence: ResolvedContractEvidence) => void
  onOpenItemJudgmentOverlay: (item: MergedWorkspaceItem, currentDraft: PmScopeChoice | null) => void
  onOpenStrategyOverlay: () => void
}

export function WorkspaceJudgmentSection({
  judgmentSectionRef,
  mergedItems,
  judgmentsByItem,
  draftChoices,
  canAnalyze,
  savingItemId,
  openHistorySignal,
  onOpenEvidenceOverlay,
  onOpenItemJudgmentOverlay,
  onOpenStrategyOverlay,
}: WorkspaceJudgmentSectionProps) {
  const [historyOpen, setHistoryOpen] = useState(false)

  useEffect(() => {
    if (openHistorySignal > 0) setHistoryOpen(true)
  }, [openHistorySignal])

  return (
    <>
      <section
        ref={judgmentSectionRef}
        className="wv-aitask__card wv-aitask-ws__judgment-section"
        aria-label="항목별 담당자 판단"
      >
        <header className="wv-aitask-ws__judgment-head">
          <div>
            <h2>항목별 담당자 판단</h2>
            <p>&apos;판단 선택&apos;에서 판단을 고르고 확인 창에서 &apos;확정&apos;을 눌러야 저장됩니다. 담당자 판단은 내부 승인이나 고객 합의와 다릅니다.</p>
          </div>
          <div className="wv-aitask-ws__judgment-head-actions">
            <button
              type="button"
              className="wv-aitask__btn is-secondary"
              onClick={() => setHistoryOpen((prev) => !prev)}
            >
              {historyOpen ? '판단 이력 접기' : '판단 이력 보기'}
            </button>
            <button
              type="button"
              className="wv-aitask__btn is-secondary"
              onClick={onOpenStrategyOverlay}
            >
              대응 전략 비교
            </button>
          </div>
        </header>

        {mergedItems.length === 0 ? (
          <p className="wv-aitask__empty-box">판단할 요청 항목이 없습니다.</p>
        ) : (
          <div className="wv-aitask-ws__judgment-rows">
            {mergedItems.map((item) => {
              const history = item.requestItemId ? judgmentsByItem[item.requestItemId] ?? [] : []
              const latestSaved = history[0] ?? null
              const draftChoice = draftChoices[item.key] ?? null
              const firstEv = item.evidences[0] ?? null

              return (
                <div key={item.key} className="wv-aitask-ws__judgment-row">
                  <div className="wv-aitask-ws__jcol-item">
                    <strong>
                      <em className="wv-aitask-ws__jno">{item.displayNo}</em>
                      {item.text}
                    </strong>
                    <span>
                      AI 제안: {aiScopeText(item.aiLabel).main} ·{' '}
                      {firstEv
                        ? `근거 ${firstEv.documentLabel}${firstEv.pageNumber != null ? ` ${firstEv.pageNumber}p` : ''}`
                        : '추가 근거 확인 필요'}
                    </span>
                  </div>

                  <div className={`wv-aitask-ws__jcol-state${latestSaved ? ' is-saved' : ''}`}>
                    <span className="wv-aitask__muted-caption">담당자 판단</span>
                    <strong>
                      {latestSaved
                        ? `확정 · ${PM_SCOPE_LABELS[latestSaved.scopeStatus]}`
                        : '담당자 판단 · 미확정'}
                    </strong>
                    <small>
                      {draftChoice
                        ? `임시 선택: ${PM_SCOPE_LABELS[draftChoice]} (확정 전)`
                        : !item.requestItemId
                          ? '검토 버전 항목 등록 전 (Supervisor 전용 항목)'
                          : '선택 대기'}
                    </small>
                  </div>

                  <div className="wv-aitask-ws__jcol-actions">
                    <button
                      type="button"
                      className="wv-aitask__btn is-secondary"
                      disabled={!firstEv}
                      onClick={() => {
                        if (firstEv) onOpenEvidenceOverlay(firstEv)
                      }}
                    >
                      근거 보기
                    </button>
                    <button
                      type="button"
                      className="wv-aitask__btn is-secondary"
                      disabled={!canAnalyze || (Boolean(item.requestItemId) && savingItemId === item.requestItemId)}
                      onClick={() => onOpenItemJudgmentOverlay(item, draftChoice ?? latestSaved?.scopeStatus ?? null)}
                    >
                      {item.requestItemId && savingItemId === item.requestItemId ? '저장 중…' : '판단 선택'}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {historyOpen && (
        <section className="wv-aitask__card wv-aitask-ws__history-panel" aria-label="담당자 판단 이력">
          <div className="wv-aitask-ws__row-between">
            <div>
              <h2>담당자 판단 이력</h2>
              <p className="wv-aitask__muted-caption">서버에 확정 저장된 담당자 판단 기록을 최신 버전 순으로 표시합니다.</p>
            </div>
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => setHistoryOpen(false)}>
              판단 영역 닫기
            </button>
          </div>

          <ul className="wv-aitask-ws__history-list">
            {mergedItems.map((item) => {
              const list = item.requestItemId ? judgmentsByItem[item.requestItemId] ?? [] : []
              const latest = list[0]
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
        </section>
      )}
    </>
  )
}
