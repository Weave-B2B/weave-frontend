import { useState } from 'react'
import type { EstimateLineResponse, EstimationBasis } from '../agreements/api/estimateAgreement'
import type { WorkActivitySnapshotDto } from './api/workflow'

const legacyRule = /\s*\[(작업 유형별 임시 기준 · 적용 적합성 PM 확인 필요|테스트 공수 기준) [\w.+-]+:[\w.-]+\]\s*$/
const uuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-/i

export interface ParsedAssumptionDetail {
  summary: string | null
  rationale: string | null
  breakdown: {
    badges: string[]
    totalLabel: string | null
    items: { label: string; note?: string }[]
  } | null
}

/** 과업 가정 문자열에서 규칙 꼬리표·산정 근거·공수 내역을 제외한 핵심 가정 문장만 추출한다. */
export function extractAssumptionSummary(raw?: string | null): string | null {
  const original = raw?.trim() ?? ''
  if (!original) return null
  const match = original.match(legacyRule)
  const cleaned = match ? original.slice(0, match.index).trim() : original
  if (!cleaned) return null
  return parseAssumptionDetail(cleaned).summary
}

/** 과업 가정 문자열에서 전제 가정 · 산정 근거 · 공수 산출 내역을 분리한다. */
export function parseAssumptionDetail(raw: string): ParsedAssumptionDetail {
  const mark = '[공수 내역]'
  const markIdx = raw.indexOf(mark)
  const head = (markIdx >= 0 ? raw.slice(0, markIdx) : raw).trim()
  const tail = markIdx >= 0 ? raw.slice(markIdx + mark.length).trim() : ''

  let summary: string | null = head || null
  let rationale: string | null = null
  const rationaleMatch = head.match(/(?:\s*·\s*|\n)산정 근거:\s*/)
  if (rationaleMatch && rationaleMatch.index != null) {
    summary = head.slice(0, rationaleMatch.index).trim() || null
    rationale = head.slice(rationaleMatch.index + rationaleMatch[0].length).trim() || null
  } else if (head.startsWith('산정 근거:')) {
    summary = null
    rationale = head.slice('산정 근거:'.length).trim() || null
  }

  let breakdown: ParsedAssumptionDetail['breakdown'] = null
  if (markIdx >= 0 && tail) {
    const normalizedTail = tail.includes('\n') ? tail : tail.replace(/\s+-\s+/g, '\n- ')
    const lines = normalizedTail.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    const badges: string[] = []
    let totalLabel: string | null = null
    const items: { label: string; note?: string }[] = []

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      if (i === 0 && !line.startsWith('-')) {
        for (const token of line.split(/\s*·\s*/).map((part) => part.trim()).filter(Boolean)) {
          if (/^합계\s+/.test(token)) totalLabel = token
          else badges.push(token)
        }
        continue
      }
      const body = line.replace(/^-\s*/, '').trim()
      if (!body) continue
      const [mainPart, ...noteParts] = body.split(/\s*·\s*가정:\s*/)
      const label = mainPart.trim() || body
      const note = noteParts.join(' · 가정: ').trim() || undefined
      items.push({ label, note })
    }
    if (badges.length > 0 || totalLabel || items.length > 0) {
      breakdown = { badges, totalLabel, items }
    }
  }

  return { summary, rationale, breakdown }
}

function readLine(line: EstimateLineResponse, hoursPerMd: number) {
  const original = line.assumptions?.trim() ?? ''
  const match = original.match(legacyRule)
  const kind = line.effortRule?.kind ?? (match ? (match[1] === '테스트 공수 기준' ? 'matched_test' : 'general_test') : undefined)
  const assumption = match ? original.slice(0, match.index).trim() : original
  const roleLabel = line.jobRoleCode && !uuidLike.test(line.jobRoleCode) ? line.jobRoleCode : null
  const hours = Number.isFinite(line.estimatedMd) ? Math.round(line.estimatedMd * hoursPerMd * 100) / 100 : null
  const effortLabel = hours != null ? `${hours}h` : null
  return {
    id: line.estimateLineId,
    task: line.task,
    assumption,
    kind,
    roleLabel,
    effortLabel,
    edited: Boolean(line.estimateEditReason),
    parsed: assumption ? parseAssumptionDetail(assumption) : null,
  }
}

function labelAppliedAt(value?: string | null) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date)
}

export function EstimateBasisEvidence({ basis, lines, loading, requestNumber, reviewVersionNo, legacyRateVersionNo, workActivity, hoursPerMd = 8 }: {
  basis?: EstimationBasis | null
  lines: EstimateLineResponse[] | null
  loading: boolean
  requestNumber?: string
  reviewVersionNo?: number
  legacyRateVersionNo?: number
  workActivity?: WorkActivitySnapshotDto | null
  hoursPerMd?: number
}) {
  const [copyStatus, setCopyStatus] = useState('')
  const rows = (lines ?? []).map((line) => readLine(line, hoursPerMd))
  if (!lines?.length) {
    const message = loading ? '산정 근거를 불러오는 중입니다.'
      : lines ? '저장된 산정 근거가 없습니다.' : '현재 산정 근거를 확인할 수 없습니다.'
    return <p className="wv-final-impact__muted">{message}</p>
  }

  const temporary = rows.filter((line) => line.kind === 'general_test').length
  const matched = rows.filter((line) => line.kind === 'matched_test').length
  const details = rows.filter(({ assumption }) => assumption)
  const rates = basis?.rateCards ?? []
  const rateTitle = rates.length
    ? rates.map(({ versionNo }) => `v${versionNo}`).join(' · ')
    : !basis && legacyRateVersionNo != null ? `v${legacyRateVersionNo}` : null
  const rateDescription = rateTitle
    ? basis && !basis.rateCardsComplete ? '일부 과업의 단가표 버전 기록이 없습니다.'
      : rates.length > 1 ? '과업별로 서로 다른 단가표 버전이 적용됐습니다.' : '견적에 저장된 직군별 원가·청구 단가의 기준입니다.'
    : '적용된 단가표 버전 기록이 없습니다.'
  const shortRequest = requestNumber && requestNumber.length > 22 ? `${requestNumber.slice(0, 12)}…` : requestNumber
  const applied = labelAppliedAt(basis?.appliedAt)
  const review = basis?.reviewVersionNo ?? reviewVersionNo
  const reference = [basis?.baselineVersionNo != null && `기준선 v${basis.baselineVersionNo}`,
    review != null && `검토 v${review}`, shortRequest && `원문 ${shortRequest}`, applied && `${applied} 견적 반영`]
    .filter(Boolean).join(' · ')

  return <>
    <dl className="wv-final-impact__evidence">
      {temporary > 0 && <div><dt>적용 공수 기준 · 작업 유형별 임시 기준</dt>
        <dd>{temporary}개 과업에 적용했습니다. 적용 적합성은 PM 확인이 필요합니다.</dd></div>}
      {matched > 0 && <div><dt>적용 공수 기준 · 테스트 사례 기준</dt>
        <dd>{matched}개 과업에 적용했습니다.</dd></div>}
      <div><dt>적용 단가표{rateTitle && ` · 산정 기준 버전 ${rateTitle}`}</dt><dd>{rateDescription} 회사 표준과 프로젝트 특약의 버전은 단가표 설정에서 확인해 주세요.</dd></div>
      <div><dt>산정 기준</dt><dd>{reference || '저장된 산정 기준 기록이 없습니다.'}</dd></div>
    </dl>
    {workActivity && (
      <div style={{ marginTop: 12, padding: 12, background: 'var(--wv-color-bg-subtle, #f8f9fa)', borderRadius: 6, border: '1px solid #e5e7eb' }}>
        <h4 style={{ margin: '0 0 6px', fontSize: '13px' }}>참고한 작업 진행 자료 (Jira / GitHub)</h4>
        <p className="wv-final-impact__muted" style={{ fontSize: '11px', margin: '0 0 8px' }}>
          {workActivity.fetched_at ? `${workActivity.fetched_at} 기준 조회` : ''} · 계약 근거가 아닌 진행 상황 참고 자료입니다.
        </p>
        {((workActivity.issues && workActivity.issues.length > 0) || (workActivity.pull_requests && workActivity.pull_requests.length > 0)) ? (
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: '12px' }}>
            {(workActivity.issues ?? []).map((issue) => (
              <li key={issue.key} style={{ margin: '3px 0' }}>
                {issue.url ? <a href={issue.url} target="_blank" rel="noopener noreferrer"><code>{issue.key}</code></a> : <code>{issue.key}</code>}{' '}
                {issue.title}{' '}
                <span style={{ color: '#666' }}>({issue.status_category || issue.status}{issue.assignee ? ` · ${issue.assignee}` : ''}{issue.remaining_estimate_hours != null ? ` · 남은 ${issue.remaining_estimate_hours}시간` : ''})</span>
              </li>
            ))}
            {(workActivity.pull_requests ?? []).map((pr) => (
              <li key={`${pr.repo}-${pr.number}`} style={{ margin: '3px 0' }}>
                {pr.url ? <a href={pr.url} target="_blank" rel="noopener noreferrer"><code>{pr.repo}#{pr.number}</code></a> : <code>{pr.repo}#{pr.number}</code>}{' '}
                {pr.title}{' '}
                <span style={{ color: '#666' }}>
                  ({pr.state === 'merged' ? '병합됨' : pr.state === 'open' ? '진행 중' : '닫힘'}
                  {pr.author ? ` · ${pr.author}` : ''}
                  {pr.issue_keys && pr.issue_keys.length > 0 ? ` · ${pr.issue_keys.join(', ')}` : ''}
                  {pr.changed_files && pr.changed_files.length > 0 ? ` · 변경 파일 ${pr.changed_files.length}개` : ''})
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="wv-final-impact__muted" style={{ margin: 0, fontSize: '12px' }}>
            {workActivity.unavailable_reason || '관련 진행 자료를 찾지 못했습니다.'}
          </p>
        )}
      </div>
    )}
    <p className="wv-final-impact__muted">AI 산정은 제안입니다. 담당자가 수정한 공수와 직군이 우선합니다.</p>
    {(details.length > 0 || shortRequest !== requestNumber) && <details className="wv-final-impact__evidence-detail">
      <summary className="wv-final-impact__assumption-toggle">{details.length ? `작업별 가정 보기 (${details.length})` : '전체 요청 번호 보기'}</summary>
      {details.length > 0 && <ol className="wv-final-impact__assumption-list">
        {details.map((row, index) => (
          <li key={row.id} className="wv-final-impact__assumption-card">
            <div className="wv-final-impact__assumption-head">
              <div className="wv-final-impact__assumption-title-wrap">
                <span className="wv-final-impact__assumption-index">{String(index + 1).padStart(2, '0')}</span>
                <strong className="wv-final-impact__assumption-title">{row.task}</strong>
              </div>
              <div className="wv-final-impact__assumption-chips">
                {row.roleLabel && <span className="wv-final-impact__assumption-chip is-role">{row.roleLabel}</span>}
                {row.effortLabel && <span className="wv-final-impact__assumption-chip is-effort">{row.effortLabel}</span>}
                {row.kind === 'general_test' && <span className="wv-final-impact__assumption-chip is-warn">임시 기준</span>}
                {row.kind === 'matched_test' && <span className="wv-final-impact__assumption-chip is-info">테스트 기준</span>}
                {row.edited && <span className="wv-final-impact__assumption-chip">PM 수정</span>}
              </div>
            </div>
            {row.parsed && (row.parsed.summary || row.parsed.rationale) && (
              <div className="wv-final-impact__assumption-rows">
                {row.parsed.summary && (
                  <div className="wv-final-impact__assumption-row">
                    <span className="wv-final-impact__assumption-label">가정</span>
                    <p>{row.parsed.summary}</p>
                  </div>
                )}
                {row.parsed.rationale && (
                  <div className="wv-final-impact__assumption-row">
                    <span className="wv-final-impact__assumption-label is-rationale">근거</span>
                    <p>{row.parsed.rationale}</p>
                  </div>
                )}
              </div>
            )}
            {row.parsed?.breakdown && (
              <div className="wv-final-impact__assumption-breakdown">
                <div className="wv-final-impact__assumption-breakdown-head">
                  <div className="wv-final-impact__assumption-breakdown-meta">
                    <span className="wv-final-impact__assumption-breakdown-title">공수 산출 내역</span>
                    {row.parsed.breakdown.badges.map((badge) => (
                      <span key={badge} className="wv-final-impact__assumption-chip">{badge}</span>
                    ))}
                  </div>
                  {row.parsed.breakdown.totalLabel && (
                    <strong className="wv-final-impact__assumption-total">{row.parsed.breakdown.totalLabel}</strong>
                  )}
                </div>
                {row.parsed.breakdown.items.length > 0 && (
                  <ul className="wv-final-impact__assumption-breakdown-list">
                    {row.parsed.breakdown.items.map((item, itemIdx) => (
                      <li key={itemIdx}>
                        <span className="wv-final-impact__assumption-breakdown-item">{item.label}</span>
                        {item.note && <small className="wv-final-impact__assumption-breakdown-note">가정: {item.note}</small>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>}
      {requestNumber && shortRequest !== requestNumber && <div className="wv-final-impact__evidence-request">
        <code>{requestNumber}</code>
        <button type="button" onClick={async () => {
          try {
            await navigator.clipboard.writeText(requestNumber)
            setCopyStatus('요청 번호를 복사했습니다.')
          } catch {
            setCopyStatus('전체 요청 번호를 선택해 복사해 주세요.')
          }
        }}>요청 번호 복사</button>
      </div>}
      {copyStatus && <small role="status">{copyStatus}</small>}
    </details>}
  </>
}
