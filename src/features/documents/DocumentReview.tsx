import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftRight, ArrowRight, Check } from 'lucide-react'
import { parseItemKey, type DocumentJudgmentRef, type DocumentReview, type DocumentReviewSummary, type FindingHandling, type FindingType, type ReviewFinding } from './api/baselineDocs'
import { errorMessage } from '../../shared/api/client'
import { type BaseDoc, baselineLabel, type CompareRow, type Doc, docLabel, dot, dotTime, type Draft, hashWithView, judgeHint, reviewKind, reviewTitle, type Snapshot, type Source, type Version } from './baselineDocsModel'
import { Back, Example, Pill } from './baselineDocsParts'

const findingKind: Record<FindingType, [string, string]> = {
  CHANGE: ['변경', 'info'], SCOPE_MISMATCH: ['범위 불일치', 'warn'], MISSING: ['누락', 'warn'], VALUE_MISMATCH: ['값 불일치', 'warn'],
  EFFECT_APPROVAL: ['효력·승인', 'danger'], PRIOR_JUDGMENT_IMPACT: ['기존 AI 판단 영향', 'danger'], UNCHECKED: ['미확인', 'muted'],
}
const changeKind: Record<string, [string, string]> = { added: ['추가', 'ok'], removed: ['삭제', 'danger'], modified: ['수정', 'info'], reverted: ['되돌림', 'warn'] }
const confidenceLabel: Record<string, string> = { high: '확신 높음', medium: '확신 보통', low: '확신 낮음' }
const handlingLabel: Record<FindingHandling, string> = { UNREVIEWED: '확인 전', CONFIRMED: '확인함', NO_ISSUE: '문제 없음', FOLLOW_UP: '후속 필요' }
const reviewErrors: Record<string, string> = {
  RETRIEVAL_UNAVAILABLE: '문서 원문을 읽지 못했어요. 잠시 후 다시 시도해 주세요.', OUTPUT_INVALID: 'AI 결과 형식이 맞지 않아 저장하지 못했어요.',
  DISPATCH_FAILED: 'AI 서버에 요청을 보내지 못했어요.', INVALID_INPUT: '검토 대상이 올바르지 않아요.', MODEL_TIMEOUT: 'AI 응답 시간이 초과됐어요.',
}

/** 검토 요청 → 끝날 때까지 3초마다 조회 */
const inflightReviews = new Map<string, Promise<DocumentReview>>()

function useDocumentReview(source: Source) {
  const [review, setReview] = useState<DocumentReview | null>(null)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  const [resumed, setResumed] = useState(false)   // 같은 조합이 이미 진행 중이라 서버가 그 검토를 돌려줬는지
  useEffect(() => {
    if (!review || review.status !== 'QUEUED') return
    const t = setTimeout(() => { source.review.get(review.documentReviewId).then(setReview).catch((e) => setError(errorMessage(e))) }, 3000)
    return () => clearTimeout(t)
  }, [review, source])
  const start = useCallback(async (ids: string[], force = false) => {
    setError(''); setStarting(true); setResumed(false)
    const askedAt = Date.now()
    // 같은 문서 조합 요청이 이미 날아가 있으면(개발 모드 StrictMode의 두 번 실행, 버튼 연타) 그 요청을 같이 기다린다.
    // 서버는 같은 조합을 동시에 두 번 받으면 '이미 진행 중'으로 거절한다.
    const key = `${[...ids].sort().join(',')}|${force}`
    let req = inflightReviews.get(key)
    if (!req) { req = source.review.request(ids, force).finally(() => inflightReviews.delete(key)); inflightReviews.set(key, req) }
    try {
      const r = await req; setReview(r)
      setResumed(r.status === 'QUEUED' && Date.parse(r.requestedAt) < askedAt - 5000)
    } catch (e) { setError(errorMessage(e)) } finally { setStarting(false) }
  }, [source])
  return { review, setReview, error, starting, start, resumed }
}

function ReviewFindings({ review, source, canJudge, onChanged }: { review: DocumentReview; source: Source; canJudge: boolean; onChanged: (f: ReviewFinding) => void }) {
  const [active, setActive] = useState(0)
  const [texts, setTexts] = useState<Record<string, { page: number | null; text: string } | null>>({})
  const [saving, setSaving] = useState('')
  const finding = review.findings[active]
  const target = (versionId: string) => review.targets.find((t) => t.documentVersionId === versionId)
  useEffect(() => {
    if (!finding) return
    const need = finding.itemKeys.map(parseItemKey).filter((k): k is NonNullable<typeof k> => !!k && !(k.chunkId in texts))
    const byVersion = [...new Set(need.map((k) => k.versionId))]
    byVersion.forEach((v) => { const t = target(v); if (!t) return
      source.review.chunks(t.documentId, v).then((m) => setTexts((x) => ({ ...x, ...Object.fromEntries(need.filter((k) => k.versionId === v).map((k) => [k.chunkId, m.get(k.chunkId) || null])) })))
        .catch(() => setTexts((x) => ({ ...x, ...Object.fromEntries(need.filter((k) => k.versionId === v).map((k) => [k.chunkId, null])) }))) })
  }, [finding])
  const mark = async (status: FindingHandling) => {
    if (!finding) return
    setSaving(status)
    try { onChanged(await source.review.handle(review.documentReviewId, finding.findingId, status)) } finally { setSaving('') }
  }
  if (!review.findings.length) return <p className="wv-bd__muted">AI가 확인을 요청한 후보가 없어요. 미확인 항목이 있으면 위에 따로 표시돼요.</p>
  const docTags = (f: ReviewFinding) => [...new Set(f.itemKeys.map((k) => { const p = parseItemKey(k); const t = p && target(p.versionId); return t ? `${t.documentTitle} V${t.documentVersionNo}` : '' }).filter(Boolean))]
  return <div className="wv-bd__split">
    <div>{review.findings.map((f, i) => <button type="button" key={f.findingId} className={`wv-bd__item${i === active ? ' is-active' : ''}`} onClick={() => setActive(i)}>
      <Pill tone={findingKind[f.type][1]}>{f.change ? changeKind[f.change]?.[0] : findingKind[f.type][0]}</Pill>
      <span><strong>{f.title}</strong><small>{docTags(f).join(' ↔ ') || '관련 문서 없음'} · {f.confidence ? confidenceLabel[f.confidence] : '확신도 없음'} · {handlingLabel[f.handlingStatus]}</small></span></button>)}</div>
    {finding && <section className="wv-bd__box">
      <h3><Pill tone={findingKind[finding.type][1]}>{findingKind[finding.type][0]}</Pill>{finding.change && <Pill tone={changeKind[finding.change]?.[1] || 'info'}>{changeKind[finding.change]?.[0]}</Pill>}{finding.confidence && <Pill tone="dark">{confidenceLabel[finding.confidence]}</Pill>}</h3>
      <h3>{finding.title}</h3>
      <dl className="wv-bd__info is-single">
        <div><dt>무엇이 다른가</dt><dd>{finding.explanation || '설명 없음'}</dd></div>
        <div><dt>관련 문서</dt><dd>{docTags(finding).join(' · ') || '—'}</dd></div>
        <div><dt>근거 원문</dt><dd>{finding.itemKeys.length ? <div className="wv-bd__compare">{finding.itemKeys.map((k) => { const p = parseItemKey(k); const t = p && target(p.versionId); const x = p ? texts[p.chunkId] : null
          return <div key={k}><small>{t ? `${t.documentTitle} V${t.documentVersionNo}` : '문서'}{x?.page ? ` · ${x.page}쪽` : ''}</small><p>{p && !(p.chunkId in texts) ? '원문 불러오는 중…' : x ? x.text.slice(0, 400) : '원문 위치를 찾지 못했어요.'}</p></div> })}</div> : '—'}</dd></div>
        <div><dt>담당자 확인</dt><dd>{handlingLabel[finding.handlingStatus]}{finding.handledAt ? ` · ${dot(finding.handledAt)}` : ''}{finding.handlingNote ? <small className="wv-bd__sub">{finding.handlingNote}</small> : null}</dd></div>
      </dl>
      <div className="wv-bd__actions">{(['CONFIRMED', 'NO_ISSUE', 'FOLLOW_UP'] as FindingHandling[]).map((s) => <button type="button" key={s} className={finding.handlingStatus === s ? 'is-picked' : 'is-soft'}
        disabled={!canJudge || !!saving} title={canJudge ? undefined : judgeHint} onClick={() => void mark(s)}>{saving === s ? '저장 중…' : handlingLabel[s]}</button>)}</div>
      <p className="wv-bd__muted">AI 결과는 확인할 후보이며 최종 판정이 아니에요. 기준선과 기존 판단은 자동으로 바뀌지 않아요.</p>
    </section>}
  </div>
}

/** 검토 진행 과정 — 서버는 대기·완료·실패만 알려 줘서, 중간 단계는 경과 시간으로 짐작해 보여 준다(예상 단계). */
const reviewStages: [string, string, number][] = [
  ['요청 접수', '검토할 문서 조합을 등록해요.', 0],
  ['문서 내용 불러오기', '추출해 둔 문서 내용을 항목 단위로 가져와요.', 3],
  ['항목 대조', '같은 항목끼리 짝을 지어 추가·삭제·수정을 찾아요.', 10],
  ['AI 정리', '의미 있는 차이만 골라 설명을 붙여요.', 25],
  ['결과 저장', '결과를 저장하고 화면에 보여 줘요.', Infinity],
]
/** 같은 문서 조합(같은 버전·기준일)의 검토가 이미 돌고 있으면 새로 만들지 않고 그 검토를 이어서 보여 준다 */
function ResumedNote({ review, resumed }: { review: DocumentReview | null; resumed: boolean }) {
  if (!resumed || !review || review.status !== 'QUEUED') return null
  return <p className="wv-bd__warning">같은 문서·버전 조합의 검토가 이미 진행 중이라, {dotTime(review.requestedAt)}에 시작한 그 검토를 이어서 보여 줘요. 다른 문서나 버전을 고르면 새 검토로 시작해요.</p>
}

function ReviewProgress({ review, error }: { review: DocumentReview | null; error: string }) {
  const [now, setNow] = useState(() => Date.now())
  const running = !error && (!review || review.status === 'QUEUED')
  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [running])
  if (review && review.status !== 'QUEUED') return null
  const sec = review ? Math.max(0, Math.round((now - new Date(review.requestedAt).getTime()) / 1000)) : 0
  const SLOW = 180
  const slow = running && !!review && sec >= SLOW
  // 늦어지면 단계를 더 넘기지 않는다 (실제로 멈췄는데 진행되는 것처럼 보이지 않게, QA F-8)
  const at = error ? -1 : !review ? 0 : slow ? 1 : reviewStages.findIndex((_, i) => i > 0 && sec < (reviewStages[i + 1]?.[2] ?? Infinity))
  return <section className="wv-bd__box wv-bd__progress"><h3>진행 과정 {running && <small className="wv-bd__muted">· {sec >= 60 ? `${Math.floor(sec / 60)}분 ${sec % 60}초` : `${sec}초`} 지남</small>}</h3>
    {reviewStages.map(([name, desc], i) => <div key={name} className="wv-bd__line is-step">
      <span className={`wv-bd__step${i < at ? ' is-done' : i === at ? ' is-now' : ''}`}>{i < at ? <Check size={12} /> : i + 1}</span>
      <span><strong>{name}</strong><small>{desc}</small></span>
      <Pill tone={i < at ? 'ok' : i === at ? (slow ? 'warn' : 'info') : 'dark'}>{i < at ? '완료' : i === at ? (slow ? '응답 대기' : i === 0 ? '진행 중' : '진행 중(예상)') : '대기'}</Pill></div>)}
    {slow && <p className="wv-bd__warning" role="status">AI 처리가 {Math.floor(sec / 60)}분 넘게 끝나지 않고 있어요. AI 작업 서버가 바쁘거나 멈췄을 수 있어요. 요청은 그대로 남아 있어서 서버가 돌아오면 이어서 처리되고, 끝나면 문서 검토 기록에서 볼 수 있어요. 계속 이러면 담당자에게 알려 주세요.</p>}
    <p className="wv-bd__muted">"요청 접수" 뒤의 단계는 실제 진행이 아니라 걸린 시간으로 짐작한 표시예요. 문서 수에 따라 몇 분 걸릴 수 있고, 화면을 떠나도 검토는 계속돼요.</p>
  </section>
}

function ReviewStatus({ review, error, onRetry }: { review: DocumentReview | null; error: string; onRetry: () => void }) {
  if (error) return <p className="wv-bd__field-error">{error} <button type="button" onClick={onRetry}>다시 시도</button></p>
  if (!review) return <p className="wv-bd__muted">검토를 요청하는 중…</p>
  if (review.status === 'QUEUED') return null
  if (review.status === 'FAILED') return <p className="wv-bd__field-error">검토하지 못했어요. {reviewErrors[review.errorCode || ''] || review.errorCode}{review.retryable && <> <button type="button" onClick={onRetry}>다시 검토</button></>}</p>
  const c = review.coverage
  return <>
    {review.needsReReview && <p className="wv-bd__warning">검토한 뒤 문서에 새 버전이 등록됐어요. 최신 내용으로 다시 검토해 주세요. <button type="button" onClick={onRetry}>다시 검토</button></p>}
    {review.reused && <p className="wv-bd__muted">같은 문서 조합의 이전 검토 결과({dot(review.completedAt || review.requestedAt)})를 보여 줘요. <button type="button" onClick={onRetry}>새로 검토</button></p>}
    {!!review.unchecked?.length && <p className="wv-bd__warning">확인하지 못한 항목 {review.unchecked.length}개가 있어요. 전체 문서를 검증한 결과가 아니에요.</p>}
    {c && <p className="wv-bd__muted">항목 {c.checked ?? 0}/{c.items ?? 0}개 확인{c.failed_documents ? ` · 추출 실패 문서 ${c.failed_documents}개` : ''}</p>}
  </>
}

export function DiffView({ doc, data, versions, source, canJudge, onBack }: { doc?: Doc; data: Snapshot; versions: Version[]; source: Source; canJudge: boolean; onBack: () => void }) {
  const { review, setReview, error, start, resumed } = useDocumentReview(source)
  const ids = useMemo(() => versions.map((v) => v.id), [versions])
  useEffect(() => { void start(ids) }, [ids, start])
  // 결과가 정해지면 주소를 그 검토로 바꿔 둔다 — 새로고침해도 같은 결과(또는 진행 상황)가 다시 열린다 (QA G-3)
  useEffect(() => { if (review?.documentReviewId) window.history.replaceState(null, '', hashWithView(`review:${review.documentReviewId}`)) }, [review?.documentReviewId])
  const counts = review?.findings.reduce<Record<string, number>>((a, f) => { const k = f.change || f.type; a[k] = (a[k] || 0) + 1; return a }, {}) || {}
  return <>
    <Back label="돌아가기" onClick={onBack} />
    <div className="wv-bd__detail-head"><div><h2>문서 버전 비교 <span className="wv-bd__light">· {doc?.title}</span><small className="wv-bd__code">{doc?.code}</small></h2>
      <p>같은 문서의 버전 {versions.length}개를 항목 단위로 비교하고, AI가 의미 있는 변경만 요약해요. 번호만 바뀐 항목은 변경으로 보지 않아요.</p></div>
      {!source.live && <Example />}</div>
    <div className="wv-bd__pair">{versions.map((v, i) => <span key={v.id} className="wv-bd__pair-step">{i > 0 && <ArrowRight size={18} />}
      <div className="wv-bd__box is-tight"><small>{i === 0 ? '가장 이전' : i === versions.length - 1 ? '가장 최근' : '중간 버전'}</small><strong>V{v.no}</strong><small>{baselineLabel(v.baselineNos, data, '기준선 미포함')}</small></div></span>)}</div>
    {review?.status === 'COMPLETED' && <div className="wv-bd__bar"><span>비교 결과</span>{Object.entries(counts).map(([k, n]) => <Pill key={k} tone={changeKind[k]?.[1] || findingKind[k as FindingType]?.[1] || 'info'}>{changeKind[k]?.[0] || findingKind[k as FindingType]?.[0]} {n}</Pill>)}{!review.findings.length && <Pill tone="ok">의미 있는 변경 없음</Pill>}</div>}
    <ResumedNote review={review} resumed={resumed} />
    <ReviewProgress review={review} error={error} />
    <ReviewStatus review={review} error={error} onRetry={() => void start(ids, true)} />
    {review?.status === 'COMPLETED' && <ReviewFindings review={review} source={source} canJudge={canJudge}
      onChanged={(f) => setReview((r) => r && { ...r, findings: r.findings.map((x) => x.findingId === f.findingId ? f : x) })} />}
  </>
}

/** 기준선 구성 비교 — 현재 기준선에서 바뀌거나 빠지는 문서 버전을 근거로 쓴 기존 AI 판정 (BE #127) */
function RelatedJudgments({ source, rows }: { source: Source; rows: CompareRow[] | null }) {
  const changed = useMemo(() => (rows || []).filter((r) => r.a && r.result !== '동일' && r.result !== '추가'), [rows])
  const key = changed.map((r) => r.a!.documentVersionId).join(',')
  const [refs, setRefs] = useState<(DocumentJudgmentRef & { docTitle: string; result: string })[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (rows === null) return
    if (!changed.length) { setRefs([]); return }
    setRefs(null); setError('')
    Promise.all(changed.map((r) => source.review.judgments(r.a!.documentVersionId).then((list) => list.map((j) => ({ ...j, docTitle: r.title, result: r.result })))))
      .then((all) => setRefs(all.flat())).catch((e) => setError(errorMessage(e)))
  }, [key, rows === null, source]) // 바뀐 문서 버전이 같으면 다시 조회하지 않는다 (불러오기 전→후는 다시 본다)
  const byCr = new Map<string, NonNullable<typeof refs>>()
  for (const j of refs || []) byCr.set(j.changeRequestId, [...(byCr.get(j.changeRequestId) || []), j])
  return <section className="wv-bd__box"><h3>관련 AI 판단 확인 <small>현재 기준선에서 바뀌거나 빠지는 문서를 근거로 쓴 기존 AI 판정이에요. 영향 여부는 담당자가 판단합니다.</small></h3>
    {error ? <p className="wv-bd__field-error">{error}</p> : rows === null || refs === null ? <p className="wv-bd__muted">확인하는 중…</p>
      : !changed.length ? <p className="wv-bd__muted">바뀌거나 빠지는 문서가 없어요.</p>
      : !byCr.size ? <p className="wv-bd__muted">바뀌는 문서 {changed.length}개를 근거로 쓴 기존 AI 판정이 없어요.</p>
      : [...byCr.values()].map((list) => <div key={list[0].changeRequestId} className="wv-bd__line is-judgment">
        <span><strong>{list[0].crNumber} · {list[0].changeRequestTitle}</strong>
          {list.map((j) => <small key={j.documentChunkId + j.requestItemId}>{j.itemContent} — {judgmentLabel[j.label || ''] || '판정 없음'} · 근거 {j.docTitle}({j.result}){j.pageNumber ? ` ${j.pageNumber}쪽` : ''}{j.quote ? ` · "${j.quote.slice(0, 60)}"` : ''}</small>)}</span>
        <Pill tone="warn">다시 확인 필요</Pill></div>)}
    {!!byCr.size && <p className="wv-bd__muted">기준선을 바꾸면 백엔드가 재분석 대상 변경 요청을 알려 줘요.</p>}
  </section>
}
const judgmentLabel: Record<string, string> = { in_scope: '범위 안', out_of_scope: '범위 밖', approved_change: '승인된 변경', unclear: '판단 보류' }

/** 문서 검토 기록 — 상단 'AI 작업'에서 연다 */
export function ReviewHistory({ source, onOpen, onBack }: { source: Source; onOpen: (id: string) => void; onBack: () => void }) {
  const [list, setList] = useState<DocumentReviewSummary[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => { source.review.list().then(setList).catch((e) => setError(errorMessage(e))) }, [source])
  useEffect(() => { load() }, [load])
  const running = !!list?.some((r) => r.status === 'QUEUED')
  useEffect(() => { if (!running) return; const t = setInterval(load, 5000); return () => clearInterval(t) }, [running, load])
  const state = (r: DocumentReviewSummary): [string, string] => r.status === 'QUEUED' ? ['진행 중', 'info'] : r.status === 'FAILED' ? ['실패', 'danger'] : r.needsReReview ? ['재검토 필요', 'warn'] : ['완료', 'ok']
  return <>
    <Back label="기준선" onClick={onBack} />
    <div className="wv-bd__detail-head"><div><h2>문서 검토 기록</h2><p>이 프로젝트에서 실행한 문서 버전 비교·AI 다중 문서 검토의 최근 20건이에요. 결과는 담당자가 확인할 후보예요.</p></div>
      {!source.live && <Example />}</div>
    {error ? <p className="wv-bd__field-error">{error}</p> : <table className="wv-bd__table is-flat is-reviews">
      <thead><tr><th>요청 시각</th><th>종류</th><th>대상</th><th>상태</th><th>후보</th><th>완료 시각</th><th aria-label="동작" /></tr></thead>
      <tbody>{list === null ? <tr><td colSpan={7} className="wv-bd__none">불러오는 중…</td></tr> : !list.length ? <tr><td colSpan={7} className="wv-bd__none">아직 실행한 문서 검토가 없어요.</td></tr>
        : list.map((r) => { const [label, tone] = state(r); return <tr key={r.documentReviewId}>
          <td>{dotTime(r.requestedAt)}</td><td>{reviewKind(r) === 'diff' ? '버전 비교' : '다중 검토'}</td><td className="wv-bd__name" title={reviewTitle(r)}>{reviewTitle(r)}</td>
          <td><Pill tone={tone}>{label}</Pill></td><td>{r.status === 'COMPLETED' ? `${r.findingCount}건` : '—'}</td>
          <td>{r.completedAt ? dotTime(r.completedAt) : '—'}</td><td className="wv-bd__actions"><button type="button" onClick={() => onOpen(r.documentReviewId)}>결과 보기</button></td></tr> })}</tbody></table>}
  </>
}

/** 검토 결과 상태 배지. '담당자 확인 필요'는 아직 확인하지 않은 후보가 있을 때만 붙인다 (QA #47) */
function ReviewBadges({ review }: { review: DocumentReview }) {
  if (review.status === 'QUEUED') return <Pill tone="info">진행 중</Pill>
  if (review.status === 'FAILED') return <Pill tone="danger">실패</Pill>
  const pending = review.findings.filter((f) => f.handlingStatus === 'UNREVIEWED').length
  return <>{review.unchecked?.length ? <Pill tone="warn">일부 완료</Pill> : <Pill tone="ok">완료</Pill>}
    {pending > 0 ? <Pill tone="info">담당자 확인 필요 {pending}</Pill> : review.findings.length ? <Pill tone="ok">모두 확인함</Pill> : <Pill tone="dark">후보 없음</Pill>}</>
}

/** 검토 결과 요약 카드 — 완료 직후 화면과 기록에서 다시 연 화면이 같은 모양을 쓴다 */
function ReviewStats({ review }: { review: DocumentReview }) {
  const unchecked = review.unchecked || []
  const failedDocs = new Set(unchecked.filter((u) => !u.key).map((u) => u.document_version_id))
  return <div className="wv-bd__stats">{[['분석 대상 문서', review.targets.length, `합계 ${review.pageCount}쪽`], ['분석 완료', review.targets.length - failedDocs.size, `항목 ${review.coverage?.checked ?? 0}/${review.coverage?.items ?? 0}`],
    ['미확인', unchecked.length, unchecked.length ? '전체 검증 아님' : '없음'], ['검토 필요 후보', review.findings.length, `확인 전 ${review.findings.filter((f) => f.handlingStatus === 'UNREVIEWED').length}`]].map(([t, v, s]) =>
    <div key={String(t)} className="wv-bd__box is-tight"><small>{t}</small><strong className="is-big">{v}</strong><small>{s}</small></div>)}</div>
}

export function ReviewDetail({ reviewId, source, canJudge, onBack }: { reviewId: string; source: Source; canJudge: boolean; onBack: () => void }) {
  const { review, setReview, error, start } = useDocumentReview(source)
  const [loadError, setLoadError] = useState('')
  useEffect(() => { source.review.get(reviewId).then(setReview).catch((e) => setLoadError(errorMessage(e))) }, [reviewId, source, setReview])
  return <>
    <Back label="문서 검토 기록" onClick={onBack} />
    <div className="wv-bd__detail-head"><div><h2>문서 검토 결과 {review && <ReviewBadges review={review} />}</h2>
      <p>{review ? `기준일 ${dot(review.asOf)} · ${review.targets.map((t) => `${t.documentTitle} V${t.documentVersionNo}`).join(' · ')}` : '불러오는 중…'}</p></div>
      {!source.live && <Example />}</div>
    {loadError ? <p className="wv-bd__field-error">{loadError}</p> : <>
      {review?.status === 'COMPLETED' && <ReviewStats review={review} />}
      {review?.status === 'QUEUED' && <ReviewProgress review={review} error={error} />}
      <ReviewStatus review={review} error={error} onRetry={() => review && void start(review.targets.map((t) => t.documentVersionId), true)} />
      {review?.status === 'COMPLETED' && <ReviewFindings review={review} source={source} canJudge={canJudge}
        onChanged={(f) => setReview((r) => r && { ...r, findings: r.findings.map((x) => x.findingId === f.findingId ? f : x) })} />}
    </>}
  </>
}

export function CompareView({ data, source, draft, targetId, setTarget, onBack, onAi, onDetail, onPreview }: {
  data: Snapshot; source: Source; draft: Draft | null; targetId: string | 'draft'; setTarget: (id: string | 'draft') => void
  onBack: () => void; onAi: () => void; onDetail: (id: string) => void; onPreview: (doc: BaseDoc) => void
}) {
  const [target, setTargetDocs] = useState<BaseDoc[] | null>(null)
  const current = data.baseline
  const others = data.baselines.filter((b) => !b.current)
  useEffect(() => {
    if (targetId === 'draft') { setTargetDocs(draft?.items || []); return }
    if (!targetId) { setTargetDocs([]); return }
    setTargetDocs(null); source.baselineDocs(targetId).then(setTargetDocs).catch(() => setTargetDocs([]))
  }, [targetId, draft, source])
  const label = targetId === 'draft' ? `새 기준선 V${(draft?.from || 0) + 1} · 작성 중 · 저장 전` : (() => { const b = data.baselines.find((x) => x.id === targetId); return b ? `${b.current ? '현재' : '과거'} 기준선 V${b.no} · ${dot(b.effective)}부터` : '비교할 기준선 없음' })()
  const rows: CompareRow[] = []
  for (const a of current?.docs || []) { const b = target?.find((x) => x.documentId === a.documentId) || null; rows.push({ documentId: a.documentId, title: a.title, type: a.type, a, b, result: !b ? '제외' : b.versionNo !== a.versionNo ? '버전 다름' : b.role !== a.role ? '역할 다름' : '동일' }) }
  for (const b of target || []) if (!rows.some((r) => r.documentId === b.documentId)) rows.push({ documentId: b.documentId, title: b.title, type: b.type, a: null, b, result: '추가' })
  const count = (r: CompareRow['result']) => rows.filter((x) => x.result === r).length
  const tone: Record<CompareRow['result'], string> = { 동일: 'dark', 추가: 'ok', 제외: 'danger', '버전 다름': 'warn', '역할 다름': 'info' }
  return <>
    <Back label="기준선" onClick={onBack} />
    <div className="wv-bd__detail-head"><div><h2>기준선 구성 비교</h2><p>두 기준선에 포함된 문서와 문서 버전을 비교합니다. 비교는 조회 전용이며 현재 적용 기준선 V{current?.no ?? '-'}은 바뀌지 않습니다.</p></div>
      <button type="button" onClick={onAi}>AI 다중 문서 검토</button><button type="button" onClick={onBack}>비교 종료 · 현재 기준선으로</button></div>
    <div className="wv-bd__pair">
      <div className="wv-bd__box is-tight"><small>기준</small><strong>현재 적용 기준선 V{current?.no ?? '-'} · {dot(current?.effective)}부터 적용</strong></div>
      <ArrowLeftRight size={18} />
      <div className="wv-bd__box is-tight"><small>비교 대상</small><strong>{label}</strong></div>
      <div className="wv-bd__targets"><small>비교 대상</small>
        {draft && <button type="button" className={`wv-bd__fchip${targetId === 'draft' ? ' is-selected' : ''}`} onClick={() => setTarget('draft')}>작성 중 V{draft.from + 1}</button>}
        {others.map((b) => <button type="button" key={b.id} className={`wv-bd__fchip${targetId === b.id ? ' is-selected' : ''}`} onClick={() => setTarget(b.id)}>과거 V{b.no}</button>)}</div>
    </div>
    <div className="wv-bd__bar"><span>비교 결과</span>추가 {count('추가')} · 제외 {count('제외')} · 버전 다름 {count('버전 다름')} · 역할 다름 {count('역할 다름')} · 동일 {count('동일')}{targetId === 'draft' && <small>저장 전 작성 중인 기준선 기준이에요.</small>}</div>
    <table className="wv-bd__table is-archive is-compare">
      <thead><tr><th>문서</th><th>분류</th><th>기준 · 현재 V{current?.no ?? '-'}</th><th>비교 대상</th><th>결과</th><th aria-label="동작" /></tr></thead>
      <tbody>{target === null ? <tr><td colSpan={6} className="wv-bd__none">불러오는 중…</td></tr> : !rows.length ? <tr><td colSpan={6} className="wv-bd__none">비교할 문서가 없어요.</td></tr>
        : rows.map((r) => <tr key={r.documentId}>
          <td className="wv-bd__name">{r.title}<small>{data.docs.find((x) => x.documentId === r.documentId)?.code}</small></td>
          <td>{docLabel(data.docs, r.documentId, r.type).join(' · ')}</td>
          <td>{r.a ? `문서 V${r.a.versionNo}` : <span className="wv-bd__muted">포함 안 됨</span>}</td><td>{r.b ? `문서 V${r.b.versionNo}${r.b.role === 'REFERENCE' ? ' · 참고용' : ''}` : <span className="wv-bd__muted">포함 안 됨</span>}</td>
          <td><Pill tone={tone[r.result]}>{r.result}</Pill></td>
          <td className="wv-bd__actions"><button type="button" onClick={() => onPreview((r.b || r.a)!)}>미리보기</button><button type="button" onClick={() => onDetail(r.documentId)}>상세</button></td>
        </tr>)}</tbody>
    </table>
    <RelatedJudgments source={source} rows={target === null ? null : rows} />
  </>
}

/* AI 다중 문서 검토 — 검토 대상 확인 → 진행 → 결과. AI 기능이 아직 없어 예시 흐름 */
const reviewTypes: [FindingType, string][] = [
  ['CHANGE', '같은 문서 버전 사이의 의미 있는 변경 (추가·삭제·수정·되돌림)'], ['SCOPE_MISMATCH', '문서끼리 포함·제외 범위가 어긋남'],
  ['MISSING', '한 문서에만 있고 짝이 되는 문서에는 없는 항목'], ['VALUE_MISMATCH', '금액·수량·기간·날짜·조건이 다름'],
  ['EFFECT_APPROVAL', '기준일에 아직 효력이 없는 변경·승인을 현재 내용처럼 씀'], ['PRIOR_JUDGMENT_IMPACT', '기존 AI 판단이 근거로 쓴 항목이 바뀜'],
]
/** 나갔다 다시 들어와도 이어 볼 수 있게: 진행 중인 검토와 가장 최근 완료 결과를 알려 준다 */
export function RecentReviews({ source, onOpen, documentId }: { source: Source; onOpen: (id: string) => void; documentId?: string }) {
  const [list, setList] = useState<DocumentReviewSummary[]>([])
  const load = useCallback(() => { source.review.list().then(setList).catch(() => setList([])) }, [source])
  useEffect(() => { load() }, [load])
  // 다중 검토 화면이므로 버전 비교 기록은 뺀다
  const multi = list.filter((r) => documentId ? reviewKind(r) === 'diff' && r.targets?.[0]?.documentId === documentId : reviewKind(r) === 'multi')
  const running = multi.filter((r) => r.status === 'QUEUED')
  useEffect(() => { if (!running.length) return; const t = setInterval(load, 5000); return () => clearInterval(t) }, [running.length, load])
  const done = multi.find((r) => r.status === 'COMPLETED')
  if (!running.length && !done) return null
  return <div className="wv-bd__recent">
    {running.map((r) => <p key={r.documentReviewId}><Pill tone="info">진행 중</Pill><span>{dotTime(r.requestedAt)}에 시작한 검토({reviewTitle(r)})가 아직 진행 중이에요.</span>
      <button type="button" onClick={() => onOpen(r.documentReviewId)}>진행 상황 보기</button></p>)}
    {done && <p><Pill tone="ok">최근 결과</Pill><span>{dotTime(done.completedAt || done.requestedAt)} 완료 · {reviewTitle(done)} · 후보 {done.findingCount}건</span>
      <button type="button" onClick={() => onOpen(done.documentReviewId)}>결과 보기</button></p>}
  </div>
}

export function AiReview({ step, initialBase, data, draft, source, canJudge, setStep, onBack, onOpenReview }: { step: 'confirm' | 'run' | 'result'; initialBase?: string; data: Snapshot; draft: Draft | null; source: Source; canJudge: boolean; setStep: (s: 'confirm' | 'run' | 'result') => void; onBack: () => void; onOpenReview: (id: string) => void }) {
  // 검토 기준: 기준선 구성 비교에서 고른 기준선(현재·작성 중·과거)의 문서 버전으로 검토한다. 기준선에 없는 문서는 보관함 최신 버전
  const past = data.baselines.filter((b) => !b.current)
  const [base, setBase] = useState<string>(() => initialBase === 'draft' && draft ? 'draft' : past.some((b) => b.id === initialBase) ? initialBase! : draft ? 'draft' : 'current')
  const [pastDocs, setPastDocs] = useState<BaseDoc[] | null>(null)
  useEffect(() => {
    if (base === 'current' || base === 'draft') return
    setPastDocs(null); source.baselineDocs(base).then(setPastDocs).catch(() => setPastDocs([]))
  }, [base, source])
  const baseDocs = useMemo(() => base === 'current' ? data.baseline?.docs || [] : base === 'draft' ? draft?.items || [] : pastDocs, [base, data, draft, pastDocs])
  const baseLabel = base === 'current' ? `현재 기준선 V${data.baseline?.no ?? '-'}` : base === 'draft' ? `작성 중 V${(draft?.from || 0) + 1}` : `과거 기준선 V${past.find((b) => b.id === base)?.no ?? '-'}`
  const targets = useMemo(() => data.docs.filter((x) => x.type !== 'IMPACT_WORKBOOK').map((x) => {
    const inBase = baseDocs?.find((b) => b.documentId === x.documentId)
    const versionId = inBase?.documentVersionId || x.latestVersionId
    const ready = inBase ? inBase.processing === 'READY' : x.processing === 'READY'
    return { doc: x, versionId, ready, inBase: !!inBase, note: inBase ? `V${inBase.versionNo} (${baseLabel}${inBase.role === 'REFERENCE' ? ' · 참고용' : ''})` : `V${x.latestNo ?? '-'} (보관함 · 기준선 미포함)` }
  }), [data, baseDocs, baseLabel])
  const defaults = (list: typeof targets) => new Set(list.filter((t) => t.ready && t.inBase).slice(0, 10).map((t) => t.doc.documentId))
  const [included, setIncluded] = useState<Set<string>>(() => defaults(targets))
  // 기준을 바꾸면 그 기준선에 든 문서로 다시 고른다
  const baseKey = `${base}|${baseDocs ? baseDocs.map((b) => b.documentVersionId).join(',') : 'loading'}`
  const lastKey = useRef(baseKey)
  useEffect(() => { if (lastKey.current !== baseKey) { lastKey.current = baseKey; setIncluded(defaults(targets)) } })   // eslint-disable-line react-hooks/exhaustive-deps
  const { review, setReview, error, starting, start, resumed } = useDocumentReview(source)
  const picked = targets.filter((t) => included.has(t.doc.documentId) && t.ready && t.versionId)
  const skipped = targets.filter((t) => included.has(t.doc.documentId) && !t.ready)
  useEffect(() => { if (step === 'run' && review && review.status !== 'QUEUED') setStep('result') }, [step, review, setStep])
  // 결과가 정해지면 주소를 그 검토로 바꿔 둔다 — 새로고침해도 같은 결과(또는 진행 상황)가 다시 열린다 (QA G-3)
  useEffect(() => { if (review?.documentReviewId) window.history.replaceState(null, '', hashWithView(`review:${review.documentReviewId}`)) }, [review?.documentReviewId])
  const begin = async (force = false) => { setStep('run'); await start(picked.map((t) => t.versionId!), force) }
  const toggle = (id: string) => setIncluded((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else if (n.size < 10) n.add(id); return n })
  if (step === 'confirm') return <>
    <Back label="기준선 구성 비교" onClick={onBack} />
    <div className="wv-bd__detail-head"><div><h2>AI 다중 문서 검토 · 검토 대상 확인</h2><p>여러 문서의 변경·불일치·누락·효력 문제 후보를 AI가 찾아요. 결과는 담당자가 확인할 후보이며, 기준선이나 기존 판단을 자동으로 바꾸지 않아요.</p></div>
      {!source.live && <Example />}<button type="button" onClick={onBack}>취소</button>
      <button type="button" className="is-primary" disabled={picked.length < 2 || !canJudge} title={!canJudge ? judgeHint : picked.length < 2 ? '문서를 두 개 이상 골라 주세요.' : undefined} onClick={() => void begin()}>AI 검토 시작</button></div>
    <RecentReviews source={source} onOpen={onOpenReview} />
    <div className="wv-bd__detail">
      <section className="wv-bd__box"><h3>검토 대상 문서 <small>기준: {baseLabel} · 선택 {picked.length}/10</small></h3>
        <div className="wv-bd__targets"><small>검토 기준</small>
          {data.baseline && <button type="button" className={`wv-bd__fchip${base === 'current' ? ' is-selected' : ''}`} onClick={() => setBase('current')}>현재 V{data.baseline.no}</button>}
          {draft && <button type="button" className={`wv-bd__fchip${base === 'draft' ? ' is-selected' : ''}`} onClick={() => setBase('draft')}>작성 중 V{draft.from + 1}</button>}
          {past.map((b) => <button type="button" key={b.id} className={`wv-bd__fchip${base === b.id ? ' is-selected' : ''}`} onClick={() => setBase(b.id)}>과거 V{b.no}</button>)}</div>
        {!baseDocs ? <p className="wv-bd__muted">기준선 문서를 불러오는 중…</p> : !targets.length ? <p className="wv-bd__muted">검토할 문서가 없어요.</p> : targets.map((t) => <div key={t.doc.documentId} className="wv-bd__line">
          <span><strong>{t.doc.title}</strong><small>{t.doc.group} · {t.doc.subtype}</small></span><span>{t.note}{!t.ready && ' · 추출 미완료'}</span>
          <button type="button" disabled={!t.ready} className={included.has(t.doc.documentId) && t.ready ? 'is-picked' : 'is-soft'} onClick={() => toggle(t.doc.documentId)}>
            {!t.ready ? '검토 불가' : included.has(t.doc.documentId) ? <><Check size={12} />포함</> : '제외'}</button></div>)}</section>
      <aside><section className="wv-bd__box"><h3>찾는 문제 종류</h3>{reviewTypes.map(([k, d]) => <div key={k} className="wv-bd__line is-small"><span><strong>{findingKind[k][0]}</strong><small>{d}</small></span><Pill tone={findingKind[k][1]}><Check size={12} />검토</Pill></div>)}
        <ul className="wv-bd__notes"><li>한 번에 문서 10개, 합계 200쪽까지 검토해요.</li><li>추출이 끝나지 않은 문서는 고를 수 없어요.</li><li>AI가 확인하지 못한 항목은 결과에 '미확인'으로 표시돼요.</li><li>AI 결과는 법적·업무적 최종 판정이 아니에요.</li></ul></section></aside>
    </div>
  </>
  if (step === 'run') return <>
    <div className="wv-bd__detail-head"><div><h2>AI 다중 문서 검토 <Pill tone="info">진행 중</Pill></h2><p>문서 {picked.length}건{review ? ` · ${review.pageCount}쪽` : ''}. 화면을 떠나도 검토는 계속돼요.</p></div>
      <button type="button" onClick={() => setStep('confirm')}>대상 다시 선택</button></div>
    <div className="wv-bd__split">
      <div><ResumedNote review={review} resumed={resumed} /><ReviewProgress review={review} error={error} />
        <ReviewStatus review={review} error={error} onRetry={() => void begin(true)} /></div>
      <section className="wv-bd__box"><h3>문서별 상태</h3>{(review?.targets || picked.map((t) => ({ documentVersionId: t.versionId!, documentTitle: t.doc.title, documentVersionNo: t.doc.latestNo, pageCount: null }))).map((t) =>
        <div key={t.documentVersionId} className="wv-bd__line"><span>{t.documentTitle} V{t.documentVersionNo}</span><span>{t.pageCount != null ? `${t.pageCount}쪽` : ''}</span><Pill tone="info">대조 대기·진행</Pill></div>)}
        {!!skipped.length && <p className="wv-bd__muted">추출 미완료로 제외: {skipped.map((t) => t.doc.title).join(', ')}</p>}
        <p className="wv-bd__muted">진행률(%)은 표시하지 않아요. 문서별 확인 결과는 검토가 끝나면 표시돼요.</p></section>
    </div>
  </>
  return <>
    <div className="wv-bd__detail-head"><div><h2>AI 다중 문서 검토 결과 {review && <ReviewBadges review={review} />}</h2>
      <p>기준일 {review ? dot(review.asOf) : '-'} · 문서 {review?.targets.length ?? 0}건{review?.targets.length ? `: ${review.targets.map((t) => `${t.documentTitle} V${t.documentVersionNo}`).join(', ')}` : ''}{source.live ? '' : ' (예시)'}</p></div>
      <button type="button" onClick={() => setStep('confirm')}>검토 대상 다시 선택</button><button type="button" onClick={onBack}>기준선 구성 비교로</button></div>
    {review && <ReviewStats review={review} />}
    <ReviewStatus review={review} error={error} onRetry={() => void begin(true)} />
    {review?.status === 'COMPLETED' && <>
      {!!review.findings.length && <div className="wv-bd__bar"><span>문제 종류</span>{Object.entries(review.findings.reduce<Record<string, number>>((a, f) => { a[f.type] = (a[f.type] || 0) + 1; return a }, {})).map(([k, n]) =>
        <Pill key={k} tone={findingKind[k as FindingType][1]}>{findingKind[k as FindingType][0]} {n}</Pill>)}</div>}
      <ReviewFindings review={review} source={source} canJudge={canJudge} onChanged={(f) => setReview((r) => r && { ...r, findings: r.findings.map((x) => x.findingId === f.findingId ? f : x) })} />
    </>}
    {starting && <p className="wv-bd__muted">요청 중…</p>}
  </>
}
