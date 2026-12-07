import { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import type { ChangeRequestListItem } from '../../requests/api/changeRequests'
import type { BaselineDetail } from '../../documents/api/documents'
import { AiStatusBadge, type AiTaskSubview } from './aiTaskStatus'
import { classifyRunBucket, type ProjectRunSummaryRow } from './AiTaskOverlays'
import { hydrateStepsFromView } from './orchestrationSteps'
import type { ExecutionLogEvent, OrchestrationRunnerSnapshot } from './orchestrationTypes'
import type { ResolvedContractEvidence } from './contractEvidence'

/** 2184:23990 — AI 작업 / 실행 목록 / 기본 */
export function AiRunListView({
  projectName,
  memberName,
  rows,
  onOpenRequestSubview,
}: {
  projectName: string
  memberName: string
  rows: ProjectRunSummaryRow[]
  onOpenRequestSubview: (requestId: string, subview: AiTaskSubview) => void
}) {
  const [filter, setFilter] = useState<'all' | 'running' | 'needs_info' | 'review_wait' | 'failed' | 'completed'>('all')
  const [query, setQuery] = useState('')

  const counts = useMemo(() => {
    let running = 0
    let needsInfo = 0
    let reviewWait = 0
    let failed = 0
    let completed = 0
    for (const row of rows) {
      const status = row.view?.status
      if (status === 'running' || status === 'ready') running++
      else if (status === 'waiting_input' || status === 'waiting') needsInfo++
      else if (status === 'waiting_final_review') reviewWait++
      else if (status === 'error') failed++
      else if (status === 'completed') completed++
    }
    return { all: rows.length, running, needsInfo, reviewWait, failed, completed }
  }, [rows])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((row) => {
      const status = row.view?.status
      if (filter === 'running' && status !== 'running' && status !== 'ready') return false
      if (filter === 'needs_info' && status !== 'waiting_input' && status !== 'waiting') return false
      if (filter === 'review_wait' && status !== 'waiting_final_review') return false
      if (filter === 'failed' && status !== 'error') return false
      if (filter === 'completed' && status !== 'completed') return false
      if (!q) return true
      const hay = `${row.request.crNumber} ${row.request.aiTitle || ''} ${row.request.title} ${row.view?.runId || ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [rows, filter, query])

  return (
    <div className="wv-aitask-subpage">
      <header className="wv-aitask-subpage__head">
        <div>
          <h1>AI 작업 실행 목록</h1>
          <p>선택된 프로젝트({projectName})의 변경 요청별 Supervisor 실행 상태와 현재 단계를 조회합니다.</p>
        </div>
      </header>

      <div className="wv-aitask-subpage__toolbar">
        <div className="wv-aitask__chips" role="tablist" aria-label="실행 상태 필터">
          {(
            [
              ['all', `전체 ${counts.all}`],
              ['running', `진행 중 ${counts.running}`],
              ['needs_info', `확인 필요 ${counts.needsInfo}`],
              ['review_wait', `검토 대기 ${counts.reviewWait}`],
              ['failed', `실패 ${counts.failed}`],
              ['completed', `완료 ${counts.completed}`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={`wv-aitask__chip${filter === key ? ' is-active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="wv-aitask__search-box">
          <Search size={15} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="요청 ID·작업 검색"
            aria-label="요청 ID 또는 작업 검색"
          />
        </label>
      </div>

      <div className="wv-aitask__table-wrap">
        <table className="wv-aitask__table" aria-label="AI 작업 실행 목록 테이블">
          <thead>
            <tr>
              <th>작업</th>
              <th>대상 요청</th>
              <th>프로젝트</th>
              <th>작업 유형</th>
              <th>상태</th>
              <th>현재 단계</th>
              <th>시작</th>
              <th>종료</th>
              <th>요청자</th>
              <th>액션</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={10} className="wv-aitask__table-empty">
                  조건에 일치하는 AI 작업이 없습니다.
                </td>
              </tr>
            ) : (
              filtered.map((row) => {
                const info = classifyRunBucket(row.view)
                const steps = row.view ? hydrateStepsFromView(row.view, '조회됨') : []
                const lastStep = steps[steps.length - 1]
                const targetSubview: AiTaskSubview =
                  row.view?.status === 'waiting_final_review' ? 'workspace' : 'orchestration'
                return (
                  <tr key={row.request.changeRequestId}>
                    <td>{row.view ? `작업 ${row.view.runId.slice(0, 8)}` : '미생성'}</td>
                    <td>
                      <strong>{row.request.crNumber}</strong> · {row.request.aiTitle || row.request.title}
                    </td>
                    <td>{projectName}</td>
                    <td>{row.view ? '요청 분석' : '실행 전'}</td>
                    <td>
                      <AiStatusBadge label={info.badgeLabel} variant={info.badgeVariant} />
                    </td>
                    <td>{lastStep ? `${lastStep.title} · ${lastStep.summary}` : info.stepSummary}</td>
                    <td>{row.request.createdAt ? row.request.createdAt.slice(5, 16).replace('T', ' ') : '—'}</td>
                    <td>
                      {row.view && ['waiting_final_review', 'completed', 'error'].includes(row.view.status)
                        ? `리비전 #${row.view.stateRevision}`
                        : '—'}
                    </td>
                    <td>{row.view ? memberName : '—'}</td>
                    <td>
                      <button
                        type="button"
                        className="wv-aitask__btn is-secondary"
                        onClick={() => onOpenRequestSubview(row.request.changeRequestId, targetSubview)}
                      >
                        상세
                      </button>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** 2184:24916 (기록 조회) & 2184:25073 (상세 패널 열림) — AI 실행 기록 */
export function AiExecutionLogsView({
  crNumber,
  crTitle,
  requests,
  selectedRequestId,
  snapshot,
  initialSelectError,
  onSelectRequest,
  onNavigateSubview,
}: {
  crNumber: string
  crTitle: string
  requests: ChangeRequestListItem[]
  selectedRequestId: string
  snapshot: OrchestrationRunnerSnapshot
  initialSelectError?: boolean
  onSelectRequest: (requestId: string) => void
  onNavigateSubview: (subview: AiTaskSubview) => void
}) {
  const [typeFilter, setTypeFilter] = useState<'all' | 'error' | 'retry'>('all')
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null)

  // 세션 관측 이벤트가 있으면 우선 표시하고, 새로고침 콜드 진입 시에는 서버 스냅샷 단계를 기록 행으로 변환(임의 과거 시각 생성 금지)
  const allEvents: ExecutionLogEvent[] = useMemo(() => {
    if (snapshot.logs.length > 0) return snapshot.logs
    if (!snapshot.view) return []
    const runLabel = `작업 ${snapshot.view.runId.slice(0, 8)}`
    return snapshot.steps.map((step, idx) => ({
      id: `hydrated-${step.key}-${idx}`,
      occurredAt: '현재 상태',
      runLabel,
      stageTitle: step.title,
      eventTitle: step.summary,
      badgeLabel: step.badgeLabel,
      badgeVariant: step.badgeVariant,
      targetLabel: `${crNumber} · 리비전 #${snapshot.view?.stateRevision ?? 0}`,
      isError: step.tone === 'error',
      isRetry: false,
      detail:
        step.tone === 'error'
          ? {
              userMessage: snapshot.errorDetail?.message || step.summary,
              retryInfo: '가능 · 작업 상세 화면에서 다시 시도를 실행할 수 있습니다',
              diagnosticCode: snapshot.errorDetail?.code || 'RUN_FAILED',
            }
          : undefined,
    }))
  }, [snapshot.logs, snapshot.view, snapshot.steps, snapshot.errorDetail, crNumber])

  useEffect(() => {
    if (initialSelectError) {
      const firstErr = allEvents.find((e) => e.isError)
      if (firstErr) setSelectedEventId(firstErr.id)
    }
  }, [initialSelectError, allEvents])

  const filteredEvents = useMemo(() => {
    if (typeFilter === 'error') return allEvents.filter((e) => e.isError)
    if (typeFilter === 'retry') return allEvents.filter((e) => e.isRetry)
    return allEvents
  }, [allEvents, typeFilter])

  const selectedEvent = allEvents.find((e) => e.id === selectedEventId) || null
  const errorCount = allEvents.filter((e) => e.isError).length
  const retryCount = allEvents.filter((e) => e.isRetry).length

  return (
    <div className={`wv-aitask-logs${selectedEvent ? ' has-detail' : ''}`}>
      <div className="wv-aitask-logs__main">
        <header className="wv-aitask-subpage__head">
          <div>
            <h1>AI 실행 기록</h1>
            <p>AI 작업의 단계·결과·오류·재시도를 시간순으로 보여 줍니다. 대화 내용과 담당자 판단은 포함하지 않습니다.</p>
          </div>
          <div className="wv-aitask-subpage__head-actions">
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('orchestration')}>
              작업 상세
            </button>
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('chat')}>
              AI 대화
            </button>
          </div>
        </header>

        <nav className="wv-aitask__subtabs" aria-label="기록 종류">
          <button type="button" className="is-active">
            활동 기록
          </button>
          <button type="button" disabled title="운영자 전용 기술 진단 탭은 정책 보류 대상입니다.">
            기술 진단 · 운영자 전용(정책 보류)
          </button>
        </nav>

        <div className="wv-aitask-logs__filters">
          <div className="wv-aitask__chips">
            {requests.map((req) => (
              <button
                key={req.changeRequestId}
                type="button"
                className={`wv-aitask__chip${req.changeRequestId === selectedRequestId ? ' is-active' : ''}`}
                onClick={() => {
                  setSelectedEventId(null)
                  onSelectRequest(req.changeRequestId)
                }}
              >
                {req.crNumber} · {(req.aiTitle || req.title).slice(0, 14)}
              </button>
            ))}
          </div>

          <div className="wv-aitask__chips">
            <button
              type="button"
              className={`wv-aitask__chip${typeFilter === 'all' ? ' is-active' : ''}`}
              onClick={() => setTypeFilter('all')}
            >
              전체 {allEvents.length}
            </button>
            <button
              type="button"
              className={`wv-aitask__chip${typeFilter === 'error' ? ' is-active' : ''}`}
              onClick={() => setTypeFilter('error')}
            >
              오류 {errorCount}
            </button>
            <button
              type="button"
              className={`wv-aitask__chip${typeFilter === 'retry' ? ' is-active' : ''}`}
              onClick={() => setTypeFilter('retry')}
            >
              재시도 {retryCount}
            </button>
          </div>
        </div>

        <div className="wv-aitask__table-wrap">
          <table className="wv-aitask__table" aria-label="AI 실행 기록 테이블">
            <thead>
              <tr>
                <th>시각</th>
                <th>작업</th>
                <th>단계</th>
                <th>이벤트</th>
                <th>결과</th>
                <th>대상 · 참조</th>
                <th>상세</th>
              </tr>
            </thead>
            <tbody>
              {filteredEvents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="wv-aitask__table-empty">
                    {crNumber} ({crTitle})에 기록된 실행 이벤트가 없습니다.
                  </td>
                </tr>
              ) : (
                filteredEvents.map((ev) => {
                  const active = selectedEvent?.id === ev.id
                  return (
                    <tr key={ev.id} className={active ? 'is-highlighted' : ''}>
                      <td>{ev.occurredAt}</td>
                      <td>{ev.runLabel}</td>
                      <td>{ev.stageTitle}</td>
                      <td>
                        <strong>{ev.eventTitle}</strong>
                      </td>
                      <td>
                        <AiStatusBadge label={ev.badgeLabel} variant={ev.badgeVariant} />
                      </td>
                      <td>{ev.targetLabel}</td>
                      <td>
                        <button
                          type="button"
                          className="wv-aitask__btn is-secondary"
                          onClick={() => setSelectedEventId(active ? null : ev.id)}
                        >
                          {active ? '열림' : '상세'}
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2184:25073 우측 440px 이벤트 상세 패널 */}
      {selectedEvent && (
        <aside className="wv-aitask-logs__detail" aria-label="이벤트 상세">
          <header className="wv-aitask-logs__detail-head">
            <h2>이벤트 상세</h2>
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => setSelectedEventId(null)}>
              닫기
            </button>
          </header>

          <div className="wv-aitask-logs__detail-badges">
            <AiStatusBadge label={selectedEvent.badgeLabel} variant={selectedEvent.badgeVariant} />
            {selectedEvent.isError && <AiStatusBadge label="기술 오류" variant="error" />}
          </div>

          <strong className="wv-aitask-logs__detail-title">{selectedEvent.eventTitle}</strong>

          <dl className="wv-aitask-logs__detail-dl">
            <div>
              <dt>작업</dt>
              <dd>{selectedEvent.runLabel}</dd>
            </div>
            <div>
              <dt>단계</dt>
              <dd>{selectedEvent.stageTitle}</dd>
            </div>
            <div>
              <dt>발생</dt>
              <dd>{selectedEvent.occurredAt}</dd>
            </div>
            <div>
              <dt>참조 대상</dt>
              <dd>{selectedEvent.targetLabel}</dd>
            </div>
            <div>
              <dt>사용자 안내</dt>
              <dd>{selectedEvent.detail?.userMessage || selectedEvent.eventTitle}</dd>
            </div>
            <div>
              <dt>다시 시도</dt>
              <dd>
                {selectedEvent.detail?.retryInfo ||
                  (selectedEvent.isError ? '작업 상세 화면에서 다시 시도할 수 있습니다' : '정상 처리된 단계입니다')}
              </dd>
            </div>
            <div>
              <dt>기술 진단 정보</dt>
              <dd>{selectedEvent.detail?.diagnosticCode || '정상 응답 (오류 코드 없음)'}</dd>
            </div>
          </dl>

          <div className="wv-aitask-logs__detail-actions">
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => setSelectedEventId(null)}>
              후속 이벤트 보기
            </button>
            <button
              type="button"
              className="wv-aitask__btn is-secondary"
              onClick={() => onNavigateSubview('orchestration')}
            >
              작업 상세
            </button>
          </div>
        </aside>
      )}
    </div>
  )
}

/** 2184:24804 (빈 상태 · 대화) & 2184:24111 (기록 조회 레이아웃) — AI 대화 (가짜 응답·질문 입력창 금지 준수) */
export function AiChatView({
  projectName,
  crNumber,
  crTitle,
  requests,
  selectedRequestId,
  baseline,
  primaryEvidence,
  onSelectRequest,
  onNavigateSubview,
  onOpenEvidenceOverlay,
}: {
  projectName: string
  crNumber: string
  crTitle: string
  requests: ChangeRequestListItem[]
  selectedRequestId: string
  baseline: BaselineDetail | null
  primaryEvidence: ResolvedContractEvidence | null
  onSelectRequest: (requestId: string) => void
  onNavigateSubview: (subview: AiTaskSubview, options?: { expandOriginal?: boolean; openHistory?: boolean }) => void
  onOpenEvidenceOverlay: (ev: ResolvedContractEvidence) => void
}) {
  return (
    <div className="wv-aitask-chat">
      {/* 1. 좌측 대화 목록 (360px) */}
      <aside className="wv-aitask-chat__left" aria-label="대화 요청 목록">
        <div className="wv-aitask-chat__left-head">
          <h2>AI 대화</h2>
          <p>요청과 연결된 질문·응답만 표시합니다. 판단 이력과 실행 기록은 따로 봅니다.</p>
        </div>

        <div className="wv-aitask__chips">
          <span className="wv-aitask__chip is-active">전체 {requests.length}</span>
        </div>

        <ul className="wv-aitask-chat__thread-list">
          {requests.map((req) => {
            const selected = req.changeRequestId === selectedRequestId
            return (
              <li key={req.changeRequestId}>
                <button
                  type="button"
                  className={`wv-aitask-chat__thread-card${selected ? ' is-selected' : ''}`}
                  onClick={() => onSelectRequest(req.changeRequestId)}
                >
                  <span className="wv-aitask-chat__thread-meta">
                    {req.crNumber} · {projectName}
                  </span>
                  <strong>{req.aiTitle || req.title}</strong>
                  <small>저장된 대화 없음</small>
                </button>
              </li>
            )
          })}
        </ul>
      </aside>

      {/* 2. 중앙 대화 영역 (빈 상태 · 백엔드 자유 대화 API 미제공 정직 표시) */}
      <main className="wv-aitask-chat__center">
        <header className="wv-aitask-chat__head">
          <div>
            <strong>
              {crNumber} · {crTitle}
            </strong>
            <span>{projectName} · 요청 연결 대화</span>
          </div>
          <button
            type="button"
            className="wv-aitask__btn is-secondary"
            onClick={() => onNavigateSubview('workspace')}
          >
            요청으로 돌아가기
          </button>
        </header>

        <div className="wv-aitask-chat__messages">
          <div className="wv-aitask-chat__empty-state">
            <h2>이 요청에 대한 AI 대화가 없습니다</h2>
            <p>
              현재 백엔드에는 요청별 자유 질문·응답 대화 API가 연결되어 있지 않습니다. 요청 항목 추출·계약 근거·공수 산정 결과는 AI Workspace에서 확인할 수 있습니다.
            </p>
          </div>

          <p className="wv-aitask-chat__disclaimer">
            AI 응답은 제안입니다. 담당자 판단은 AI Workspace의 판단 이력에, 작업 진행은 실행 기록에 따로 저장됩니다.
          </p>
        </div>

        <footer className="wv-aitask-chat__composer">
          <div className="wv-aitask-chat__input-box is-disabled">
            <input
              type="text"
              disabled
              value=""
              readOnly
              placeholder={`${crNumber} 자유 대화 입력은 백엔드 대화 API 연동 후 지원됩니다`}
              aria-label="AI 대화 질문 입력 (미연결)"
            />
            <button
              type="button"
              className="wv-aitask__btn is-disabled-send"
              disabled
              title="백엔드 자유 AI 대화 API 미제공 상태입니다"
            >
              보내기
            </button>
          </div>
          <div className="wv-aitask-chat__composer-meta">
            <AiStatusBadge label={`연결: ${crNumber}`} variant="neutral" />
            <span>확인 질문 응답창 및 자유 대화 전송은 이번 구현 제외 범위입니다.</span>
          </div>
        </footer>
      </main>

      {/* 3. 우측 맥락 사이드바 (360px) */}
      <aside className="wv-aitask-chat__right" aria-label="대화 맥락 및 참조 근거">
        <section className="wv-aitask-chat__ctx-section">
          <h3>연결된 요청</h3>
          <strong>
            {crNumber} · {crTitle}
          </strong>
          <span>{projectName}</span>
          <button
            type="button"
            className="wv-aitask__btn is-secondary"
            onClick={() => onNavigateSubview('workspace', { expandOriginal: true })}
          >
            요청 원문 보기
          </button>
        </section>

        <section className="wv-aitask-chat__ctx-section">
          <h3>참조 근거</h3>
          {primaryEvidence ? (
            <>
              <strong>
                {primaryEvidence.documentLabel}
                {primaryEvidence.pageNumber != null ? ` · ${primaryEvidence.pageNumber}쪽` : ''}
              </strong>
              <span>{primaryEvidence.baselineLabel}</span>
              <button
                type="button"
                className="wv-aitask__btn is-secondary"
                onClick={() => onOpenEvidenceOverlay(primaryEvidence)}
              >
                근거 미리보기
              </button>
            </>
          ) : (
            <span>
              {baseline && baseline.documents.length > 0
                ? `기준선 v${baseline.baselineVersionNo}.0 (${baseline.documents[0].documentTitle})`
                : '연결된 인용 근거가 아직 없습니다'}
            </span>
          )}
        </section>

        <section className="wv-aitask-chat__record-guide">
          <h3>기록 구분</h3>
          <ul>
            <li>
              <strong>대화 기록 · 이 화면</strong>
              <span>요청과 연결된 질의·응답 열람</span>
            </li>
            <li>
              <strong>담당자 판단 이력</strong>
              <span>AI Workspace에서 항목별로 확정·저장한 범위 판단</span>
            </li>
            <li>
              <strong>실행 기록</strong>
              <span>Supervisor 단계별 실행·오류·재시도 이벤트</span>
            </li>
          </ul>
          <div className="wv-aitask-chat__record-btns">
            <button
              type="button"
              className="wv-aitask__btn is-secondary"
              onClick={() => onNavigateSubview('workspace', { openHistory: true })}
            >
              판단 이력
            </button>
            <button
              type="button"
              className="wv-aitask__btn is-secondary"
              onClick={() => onNavigateSubview('logs')}
            >
              실행 기록
            </button>
          </div>
        </section>
      </aside>
    </div>
  )
}
