import { useState } from 'react'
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

function GithubActivitySummaryCard({ data }: { data: Record<string, unknown> }) {
  const prCount = Number(data.pullRequestCount || 0)
  const commitCount = Number(data.commitCount || 0)
  const repoCount = Number(data.repositoryCount || 0)
  if (!prCount && !commitCount && !repoCount) return null
  const merged = Number(data.mergedCount || 0)
  const open = Number(data.openCount || 0)
  const contributors = Number(data.contributorCount || 0)
  const activeDays = Number(data.activeDaysCount || 0)
  const isPartial = Boolean(data.truncated)

  return (
    <section className="wv-aitask-chat__viz-card" aria-label="GitHub 개발 활동 요약">
      <header className="wv-aitask-chat__viz-head">
        <strong>GitHub 개발 활동 요약</strong>
        {isPartial && <AiStatusBadge label="일부 조회 기준" variant="warning" />}
      </header>
      <div className="wv-aitask-chat__viz-grid">
        <div><span>저장소</span><strong>{repoCount}개</strong></div>
        <div><span>PR (병합/열림)</span><strong>{prCount}건 ({merged}/{open})</strong></div>
        <div><span>Commit</span><strong>{commitCount}건</strong></div>
        <div><span>참여자 / 활동일</span><strong>{contributors}명 / {activeDays}일</strong></div>
      </div>
    </section>
  )
}

function GithubPrTableCard({ data }: { data: Record<string, unknown> }) {
  const [showAll, setShowAll] = useState(false)
  const prs = Array.isArray(data.pullRequests) ? (data.pullRequests as Record<string, unknown>[]) : []
  if (!prs.length) return null
  const total = Number(data.total || prs.length)
  const visiblePrs = showAll ? prs : prs.slice(0, 4)
  const hiddenCount = Math.max(0, prs.length - visiblePrs.length)

  return (
    <section className="wv-aitask-chat__viz-card" aria-label="관련 GitHub PR 목록">
      <header className="wv-aitask-chat__viz-head">
        <strong>관련 GitHub PR 목록</strong>
        <small>{total > visiblePrs.length ? `${visiblePrs.length} / ${total}건 표시` : `${prs.length}건`}</small>
      </header>
      <div className="wv-aitask-chat__viz-table-wrap">
        <table className="wv-aitask-chat__viz-table">
          <thead>
            <tr>
              <th>PR</th>
              <th>제목</th>
              <th>작성자</th>
              <th>상태</th>
            </tr>
          </thead>
          <tbody>
            {visiblePrs.map((row, idx) => {
              const ref = String(row.ref || `#${row.number || ''}`)
              const url = safeHttpUrl(row.url)
              const st = String(row.state || 'open')
              const variant = st === 'merged' ? 'success' : st === 'open' ? 'info' : 'neutral'
              return (
                <tr key={idx}>
                  <td>{url ? <a href={url} target="_blank" rel="noopener noreferrer">{ref}</a> : ref}</td>
                  <td>{String(row.title || '')}</td>
                  <td>{String(row.author || '-')}</td>
                  <td><AiStatusBadge label={st} variant={variant} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {prs.length > 4 && (
        <div style={{ marginTop: 8 }}>
          <button type="button" className="wv-aitask__btn is-secondary" onClick={() => setShowAll((prev) => !prev)}>
            {showAll ? '접기' : `더 보기 (+${hiddenCount}건)`}
          </button>
        </div>
      )}
    </section>
  )
}

function GithubPrProgressCard({ data }: { data: Record<string, unknown> }) {
  const total = Number(data.total || 0)
  if (!Number.isFinite(total) || total <= 0) return null
  const merged = Number(data.merged || 0)
  const open = Number(data.open || 0)
  const closed = Number(data.closed || 0)
  const isPartial = Boolean(data.truncated)
  const byRepo = (data.byRepository && typeof data.byRepository === 'object')
    ? Object.entries(data.byRepository as Record<string, Record<string, number>>)
    : []

  return (
    <section className="wv-aitask-chat__viz-card" aria-label="저장소별 PR 진행 현황">
      <header className="wv-aitask-chat__viz-head">
        <strong>GitHub PR 진행 현황</strong>
        <span className="wv-aitask-chat__viz-metric">
          병합 {merged} / {total}건
          {isPartial && <AiStatusBadge label="일부 조회 기준" variant="warning" />}
        </span>
      </header>
      <div className="wv-aitask-chat__stacked-bar" role="img" aria-label={`병합 ${merged}건, 진행 ${open}건, 미병합 닫힘 ${closed}건`}>
        {merged > 0 && <span className="is-done" style={{ width: `${(merged / total) * 100}%` }} />}
        {open > 0 && <span className="is-in-progress" style={{ width: `${(open / total) * 100}%` }} />}
        {closed > 0 && <span className="is-unknown" style={{ width: `${(closed / total) * 100}%` }} />}
      </div>
      {byRepo.length > 0 && (
        <div className="wv-aitask-chat__viz-bars">
          {byRepo.map(([repo, counts]) => (
            <div key={repo} className="wv-aitask-chat__viz-bar-row">
              <span>{repo}</span>
              <small>병합 {counts.merged || 0} · 열림 {counts.open || 0}</small>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function GithubCommitTimelineCard({ data }: { data: Record<string, unknown> }) {
  const [showAll, setShowAll] = useState(false)
  const commits = Array.isArray(data.commits) ? (data.commits as Record<string, unknown>[]) : []
  if (!commits.length) return null
  const visibleCommits = showAll ? commits.slice(0, 12) : commits.slice(0, 4)
  const hiddenCount = Math.max(0, Math.min(commits.length, 12) - visibleCommits.length)
  return (
    <section className="wv-aitask-chat__viz-card" aria-label="GitHub Commit 타임라인">
      <header className="wv-aitask-chat__viz-head">
        <strong>최근 Commit 타임라인</strong>
        <small>{Number(data.total || commits.length)}건</small>
      </header>
      <ul className="wv-aitask-chat__timeline-list">
        {visibleCommits.map((c, idx) => {
          const url = safeHttpUrl(c.url)
          const ref = String(c.ref || '')
          return (
            <li key={idx}>
              <span>{String(c.authoredAt || '').slice(0, 10) || '-'}</span>
              <strong>{url ? <a href={url} target="_blank" rel="noopener noreferrer">{ref}</a> : ref} · {String(c.message || '')}</strong>
              {Boolean(c.author) && <small>{String(c.author)}</small>}
            </li>
          )
        })}
      </ul>
      {commits.length > 4 && (
        <div style={{ marginTop: 8 }}>
          <button type="button" className="wv-aitask__btn is-secondary" onClick={() => setShowAll((prev) => !prev)}>
            {showAll ? '접기' : `더 보기 (+${hiddenCount}건)`}
          </button>
        </div>
      )}
    </section>
  )
}

function GithubChangeFootprintCard({ data }: { data: Record<string, unknown> }) {
  const fileCount = Number(data.changedFileCount || 0)
  const areas = (data.workAreas && typeof data.workAreas === 'object')
    ? Object.entries(data.workAreas as Record<string, number>)
    : []
  if (!fileCount && !areas.length) return null
  return (
    <section className="wv-aitask-chat__viz-card" aria-label="변경 영향 범위">
      <header className="wv-aitask-chat__viz-head">
        <strong>코드 변경 영향 범위</strong>
        <small>파일 {fileCount}개 · +{Number(data.additions || 0)} / -{Number(data.deletions || 0)}</small>
      </header>
      {areas.length > 0 && (
        <div className="wv-aitask-chat__viz-bars">
          {areas.map(([area, count]) => (
            <div key={area} className="wv-aitask-chat__viz-bar-row">
              <span>{area}</span>
              <small>{count}개 파일</small>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function GithubContributorActivityCard({ data }: { data: Record<string, unknown> }) {
  const contributors = Array.isArray(data.contributors) ? (data.contributors as Record<string, unknown>[]) : []
  if (!contributors.length) return null
  const maxVal = Math.max(1, ...contributors.map(c => Number(c.commits || 0) + Number(c.pull_requests || 0)))
  return (
    <section className="wv-aitask-chat__viz-card" aria-label="참여자별 GitHub 활동">
      <header className="wv-aitask-chat__viz-head">
        <strong>참여자별 GitHub 개발 활동</strong>
        <small>활동일 {Number(data.activeDaysCount || 0)}일 (실제 공수 아님)</small>
      </header>
      <div className="wv-aitask-chat__viz-bars">
        {contributors.slice(0, 8).map((c, idx) => {
          const commits = Number(c.commits || 0)
          const prs = Number(c.pull_requests || 0)
          const pct = Math.min(100, Math.round(((commits + prs) / maxVal) * 100))
          return (
            <div key={idx} className="wv-aitask-chat__viz-bar-row">
              <span>{String(c.author || '-')}</span>
              <div className="wv-aitask-chat__viz-bar-track"><i style={{ width: `${pct}%` }} /></div>
              <small>PR {prs} · Commit {commits}</small>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function CombinedFeatureActivityCard({ data }: { data: Record<string, unknown> }) {
  const jiraCount = Number(data.jira_issue_count || 0)
  const prCount = Number(data.pull_request_count || 0)
  const merged = Number(data.merged_pr_count || 0)
  const open = Number(data.open_pr_count || 0)
  const commits = Number(data.commit_count || 0)
  const effortHours = data.recorded_effort_hours != null ? Number(data.recorded_effort_hours) : null
  const effortMd = data.recorded_effort_md != null ? Number(data.recorded_effort_md) : null
  if (!jiraCount && !prCount && !commits) return null

  return (
    <section className="wv-aitask-chat__viz-card" aria-label="Jira · GitHub 통합 개발 활동">
      <header className="wv-aitask-chat__viz-head">
        <strong>Jira · GitHub 통합 개발 활동</strong>
        {Boolean(data.truncated) && <AiStatusBadge label="일부 조회 기준" variant="warning" />}
      </header>
      <div className="wv-aitask-chat__viz-grid">
        <div><span>Jira 이슈</span><strong>{jiraCount}건</strong></div>
        <div><span>GitHub PR (병합/미병합)</span><strong>{prCount}건 ({merged}/{open})</strong></div>
        <div><span>관련 Commit</span><strong>{commits}건</strong></div>
        <div><span>Jira 기록 공수</span><strong>{effortHours != null ? `${effortHours}h (${effortMd}MD)` : '미기록'}</strong></div>
      </div>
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
        if (item.type === 'github_activity_summary') return <GithubActivitySummaryCard key={idx} data={item.data} />
        if (item.type === 'github_pr_table') return <GithubPrTableCard key={idx} data={item.data} />
        if (item.type === 'github_pr_progress') return <GithubPrProgressCard key={idx} data={item.data} />
        if (item.type === 'github_commit_timeline') return <GithubCommitTimelineCard key={idx} data={item.data} />
        if (item.type === 'github_change_footprint') return <GithubChangeFootprintCard key={idx} data={item.data} />
        if (item.type === 'github_contributor_activity') return <GithubContributorActivityCard key={idx} data={item.data} />
        if (item.type === 'combined_feature_activity') return <CombinedFeatureActivityCard key={idx} data={item.data} />
        return null
      })}
    </div>
  )
}
