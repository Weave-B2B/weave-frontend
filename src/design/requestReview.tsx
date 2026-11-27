/* Figma "요청 / 원문 검토" — 요청 하나의 원문·요청 항목·추가 확인·계약 근거·AI 상세 검토를 한 화면에서 본다 */
import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Link } from 'lucide-react'
import type { ChangeRequest } from './core'
import { StatusBadge, analysisBadge, type BadgeTone } from './projectRequests'
import { getFileDownloadUrl, getJudgments, getRequest, getScopeAnalysis, type ReviewDto, type ScopeAnalysisDto, type SourceDto } from '../api/workflow'

type Judgment = 'IN_SCOPE' | 'OUT_OF_SCOPE' | 'UNCLEAR'
type Loaded = { sources: SourceDto[]; review: ReviewDto | null; scope: ScopeAnalysisDto | null; judgments: Record<string, Judgment | undefined>; needsReanalysis: boolean }
type Row = { key: string; label: string; content: string; quote: string; badge: { label: string; tone: BadgeTone } }

const RUNNING = ['QUEUED', 'PENDING', 'RUNNING', 'IN_PROGRESS']
const judgmentBadge: Record<Judgment, { label: string; tone: BadgeTone }> = {
  IN_SCOPE: { label: '범위 내', tone: 'success' }, OUT_OF_SCOPE: { label: '범위 밖', tone: 'warn' }, UNCLEAR: { label: '판단 보류', tone: 'warn' },
}
const aiLabel: Record<string, string> = { IN_SCOPE: '범위 내', OUT_OF_SCOPE: '범위 밖 가능성', UNCLEAR: '판단 보류', APPROVED_CHANGE: '승인된 변경' }
const ymd = (value?: string | null) => value ? value.slice(0, 10).replace(/-/g, '.') : null
const fileSize = (bytes: number | null) => bytes === null ? '' : bytes < 1024 * 1024 ? ` · ${Math.max(1, Math.round(bytes / 1024))} KB` : ` · ${(bytes / 1024 / 1024).toFixed(1)} MB`
const quoteOf = (text: string, start: number | null, end: number | null) => {
  if (start === null || end === null || end <= start) return null
  const value = text.slice(start, end).trim()
  return value ? `“${value.length > 40 ? `${value.slice(0, 40)}…` : value}”` : null
}

/** 실제 연동: 요청 상세(원문·첨부) → 검토 버전(항목·질문) → 범위 분석 → 항목별 최신 판단 */
async function load(projectId: string, requestId: string, signal: AbortSignal): Promise<Loaded> {
  const [{ value, review }, scope] = await Promise.all([getRequest(projectId, requestId, signal), getScopeAnalysis(projectId, requestId, signal).catch(() => null)])
  const judgments: Loaded['judgments'] = {}
  await Promise.all((review?.items || []).map((item) => getJudgments(projectId, item.requestItemId, signal)
    .then((history) => { judgments[item.requestItemId] = history.judgments.reduce<typeof history.judgments[number] | null>((latest, next) => !latest || next.version > latest.version ? next : latest, null)?.scopeStatus })
    .catch(() => undefined)))
  return { sources: value.sources, review, scope, judgments, needsReanalysis: !!(value as { needsReanalysis?: boolean | null }).needsReanalysis }
}

export function RequestReview({ request, live, projectId, projectName, client, position, onBack, onMove, onAnalyze, statusLabel }: {
  request: ChangeRequest; live: boolean; projectId: string; projectName: string; client: string
  position: { index: number; total: number }; onBack: () => void; onMove: (step: -1 | 1) => void; onAnalyze: () => void; statusLabel: (code?: string) => string
}) {
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    setData(null); setError(false)
    if (!live) return
    const controller = new AbortController()
    load(projectId, request.id, controller.signal).then(setData).catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [live, projectId, request.id])

  const loading = live && !data && !error
  const sources = data?.sources || []
  const original = sources.map((source) => source.originalText).filter(Boolean).join('\n\n')
  const first = sources[0]
  const attachment = sources.flatMap((source) => source.attachments || [])[0]
  const analysis = data?.scope?.analysis?.analysisStatus ?? data?.scope?.latestStatus ?? request.analysis ?? null
  const running = !!analysis && RUNNING.includes(analysis)
  const completed = analysis === 'COMPLETED'
  const ai = analysisBadge(analysis)
  const missingText = live && !loading && !original

  // 요청 항목: 실제 연동은 검토 버전 항목, 데모는 요청에 딸린 예시 항목
  const rows: Row[] = live ? (data?.review?.items || []).map((item, index) => {
    const source = sources.find((value) => value.requestSourceId === item.requestSourceId) || first
    const judged = data?.judgments[item.requestItemId]
    return {
      key: item.requestItemId, label: `R-${index + 1}`, content: item.content,
      quote: missingText ? '원문 삭제 · 인용 확인 불가' : quoteOf(source?.originalText || '', item.sourceStart, item.sourceEnd) || '원문에 명시 없음',
      badge: judged ? judgmentBadge[judged] : running ? { label: 'AI 분석 중', tone: 'ai' } : { label: '미확정', tone: 'neutral' },
    }
  }) : request.items.map((item, index) => ({
    key: item.title, label: `R-${index + 1}`, content: item.title.replace(/^R\d+\.\s*/, ''), quote: '원문에 명시 없음',
    badge: { label: item.scope, tone: item.scope === '범위 내' ? 'success' : item.scope === '범위 외' ? 'warn' : 'neutral' },
  }))

  // 추가 확인: 열린 질문 + AI가 적은 부족한 정보
  const checks = [...new Set([
    ...(data?.review?.questions || []).filter((question) => !question.retired && !question.answer).map((question) => question.question),
    ...(data?.scope?.items || []).flatMap((item) => item.missingInfo || []),
    ...(missingText ? ['원문이 필요하면 고객에게 다시 요청해야 합니다.'] : []),
    ...(!completed && rows.length ? ['항목별 범위 판단은 AI 분석과 담당자 검토 후 진행합니다.'] : []),
  ])]
  const evidence = (data?.scope?.items || []).flatMap((item) => item.evidences.filter((value) => !value.excluded))[0]
  const counts = (data?.scope?.items || []).reduce<Record<string, number>>((sum, item) => item.label ? { ...sum, [item.label]: (sum[item.label] || 0) + 1 } : sum, {})
  const aiResult = !analysis ? '아직 AI 분석 결과가 없습니다.' : running ? '분석 중입니다.' : analysis === 'FAILED' ? '분석에 실패했습니다.'
    : Object.entries(counts).map(([label, count]) => `${aiLabel[label] || label} ${count}건`).join(' · ') || '결과 항목이 없습니다.'

  const openFile = () => {
    if (!attachment) return
    void getFileDownloadUrl(projectId, attachment.fileObjectId, 'attachment').then((value) => window.open(value.downloadUrl, '_blank', 'noopener')).catch(() => undefined)
  }

  return <section className="wv-rv" aria-label="원문 검토">
    <div className="wv-rv-top">
      <button type="button" className="wv-pd-button" onClick={onBack}><ChevronLeft size={16} strokeWidth={1.5} />목록으로</button>
      <span className="wv-rv-spacer" />
      <span className="wv-rv-order">{position.index + 1}/{position.total}</span>
      <button type="button" className="wv-pd-icon-button" aria-label="이전 요청" disabled={position.index <= 0} onClick={() => onMove(-1)}><ChevronLeft size={20} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-icon-button" aria-label="다음 요청" disabled={position.index >= position.total - 1} onClick={() => onMove(1)}><ChevronRight size={20} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-button accent" onClick={onAnalyze}>AI 상세 검토</button>
    </div>

    <div className="wv-rv-title">
      <p>{[request.number, '변경 요청'].filter(Boolean).join(' · ')}</p>
      <div>
        <h1>{request.title}</h1>
        <StatusBadge tone={ai.tone}>{ai.label}</StatusBadge>
        <StatusBadge tone="neutral">{statusLabel(request.status || 'RECEIVED')}</StatusBadge>
        {missingText && <StatusBadge tone="danger">추출 실패</StatusBadge>}
        {data?.needsReanalysis && <StatusBadge tone="warn">재검토 필요</StatusBadge>}
      </div>
    </div>

    <dl className="wv-rv-info">
      <div><dt>고객·프로젝트</dt><dd>{[client, projectName].filter(Boolean).join(' · ')}</dd></div>
      <div><dt>수집 채널·출처</dt><dd>{live ? first ? [request.channel, first.requester].filter(Boolean).join(' · ') : loading ? '-' : '수집 채널 미확인 · 요청자 정보 없음' : `${request.channel} · ${request.owner}`}</dd></div>
      <div><dt>접수일</dt><dd>{live ? ymd(first?.receivedAt) || (loading ? '-' : '미확인') : request.date}</dd></div>
      <div><dt>원문 파일</dt><dd>{attachment ? `${attachment.fileName}${fileSize(attachment.fileSize)}` : loading ? '-' : '없음'}</dd></div>
    </dl>

    <div className="wv-rv-body">
      <div className="wv-rv-main">
        <article className="wv-rv-card">
          <header><h2>고객 원문</h2>{missingText ? <StatusBadge tone="danger">추출 실패</StatusBadge> : sources.length > 0 && <StatusBadge tone="neutral">원문 {sources.length}건</StatusBadge>}</header>
          {loading ? <p className="wv-rv-muted">불러오는 중…</p>
            : error || missingText ? <div className="wv-rv-state"><strong>문서를 불러오지 못했습니다</strong><p>잠시 후 다시 시도해 주세요.</p></div>
                : <div className="wv-rv-original">{(live ? original : request.originalText || request.title).split('\n').filter((line) => line.trim()).map((line, index) => <p key={index}>{line}</p>)}</div>}
          {attachment && <button type="button" className="wv-pd-button wv-rv-file" onClick={openFile}><Link size={16} strokeWidth={1.5} />{attachment.fileName}{fileSize(attachment.fileSize)}</button>}
        </article>

        <article className="wv-rv-card">
          <header><h2>원문에서 파악한 요청 항목 {rows.length}</h2></header>
          <div className="wv-rv-items" role="table" aria-label="요청 항목">
            <div className="wv-rv-item head" role="row"><span role="columnheader">항목</span><span role="columnheader">요청 항목</span><span role="columnheader">원문 근거</span><span role="columnheader">판단 상태</span></div>
            {rows.map((row) => <div key={row.key} className="wv-rv-item" role="row">
              <span role="cell" className="ink strong">{row.label}</span><span role="cell" className="ink">{row.content}</span>
              <span role="cell" className="quote">{row.quote}</span><span role="cell"><StatusBadge tone={row.badge.tone}>{row.badge.label}</StatusBadge></span>
            </div>)}
            {!rows.length && <p className="wv-rv-muted">{loading ? '불러오는 중…' : '추출된 요청 항목이 없습니다.'}</p>}
          </div>
        </article>
      </div>

      <aside className="wv-rv-side">
        <article className="wv-rv-card">
          <header><h2>추가 확인 필요 {checks.length}</h2></header>
          {checks.length ? <ul className="wv-rv-list">{checks.map((check) => <li key={check}>{check}</li>)}</ul> : <p className="wv-rv-muted">{loading ? '불러오는 중…' : '추가로 확인할 내용이 없습니다.'}</p>}
        </article>

        <article className="wv-rv-card">
          <header><h2>계약 근거</h2>{evidence ? <StatusBadge tone={ai.tone}>{ai.label}</StatusBadge> : <StatusBadge tone="warn">재검토 필요</StatusBadge>}</header>
          {evidence ? <>
            <strong className="wv-rv-doc">{[evidence.source?.documentTitle, evidence.source?.pageNumber ? `${evidence.source.pageNumber}쪽` : null].filter(Boolean).join(' · ') || '계약 문서'}</strong>
            <p className="wv-rv-sub">“{evidence.quote}”</p>
            <button type="button" className="wv-pd-button" onClick={onAnalyze}>근거 미리보기</button>
          </> : <>
            <strong className="wv-rv-doc">연결된 계약 근거 없음</strong>
            <p className="wv-rv-sub">요청 원문을 먼저 검토하고 관련 조항을 확인하세요.</p>
            <small className="wv-rv-muted">과거 이력 · 미확인</small>
          </>}
        </article>

        <article className="wv-rv-card">
          <header><h2>AI 상세 검토</h2><StatusBadge tone={ai.tone}>{ai.label}</StatusBadge></header>
          <dl className="wv-rv-ai">
            <div><dt>AI 결과</dt><dd>{aiResult}</dd></div>
            <div><dt>영향</dt><dd>{completed ? '공수·일정은 적용 범위 확인 후 산정' : '분석 후 표시됩니다.'}</dd></div>
          </dl>
          <small className="wv-rv-muted">{analysis ? 'AI 결과는 제안입니다. 범위 판단은 담당자가 근거를 확인한 뒤 확정합니다.' : 'AI 상세 검토에서 분석을 시작할 수 있습니다. 읽기 전용 사용자는 분석을 시작할 수 없습니다.'}</small>
          <button type="button" className="wv-pd-button accent" onClick={onAnalyze}>AI 상세 검토</button>
        </article>
      </aside>
    </div>
  </section>
}
