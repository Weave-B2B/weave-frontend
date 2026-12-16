import { useEffect, useState } from 'react'
import type { BaselineDetail } from '../../documents/api/documents'
import type { JudgmentHistoryDto } from '../api/workflow'
import { AiStatusBadge } from './aiTaskStatus'
import { PM_SCOPE_LABELS, type PmScopeChoice } from './AiTaskOverlays'
import type { ResolvedContractEvidence } from './contractEvidence'
import { aiScopeText, type MergedWorkspaceItem } from './workspaceItem'

export interface WorkspaceItemsEvidenceSplitProps {
  mergedItems: MergedWorkspaceItem[]
  baseline: BaselineDetail | null
  judgmentsByItem: Record<string, JudgmentHistoryDto['judgments']>
  draftChoices: Record<string, PmScopeChoice>
  canAnalyze: boolean
  savingItemId: string | null
  onOpenEvidenceOverlay: (evidence: ResolvedContractEvidence) => void
  onSelectJudgment: (item: MergedWorkspaceItem, choice: PmScopeChoice) => void
}

const SCOPE_CHOICES: PmScopeChoice[] = ['IN_SCOPE', 'OUT_OF_SCOPE', 'UNCLEAR']

const NON_SCOPE_TYPE_LABELS: Record<string, string> = {
  constraint: '조건·제약',
  deadline: '일정·기한',
  dependency: '외부 의존',
  question: '문의·요청',
}

export function WorkspaceItemsEvidenceSplit({
  mergedItems,
  baseline,
  judgmentsByItem,
  draftChoices,
  canAnalyze,
  savingItemId,
  onOpenEvidenceOverlay,
  onSelectJudgment,
}: WorkspaceItemsEvidenceSplitProps) {
  const [selectedItemKey, setSelectedItemKey] = useState<string>('')
  // ⋮ 판단 선택창이 열린 항목. 고르면 닫히고 바로 저장한다
  const [menuItemKey, setMenuItemKey] = useState<string>('')

  useEffect(() => {
    if (!menuItemKey) return
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest?.('.wv-aitask-ws__item-menu-wrap')) setMenuItemKey('')
    }
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuItemKey('') }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuItemKey])

  // 처음엔 요청 항목만 보인다. 항목을 누르면 우측 계약 근거가 열리고, 같은 항목을 다시 누르면 닫힌다
  useEffect(() => {
    if (selectedItemKey && !mergedItems.some((item) => item.key === selectedItemKey)) setSelectedItemKey('')
  }, [mergedItems, selectedItemKey])

  const selectedItem = mergedItems.find((item) => item.key === selectedItemKey) || null

  return (
    <section
      className="wv-aitask__card wv-aitask-ws__items-card"
      aria-label="요청 항목 및 계약 근거"
      data-spotlight-target="items"
    >
      {/* 제목·설명은 항상 전체 폭. 항목을 누르면 아래만 2단(목록 | 계약 근거)으로 나뉜다 */}
      <header className="wv-aitask-ws__split-head wv-aitask-ws__items-head">
        <h2>요청 항목</h2>
        <p className="wv-aitask-ws__split-desc">고객이 요청한 항목입니다. 항목을 누르면 관련 계약 근거를 확인할 수 있습니다.</p>
        <span className="wv-aitask-ws__count">{mergedItems.length}</span>
      </header>

      <div className={`wv-aitask-ws__split-card${selectedItem ? ' is-open' : ''}`}>
        <div className="wv-aitask-ws__split-col">
          {mergedItems.length === 0 ? (
            <p className="wv-aitask__empty-box">
              분해된 요청 항목이 아직 없습니다. 상단 &apos;AI 분석 시작&apos;을 실행하면 요청 원문에서 항목을 추출합니다.
            </p>
          ) : (
            <ul className="wv-aitask-ws__item-list">
              {mergedItems.map((item) => {
                const selected = selectedItem?.key === item.key
                const scopeInfo = aiScopeText(item.aiLabel)
                const latestSaved = item.requestItemId ? judgmentsByItem[item.requestItemId]?.[0] ?? null : null
                const draftChoice = draftChoices[item.key] ?? null
                const currentChoice = draftChoice ?? latestSaved?.scopeStatus ?? null
                const saving = Boolean(item.requestItemId) && savingItemId === item.requestItemId
                const normalizedType = (item.itemType || '').toLowerCase()
                const nonScopeTypeLabel = NON_SCOPE_TYPE_LABELS[normalizedType] ?? null
                const isNonScopeItem =
                  nonScopeTypeLabel !== null && !(normalizedType === 'question' && Boolean(latestSaved))
                const aiTone =
                  item.aiLabel === 'OUT_OF_SCOPE'
                    ? 'is-out'
                    : item.aiLabel === 'IN_SCOPE' || item.aiLabel === 'APPROVED_CHANGE'
                      ? 'is-in'
                      : item.aiLabel === 'UNCLEAR'
                        ? 'is-unclear'
                        : 'is-pending'
                const judgmentText = saving
                  ? '저장 중…'
                  : draftChoice
                    ? `임시 · ${PM_SCOPE_LABELS[draftChoice]}`
                    : latestSaved
                      ? `확정 · ${PM_SCOPE_LABELS[latestSaved.scopeStatus]}`
                      : '미확정'
                const judgmentTone = saving
                  ? 'is-unconfirmed'
                  : draftChoice
                    ? 'is-draft'
                    : latestSaved
                      ? 'is-confirmed'
                      : 'is-unconfirmed'
                const disabledReason = !canAnalyze
                  ? '쓰기 권한(PM 또는 관리자)이 있어야 판단을 확정할 수 있습니다.'
                  : !item.requestItemId
                    ? '검토 버전에 등록된 요청 항목이 있을 때 판단을 저장할 수 있습니다.'
                    : undefined
                const menuOpen = menuItemKey === item.key
                return (
                  <li key={item.key} className="wv-aitask-ws__item-line">
                    <button
                      type="button"
                      className={`wv-aitask-ws__item-row${selected ? ' is-selected' : ''}`}
                      aria-expanded={selected}
                      onClick={() => setSelectedItemKey(selected ? '' : item.key)}
                    >
                      <div className="wv-aitask-ws__item-left">
                        <span className="wv-aitask-ws__item-no">{item.displayNo}</span>
                        <span className="wv-aitask-ws__item-text">{item.text}</span>
                      </div>
                      <div className="wv-aitask-ws__item-right">
                        {isNonScopeItem ? (
                          <>
                            <span className="wv-aitask-ws__scope-pill is-nonscope">
                              {nonScopeTypeLabel}
                            </span>
                            <span
                              className="wv-aitask-ws__judge-pill is-nonscope"
                              title="기능 항목이 아니어서 범위 판정 대상에서 제외됩니다"
                            >
                              판정 비대상
                            </span>
                          </>
                        ) : (
                          <>
                            <span className={`wv-aitask-ws__scope-pill ${aiTone}`} title={scopeInfo.sub}>
                              {scopeInfo.main}
                              {scopeInfo.tag && <small className="wv-aitask-ws__scope-tag">{scopeInfo.tag}</small>}
                            </span>
                            <span className={`wv-aitask-ws__judge-pill ${judgmentTone}`}>
                              {judgmentText}
                            </span>
                          </>
                        )}
                      </div>
                    </button>
                    <div className="wv-aitask-ws__item-menu-wrap" aria-hidden={isNonScopeItem || undefined}>
                      {isNonScopeItem ? (
                        <span className="wv-aitask-ws__item-menu-btn is-placeholder" />
                      ) : (
                        <>
                          <button
                            type="button"
                            className="wv-aitask-ws__item-menu-btn"
                            aria-label={`${item.displayNo} 판단 선택`}
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            title={disabledReason}
                            disabled={Boolean(disabledReason) || Boolean(savingItemId)}
                            onClick={() => setMenuItemKey(menuOpen ? '' : item.key)}
                          >
                            ⋮
                          </button>
                          {menuOpen && (
                            <div className="wv-aitask-ws__item-menu" role="menu" aria-label="담당자 판단 선택">
                              {SCOPE_CHOICES.map((choice) => (
                                <button
                                  key={choice}
                                  type="button"
                                  role="menuitemradio"
                                  aria-checked={currentChoice === choice}
                                  className={currentChoice === choice ? 'is-current' : ''}
                                  onClick={() => {
                                    setMenuItemKey('')
                                    onSelectJudgment(item, choice)
                                  }}
                                >
                                  {PM_SCOPE_LABELS[choice]}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {selectedItem && <div className="wv-aitask-ws__split-col">
          <div className="wv-aitask-ws__evidence-pane">
            <div className="wv-aitask-ws__rationale-box">
              <span className="wv-aitask-ws__rationale-meta">
                {selectedItem.displayNo} · AI 제안: {[aiScopeText(selectedItem.aiLabel).main, aiScopeText(selectedItem.aiLabel).tag].filter(Boolean).join(' · ')}
                {selectedItem.evidenceLevel ? ` · 근거 수준 ${selectedItem.evidenceLevel}` : ''}
              </span>
              <p>{selectedItem.rationale || '아직 범위 검토 사유가 생성되지 않았습니다.'}</p>
            </div>

            {selectedItem.evidences.length === 0 ? (
              <p className="wv-aitask__empty-box">
                연결된 계약 조항 인용문이 없습니다. 기준선 문서를 확인하거나 AI 분석을 실행해 주세요.
              </p>
            ) : (
              <div className="wv-aitask-ws__clause-list">
                <div className="wv-aitask-ws__clause-head-row">
                  <strong className="wv-aitask-ws__clause-head">관련 계약 조항 ({selectedItem.evidences.length})</strong>
                  <span className="wv-aitask__muted-caption">
                    {baseline ? `기준선 v${baseline.baselineVersionNo}.0` : '기준선 미설정'}
                  </span>
                </div>
                {selectedItem.evidences.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    className="wv-aitask-ws__clause-card"
                    onClick={() => onOpenEvidenceOverlay(ev)}
                  >
                    <div className="wv-aitask-ws__clause-meta">
                      <span>
                        {ev.documentLabel}
                        {ev.pageNumber != null ? ` · ${ev.pageNumber}p` : ''}
                        {ev.sectionLabel ? ` · ${ev.sectionLabel}` : ''}
                      </span>
                      <AiStatusBadge
                        label={ev.verified ? '검증됨' : '발췌'}
                        variant={ev.verified ? 'success' : 'neutral'}
                      />
                    </div>
                    <p>{ev.quote}</p>
                  </button>
                ))}
              </div>
            )}

            {(selectedItem.missingInfo.length > 0 || selectedItem.uncertainties.length > 0) && (
              <div className="wv-aitask-ws__missing-box">
                <strong>추가 확인 포인트</strong>
                <ul>
                  {[...selectedItem.missingInfo, ...selectedItem.uncertainties].map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>}
      </div>
    </section>
  )
}
