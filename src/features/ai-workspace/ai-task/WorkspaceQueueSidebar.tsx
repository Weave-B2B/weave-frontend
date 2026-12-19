import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { useResizableWidth } from './useResizableWidth'
import { ArrowDown, ArrowUp, ArrowUpDown, Check, Filter, Star } from 'lucide-react'
import type { ChangeRequestListItem } from '../../requests/api/changeRequests'
import { favoritesFirst, isFavorite, toggleFavorite, useFavoriteOverrides } from '../../requests/requestFavorites'
import { formatSeoulTimestamp } from '../../../shared/lib/format'

export interface WorkspaceQueueSidebarProps {
  projectId: string
  requests: ChangeRequestListItem[]
  selectedRequestId: string
  onSelectRequest: (requestId: string) => void
}

export function WorkspaceQueueSidebar({
  projectId,
  requests,
  selectedRequestId,
  onSelectRequest,
}: WorkspaceQueueSidebarProps) {
  const asideRef = useRef<HTMLElement | null>(null)
  const { width, handleProps } = useResizableWidth(asideRef, 'left')
  const [sortBy, setSortBy] = useState<'latest' | 'number'>('latest')
  const [filterNeedsReview, setFilterNeedsReview] = useState(false)
  const favoriteOverrides = useFavoriteOverrides()

  const filteredRequests = useMemo(() => {
    const filtered = filterNeedsReview
      ? requests.filter((r) => r.needsReanalysis || (r.scopeSummary?.pm?.unjudged ?? 0) > 0 || !r.scopeSummary)
      : requests
    const sorted = sortBy === 'number'
      ? [...filtered].sort((a, b) => a.crNumber.localeCompare(b.crNumber, 'ko'))
      : filtered
    // 즐겨찾기는 수신함과 같은 값으로 맨 위에 올린다 (그룹 안에서는 정렬 유지)
    return favoritesFirst(sorted, (r) => isFavorite(favoriteOverrides, projectId, { id: r.changeRequestId, favorite: r.favorite }))
  }, [requests, filterNeedsReview, sortBy, favoriteOverrides, projectId])

  const activeIdx = filteredRequests.findIndex((r) => r.changeRequestId === selectedRequestId)

  return (
    <>
    <aside ref={asideRef} className="wv-aitask-ws__queue" aria-label="변경 요청 대기열"
      style={width != null ? ({ '--aitws-left-w': `${width}px` } as CSSProperties) : undefined}>
      <div className="wv-aitask-ws__queue-head">
        <div className="wv-aitask-ws__queue-nav">
          <strong>요청 목록</strong>
          <button
            type="button"
            className="wv-aitask__icon-btn is-small"
            aria-label="이전 요청"
            disabled={activeIdx <= 0}
            onClick={() => {
              if (activeIdx > 0) onSelectRequest(filteredRequests[activeIdx - 1].changeRequestId)
            }}
          >
            <ArrowUp size={15} />
          </button>
          <button
            type="button"
            className="wv-aitask__icon-btn is-small"
            aria-label="다음 요청"
            disabled={activeIdx < 0 || activeIdx >= filteredRequests.length - 1}
            onClick={() => {
              if (activeIdx >= 0 && activeIdx < filteredRequests.length - 1) {
                onSelectRequest(filteredRequests[activeIdx + 1].changeRequestId)
              }
            }}
          >
            <ArrowDown size={15} />
          </button>
          <span className="wv-aitask-ws__queue-count">
            {filteredRequests.length > 0 ? `${Math.max(activeIdx + 1, 1)} / ${filteredRequests.length}` : '0 / 0'}
          </span>
        </div>
        <div className="wv-aitask-ws__queue-tools">
          <button
            type="button"
            className="wv-aitask__icon-btn is-small"
            aria-label="정렬 변경"
            title={sortBy === 'latest' ? '정렬: 최신 접수순' : '정렬: 요청 번호순'}
            onClick={() => setSortBy((prev) => (prev === 'latest' ? 'number' : 'latest'))}
          >
            <ArrowUpDown size={15} />
          </button>
          <button
            type="button"
            className={`wv-aitask__icon-btn is-small${filterNeedsReview ? ' is-selected' : ''}`}
            aria-label="미검토 요청만 보기"
            title={filterNeedsReview ? '필터 해제 (전체 보기)' : '검토 필요 요청만 보기'}
            onClick={() => setFilterNeedsReview((prev) => !prev)}
          >
            <Filter size={15} />
          </button>
        </div>
      </div>

      {filteredRequests.length === 0 ? (
        <div className="wv-aitask-ws__queue-empty">
          <p>검토할 요청이 없습니다.</p>
          {filterNeedsReview && (
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => setFilterNeedsReview(false)}>
              전체 요청 보기
            </button>
          )}
        </div>
      ) : (
        <ul className="wv-aitask-ws__queue-list">
          {filteredRequests.map((req) => {
            const selected = req.changeRequestId === selectedRequestId
            const total = req.scopeSummary?.totalItems ?? 0
            const unjudged = req.scopeSummary?.pm?.unjudged ?? 0
            const progress = req.needsReanalysis ? 'is-warning' : total > 0 && unjudged === 0 ? 'is-done' : 'is-info'
            const progressLabel = progress === 'is-warning' ? '재분석 권장' : progress === 'is-done' ? '판단 완료' : '검토 대기'
            const favoriteTarget = { id: req.changeRequestId, favorite: req.favorite }
            const favorite = isFavorite(favoriteOverrides, projectId, favoriteTarget)
            return (
              <li key={req.changeRequestId} className="wv-aitask-ws__req-item">
                <button
                  type="button"
                  className={`wv-aitask-ws__req-card${selected ? ' is-selected' : ''}`}
                  onClick={() => onSelectRequest(req.changeRequestId)}
                >
                  {/* 오른쪽 열: 즐겨찾기(겹쳐 둔 버튼) · 날짜 · 진행 상태 */}
                  <div className="wv-aitask-ws__req-row1">
                    <span className="wv-aitask-ws__req-title">{req.aiTitle || req.title}</span>
                  </div>
                  <div className="wv-aitask-ws__req-row2">
                    <span className="wv-aitask-ws__req-code">{req.crNumber}</span>
                    <span className="wv-aitask-ws__req-meta">
                      <span className="wv-aitask-ws__req-date">{formatSeoulTimestamp(req.createdAt)}</span>
                      <span
                        className={`wv-aitask-ws__req-dot ${progress}`}
                        title={progressLabel}
                        aria-label={progressLabel}
                      >
                        {progress === 'is-done' && <Check size={10} strokeWidth={3} />}
                      </span>
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  className={`wv-aitask__icon-btn is-small wv-aitask__star wv-aitask-ws__req-star${favorite ? ' is-on' : ''}`}
                  aria-label={`${req.crNumber} 즐겨찾기`}
                  aria-pressed={favorite}
                  onClick={() => toggleFavorite(projectId, favoriteTarget, favorite, true)}
                >
                  <Star size={14} fill={favorite ? 'currentColor' : 'none'} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </aside>
    <div className="wv-aitask-ws__left-resizer" {...handleProps} />
    </>
  )
}
