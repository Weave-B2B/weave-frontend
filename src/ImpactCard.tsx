/* 영향 산정(Agent 3) 결과 — D에 동기화된 견적 라인. 실행·조회는 상세 화면(LiveRequestDetail)이 맡는다 */
import type * as workflow from './api/workflow'

const roleNames: Record<string, string> = { PM: '기획·PM', UX: '디자인', FE: '프론트엔드', BE: '백엔드', QA: 'QA' }
const resultText: Record<string, string> = {
  IMPACT_DRAFT_READY: '산정 초안이 준비됐어요. 공수와 금액을 검토하세요.',
  NOT_REQUIRED: '범위 밖 항목이 없어 추가 산정이 필요하지 않아요.',
  NEEDS_INPUT: '산정에 필요한 정보가 부족해요.',
}
const won = (value: number | null | undefined) => value == null ? '-' : `₩${Math.round(Number(value)).toLocaleString('ko-KR')}`

export function ImpactCard({ status, estimate, running, canRun, onRun, itemNumbers }: {
  status: workflow.ImpactStatusDto | null; estimate: workflow.EstimateSummaryDto | null; running: boolean; canRun: boolean
  onRun: () => void; itemNumbers: Map<string, number>
}) {
  const lines = estimate?.lines || []
  const roles = Object.entries(estimate?.mdByRole || {})
  const state = status?.analysisStatus
  const summary = running ? '추가 작업 공수와 비용을 산정하고 있어요.'
    : state === 'FAILED' ? `영향 산정에 실패했어요 (${status?.errorCode || '원인 미상'}).${status?.retryable ? ' 다시 시도할 수 있어요.' : ''}`
      : state === 'COMPLETED' ? resultText[status?.resultStatus || ''] || '산정이 끝났어요.'
        : '범위 분석을 확인한 뒤 범위 밖 항목의 추가 공수와 비용을 산정하세요.'

  return <section className="wv-ai-card wv-live-impact">
    <div className="wv-live-heading"><h2>영향 산정 <span>Agent 3</span></h2>
      <button type="button" className="wv-outline wv-live-small" disabled={!canRun || running} onClick={onRun}>{running ? '산정 중…' : state ? '다시 산정' : '영향 산정'}</button></div>
    <p className="wv-live-empty">{summary}</p>
    <p className="wv-muted">산정 대상은 PM 판단(없으면 AI 판정)이 ‘범위 밖’인 항목이에요.</p>

    {lines.length > 0 && <>
      <dl className="wv-live-impact-summary">
        <div><dt>추가 공수</dt><dd>{estimate?.totalMd == null ? '-' : `${Number(estimate.totalMd).toFixed(1)} MD`}</dd></div>
        <div><dt>판매 산정가</dt><dd>{won(estimate?.totalPrice)}</dd></div>
        <div><dt>원가 (내부)</dt><dd>{won(estimate?.totalCost)}</dd></div>
        <div><dt>마진 (내부)</dt><dd>{estimate?.margin == null ? '-' : `${(Number(estimate.margin) * 100).toFixed(1)}%`}</dd></div>
      </dl>
      {roles.length > 0 && <p className="wv-muted">{roles.map(([role, value]) => `${roleNames[role] || role} ${Number(value).toFixed(1)}`).join(' · ')} MD · VAT 별도</p>}
      <div className="wv-live-table"><table className="wv-effort-table">
        <thead><tr><th>작업</th><th>직군</th><th>공수 <small>MD</small></th><th>금액 <small>원</small></th><th>항목</th></tr></thead>
        <tbody>{lines.map((line) => <tr key={line.estimateLineId}>
          <td>{line.task}{line.assumptions && <small className="wv-live-assume">가정: {line.assumptions}</small>}</td>
          <td>{roleNames[line.jobRoleCode] || line.jobRoleCode}</td>
          <td>{Number(line.estimatedMd).toFixed(1)}</td>
          <td>{Math.round(Number(line.sellingAmount)).toLocaleString('ko-KR')}</td>
          <td>{(line.itemIds?.length ? line.itemIds : [line.requestItemId]).map((id) => itemNumbers.has(id) ? `R ${itemNumbers.get(id)}` : '-').join(', ')}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="wv-muted">원가·마진은 내부용이며 고객 문서에 들어가지 않아요.</p>
    </>}
  </section>
}
