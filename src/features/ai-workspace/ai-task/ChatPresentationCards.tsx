import type { ChatPresentationItem } from '../api/chat'
import { AiStatusBadge } from './aiTaskStatus'

function safeHttpUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null
  const trimmed = url.trim()
  return trimmed.startsWith('https://') || trimmed.startsWith('http://') ? trimmed : null
}

function IssueProgressCard({ data }: { data: Record<string, unknown> }) {
  const total = Number(data.total || 0)
  if (!Number.isFinite(total) || total <= 0) return null
  const completed = Number(data.completed || 0)
  const inProgress = Number(data.inProgress || 0)
  const todo = Number(data.todo || 0)
  const unknown = Number(data.unknown ?? Math.max(0, total - completed - inProgress - todo))
  const isPartial = Boolean(data.partial) || Boolean(data.truncated)
  const rate = Number(data.completionRate ?? Math.round((completed / total) * 1000) / 10)
  const scopeLabel = typeof data.scopeLabel === 'string' ? data.scopeLabel : `조회된 관련 이슈 ${total}건 기준`

  const donePct = (completed / total) * 100
  const progPct = (inProgress / total) * 100
  const todoPct = (todo / total) * 100
  const unknownPct = Math.max(0, 100 - donePct - progPct - todoPct)

  return (
    <section className="wv-aitask-chat__viz-card" aria-label="관련 개발 작업 진행 현황">
      <header className="wv-aitask-chat__viz-head">
        <strong>관련 개발 작업 현황</strong>
        <span className="wv-aitask-chat__viz-metric">
          {completed} / {total}건 완료 · {rate}%
          {isPartial && <AiStatusBadge label="일부 조회 기준" variant="warning" />}
        </span>
      </header>
      <div
        className="wv-aitask-chat__stacked-bar"
        role="img"
        aria-label={`완료 ${completed}건, 진행 중 ${inProgress}건, 미착수 ${todo}건${unknown > 0 ? `, 미확인 ${unknown}건` : ''}`}
      >
        {donePct > 0 && <span className="is-done" style={{ width: `${donePct}%` }} />}
        {progPct > 0 && <span className="is-in-progress" style={{ width: `${progPct}%` }} />}
        {todoPct > 0 && <span className="is-todo" style={{ width: `${todoPct}%` }} />}
        {unknownPct > 0 && <span className="is-unknown" style={{ width: `${unknownPct}%` }} />}
      </div>
      <div className="wv-aitask-chat__viz-legend">
        <span><i className="is-done" /> 완료 {completed}</span>
        <span><i className="is-in-progress" /> 진행 중 {inProgress}</span>
        <span><i className="is-todo" /> 미착수 {todo}</span>
        {unknown > 0 && <span><i className="is-unknown" /> 미확인 {unknown}</span>}
        <small>{scopeLabel}</small>
      </div>
    </section>
  )
}

function IssueTableCard({ data }: { data: Record<string, unknown> }) {
  const issues = Array.isArray(data.issues) ? (data.issues as Record<string, unknown>[]) : []
  if (issues.length === 0) return null
  const total = Number(data.total || issues.length)

  return (
    <section className="wv-aitask-chat__viz-card" aria-label="관련 Jira 작업 목록">
      <header className="wv-aitask-chat__viz-head">
        <strong>관련 Jira 작업 목록</strong>
        <small>{total > issues.length ? `${issues.length} / ${total}건 표시` : `${issues.length}건`}</small>
      </header>
      <div className="wv-aitask-chat__viz-table-wrap">
        <table className="wv-aitask-chat__viz-table">
          <thead>
            <tr>
              <th>이슈</th>
              <th>작업</th>
              <th>담당자</th>
              <th>상태</th>
            </tr>
          </thead>
          <tbody>
            {issues.map((row, idx) => {
              const key = String(row.key || '')
              const url = safeHttpUrl(row.url)
              const cat = String(row.statusCategory || '')
              const variant = cat === 'done' ? 'success' : cat === 'in_progress' ? 'info' : 'neutral'
              return (
                <tr key={key || idx}>
                  <td>
                    {url ? (
                      <a href={url} target="_blank" rel="noopener noreferrer">{key}</a>
                    ) : key}
                  </td>
                  <td>{String(row.title || '')}</td>
                  <td>{String(row.assignee || '미배정')}</td>
                  <td><AiStatusBadge label={String(row.status || '-')} variant={variant} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function EffortSummaryCard({ data }: { data: Record<string, unknown> }) {
  const orig = typeof data.original_estimate_hours === 'number' ? data.original_estimate_hours : null
  const rec = typeof data.recorded_hours === 'number' ? data.recorded_hours : null
  const rem = typeof data.remaining_estimate_hours === 'number' ? data.remaining_estimate_hours : null
  const md = typeof data.recorded_md === 'number' ? data.recorded_md : null
  const note = typeof data.note === 'string' ? data.note : null
  const isPartial = Boolean(data.isPartial)
  const hasWorklogs = data.has_worklogs !== false

  return (
    <section className="wv-aitask-chat__viz-card" aria-label="Jira 공수 요약">
      <header className="wv-aitask-chat__viz-head">
        <strong>Jira 공수 요약</strong>
        <span className="wv-aitask-chat__viz-metric">
          {rec !== null && `기록 ${rec}시간${md !== null ? ` (${md} MD)` : ''}`}
          {isPartial && <AiStatusBadge label="일부 조회·실패" variant="warning" />}
          {!isPartial && !hasWorklogs && <AiStatusBadge label="Worklog 미기록" variant="neutral" />}
        </span>
      </header>
      <div className="wv-aitask-chat__effort-grid">
        <div><span>최초 예상</span><strong>{orig !== null ? `${orig}시간` : '미설정'}</strong></div>
        <div><span>현재 기록</span><strong>{rec !== null ? `${rec}시간` : '기록 없음'}</strong></div>
        <div><span>잔여 예상</span><strong>{rem !== null ? `${rem}시간` : '미설정'}</strong></div>
      </div>
      {note && <p className="wv-aitask-chat__viz-note">{note}</p>}
    </section>
  )
}

function EffortBreakdownCard({ data }: { data: Record<string, unknown> }) {
  const byAssignee = (data.byAssignee && typeof data.byAssignee === 'object'
    ? data.byAssignee
    : {}) as Record<string, number>
  const entries = Object.entries(byAssignee).filter(([, v]) => typeof v === 'number' && v > 0)
  if (entries.length === 0) return null
  const maxVal = Math.max(...entries.map(([, v]) => v), 1)
  const hoursPerMd = Number(data.hoursPerMd || 8)

  return (
    <section className="wv-aitask-chat__viz-card" aria-label="담당자별 기록 공수">
      <header className="wv-aitask-chat__viz-head">
        <strong>담당자별 기록 공수</strong>
        <small>1MD = {hoursPerMd}시간 기준</small>
      </header>
      <div className="wv-aitask-chat__bar-list">
        {entries.map(([name, hrs]) => (
          <div key={name} className="wv-aitask-chat__bar-row">
            <span className="wv-aitask-chat__bar-label">{name}</span>
            <div className="wv-aitask-chat__bar-track">
              <span style={{ width: `${Math.max(4, (hrs / maxVal) * 100)}%` }} />
            </div>
            <strong className="wv-aitask-chat__bar-val">{hrs}시간</strong>
          </div>
        ))}
      </div>
    </section>
  )
}

function IssueTimelineCard({ data }: { data: Record<string, unknown> }) {
  const events = Array.isArray(data.events) ? (data.events as Record<string, unknown>[]) : []
  if (events.length === 0) return null
  const issueKey = String(data.issueKey || '')
  const note = typeof data.note === 'string' ? data.note : null

  return (
    <section className="wv-aitask-chat__viz-card" aria-label="Jira 상태 변경 이력">
      <header className="wv-aitask-chat__viz-head">
        <strong>{issueKey ? `${issueKey} 상태 변경 이력` : '상태 변경 이력'}</strong>
        {Boolean(data.reopened) && <AiStatusBadge label="재오픈 이력 있음" variant="warning" />}
      </header>
      <ul className="wv-aitask-chat__timeline-list">
        {events.slice(-8).map((ev, idx) => (
          <li key={idx}>
            <span>{String(ev.createdAt || '').slice(0, 10)}</span>
            <strong>{String(ev.fromValue || '-')} → {String(ev.toValue || '-')}</strong>
            {Boolean(ev.author) && <small>{String(ev.author)}</small>}
          </li>
        ))}
      </ul>
      {note && <p className="wv-aitask-chat__viz-note">{note}</p>}
    </section>
  )
}

export function ChatPresentationSection({ presentation }: { presentation?: ChatPresentationItem[] | null }) {
  if (!presentation || presentation.length === 0) return null
  return (
    <div className="wv-aitask-chat__viz-list">
      {presentation.map((item, idx) => {
        if (item.type === 'issue_progress') return <IssueProgressCard key={idx} data={item.data} />
        if (item.type === 'issue_table') return <IssueTableCard key={idx} data={item.data} />
        if (item.type === 'effort_summary') return <EffortSummaryCard key={idx} data={item.data} />
        if (item.type === 'effort_breakdown') return <EffortBreakdownCard key={idx} data={item.data} />
        if (item.type === 'issue_timeline') return <IssueTimelineCard key={idx} data={item.data} />
        return null
      })}
    </div>
  )
}
