import { useState } from 'react'
import type { EstimateLineResponse, EstimationBasis } from '../agreements/api/estimateAgreement'
import type { WorkActivitySnapshotDto } from './api/workflow'

const legacyRule = /\s*\[(작업 유형별 임시 기준 · 적용 적합성 PM 확인 필요|테스트 공수 기준) [\w.+-]+:[\w.-]+\]\s*$/

function readLine(line: EstimateLineResponse) {
  const original = line.assumptions?.trim() ?? ''
  const match = original.match(legacyRule)
  const kind = line.effortRule?.kind ?? (match ? (match[1] === '테스트 공수 기준' ? 'matched_test' : 'general_test') : undefined)
  return { id: line.estimateLineId, task: line.task, assumption: match ? original.slice(0, match.index).trim() : original, kind }
}

function labelAppliedAt(value?: string | null) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date)
}

export function EstimateBasisEvidence({ basis, lines, loading, requestNumber, reviewVersionNo, legacyRateVersionNo, workActivity }: {
  basis?: EstimationBasis | null
  lines: EstimateLineResponse[] | null
  loading: boolean
  requestNumber?: string
  reviewVersionNo?: number
  legacyRateVersionNo?: number
  workActivity?: WorkActivitySnapshotDto | null
}) {
  const [copyStatus, setCopyStatus] = useState('')
  const rows = (lines ?? []).map(readLine)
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
      <div><dt>유사 실적 참조</dt><dd>현재 견적에 연결된 검증된 실적 자료가 없습니다.</dd></div>
      <div><dt>적용 템플릿</dt><dd>{temporary || matched ? '작업 유형별 공수 기준 적용 · 아래 세부 가정 참조' : '별도 템플릿 기록 없음'}</dd></div>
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
      <summary>{details.length ? `작업별 가정 보기 (${details.length})` : '전체 요청 번호 보기'}</summary>
      {details.length > 0 && <dl className="wv-final-impact__evidence">
        {details.map((row) => <div key={row.id}><dt>{row.task}</dt><dd>{row.assumption}</dd></div>)}
      </dl>}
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
