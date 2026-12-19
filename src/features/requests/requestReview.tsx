/* Figma "요청 / 원문 검토" — 요청 하나의 원문·요청 항목·추가 확인·계약 근거·AI 상세 검토를 한 화면에서 본다.
 * 예외 상태: 원문 삭제(09)·원문 접근 불가(10)·AI 검토 대기(11). 데모에서는 X·P·W 키로 바꿔 보고 R로 되돌린다 */
import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Link } from 'lucide-react'
import { RequestAttachments } from './requestAttachments'
import type { ChangeRequest } from '../../shared/types/domain'
import { ContentState, Tip, UNJUDGED, analysisBadge, itemLabel, senderName, sortByDisplayNo, useDemoKeys, type ViewState } from './projectRequests'
import { StatusBadge, type BadgeTone } from '../../components/Badge'
import { ApiError } from '../../shared/api/client'
import { getJudgments, getRequest, getScopeAnalysis, type ReviewDto, type ScopeAnalysisDto, type SourceDto } from '../ai-workspace/api/workflow'

type Judgment = 'IN_SCOPE' | 'OUT_OF_SCOPE' | 'UNCLEAR'
type Loaded = { sources: SourceDto[]; review: ReviewDto | null; scope: ScopeAnalysisDto | null; judgments: Record<string, Judgment | undefined>; needsReanalysis: boolean }
type Badge = { label: string; tone: BadgeTone }
type Row = { key: string; label: string; content: string; quote: string; badge: Badge }
type Exception = 'deleted' | 'permission' | 'waiting'
/** 화면에 그릴 값. 실제 연동·데모 모두 이 모양으로 맞춘 뒤 예외 상태를 덧씌운다 */
type View = {
  badges: Badge[]; info: { project: string; source: string; sourceTitle?: string; date: string; file: string }
  originalBadge: Badge; original: string[]; originalState: ViewState | null; attachment: string | null
  rows: Row[]; checks: string[]
  evidence: { badge: Badge; doc: string; quote: string; preview: boolean; history?: string }
  ai: { badge: Badge; result: string; impact: string; note: string }
}

const RUNNING = ['QUEUED', 'PENDING', 'RUNNING', 'IN_PROGRESS']
const judgmentBadge: Record<Judgment, Badge> = {
  IN_SCOPE: { label: '범위 내', tone: 'success' }, OUT_OF_SCOPE: { label: '범위 밖', tone: 'warn' }, UNCLEAR: { label: '판단 보류', tone: 'warn' },
}
const aiLabel: Record<string, string> = { IN_SCOPE: '범위 내', OUT_OF_SCOPE: '범위 밖 가능성', UNCLEAR: '판단 보류', APPROVED_CHANGE: '범위 내 · 변경합의' }
const AI_NOTE = 'AI 결과는 제안입니다. 범위 판단은 담당자가 근거를 확인한 뒤 확정합니다.'
const ymd = (value?: string | null) => value ? value.slice(0, 10).replace(/-/g, '.') : null
const fileSize = (bytes: number | null) => bytes === null ? '' : bytes < 1024 * 1024 ? ` · ${Math.max(1, Math.round(bytes / 1024))} KB` : ` · ${(bytes / 1024 / 1024).toFixed(1)} MB`
const quoteOf = (text: string, start: number | null, end: number | null) => {
  if (start === null || end === null || end <= start) return null
  const value = text.slice(start, end).trim()
  return value ? `“${value.length > 40 ? `${value.slice(0, 40)}…` : value}”` : null
}
const unjudgedCheck = (rows: Row[]) => {
  const open = rows.filter((row) => row.badge.label === UNJUDGED)
  if (!open.length) return []
  const range = open.length === 1 ? open[0].label : `${open[0].label}~${open[open.length - 1].label}`
  return [`${range} 항목별 담당자 판단이 필요합니다.`]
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

function demoView(request: ChangeRequest): View {
  const demo = request.demo!
  return {
    badges: demo.badges, info: demo.info, originalBadge: { label: '수집 원문 · AI 해석 없음', tone: 'neutral' }, original: demo.original, originalState: null,
    attachment: demo.attachment || null, rows: demo.rows.map((row) => ({ key: row.label, label: row.label, content: row.content, quote: row.quote, badge: { label: row.judgment, tone: row.tone } })),
    checks: demo.checks, evidence: { badge: { label: demo.evidence.badge, tone: demo.evidence.tone }, doc: demo.evidence.doc, quote: demo.evidence.linked ? `“${demo.evidence.quote}”` : demo.evidence.quote, preview: demo.evidence.preview, history: demo.evidence.history },
    ai: { badge: { label: request.analysis ? 'AI 결과 있음' : '분석 전', tone: request.analysis ? 'ai' : 'neutral' }, result: demo.ai.result, impact: demo.ai.impact, note: AI_NOTE },
  }
}

function liveView(request: ChangeRequest, data: Loaded | null, loading: boolean, projectLabel: string, statusLabel: (code?: string) => string): View {
  const sources = data?.sources || []
  const first = sources[0]
  const attachment = sources.flatMap((source) => source.attachments || [])[0]
  const analysis = data?.scope?.analysis?.analysisStatus ?? data?.scope?.latestStatus ?? request.analysis ?? null
  const running = !!analysis && RUNNING.includes(analysis)
  const dash = loading ? '-' : null
  const noSource = !loading && (!first || !first.requester)
  const displayNos = new Map((request.itemRows || []).map((row) => [row.requestItemId, row.displayNo]))
  const rows: Row[] = sortByDisplayNo(data?.review?.items || [], (item) => displayNos.get(item.requestItemId)).map((item, index, items) => {
    const source = sources.find((value) => value.requestSourceId === item.requestSourceId) || first
    const judged = data?.judgments[item.requestItemId]
    return {
      key: item.requestItemId, label: itemLabel(displayNos.get(item.requestItemId), index, items.length), content: item.content,
      quote: quoteOf(source?.originalText || '', item.sourceStart, item.sourceEnd) || '원문에 명시 없음',
      badge: judged ? judgmentBadge[judged] : running ? { label: 'AI 분석 중', tone: 'ai' } : { label: UNJUDGED, tone: 'neutral' },
    }
  })
  const evidence = (data?.scope?.items || []).flatMap((item) => item.evidences.filter((value) => !value.excluded))[0]
  const counts = (data?.scope?.items || []).reduce<Record<string, number>>((sum, item) => item.label ? { ...sum, [item.label]: (sum[item.label] || 0) + 1 } : sum, {})
  const completed = analysis === 'COMPLETED'
  return {
    badges: [
      running ? analysisBadge(analysis) : { label: statusLabel(request.status || 'RECEIVED'), tone: 'ai' },
      ...(rows.some((row) => row.badge.label === UNJUDGED) ? [{ label: '판단 미확정', tone: 'neutral' as const }] : []),
      ...(noSource ? [{ label: '출처 정보 부족', tone: 'warn' as const }] : []),
      ...(data?.needsReanalysis ? [{ label: '재검토 필요', tone: 'warn' as const }] : []),
    ],
    info: {
      project: projectLabel,
      source: dash || (first ? [request.channel, first.requester && senderName(first.requester)].filter(Boolean).join(' · ') : '수집 채널 미확인 · 요청자 정보 없음'),
      sourceTitle: !dash && first?.requester && senderName(first.requester) !== first.requester ? [request.channel, first.requester].filter(Boolean).join(' · ') : undefined,
      date: dash || ymd(first?.receivedAt) || '미확인',
      file: attachment ? `${attachment.fileName}${fileSize(attachment.fileSize)}` : dash || '없음',
    },
    originalBadge: { label: '수집 원문 · AI 해석 없음', tone: 'neutral' },
    original: sources.map((source) => source.originalText).filter(Boolean).join('\n\n').split('\n').filter((line) => line.trim()), originalState: null,
    attachment: attachment ? `${attachment.fileName}${fileSize(attachment.fileSize)}` : null,
    rows,
    checks: [...new Set([
      ...(noSource ? ['수집 채널과 요청자를 확인해야 합니다.'] : []),
      ...(data?.review?.questions || []).filter((question) => !question.retired && !question.answer).map((question) => question.question),
      ...(data?.scope?.items || []).flatMap((item) => item.missingInfo || []),
      ...(!loading && !evidence ? ['연결된 계약 근거가 없습니다.'] : []),
      ...unjudgedCheck(rows),
    ])],
    evidence: evidence ? {
      badge: { label: '근거 연결', tone: 'ai' }, preview: true, quote: `“${evidence.quote}”`,
      doc: [evidence.source?.documentTitle, evidence.source?.pageNumber ? `${evidence.source.pageNumber}쪽` : null].filter(Boolean).join(' · ') || '계약 문서',
    } : { badge: { label: '근거 미연결', tone: 'warn' }, doc: '연결된 계약 근거 없음', quote: '요청 원문을 먼저 검토하고 관련 조항을 확인하세요.', preview: false, history: '과거 이력 · 미확인' },
    ai: {
      badge: completed ? { label: 'AI 결과 있음', tone: 'ai' } : analysisBadge(analysis),
      result: running ? '분석 중입니다.' : analysis === 'FAILED' ? '분석에 실패했습니다.'
        : Object.entries(counts).map(([label, count]) => `${aiLabel[label] || label} ${count}건`).join(' · ') || '결과 항목이 없습니다.',
      impact: completed ? '공수·일정은 적용 범위 확인 후 산정' : '분석 후 표시됩니다.', note: AI_NOTE,
    },
  }
}

/** 예외 상태를 기본 화면 값 위에 덧씌운다 (Figma 09·10·11) */
function withException(view: View, exception: Exception | null): View {
  if (exception === 'deleted' || exception === 'permission') {
    const deleted = exception === 'deleted'
    return {
      ...view,
      badges: [...view.badges, deleted ? { label: '원문 삭제', tone: 'danger' } : { label: '원문 접근 불가', tone: 'warn' }],
      info: { ...view.info, file: deleted ? '삭제됨 · 출처에서 삭제' : '접근 불가' },
      originalBadge: deleted ? { label: '원문 삭제됨', tone: 'danger' } : { label: '접근 불가', tone: 'warn' },
      original: [], attachment: null,
      originalState: deleted
        ? { kind: 'Error', title: '원문이 출처에서 삭제되었습니다', description: '출처 메일에서 원문이 삭제되어 다시 열 수 없습니다. 이미 파악한 요청 항목과 판단 기록은 계속 확인할 수 있습니다.' }
        : { kind: 'Permission', title: '원문에 접근할 수 없습니다', description: '원문을 조회할 수 있는 권한을 확인해 주세요. 수집 연동의 접근 권한이 철회되었을 수 있습니다.' },
      rows: view.rows.map((row) => ({ ...row, quote: deleted ? '원문 삭제 · 인용 확인 불가' : '원문 접근 불가 · 인용 확인 불가' })),
      checks: [deleted ? '원문이 필요하면 고객에게 다시 요청해야 합니다.' : '연동 관리에서 수집 연결의 접근 권한을 확인해야 합니다.', ...view.checks.filter((check) => !check.startsWith('수집 채널과'))],
    }
  }
  if (exception === 'waiting') return {
    ...view,
    badges: [{ label: 'AI 검토 대기', tone: 'ai' }, { label: '판단 미확정', tone: 'neutral' }],
    rows: view.rows.map((row) => ({ ...row, badge: { label: 'AI 검토 대기', tone: 'neutral' } })),
    checks: [...view.checks.filter((check) => !check.includes('항목별 담당자 판단')), '항목별 범위 판단은 AI 분석과 담당자 검토 후 진행합니다.'],
    ai: { badge: { label: '분석 전', tone: 'neutral' }, result: '아직 AI 분석 결과가 없습니다.', impact: '분석 후 표시됩니다.', note: 'AI 상세 검토에서 분석을 시작할 수 있습니다. 읽기 전용 사용자는 분석을 시작할 수 없습니다.' },
  }
  return view
}

export function RequestReview({ request, live, projectId, projectName, client, position, onBack, onMove, onAnalyze, statusLabel }: {
  request: ChangeRequest; live: boolean; projectId: string; projectName: string; client: string
  position: { index: number; total: number }; onBack: () => void; onMove: (step: -1 | 1) => void; onAnalyze: () => void; statusLabel: (code?: string) => string
}) {
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState<'denied' | 'failed' | null>(null)
  const [reload, setReload] = useState(0)
  const [demoException, setDemoException] = useState<Exception | null>(null)
  useEffect(() => {
    setData(null); setError(null); setDemoException(null)
    if (!live) return
    const controller = new AbortController()
    load(projectId, request.id, controller.signal).then(setData)
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof ApiError && reason.status === 403 ? 'denied' : 'failed') })
    return () => controller.abort()
  }, [live, projectId, request.id, reload])
  useDemoKeys(!live, { X: () => setDemoException('deleted'), P: () => setDemoException('permission'), W: () => setDemoException('waiting'), R: () => setDemoException(null) })

  const loading = live && !data && !error
  const base = !live && request.demo ? demoView(request) : liveView(request, data, loading, [client, projectName].filter(Boolean).join(' · '), statusLabel)
  // 실제 연동: 원문 조회 권한 없음(403) → 접근 불가, 출처는 있는데 원문이 비었으면 → 삭제, 분석한 적 없으면 → AI 검토 대기
  const analysis = data?.scope?.analysis?.analysisStatus ?? data?.scope?.latestStatus ?? request.analysis ?? null
  const liveException: Exception | null = !live ? null : error === 'denied' ? 'permission'
    : data && data.sources.length > 0 && !base.original.length ? 'deleted' : data && !analysis ? 'waiting' : null
  const view = withException(base, demoException || liveException)
  const failed = error === 'failed'


  return <section className="wv-rv" aria-label="원문 검토">
    <div className="wv-rv-top">
      <button type="button" className="wv-pd-button" onClick={onBack}><ChevronLeft size={16} strokeWidth={1.5} />목록으로</button>
      <span className="wv-rv-spacer" />
      <span className="wv-rv-order">{position.index + 1} / {position.total}</span>
      <button type="button" className="wv-pd-icon-button" aria-label={position.index <= 0 ? '이전 요청 - 없음' : '이전 요청'} disabled={position.index <= 0} onClick={() => onMove(-1)}><ChevronLeft size={20} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-icon-button" aria-label={position.index >= position.total - 1 ? '다음 요청 - 없음' : '다음 요청'} disabled={position.index >= position.total - 1} onClick={() => onMove(1)}><ChevronRight size={20} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-button accent" onClick={onAnalyze}>AI 상세 검토</button>
    </div>

    <div className="wv-rv-title">
      <p>{[request.number, '변경 요청'].filter(Boolean).join(' · ')}</p>
      <div>
        <h1>{request.title}</h1>
        {view.badges.map((badge) => <StatusBadge key={badge.label} tone={badge.tone}>{badge.label}</StatusBadge>)}
      </div>
    </div>

    <dl className="wv-rv-info">
      <div><dt>고객·프로젝트</dt><dd>{view.info.project}</dd></div>
      <div><dt>수집 채널·출처</dt><dd><Tip tip={view.info.sourceTitle}>{view.info.source}</Tip></dd></div>
      <div><dt>접수일</dt><dd>{view.info.date}</dd></div>
      <div><dt>원문 파일</dt><dd>{view.info.file}</dd></div>
    </dl>

    <div className="wv-rv-body">
      <div className="wv-rv-main">
        <article className="wv-rv-card">
          <header><h2>고객 원문</h2><StatusBadge tone={view.originalBadge.tone}>{view.originalBadge.label}</StatusBadge></header>
          {loading ? <ContentState state={{ kind: 'Loading', title: '원문을 불러오고 있습니다', description: '확인 전 내용은 표시하지 않습니다.' }} />
            : failed ? <ContentState state={{ kind: 'Error', title: '요청을 불러오지 못했습니다', description: '다시 시도' }} onRetry={() => setReload((value) => value + 1)} />
              : view.originalState ? <ContentState state={view.originalState} />
                : <div className="wv-rv-original">{view.original.map((line, index) => <p key={index}>{line}</p>)}</div>}
          {view.attachment && (live ? <RequestAttachments projectId={projectId} files={(data?.sources ?? []).flatMap((source) => source.attachments ?? [])} />
            : <div className="wv-req-attach-list"><button type="button" className="wv-req-attach" title={view.attachment}><span className="wv-req-attach__icon" aria-hidden="true"><Link size={16} strokeWidth={1.5} /></span><span className="wv-req-attach__label">{view.attachment}</span></button></div>)}
        </article>

        <article className="wv-rv-card">
          <header><h2>원문에서 파악한 요청 항목 {view.rows.length}</h2></header>
          <div className="wv-rv-items" role="table" aria-label="요청 항목">
            <div className="wv-rv-item head" role="row"><span role="columnheader">항목</span><span role="columnheader">요청 항목</span><span role="columnheader">원문 근거</span><span role="columnheader">판단 상태</span></div>
            {view.rows.map((row) => <div key={row.key} className="wv-rv-item" role="row">
              <span role="cell" className="ink strong">{row.label}</span><span role="cell" className="ink">{row.content}</span>
              <span role="cell" className="quote">{row.quote}</span><span role="cell"><StatusBadge tone={row.badge.tone}>{row.badge.label}</StatusBadge></span>
            </div>)}
            {!view.rows.length && <p className="wv-rv-muted">{loading ? '불러오는 중…' : '추출된 요청 항목이 없습니다.'}</p>}
          </div>
        </article>
      </div>

      <aside className="wv-rv-side">
        <article className="wv-rv-card">
          <header><h2>추가 확인 필요 {view.checks.length}</h2></header>
          {view.checks.length ? <ul className="wv-rv-list">{view.checks.map((check) => <li key={check}>{check}</li>)}</ul> : <p className="wv-rv-muted">{loading ? '불러오는 중…' : '추가로 확인할 내용이 없습니다.'}</p>}
        </article>

        <article className="wv-rv-card">
          <header><h2>계약 근거</h2><StatusBadge tone={view.evidence.badge.tone}>{view.evidence.badge.label}</StatusBadge></header>
          <strong className="wv-rv-doc">{view.evidence.doc}</strong>
          <p className="wv-rv-sub">{view.evidence.quote}</p>
          {view.evidence.history && <small className="wv-rv-muted">{view.evidence.history}</small>}
          {view.evidence.preview && <button type="button" className="wv-pd-button" onClick={onAnalyze}>근거 미리보기</button>}
        </article>

        <article className="wv-rv-card">
          <header><h2>AI 상세 검토</h2><StatusBadge tone={view.ai.badge.tone}>{view.ai.badge.label}</StatusBadge></header>
          <dl className="wv-rv-ai">
            <div><dt>AI 결과</dt><dd>{view.ai.result}</dd></div>
            <div><dt>영향</dt><dd>{view.ai.impact}</dd></div>
          </dl>
          <small className="wv-rv-muted">{view.ai.note}</small>
          <button type="button" className="wv-pd-button accent" onClick={onAnalyze}>AI 상세 검토</button>
        </article>
      </aside>
    </div>
  </section>
}
