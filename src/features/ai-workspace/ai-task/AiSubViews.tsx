import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, Sparkles } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { ChangeRequestListItem } from '../../requests/api/changeRequests'
import type { BaselineDetail } from '../../documents/api/documents'
import { AiStatusBadge, type AiTaskSubview } from './aiTaskStatus'
import { classifyRunBucket, type ProjectRunSummaryRow } from './AiTaskOverlays'
import { hydrateStepsFromView } from './orchestrationSteps'
import type { ExecutionLogEvent, OrchestrationRunnerSnapshot } from './orchestrationTypes'
import type { ResolvedContractEvidence } from './contractEvidence'
import { ChatCitationsSection } from './ChatEvidenceCard'
import { ChatPresentationSection } from './ChatPresentationCards'
import { resolveParentUserMessage, useRequestChat } from './useRequestChat'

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

const CHAT_SUGGESTIONS = [
  '이번 변경 요청의 핵심은 뭐야?',
  '왜 계약 범위 외로 판단했어?',
  '관련 계약서 조항을 쉽게 설명해 줘.',
  '이번 변경 요청과 관련된 Jira 작업이 있어?',
]

/** 2184:24804 (빈 상태 · 대화) & 2184:24111 (기록 조회 레이아웃) — AI 대화 */
export function AiChatView({
  projectId,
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
  projectId: string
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
  const { messages, loading, sending, error, canRetry, send, retry } = useRequestChat(projectId, selectedRequestId)
  const [draft, setDraft] = useState('')
  const messagesEndRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setDraft('')
  }, [selectedRequestId])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages.length, sending])

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault()
    const trimmed = draft.trim()
    if (!trimmed || loading || sending) return
    setDraft('')
    void send(trimmed)
  }

  return (
    <div className="wv-aitask-chat">
      {/* 1. 좌측 대화 목록 (340px) */}
      <aside className="wv-aitask-chat__left" aria-label="대화 요청 목록">
        <div className="wv-aitask-chat__left-head">
          <h2>Zipper AI 대화</h2>
          <p>어렵고 복잡한 계약서, Zipper AI가 쉽게 풀어드려요! 요청별 질의·응답만 표시합니다.</p>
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
                  <small>
                    {selected
                      ? messages.length > 0
                        ? `대화 ${messages.length}건`
                        : '저장된 대화 없음'
                      : '선택하여 대화 보기'}
                  </small>
                </button>
              </li>
            )
          })}
        </ul>
      </aside>

      {/* 2. 중앙 대화 영역 */}
      <main className="wv-aitask-chat__center">
        <header className="wv-aitask-chat__head">
          <div>
            <strong>
              {crNumber} · {crTitle}
            </strong>
            <span>{projectName} · Zipper AI 읽기 전용 파트너</span>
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
          {loading ? (
            <div className="wv-aitask-chat__empty-state">
              <h2>이전 대화 내용을 불러오고 있어요</h2>
              <p>{crNumber}에 저장된 질문과 답변을 가져오고 있어요.</p>
            </div>
          ) : messages.length === 0 ? (
            <div className="wv-aitask-chat__empty-state">
              <span className="wv-aitask-chat__brand-pill">
                <Sparkles size={14} aria-hidden="true" />
                Zipper AI
              </span>
              <h2>어렵고 복잡한 계약서, Zipper AI에게 물어보세요!</h2>
              <p>
                복잡한 계약은 쉽게, 중요한 판단은 명쾌하게. 변경 요청의 핵심 내용부터 계약 범위, 판단 근거, 예상 개발 공수까지 필요한 정보를 쉽고 정확하게 알려드려요.
              </p>
              <div className="wv-aitask-chat__suggestions">
                {CHAT_SUGGESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="wv-aitask__chip"
                    disabled={sending}
                    onClick={() => void send(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="wv-aitask-chat__timeline" role="log" aria-live="polite">
              {messages.map((msg) => {
                const isUser = msg.role === 'USER'
                return (
                  <article
                    key={msg.messageId}
                    className={`wv-aitask-chat__bubble ${isUser ? 'is-user' : 'is-assistant'}`}
                  >
                    <header className="wv-aitask-chat__bubble-meta">
                      {isUser ? (
                        <strong>나</strong>
                      ) : (
                        <span className="wv-aitask-chat__author">
                          <span className="wv-aitask-chat__avatar" aria-hidden="true">
                            <Sparkles size={12} />
                          </span>
                          <strong>Zipper AI</strong>
                        </span>
                      )}
                      {!isUser && msg.status === 'FAILED' && (
                        <AiStatusBadge label="응답 실패" variant="error" />
                      )}
                      {!isUser && msg.status !== 'FAILED' && msg.groundingStatus === 'INSUFFICIENT_EVIDENCE' && (
                        <AiStatusBadge label="추가 확인 필요" variant="warning" />
                      )}
                      {!isUser && msg.status !== 'FAILED' && msg.groundingStatus === 'OUT_OF_SCOPE' && (
                        <AiStatusBadge label="지원 범위 안내" variant="neutral" />
                      )}
                    </header>
                    <div className="wv-aitask-chat__bubble-body">
                      {isUser ? (
                        <p>{msg.content}</p>
                      ) : (
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      )}
                    </div>
                    {!isUser && msg.presentation && msg.presentation.length > 0 && (
                      <ChatPresentationSection presentation={msg.presentation} />
                    )}
                    {!isUser && msg.status === 'FAILED' && (() => {
                      const parentUser = resolveParentUserMessage(messages, msg)
                      if (!parentUser || !parentUser.clientMessageId) return null
                      return (
                        <div className="wv-aitask-chat__citations">
                          <button
                            type="button"
                            className="wv-aitask__btn is-secondary"
                            disabled={loading || sending}
                            onClick={() => void send(parentUser.content, parentUser.clientMessageId!)}
                          >
                            다시 시도
                          </button>
                        </div>
                      )
                    })()}
                    {!isUser && msg.citations && msg.citations.length > 0 && (
                      <ChatCitationsSection
                        messageId={msg.messageId}
                        citations={msg.citations}
                        baseline={baseline}
                        messageBaselineId={msg.baselineId}
                        onOpenEvidenceOverlay={onOpenEvidenceOverlay}
                      />
                    )}
                  </article>
                )
              })}
              {sending && (
                <article className="wv-aitask-chat__bubble is-assistant is-loading">
                  <header className="wv-aitask-chat__bubble-meta">
                    <span className="wv-aitask-chat__author">
                      <span className="wv-aitask-chat__avatar" aria-hidden="true">
                        <Sparkles size={12} />
                      </span>
                      <strong>Zipper AI</strong>
                    </span>
                  </header>
                  <p>답변에 필요한 정보를 확인하고 있어요.</p>
                </article>
              )}
              <div ref={messagesEndRef} />
            </div>
          )}

          {error && (
            <div className="wv-aitask-chat__error" role="alert">
              <span>{error || '답변을 불러오는 중 문제가 생겼어요. 다시 시도해 주세요.'}</span>
              {canRetry && (
                <button type="button" className="wv-aitask__btn is-secondary" onClick={retry} disabled={sending}>
                  다시 시도
                </button>
              )}
            </div>
          )}

          <p className="wv-aitask-chat__disclaimer">
            Zipper AI는 읽기 전용 파트너예요. 담당자 판단은 AI Workspace에, 작업 진행은 실행 기록에 따로 저장됩니다.
          </p>
        </div>

        <footer className="wv-aitask-chat__composer">
          <form className="wv-aitask-chat__input-box" onSubmit={handleSubmit}>
            <input
              type="text"
              value={draft}
              disabled={loading || sending}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`${crNumber}에 대해 궁금한 점을 편하게 물어보세요`}
              aria-label="AI 대화 질문 입력"
            />
            <button
              type="submit"
              className="wv-aitask__btn is-primary"
              disabled={loading || sending || !draft.trim()}
            >
              {sending ? '확인 중...' : '보내기'}
            </button>
          </form>
          <div className="wv-aitask-chat__composer-meta">
            <AiStatusBadge label={`연결: ${crNumber}`} variant="neutral" />
            <span>기존 분석 결과와 연결된 계약 문서를 바탕으로 쉽게 설명해 드려요.</span>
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
