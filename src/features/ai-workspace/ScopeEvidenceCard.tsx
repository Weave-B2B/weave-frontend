/* 범위 분석(Agent 2) 결과 — 선택한 요청 항목의 판정·계약 근거와 PM 판단 확정 */
import { useEffect, useState } from 'react'
import { errorMessage } from '../../shared/api/client'
import * as workflow from './api/workflow'

export const scopeLabels: Record<workflow.ScopeLabel, string> = { IN_SCOPE: '범위 내', OUT_OF_SCOPE: '범위 밖 가능성', UNCLEAR: '판단 보류', APPROVED_CHANGE: '범위 내 · 변경합의' }   // AI 판정
const pmScopes = [{ value: 'IN_SCOPE', label: '범위 내' }, { value: 'UNCLEAR', label: '판단 보류' }, { value: 'OUT_OF_SCOPE', label: '범위 밖' }] as const   // PM 확정
const evidenceLevels: Record<string, string> = { strong: '근거 충분', medium: '근거 보통', none: '근거 없음', interpretation_needed: '해석 필요' }

export function ScopeTag({ label }: { label: workflow.ScopeLabel | null | undefined }) {
  if (!label) return <small className="wv-live-tag">분석 전</small>
  return <small className={`wv-live-tag wv-live-scope ${label.toLowerCase()}`}>{scopeLabels[label]}</small>
}

function sourceText(source: workflow.EvidenceSourceDto | null) {
  if (!source) return '출처 위치를 확인할 수 없습니다'
  return [source.documentTitle, `v${source.documentVersionNo}`, source.pageNumber != null ? `${source.pageNumber}p` : null, source.paragraphRef].filter(Boolean).join(' · ')
}

export function ScopeEvidenceCard({ projectId, itemNo, itemText, result, onSaved, stale, running, canRun, onRun }: { projectId: string; itemNo: number; itemText: string; result: workflow.ScopeItemDto; onSaved: (message: string) => void; stale: boolean; running: boolean; canRun: boolean; onRun: () => void }) {
  const [history, setHistory] = useState<workflow.JudgmentHistoryDto | null>(null)
  const [scope, setScope] = useState<string>('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    workflow.getJudgments(projectId, result.requestItemId, controller.signal)
      .then((value) => { if (!controller.signal.aborted) setHistory(value) })
      .catch((reason) => { if (!controller.signal.aborted) setError(errorMessage(reason)) })
    return () => controller.abort()
  }, [projectId, result.requestItemId, reload])

  const current = history?.judgments[0]
  const evidences = result.evidences.filter((evidence) => !evidence.excluded)
  const notes = [...(result.missingInfo || []).map((text) => `부족한 정보: ${text}`), ...(result.uncertainties || []).map((text) => `불확실: ${text}`)]
  const submit = async () => {
    setBusy(true); setError('')
    try {
      await workflow.saveJudgment(projectId, result.requestItemId, scope, reason.trim() || null, evidences.map((evidence) => evidence.itemEvidenceId))
      setScope(''); setReason(''); setReload((value) => value + 1)
      onSaved(`R ${itemNo} 범위 판단을 확정했습니다.`)
    } catch (reason) { setError(errorMessage(reason)) } finally { setBusy(false) }
  }

  return <section className="wv-ai-card wv-live-evidence">
    <div className="wv-live-heading"><h2>근거 검색 및 판단 <span>R {itemNo}</span> <ScopeTag label={result.label} /></h2>
      <button type="button" className="wv-outline wv-live-small" disabled={!canRun || running} onClick={onRun}>{running ? '검색 중…' : '재검색'}</button></div>
    {stale && <p className="wv-live-stale">항목이 변경되어 이전 결과입니다. 재검색이 필요합니다.</p>}
    <p className="wv-live-evidence-item">{itemText}</p>
    {result.rationale && <><h3>AI 판단 이유</h3><p>{result.rationale}</p></>}
    {result.evidenceLevel && <small className="wv-muted">{evidenceLevels[result.evidenceLevel] || result.evidenceLevel}</small>}

    <h3>근거 {evidences.length}</h3>
    {evidences.length ? evidences.map((evidence) => <div className="wv-evidence" key={evidence.itemEvidenceId}>
      <small>{sourceText(evidence.source)}{evidence.locationVerified === false && ' · 위치 확인 필요'}</small>
      <strong>{evidence.quote}</strong>
    </div>) : <p className="wv-live-empty">연결된 계약 근거가 없습니다.</p>}
    {result.approvedChangeRef && <p className="wv-muted">변경 합의서: {result.approvedChangeRef}</p>}
    {notes.length > 0 && <><h3>확인이 필요한 점</h3><ul className="wv-live-notes">{notes.map((note) => <li key={note}>{note}</li>)}</ul></>}

    <h3>PM 판단</h3>
    {current && <p className="wv-live-current">현재 확정: <b>{pmScopes.find((o) => o.value === current.scopeStatus)?.label ?? scopeLabels[current.scopeStatus]}</b>{current.judgmentReason && ` — ${current.judgmentReason}`}</p>}
    <form className="wv-live-judge-form" onSubmit={(event) => { event.preventDefault(); if (scope) void submit() }}>
      <div className="wv-proposal-actions wv-live-scopes">{pmScopes.map((option) => <button key={option.value} type="button" aria-pressed={scope === option.value} className={scope === option.value ? 'wv-black on' : 'wv-outline'} disabled={busy} onClick={() => setScope(option.value)}>{option.label}</button>)}</div>
      <textarea aria-label="판단 사유" placeholder="판단 사유 (선택)" rows={2} value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} />
      <button type="submit" className="wv-black wv-live-small" disabled={busy || !scope}>{current ? '판단 다시 확정' : '판단 확정'}</button>
    </form>
    {error && <p className="wv-live-error" role="alert">{error}</p>}
  </section>
}
