/** 로컬 검증 전용: 요청 분석 신규 화면을 가상 응답으로 띄운다. 운영 API로 요청을 보내지 않는다.
 *  ?case=cr02(기본) | blocking | judged | estimate | running | error  · 쓰기 요청은 window.__writes 에 남는다 */
if (!import.meta.env.DEV) throw new Error('Local fixture only')
const P = 'p-1', R = 'cr-2', RV = 'rv-2'
const params = new URLSearchParams(location.search)
const kase = params.get('case') || 'cr02'
const now = '2026-12-21T03:22:30.123786Z'
const items = [
  { requestItemId: 'ri-1', itemType: 'function', content: '검색 필터 — 동시 적용 범위 확인', requestSourceId: 's-1', sourceStart: null, sourceEnd: null, changeKind: 'MODIFY', intent: 'confirmation' },
  { requestItemId: 'ri-2', itemType: 'deadline', content: '요청 일정 — 미정', requestSourceId: 's-1', sourceStart: null, sourceEnd: null, intent: 'inform' },
  { requestItemId: 'ri-3', itemType: 'dependency', content: '영문 상세 번역 — 번역 제공 주체 확인', requestSourceId: 's-1', sourceStart: null, sourceEnd: null, intent: 'confirmation' },
]
const judged: Record<string, { pmJudgmentId: string; version: number; scopeStatus: string; judgmentReason: string | null; judgedAt: string }[]> = {
  'ri-1': kase === 'judged' || kase === 'estimate' ? [{ pmJudgmentId: 'j1', version: 1, scopeStatus: 'OUT_OF_SCOPE', judgmentReason: '기존 범위에 없는 동시 적용 조건', judgedAt: now }] : [],
  'ri-2': [], 'ri-3': [],
}
const status = kase === 'running' ? 'running' : kase === 'error' ? 'error' : 'waiting'
const questions = kase === 'judged' || kase === 'estimate' ? [] : [
  ...(kase === 'supplement' ? [
    { question_id: 'q-sup', text: '번역 검수 담당이 정해졌나요?', status: 'resolved', disposition: 'unknown', answer: '모름', item_ids: ['CR-2'], blocking: true, target: 'pm', reason: '검수 공수 산정에 필요해요', choices: [], allow_other: true, assumption_if_unknown: '고객 검수로 보고 산정해요', policy: { assumption_allowed: true } },
    { question_id: 'q-final', text: '상품 수 상한이 있나요?', status: 'open', item_ids: ['CR-1'], blocking: true, target: 'client', reason: '견적 금액 범위를 정하려면 필요해요', choices: ['100개 이하', '100개 초과'], allow_other: true, assumption_if_unknown: null, policy: { block_level: 'final_review' } }] : []),
  ...(kase === 'blocking' ? [{ question_id: 'q-scope-1', text: '가격 범위와 브랜드 필터를 함께 적용하는 기능을 정의한 기준선 문서가 있나요?', status: 'open', item_ids: ['CR-1'], blocking: true, target: 'pm', reason: '계약 범위를 판단할 근거가 없어요', choices: ['있음', '없음'], allow_other: true, assumption_if_unknown: '기준선에 없는 것으로 보고 추가 범위로 검토해요' }] : []),
  { question_id: `reply-${R}-2`, text: 'R2 확인문의 답변: 영문 상세 번역 — 번역 제공 주체 확인', status: 'open', item_ids: ['CR-2'], blocking: false, target: 'pm', reason: '고객 답장에 넣을 회신 내용', choices: [], allow_other: true, assumption_if_unknown: null },
]
const view = { runId: 'run-214ba212', status, action: null, reason: status === 'error' ? '기준선이 바뀌었어요. 현재 기준선으로 다시 분석해 주세요.' : '미확정 항목·단가·계약 판단이 남아 있어 최종 확정을 보류합니다.', stateRevision: 32,
  failureCode: status === 'error' ? 'BASELINE_SUPERSEDED' : null, runCreatedAt: now, runRequesterName: 'User Test',
  agentStates: { agent1: { status: 'COMPLETED', currentResultId: 'a1', resultRevision: 1, stale: false }, agent2: { status: 'COMPLETED', currentResultId: 'a2', resultRevision: 1, stale: false }, agent3: { status: status === 'running' ? 'RUNNING' : 'COMPLETED', currentResultId: 'a3', resultRevision: 1, stale: false } },
  questions, items: [
    { item_id: 'CR-1', request_item_id: 'ri-1', display_no: 'R1', item_type: 'function', intent: 'confirmation', text: items[0].content },
    { item_id: 'CR-2', request_item_id: 'ri-3', display_no: 'R2', item_type: 'dependency', intent: 'confirmation', text: items[2].content },
    { item_id: 'CR-3', request_item_id: 'ri-2', display_no: 'R3', item_type: 'deadline', intent: 'inform', text: items[1].content } ],
  latestScopeAnalysis: { status: 'COMPLETED', assessments: [{ item_id: 'CR-1', label: 'UNCLEAR', confidence: 0.4, rationale: '제공된 기준선 자료에서 검색 필터의 동시 적용 범위를 확인할 수 있는 조항을 찾지 못했습니다.', citations: [] }], gaps: [] },
  documents: { email: { body: '안녕하세요, 담당자님.', subject: '문의하신 내용 확인 결과 안내', status: 'customer_unagreed_draft' } },
  estimateSummary: {}, todos: [] }
const estimate = kase === 'estimate' ? { totalMd: 3, mdByRole: { FE: 3 }, totalCost: 900000, totalPrice: 1200000, margin: 0.25, currency: 'KRW', supplyAmount: 1200000,
  lines: [{ estimateLineId: 'e1', requestItemId: 'ri-1', jobRoleCode: 'FE', task: '검색 필터 동시 적용', estimatedMd: 3, internalAmount: 900000, sellingAmount: 1200000, assumptions: null, estimateStatus: 'DRAFT', itemIds: ['ri-1'] }] } : { totalMd: null, mdByRole: null, totalCost: null, totalPrice: null, margin: null, currency: 'KRW', lines: [] }
const routes: [RegExp, (m: string, body: unknown) => unknown][] = [
  [/\/auth\/refresh$/, () => ({ accessToken: 'local-fixture', expiresIn: 3600 })],
  [/\/users\/me$/, () => ({ memberId: 'm-1', userId: 'u-1', name: 'User Test', email: 'qa@example.test', companies: [{ companyId: 'c-1', companyName: '테스트 회사', role: 'OWNER', companyMemberId: 'm-1' }], selectedCompanyId: 'c-1' })],
  [/\/change-requests\/new-count$/, () => ({ count: 0 })],
  [new RegExp(`/projects/${P}/access$`), () => ({ canView: true, canManage: true, role: 'PM' })],
  [new RegExp(`/projects/${P}/baselines/current$`), () => ({ currentBaseline: { baselineId: 'b-1', baselineVersionNo: 1, documents: [] } })],
  [new RegExp(`/projects/${P}/documents$`), () => []],
  [new RegExp(`/projects/${P}$`), () => ({ projectId: P, projectName: '정기결제 플랫폼 운영·고도화', customerName: '베리온 커머스', contractType: 'FIXED_PRICE', contractAmount: null, projectCurrency: 'KRW', currentBaseline: { baselineVersionNo: 1 }, currentRateCard: { rateCardVersionId: 'rc', rateCardVersionNo: 2 }, summary: null })],
  [new RegExp(`/projects/${P}/change-requests(\\?|$)`), () => ({ items: [{ changeRequestId: R, projectId: P, crNumber: 'CR-02', title: '[QA-1221] 가상 테스트 · 검색 필터와 영문 상세', aiTitle: '검색 필터·영문 번역 확인', progressStatus: 'RECEIVED', needsReanalysis: false, createdAt: now, receivedAt: now, analysisRunStatus: 'HELD', requestKind: 'INQUIRY', favorite: false, isNew: false }], page: 0, size: 100, totalElements: 1, totalPages: 1, hasNext: false })],
  [/\/change-requests$/, () => ({ items: [], page: 0, size: 100, totalElements: 0, totalPages: 0, hasNext: false })],
  [new RegExp(`/change-requests/${R}/review-versions/${RV}$`), () => ({ reviewVersionId: RV, reviewStatus: 'DRAFT', itemRevision: 1, reviewVersionNo: 1, questionRevision: 0, questions: [], items })],
  [new RegExp(`/change-requests/${R}/scope-analysis$`), () => ({ changeRequestId: R, reviewVersionId: RV, latestStatus: 'COMPLETED', analysis: null, items: [] })],
  [new RegExp(`/change-requests/${R}/impact-analysis$`), () => ({ changeRequestId: R, reviewVersionId: RV, aiAnalysisId: null, analysisStatus: kase === 'estimate' ? 'COMPLETED' : null, resultStatus: null, errorCode: null, retryable: null })],
  [new RegExp(`/change-requests/${R}/orchestrations/status$`), () => view],
  [new RegExp(`/change-requests/${R}/orchestrations/progress`), () => ({ runId: view.runId, events: [], lastSeq: 0 })],
  [new RegExp(`/change-requests/${R}/orchestrations/answers$`), (_m, body) => { const b = body as { questionId: string; answer: string }; view.questions = view.questions.map((q) => q.question_id === b.questionId ? { ...q, status: 'resolved', answer: b.answer, disposition: 'provided' } : q); view.stateRevision++; return view }],
  [new RegExp(`/change-requests/${R}/view$`), () => null],
  [new RegExp(`/change-requests/${R}$`), () => ({ changeRequestId: R, projectId: P, title: '[QA-1221] 가상 테스트 · 검색 필터와 영문 상세', aiTitle: '검색 필터·영문 번역 확인', crNumber: 'CR-02', progressStatus: 'RECEIVED', createdAt: now, reviewVersionId: RV, needsReanalysis: false, intake: null,
    sources: [{ requestSourceId: 's-1', originalText: '첨부 자료에서 검색 필터 동시 적용 범위와 영문 상세 번역 제공 주체를 확인해 주세요. 상품 수와 일정은 미정입니다.', summary: '검색 필터의 동시 적용 범위와 영문 상세 번역 제공 주체 확인을 요청했습니다. 상품 수와 일정은 미정입니다.', requester: '', channel: 'MEETING', receivedAt: now, attachments: [{ fileObjectId: 'f-1', fileName: 'Ziper_QA_scope.pdf', fileSize: 2807, contentType: 'application/pdf' }] }] })],
  [new RegExp(`/estimates/reviews/${RV}$`), () => estimate],
  [new RegExp(`/agreements/reviews/${RV}/(history|proposals)$`), () => []],
  [/\/files\/[^/]+\/download-url/, () => ({ downloadUrl: 'about:blank', originalFilename: 'Ziper_QA_scope.pdf', mimeType: 'application/pdf', expiresAt: now })],
  [/\/projects(\?|$)/, () => ({ tabCounts: { inProgress: 1, completed: 0, all: 1, needsReview: 1, favorites: 0 }, content: [{ projectId: P, projectName: '정기결제 플랫폼 운영·고도화', customerName: '베리온 커머스' }] })],
]
declare global { interface Window { __writes: { method: string; path: string; body: unknown }[] } }
window.__writes = []
const realFetch = window.fetch.bind(window)
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.origin)
  if (!url.pathname.startsWith('/api/')) return realFetch(input, init)
  const method = (init?.method || 'GET').toUpperCase()
  const body = init?.body ? JSON.parse(String(init.body)) : null
  if (method !== 'GET') window.__writes.push({ method, path: url.pathname, body })
  const judgment = /\/request-items\/(ri-\d)\/judgments$/.exec(url.pathname)
  if (judgment) {
    const id = judgment[1]
    if (method === 'POST') { const b = body as { scopeStatus: string; judgmentReason: string | null }; judged[id] = [...(judged[id] || []), { pmJudgmentId: `j${Date.now()}`, version: (judged[id]?.length || 0) + 1, scopeStatus: b.scopeStatus, judgmentReason: b.judgmentReason, judgedAt: new Date().toISOString() }]; return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }) }
    return new Response(JSON.stringify({ requestItemId: id, judgments: judged[id] || [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  const hit = routes.find(([re]) => re.test(url.pathname + url.search))
  if (!hit) return new Response(JSON.stringify({ code: 'NOT_MOCKED', message: url.pathname }), { status: 404, headers: { 'Content-Type': 'application/json' } })
  const value = hit[1](method, body)
  return value === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } })
}
const [{ createRoot }, React, { RequestAnalysisLive }, { setApiSession }] = await Promise.all([
  import('react-dom/client'), import('react'), import('../../src/features/zr-request-analysis/RequestAnalysisLive'), import('../../src/shared/api/client'), import('../../src/app/styles')])
setApiSession('local-fixture', 'c-1')
createRoot(document.getElementById('root')!).render(React.createElement(RequestAnalysisLive, { projectId: P, requestId: R, projectName: '정기결제 플랫폼 운영·고도화', onBack: () => undefined, onUseLegacy: () => undefined, canApprove: true }))
