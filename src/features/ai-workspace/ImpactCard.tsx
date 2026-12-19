/* 영향 산정(Agent 3) 결과 — D에 동기화된 견적 라인. 실행·조회는 상세 화면(LiveRequestDetail)이 맡는다 */
import * as workflow from './api/workflow'

const roleNames: Record<string, string> = { PM: '기획·PM', UX: '디자인', FE: '프론트엔드', BE: '백엔드', QA: 'QA' }
const resultText: Record<string, string> = {
  IMPACT_DRAFT_READY: '계약 범위 밖 요청에 대한 추가 작업 및 비용입니다.',
  NEEDS_INPUT: '산정에 필요한 정보가 부족합니다.',
}
const won = (value: number | null | undefined) => value == null ? '-' : `₩${Math.round(Number(value)).toLocaleString('ko-KR')}`
const cleanAssumption = (value: string | null) => value?.replace(/\s*\[(?:테스트 공수 기준|작업 유형별 임시 기준)[^\]]*\]/g, '').trim() || null

export function ImpactCard({ status, estimate, stale, running, canRun, onRun, onEdit, itemNumbers, orchestration, onConvertConditional, converting }: {
  status: workflow.ImpactStatusDto | null; estimate: workflow.EstimateSummaryDto | null; stale: boolean; running: boolean; canRun: boolean
  onRun: () => void; onEdit?: () => void; itemNumbers: Map<string, number>
  orchestration?: workflow.OrchestrationView | null
  onConvertConditional?: (itemIds: string[]) => void
  converting?: boolean
}) {
  const lines = estimate?.lines || []
  const roles = Object.entries(estimate?.mdByRole || {})
  const effectiveResultStatus = workflow.resolveEffectiveImpactResultStatus(status, orchestration)
  const conditionalItemIds = workflow.findConditionalOutOfScopeItemIds(orchestration)
  const state = status?.analysisStatus ?? (effectiveResultStatus ? 'COMPLETED' : undefined)
  const showConditionalSwitch = !running && !converting && !stale
    && effectiveResultStatus === 'NOT_REQUIRED'
    && conditionalItemIds.length > 0
    && lines.length === 0
    && !!onConvertConditional
  const notRequiredSummary = effectiveResultStatus === 'NOT_REQUIRED'
    ? workflow.notRequiredEstimateMessage(
        workflow.resolveNotRequiredEstimateReason(orchestration, {
          hasConditionalSwitch: conditionalItemIds.length > 0 && lines.length === 0,
        }),
        { actionAvailable: showConditionalSwitch },
      )
    : null
  const summary = running ? '영향 산정을 진행하고 있습니다.'
    : state === 'FAILED' ? `영향 산정에 실패했습니다.${status?.retryable ? ' 다시 시도해 주십시오.' : ''}`
      : (state === 'COMPLETED' || effectiveResultStatus)
        ? notRequiredSummary || resultText[effectiveResultStatus || ''] || '계약 범위 밖 요청에 대한 추가 작업 및 비용입니다.'
        : '계약 범위 밖 요청에 대한 추가 작업 및 비용을 산정합니다.'

  return <section className="wv-ai-card wv-live-impact">
    <div className="wv-live-heading"><h2>영향 산정</h2>
      <div style={{ display: 'flex', gap: '8px' }}>
        {onEdit && (lines.length > 0 || state === 'COMPLETED') && <button type="button" className="wv-outline wv-live-small wv-live-pastel-btn" disabled={running} onClick={onEdit}>공수 편집</button>}
        <button type="button" className="wv-outline wv-live-small" disabled={!canRun || running} onClick={onRun}>{running ? '산정 중…' : state ? '재산정' : '산정'}</button>
      </div></div>
    {stale && !running && <p className="wv-live-stale">근거 검색 및 판단 결과가 변경되어 이전 결과입니다. 재산정이 필요합니다.</p>}
    <p className="wv-live-empty">{summary}</p>
    {showConditionalSwitch && (
      <div style={{ marginTop: '8px' }}>
        <button
          type="button"
          className="wv-outline wv-live-small"
          disabled={!canRun || converting}
          onClick={() => onConvertConditional(conditionalItemIds)}
        >
          {converting ? '산정 전환 중…' : '별도 유상 건으로 공수·비용 산정 실행'}
        </button>
      </div>
    )}

    {lines.length > 0 && <>
      <dl className="wv-live-impact-summary">
        <div><dt>추가 공수</dt><dd>{estimate?.totalMd == null ? '-' : `${Number(estimate.totalMd).toFixed(1)} MD`}</dd></div>
        <div><dt>예상 금액 (VAT 별도)</dt><dd>{won(estimate?.totalPrice)}</dd></div>
        <div><dt>원가</dt><dd>{won(estimate?.totalCost)}</dd></div>
        <div><dt>마진</dt><dd>{estimate?.margin == null ? '-' : `${(Number(estimate.margin) * 100).toFixed(1)}%`}</dd></div>
      </dl>
      {roles.length > 0 && <p className="wv-muted">{roles.map(([role, value]) => `${roleNames[role] || role} ${Number(value).toFixed(1)}`).join(' · ')} MD · VAT 별도</p>}
      <div className="wv-live-table"><table className="wv-effort-table">
        <thead><tr><th>작업</th><th>직군</th><th>공수 <small>MD</small></th><th>금액 <small>원</small></th><th>항목</th></tr></thead>
        <tbody>{lines.map((line) => {
          const assumption = cleanAssumption(line.assumptions)
          return <tr key={line.estimateLineId}>
          <td>{line.task}{assumption && <small className="wv-live-assume">가정: {assumption}</small>}</td>
          <td>{roleNames[line.jobRoleCode] || line.jobRoleCode}</td>
          <td>{Number(line.estimatedMd).toFixed(1)}</td>
          <td>{Math.round(Number(line.sellingAmount)).toLocaleString('ko-KR')}</td>
          <td>{(line.itemIds?.length ? line.itemIds : [line.requestItemId]).map((id) => itemNumbers.has(id) ? `R ${itemNumbers.get(id)}` : '-').join(', ')}</td>
        </tr>})}</tbody>
      </table></div>
      <p className="wv-muted">원가 및 마진은 내부 검토용이며 고객에게 공개되지 않습니다.</p>
    </>}
  </section>
}
