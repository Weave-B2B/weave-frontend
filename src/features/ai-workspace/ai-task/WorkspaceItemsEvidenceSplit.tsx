import { useEffect, useState } from 'react'
import type { BaselineDetail } from '../../documents/api/documents'
import { AiStatusBadge } from './aiTaskStatus'
import type { ResolvedContractEvidence } from './contractEvidence'
import { aiScopeText, type MergedWorkspaceItem } from './workspaceItem'

export interface WorkspaceItemsEvidenceSplitProps {
  mergedItems: MergedWorkspaceItem[]
  baseline: BaselineDetail | null
  onOpenEvidenceOverlay: (evidence: ResolvedContractEvidence) => void
}

export function WorkspaceItemsEvidenceSplit({
  mergedItems,
  baseline,
  onOpenEvidenceOverlay,
}: WorkspaceItemsEvidenceSplitProps) {
  const [selectedItemKey, setSelectedItemKey] = useState<string>('')

  useEffect(() => {
    if (!mergedItems.length) {
      setSelectedItemKey('')
      return
    }
    if (!mergedItems.some((item) => item.key === selectedItemKey)) {
      setSelectedItemKey(mergedItems[0].key)
    }
  }, [mergedItems, selectedItemKey])

  const selectedItem = mergedItems.find((item) => item.key === selectedItemKey) || mergedItems[0] || null

  return (
    <section className="wv-aitask__card wv-aitask-ws__split-card" aria-label="요청 항목 및 계약 근거">
      <div className="wv-aitask-ws__split-col">
        <header className="wv-aitask-ws__split-head">
          <h2>요청 항목</h2>
          <span className="wv-aitask-ws__count">{mergedItems.length}</span>
        </header>

        {mergedItems.length === 0 ? (
          <p className="wv-aitask__empty-box">
            분해된 요청 항목이 아직 없습니다. 상단 &apos;AI 분석 시작&apos;을 실행하면 요청 원문에서 항목을 추출합니다.
          </p>
        ) : (
          <ul className="wv-aitask-ws__item-list">
            {mergedItems.map((item) => {
              const selected = selectedItem?.key === item.key
              const scopeInfo = aiScopeText(item.aiLabel)
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    className={`wv-aitask-ws__item-row${selected ? ' is-selected' : ''}`}
                    onClick={() => setSelectedItemKey(item.key)}
                  >
                    <div className="wv-aitask-ws__item-left">
                      <span className="wv-aitask-ws__item-no">{item.displayNo}</span>
                      <span className="wv-aitask-ws__item-text">{item.text}</span>
                    </div>
                    <div className="wv-aitask-ws__item-right">
                      <strong>{scopeInfo.main}</strong>
                      <small>{scopeInfo.sub}</small>
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <div className="wv-aitask-ws__split-col">
        <header className="wv-aitask-ws__split-head">
          <h2>계약 근거</h2>
          <span className="wv-aitask__muted-caption">
            {baseline ? `기준선 v${baseline.baselineVersionNo}.0` : '기준선 미설정'}
          </span>
        </header>

        {!selectedItem ? (
          <p className="wv-aitask__empty-box">좌측에서 요청 항목을 선택하면 관련 계약 근거와 AI 검토 사유를 표시합니다.</p>
        ) : (
          <div className="wv-aitask-ws__evidence-pane">
            <div className="wv-aitask-ws__rationale-box">
              <span className="wv-aitask-ws__rationale-meta">
                {selectedItem.displayNo} · AI 제안: {aiScopeText(selectedItem.aiLabel).main}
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
                <strong className="wv-aitask-ws__clause-head">관련 계약 조항 ({selectedItem.evidences.length})</strong>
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
        )}
      </div>
    </section>
  )
}
