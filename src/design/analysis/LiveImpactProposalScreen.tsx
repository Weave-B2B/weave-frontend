import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import * as workflow from '../../api/workflow'
import * as ea from '../../api/estimateAgreement'
import { createImpactEditor, isImpactRunning } from './impactEditor'
import '../design.css'
import './live-request.css'

function MdInput({ line, disabled, save }: { line: ea.EstimateLineResponse; disabled: boolean; save: (md: number) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = async () => {
    if (draft === null) return
    const md = Number(draft)
    if (draft.trim() && md !== line.estimatedMd) await save(md)
    setDraft(null)
  }
  return <input aria-label={`${line.task} 공수`} type="number" min="0" step="0.5"
    value={draft ?? line.estimatedMd} disabled={disabled || line.estimateStatus === 'CONFIRMED'}
    onChange={(event) => setDraft(event.target.value)} onBlur={() => { void commit() }}
    onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') setDraft(null) }} />
}

export function LiveImpactProposalScreen({
  projectId,
  requestId,
  requestTitle,
  onBack,
}: {
  projectId: string
  requestId: string
  requestTitle: string
  onBack: () => void
}) {
  const editor = useMemo(() => createImpactEditor({
    getRequest: (signal) => workflow.getRequest(projectId, requestId, signal).then((value) => ({ review: value.review })),
    getSummary: (id, signal) => ea.getEstimateSummary(id, signal),
    getStatus: (signal) => workflow.getImpactAnalysis(projectId, requestId, signal),
    run: () => workflow.requestImpactAnalysis(projectId, requestId),
    save: ea.updateEstimateLine,
  }), [projectId, requestId])
  const state = useSyncExternalStore(editor.subscribe, editor.getSnapshot, editor.getSnapshot)
  useEffect(() => editor.start(), [editor])
  const { lines, reviewId, impact, requesting, loading, notice, loadError, actionError, savingLineId } = state
  const running = requesting || isImpactRunning(impact?.analysisStatus)
  const editingDisabled = running || savingLineId !== null || state.refreshing || Boolean(loadError)
  const application = impact?.estimateApplicationStatus

  const rows = (lines || []).map((l) => ({
    id: l.estimateLineId,
    label: l.task,
    md: l.estimatedMd,
    rate: l.sellingRateSnapshot || 0,
    amount: l.sellingAmount,
  }))

  const result = {
    md: rows.reduce((sum, r) => sum + r.md, 0),
    cost: rows.reduce((sum, r) => sum + r.amount, 0),
    reserve: 0,
    get supply() { return this.cost + this.reserve },
    get vat() { return Math.round(this.supply * 0.1) },
    get total() { return this.supply + this.vat },
  }

  const won = (value: number) => value.toLocaleString('ko-KR')

  return (
    <main className="wv-ai-page">
      <div className="wv-ai-crumb" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={onBack}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0 6px 0 0', fontSize: '13px', color: 'var(--sub)' }}
            title="뒤로가기"
          >
            ←
          </button>
          <strong>{requestTitle}</strong>
          {impact?.analysisStatus && (
            <span style={{ fontSize: '11px', color: 'var(--sub)' }}>· 산정 상태: {impact.analysisStatus}</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => { void editor.run() }}
          disabled={editingDisabled || !reviewId || state.reviewStatus !== 'DRAFT'}
          style={{
            padding: '6px 12px',
            borderRadius: '6px',
            border: 'none',
            background: running ? '#94a3b8' : '#2563eb',
            color: '#fff',
            fontSize: '12px',
            fontWeight: 600,
            cursor: running ? 'not-allowed' : 'pointer',
          }}
        >
          {running ? '영향 산정 중…' : rows.length > 0 ? 'AI 재산정 실행' : 'AI 영향 산정 실행'}
        </button>
      </div>

      {loading && <p style={{ padding: '40px', textAlign: 'center', color: 'var(--sub)', fontSize: '11px' }}>산정 데이터를 불러오는 중입니다…</p>}
      {savingLineId && <p role="status">공수 수정을 저장하고 있습니다…</p>}
      {notice && <div className="live-notice" role="status" style={{ marginBottom: '10px', fontSize: '12px', color: '#1d4ed8' }}>{notice}</div>}
      {application?.startsWith('PRESERVED_') && <p role="status">AI의 새 산정 후보를 저장했습니다. 기존 {application === 'PRESERVED_CONFIRMED' ? '확정' : 'PM 수정'} 견적은 유지하며, 아래에는 기존 견적을 표시합니다.</p>}
      {application === 'APPLIED' && <p role="status">AI 산정 결과가 견적에 반영되었습니다.</p>}
      {impact?.analysisStatus === 'FAILED' && <p role="alert">영향 산정 실패: {impact.errorCode || '원인을 확인해 주세요.'}</p>}
      {actionError && <div className="live-error" role="alert">{actionError}</div>}
      {loadError && <div className="live-error" role="alert">{loadError}{lines !== null && <p>마지막으로 조회한 견적을 표시합니다. 최신 저장 상태는 다시 확인해 주세요.</p>}
        <button type="button" disabled={state.refreshing || requesting || savingLineId !== null} onClick={() => { void editor.refresh() }}>다시 조회</button></div>}

      {!loading && lines !== null && (
        <div className="wv-impact-layout">
          <section className="wv-ai-card wv-effort">
            <h2>
              추가 작업 공수(영향) <small>단위: MD (Man-Day, 1인 1일) · 공수는 입력 후 Enter 또는 다른 곳을 눌러 저장합니다.</small>
            </h2>
            <table className="wv-effort-table">
              <thead>
                <tr>
                  <th>내용</th>
                  <th>공수 <small>MD</small></th>
                  <th>단가 <small>원</small></th>
                  <th>금액 <small>원</small></th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', color: 'var(--soft)' }}>
                      등록된 작업 라인이 없습니다.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={row.id}>
                      <td>{row.label}</td>
                      <td>
                        <MdInput key={`${projectId}:${requestId}:${row.id}`} line={lines.find((line) => line.estimateLineId === row.id)!}
                          disabled={editingDisabled} save={(md) => editor.saveLine(row.id, md)} />
                      </td>
                      <td>{won(row.rate)}</td>
                      <td>{won(row.amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>

          <section className="wv-ai-card wv-summary">
            <h2>요약</h2>
            <dl>
              <div>
                <dt>추가 공수</dt>
                <dd>{result.md.toFixed(1)} MD</dd>
              </div>
              <div>
                <dt>추가 개발비</dt>
                <dd>₩{won(result.cost)}</dd>
              </div>
              <div>
                <dt>예비</dt>
                <dd>₩{won(result.reserve)}</dd>
              </div>
              <div>
                <dt>예상 공급가액</dt>
                <dd>₩{won(result.supply)}</dd>
              </div>
              <div>
                <dt>부가세</dt>
                <dd>₩{won(result.vat)}</dd>
              </div>
              <div className="total">
                <dt>총액</dt>
                <dd>₩{won(result.total)}</dd>
              </div>
            </dl>
          </section>
        </div>
      )}
    </main>
  )
}
