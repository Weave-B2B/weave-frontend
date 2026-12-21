/** 로컬 검증 전용: 요청 분석 신규 화면을 가상 응답으로 띄운다. 운영 API로 요청을 보내지 않는다.
 *  기본(cr02) 응답은 실서비스 CR-02(프로젝트 ㅁㄴㅇ, 2026-12-21 조회)의 목록·상세·검토 버전·분석 상태 값을 옮겼다. ID만 짧게 바꿨다.
 *  ?case=cr02(기본) | blocking | many | supplement | judged | estimate | running | error | frozen | fail
 *        | quote(산정·승인된 견적 v2, 이전 v1) | quote-pending(승인 전 견적) | attach-error(첨부 조회 실패) | sendfail(첫 발송 503)  · 쓰기 요청은 window.__writes 에 남는다.
 *  ?gmail=on(기본) | off(연결 없음) | nocompose(보내기 권한 없음). 메일은 가상 응답으로만 '보낸 것'으로 기록하고 실제로 보내지 않는다.
 *  저장한 판단은 이 탭의 sessionStorage에 두어 새로고침 뒤에도 남는지 볼 수 있다 */
if (!import.meta.env.DEV) throw new Error('Local fixture only')
const P = 'p-1', R = 'cr-2', RV = 'rv-2'
const params = new URLSearchParams(location.search)
const kase = params.get('case') || 'cr02'
const quoted = kase === 'quote' || kase === 'quote-pending'
const gmail = params.get('gmail') || 'on'
const now = '2026-12-21T03:22:30.123786Z'
const received = '2026-12-21T00:00:00Z'
const PROJECT = 'ㅁㄴㅇ'
const ORIGINAL = '[QA-1221] 가상 테스트 · 검색 필터와 영문 상세\n실제 업무 및 고객 발송 대상에서 제외합니다. 첨부 자료에서 검색 필터 동시 적용 범위와 영문 상세 번역 제공 주체를 확인해 주세요. 상품 수와 일정은 미정입니다.'
const items = [
  { requestItemId: 'ri-1', itemType: 'function', content: '검색 필터 — 동시 적용 범위 확인', requestSourceId: 's-1', sourceStart: 58, sourceEnd: 106, changeKind: null, intent: 'confirmation' },
  { requestItemId: 'ri-2', itemType: 'deadline', content: '요청 일정 — 미정', requestSourceId: 's-1', sourceStart: 107, sourceEnd: 123, changeKind: null, intent: 'inform' },
  { requestItemId: 'ri-3', itemType: 'dependency', content: '영문 상세 번역 — 번역 제공 주체 확인', requestSourceId: 's-1', sourceStart: 58, sourceEnd: 106, changeKind: null, intent: 'confirmation' },
]
type Judged = { pmJudgmentId: string; version: number; scopeStatus: string; judgmentReason: string | null; judgedAt: string }
const STORE = `fixture.judged.${kase}`
const seed: Record<string, Judged[]> = {
  'ri-1': kase === 'judged' || kase === 'estimate' || kase === 'frozen' || quoted ? [{ pmJudgmentId: 'j1', version: 1, scopeStatus: 'OUT_OF_SCOPE', judgmentReason: '기존 범위에 없는 동시 적용 조건', judgedAt: now }] : [],
  'ri-2': [], 'ri-3': [],
}
const judged: Record<string, Judged[]> = JSON.parse(sessionStorage.getItem(STORE) || 'null') || seed
const status = kase === 'running' ? 'running' : kase === 'error' ? 'error' : kase === 'estimate' ? 'waiting_final_review' : kase === 'frozen' || quoted ? 'completed' : 'waiting'
const questions = kase === 'judged' || kase === 'estimate' || kase === 'frozen' || quoted ? [] : [
  ...(kase === 'supplement' ? [
    { question_id: 'q-sup', text: '번역 검수 담당이 정해졌나요?', status: 'resolved', disposition: 'unknown', answer: '모름', item_ids: ['CR-2'], blocking: true, target: 'pm', reason: '검수 공수 산정에 필요해요', choices: [], allow_other: true, assumption_if_unknown: '고객 검수로 보고 산정해요', policy: { assumption_allowed: true } },
    { question_id: 'q-final', text: '상품 수 상한이 있나요?', status: 'open', item_ids: ['CR-1'], blocking: true, target: 'client', reason: '견적 금액 범위를 정하려면 필요해요', choices: ['100개 이하', '100개 초과'], allow_other: true, assumption_if_unknown: null, policy: { block_level: 'final_review' } }] : []),
  ...(kase === 'many' ? [
    { question_id: 'q-scope-1', text: '가격 범위와 브랜드 필터를 함께 적용하는 기능을 정의한 기준선 문서가 있나요?', status: 'open', item_ids: ['CR-1'], blocking: true, target: 'pm', reason: '계약 범위를 판단할 근거가 없어요', choices: ['있음', '없음'], allow_other: true, assumption_if_unknown: '기준선에 없는 것으로 보고 추가 범위로 검토해요' },
    { question_id: 'q-final', text: '상품 수 상한이 있나요?', status: 'open', item_ids: ['CR-1', 'CR-2'], blocking: true, target: 'client', reason: '견적 금액 범위를 정하려면 필요해요', choices: ['100개 이하', '100개 초과'], allow_other: true, assumption_if_unknown: null, policy: { block_level: 'final_review' } },
    { question_id: 'q-all', text: '이번 요청의 회신 기한이 정해져 있나요?', status: 'open', item_ids: [], blocking: false, target: 'pm', reason: '회신 일정 안내에 필요해요', choices: [], allow_other: true, assumption_if_unknown: null },
    { question_id: 'q-sup', text: '번역 검수 담당이 정해졌나요?', status: 'resolved', disposition: 'unknown', answer: '모름', item_ids: ['CR-2'], blocking: true, target: 'pm', reason: '검수 공수 산정에 필요해요', choices: [], allow_other: true, assumption_if_unknown: '고객 검수로 보고 산정해요', policy: { assumption_allowed: true } }] : []),
  ...(kase === 'blocking' || kase === 'fail' ? [{ question_id: 'q-scope-1', text: '가격 범위와 브랜드 필터를 함께 적용하는 기능을 정의한 기준선 문서가 있나요?', status: 'open', item_ids: ['CR-1'], blocking: true, target: 'pm', reason: '계약 범위를 판단할 근거가 없어요', choices: ['있음', '없음'], allow_other: true, assumption_if_unknown: '기준선에 없는 것으로 보고 추가 범위로 검토해요' }] : []),
  { question_id: `reply-${R}-2`, field: 'reply', text: 'R2 확인문의 답변: 영문 상세 번역 — 번역 제공 주체 확인', status: 'open', item_ids: ['CR-2'], blocking: false, target: 'pm', reason: '고객 답장에 넣을 회신 내용', choices: [], allow_other: true, assumption_if_unknown: null, answer: null, disposition: null, stage: 'agent3' },
]
const view = { runId: 'run-214ba212', status, action: null, reason: status === 'error' ? '기준선이 바뀌었어요. 현재 기준선으로 다시 분석해 주세요.' : '미확정 항목·단가·계약 판단이 남아 있어 최종 확정을 보류합니다.', stateRevision: 32,
  failureCode: status === 'error' ? 'BASELINE_SUPERSEDED' : null, runCreatedAt: now, runRequesterName: 'User Test',
  agentStates: { agent1: { status: 'COMPLETED', currentResultId: 'a1', resultRevision: 1, stale: false }, agent2: { status: 'COMPLETED', currentResultId: 'a2', resultRevision: 1, stale: false }, agent3: { status: status === 'running' ? 'RUNNING' : 'COMPLETED', currentResultId: 'a3', resultRevision: 1, stale: false } },
  questions, items: [
    { item_id: 'CR-1', request_item_id: 'ri-1', display_no: 'R1', item_type: 'function', intent: 'confirmation', text: items[0].content },
    { item_id: 'CR-2', request_item_id: 'ri-3', display_no: 'R2', item_type: 'dependency', intent: 'confirmation', text: items[2].content },
    { item_id: 'CR-3', request_item_id: 'ri-2', display_no: 'R3', item_type: 'deadline', intent: 'inform', text: items[1].content } ],
  latestScopeAnalysis: { status: 'READY_FOR_REVIEW', assessments: [{ item_id: 'CR-1', label: 'unclear', evidence: [], evidence_level: 'none', rationale: '제공된 기준선 자료에서 검색 필터의 동시 적용 범위를 확인할 수 있는 조항을 찾지 못했습니다. 확인된 변경합의서는 배송 조회 링크를 다루므로 이 문의의 근거로 사용할 수 없습니다.', missing_info: ['검색 필터의 동시 적용 범위를 규정한 기준선 문서 또는 해당 조항이 필요합니다.'], uncertainties: [] }], gaps: [] },
  documents: { email: { body: '안녕하세요, 담당자님.\n\n범위 확인 문의에 답변드리오니 정리된 내용을 확인해 주시기 바랍니다.\n\n1. 문의 내용 및 확인 결과\n- 검색 필터 — 동시 적용 범위 확인\n  · 확인 결과: 추가 확인이 필요합니다.\n\n회신 사항\n- 영문 상세 번역 — 번역 제공 주체 확인: [PM 회신 입력 필요]\n\n위 내용을 검토하시고 의견을 회신해 주시면 감사하겠습니다. 감사합니다.', subject: '문의하신 내용 확인 결과 안내', status: 'customer_unagreed_draft' } },
  estimateSummary: { estimates: [], resultStatus: 'NOT_REQUIRED', conditional_item_ids: [] },
  todos: [{ todo_id: 'answer_confirmation:CR-1', kind: 'answer_confirmation', title: 'R1 확인문의 답변', item_ids: ['CR-1'], owner: 'pm', status: 'pending' }, { todo_id: 'pm_reply:CR-2', kind: 'pm_reply', title: 'R2 확인문의 답변', item_ids: ['CR-2'], owner: 'pm', status: 'pending' }, { todo_id: 'draft_reply', kind: 'draft_reply', title: '답장 초안 작성', item_ids: [], owner: 'ai', status: 'pending' }] }
const estimate = kase === 'estimate' ? { totalMd: 3, mdByRole: { FE: 3 }, totalCost: 900000, totalPrice: 1200000, margin: 0.25, currency: 'KRW', supplyAmount: 1200000,
  lines: [{ estimateLineId: 'e1', requestItemId: 'ri-1', jobRoleCode: 'FE', task: '검색 필터 동시 적용', estimatedMd: 3, internalAmount: 900000, sellingAmount: 1200000, assumptions: null, estimateStatus: 'DRAFT', itemIds: ['ri-1'] }] } : { totalMd: null, mdByRole: null, totalCost: null, totalPrice: null, margin: null, currency: 'KRW', lines: [] }
const quotedEstimate = { totalMd: 3, mdByRole: { FE: 3 }, totalCost: 900000, totalPrice: 1200000, margin: 0.25, currency: 'KRW', supplyAmount: 1200000, vat: 120000, grandTotal: 1320000, pricing: { input_hash: 'calc-2' },
  lines: [{ estimateLineId: 'e1', requestItemId: 'ri-1', jobRoleCode: 'FE', task: '검색 필터 동시 적용', estimatedMd: 3, internalAmount: 900000, sellingAmount: 1200000, assumptions: null, estimateStatus: 'DRAFT', itemIds: ['ri-1'] }] }
const proposal = (n: number, id: string, hash: string, calc: string) => ({ proposalVersionId: id, reviewVersionId: RV, versionNo: n, proposalText: `검색 필터 동시 적용 범위 추가 (v${n})`, proposedAmount: 1200000, currency: 'KRW', contentHash: hash,
  status: 'DRAFT', frozenAt: null, createdAt: n === 1 ? '2026-12-20T02:00:00Z' : '2026-12-21T02:00:00Z', createdBy: 'm-1', calculationSnapshotHash: calc,
  registrationDetails: { title: '검색 필터 동시 적용 변경 견적', recipient: '이서진 매니저', validUntil: '2027-01-20', deliveryImpact: '1주 추가' } })
const proposals = quoted ? [proposal(1, 'pv-1', 'h-1', 'calc-1'), proposal(2, 'pv-2', 'h-2', 'calc-2')] : []
const approvals: Record<string, unknown> = kase === 'quote' ? { 'pv-2': { internalApprovalId: 'ap-2', internalApprovalStatus: 'APPROVED', approvedContentHash: 'h-2', requestedAt: '2026-12-21T02:10:00Z', approvalDecidedAt: '2026-12-21T02:20:00Z', approvalReason: '확인' } }
  : kase === 'quote-pending' ? { 'pv-2': { internalApprovalId: 'ap-2', internalApprovalStatus: 'PENDING', approvedContentHash: 'h-2', requestedAt: '2026-12-21T02:10:00Z', approvalDecidedAt: null, approvalReason: null } } : {}
const agreementHistory: { type: string; occurredAt: string; referenceId: string; status: string; summary: string }[] = []
// 서버 규칙(ChangeRequestQuotationAttachmentService)과 같은 첨부 판단: 산정 줄이 없으면 required=false, 있으면 승인된 최신 견적만 붙일 수 있다
const attachmentView = () => !quoted ? { required: false, quotation: null, fileName: null, blockedReason: null }
  : kase === 'quote' ? { required: true, quotation: { proposalId: 'pv-2', contentHash: 'h-2', approvalId: 'ap-2' }, fileName: 'CR-02_변경견적서_v2.pdf', blockedReason: null }
  : { required: true, quotation: null, fileName: null, blockedReason: '최신 변경견적서의 내부 확인(승인)을 완료해 주세요.' }
const MAIL_STORE = `fixture.mail.${kase}`
const mailState: { replies: Record<string, unknown>[]; keys: Record<string, unknown>; closed: boolean; failedOnce: boolean } = JSON.parse(sessionStorage.getItem(MAIL_STORE) || 'null') || { replies: [], keys: {}, closed: false, failedOnce: false }
const saveMail = () => sessionStorage.setItem(MAIL_STORE, JSON.stringify(mailState))
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
const chatLog: Record<string, unknown>[] = []
const routes: [RegExp, (m: string, body: unknown) => unknown][] = [
  [/\/auth\/refresh$/, () => ({ accessToken: 'local-fixture', expiresIn: 3600 })],
  [/\/users\/me$/, () => ({ memberId: 'm-1', userId: 'u-1', name: 'User Test', email: 'qa@example.test', companies: [{ companyId: 'c-1', companyName: '테스트 회사', role: 'OWNER', companyMemberId: 'm-1' }], selectedCompanyId: 'c-1' })],
  [/\/change-requests\/new-count$/, () => ({ count: 0 })],
  [new RegExp(`/projects/${P}/access$`), () => ({ canView: true, canManage: true, role: 'PM' })],
  [new RegExp(`/projects/${P}/baselines/current$`), () => ({ currentBaseline: { baselineId: 'b-1', baselineVersionNo: 1, documents: [] } })],
  [new RegExp(`/projects/${P}/documents$`), () => []],
  [new RegExp(`/projects/${P}$`), () => ({ projectId: P, projectName: PROJECT, customerName: PROJECT, contractType: 'FIXED_PRICE', contractAmount: null, projectCurrency: 'KRW', currentBaseline: { baselineVersionNo: 1 }, currentRateCard: { rateCardVersionId: 'rc', rateCardVersionNo: 2 }, summary: { changeRequestCount: 2, agreedAmount: 0, billedAmount: 0, pendingBillingAmount: 0 } })],
  [new RegExp(`/projects/${P}/change-requests(\\?|$)`), () => ({ items: [
    { changeRequestId: R, projectId: P, crNumber: 'CR-02', title: '[QA-1221] 가상 테스트 · 검색 필터와 영문 상세', aiTitle: '검색 필터·영문 번역 확인', progressStatus: 'RECEIVED', needsReanalysis: false, createdAt: '2026-12-21T03:22:08.571813Z', receivedAt: received, channel: 'MEETING', analysisRunStatus: kase === 'running' ? 'RUNNING' : kase === 'error' ? 'FAILED' : 'HELD', requestKind: 'INQUIRY', favorite: false, isNew: false,
      scopeSummary: { totalItems: 3, pm: { judgedItems: 0, inScope: 0, outOfScope: 0, unclear: 0, unjudged: 3 }, ai: null, analysisStatus: null, items: [] } },
    { changeRequestId: 'cr-1', projectId: P, crNumber: 'CR-01', title: '안녕하세요, 플로워웍스 담당자님', aiTitle: '검색 유지·영문 페이지 검토', progressStatus: 'RECEIVED', needsReanalysis: true, createdAt: '2026-12-09T00:00:00Z', receivedAt: '2026-12-09T00:00:00Z', channel: 'EMAIL', analysisRunStatus: 'HELD', requestKind: 'CHANGE', favorite: false, isNew: false,
      scopeSummary: { totalItems: 5, pm: { judgedItems: 0, inScope: 0, outOfScope: 0, unclear: 0, unjudged: 5 }, ai: null, analysisStatus: null, items: [] } }],
    page: 0, size: 100, totalElements: 2, totalPages: 1, hasNext: false })],
  [/\/change-requests$/, () => ({ items: [], page: 0, size: 100, totalElements: 0, totalPages: 0, hasNext: false })],
  [new RegExp(`/change-requests/${R}/review-versions/${RV}$`), () => ({ reviewVersionId: RV, reviewStatus: kase === 'frozen' || quoted ? 'FROZEN' : 'DRAFT', itemRevision: 1, reviewVersionNo: 1, questionRevision: 0, questions: [], items })],
  [new RegExp(`/change-requests/${R}/scope-analysis$`), () => ({ changeRequestId: R, reviewVersionId: RV, latestStatus: 'COMPLETED', analysis: null, items: [] })],
  [new RegExp(`/change-requests/${R}/impact-analysis$`), () => ({ changeRequestId: R, reviewVersionId: RV, aiAnalysisId: null, analysisStatus: kase === 'estimate' ? 'COMPLETED' : null, resultStatus: null, errorCode: null, retryable: null })],
  [new RegExp(`/change-requests/${R}/orchestrations/status$`), () => view],
  [new RegExp(`/change-requests/${R}/orchestrations/progress`), () => ({ runId: view.runId, events: [], lastSeq: 0 })],
  [new RegExp(`/change-requests/${R}/orchestrations/answers$`), (_m, body) => { const b = body as { questionId: string; answer: string }; view.questions = view.questions.map((q) => q.question_id === b.questionId ? { ...q, status: 'resolved', answer: b.answer, disposition: 'provided' } : q); view.stateRevision++; return view }],
  [new RegExp(`/change-requests/${R}/orchestrations/reanalyze$`), () => { view.status = 'waiting_final_review'; view.reason = ''; view.stateRevision++; return view }],
  [new RegExp(`/change-requests/${R}/chat/messages`), (method, body) => {
    if (method === 'GET') return { threadId: 't-1', projectId: P, changeRequestId: R, messages: chatLog }
    const text = (body as { question?: string }).question || ''
    const base = { threadId: 't-1', projectId: P, changeRequestId: R, clientMessageId: null, createdAt: new Date().toISOString(), citations: [] }
    const user = { ...base, messageId: `u${chatLog.length}`, role: 'USER', content: text }
    const ai = { ...base, messageId: `a${chatLog.length}`, role: 'ASSISTANT', content: '가상 응답이에요. 실제 AI를 호출하지 않았어요.' }
    chatLog.push(user, ai)
    return { threadId: 't-1', userMessage: user, assistantMessage: ai }
  }],
  [new RegExp(`/change-requests/${R}/view$`), () => null],
  [new RegExp(`/change-requests/${R}$`), () => ({ changeRequestId: R, projectId: P, title: '[QA-1221] 가상 테스트 · 검색 필터와 영문 상세', crNumber: 'CR-02', progressStatus: mailState.closed ? 'CLOSED' : 'RECEIVED', createdAt: '2026-12-21T03:22:08.571813Z', reviewVersionId: RV, needsReanalysis: false, intake: null,
    sources: [{ requestSourceId: 's-1', originalText: ORIGINAL, summary: '검색 필터의 동시 적용 범위와 영문 상세 번역 제공 주체 확인을 요청했습니다. 상품 수와 일정은 미정입니다.', requester: quoted ? '이서진 매니저 <seojin@example.test>' : null, channel: quoted ? 'EMAIL' : 'MEETING', receivedAt: received, attachments: [{ fileObjectId: 'f-1', fileName: 'Ziper_QA_scope.pdf', fileSize: 2807, contentType: 'application/pdf' }] }] })],
  [new RegExp(`/estimates/reviews/${RV}$`), () => quoted ? quotedEstimate : estimate],
  [new RegExp(`/agreements/reviews/${RV}/proposals$`), () => proposals],
  [new RegExp(`/agreements/reviews/${RV}/history$`), () => agreementHistory],
  [/\/mail\/gmail\/connection$/, () => gmail === 'off' ? null : { mailConnectionId: 'mc-1', emailAddress: 'pm@example.test', connectionStatus: 'ACTIVE', watching: false, watchExpiresAt: null, lastSyncedAt: null, createdAt: now, tokenExpiresAt: '2099-01-01T00:00:00Z', canCompose: gmail !== 'nocompose' }],
  [new RegExp(`/change-requests/${R}/gmail-replies$`), () => mailState.replies],
  [new RegExp(`/change-requests/${R}/gmail-drafts$`), () => ({ draftId: `d-${Date.now()}`, threadId: null })],
  [/\/files\/[^/]+\/download-url/, () => ({ downloadUrl: 'about:blank', originalFilename: 'Ziper_QA_scope.pdf', mimeType: 'application/pdf', expiresAt: now })],
  [/\/projects(\?|$)/, () => ({ tabCounts: { inProgress: 1, completed: 0, all: 1, needsReview: 1, favorites: 0 }, content: [{ projectId: P, projectName: PROJECT, customerName: PROJECT }] })],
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
  // fail: 답변 저장은 첫 번째만 실패한다 (다시 저장 확인용)
  if (kase === 'fail' && method === 'POST' && /orchestrations\/answers$/.test(url.pathname) && !sessionStorage.getItem('fixture.answerFailed')) {
    sessionStorage.setItem('fixture.answerFailed', '1')
    return new Response(JSON.stringify({ code: 'INTERNAL_ERROR', message: '서버에 일시적인 문제가 있어요.' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
  }
  const judgment = /\/request-items\/(ri-\d)\/judgments$/.exec(url.pathname)
  if (judgment) {
    const id = judgment[1]
    if (method === 'POST' && kase === 'fail') return new Response(JSON.stringify({ code: 'INTERNAL_ERROR', message: '서버에 일시적인 문제가 있어요.' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
    if (method === 'POST' && kase === 'frozen') return new Response(JSON.stringify({ code: 'SCOPE_REVIEW_VERSION_FROZEN', message: '확정된 검토 버전은 변경할 수 없습니다.' }), { status: 409, headers: { 'Content-Type': 'application/json' } })
    if (method === 'POST') { const b = body as { scopeStatus: string; judgmentReason: string | null }; judged[id] = [{ pmJudgmentId: `j${Date.now()}`, version: (judged[id]?.length || 0) + 1, scopeStatus: b.scopeStatus, judgmentReason: b.judgmentReason, judgedAt: new Date().toISOString() }, ...(judged[id] || [])]; sessionStorage.setItem(STORE, JSON.stringify(judged)); return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }) }
    return new Response(JSON.stringify({ requestItemId: id, judgments: judged[id] || [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  if (/\/gmail-attachment$/.test(url.pathname)) return kase === 'attach-error' ? json({ code: 'INTERNAL_ERROR', message: '첨부 상태를 확인하지 못했습니다.' }, 500) : json(attachmentView())
  if (method === 'POST' && /\/gmail-send$/.test(url.pathname)) {
    const b = body as { to: string; subject: string; idempotencyKey: string; quotation?: { proposalId: string; contentHash: string; approvalId: string } | null }
    if (mailState.keys[b.idempotencyKey]) return json({ ...(mailState.keys[b.idempotencyKey] as object), alreadySent: true })
    if (kase === 'sendfail' && !mailState.failedOnce) { mailState.failedOnce = true; saveMail(); return json({ code: 'MAIL_GMAIL_UNAVAILABLE', message: 'Gmail에 잠시 연결하지 못했습니다.' }, 503) }
    const view = attachmentView()
    const q = b.quotation, cur = view.quotation
    if (!view.required && q) return json({ code: 'AGREEMENT_PROPOSAL_PDF_STALE', message: '최신 산정을 견적서에 반영한 뒤 다시 확인해 주세요.' }, 409)
    if (view.required && (view.blockedReason || !cur)) return json({ code: 'AGREEMENT_APPROVAL_REQUIRED', message: '승인 조건이 충족되지 않았습니다.' }, 400)
    if (view.required && (!q || q.proposalId !== cur?.proposalId || q.contentHash !== cur?.contentHash || q.approvalId !== cur?.approvalId)) return json({ code: 'AGREEMENT_PROPOSAL_PDF_STALE', message: '최신 산정을 견적서에 반영한 뒤 다시 확인해 주세요.' }, 409)
    const sentAt = new Date().toISOString()
    const result = { messageId: `m-${mailState.replies.length + 1}`, threadId: null, fromEmail: 'pm@example.test', to: b.to, sentAt, alreadySent: false }
    mailState.keys[b.idempotencyKey] = result
    mailState.replies.unshift({ mailReplyId: `r-${mailState.replies.length + 1}`, fromEmail: 'pm@example.test', recipientEmail: b.to, subject: b.subject, gmailMessageId: result.messageId, gmailThreadId: null, sentAt })
    mailState.closed = true // 서버: 회신을 보내면 요청을 CLOSED로 바꾼다
    if (q) agreementHistory.unshift({ type: 'DELIVERY', occurredAt: sentAt, referenceId: `dr-${Date.now()}`, status: 'DELIVERED', summary: b.to })
    saveMail()
    return json(result)
  }
  const pdf = /\/agreements\/proposals\/([^/]+)\/pdf\/QUOTATION$/.exec(url.pathname)
  if (pdf) {
    const download = url.searchParams.get('download') === 'true', approvalId = url.searchParams.get('approvalId')
    const latest = pdf[1] === 'pv-2' && url.searchParams.get('expectedContentHash') === 'h-2'
    if (!latest) return json({ code: 'AGREEMENT_PROPOSAL_PDF_STALE', message: '최신 산정을 견적서에 반영한 뒤 다시 확인해 주세요.' }, 409)
    if (download && !approvalId) return json({ code: 'AGREEMENT_APPROVAL_REQUIRED', message: '승인 조건이 충족되지 않았습니다.' }, 400)
    const bytes = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'
    return new Response(new Blob([bytes], { type: 'application/pdf' }), { status: 200, headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': "attachment; filename*=UTF-8''CR-02_%EB%B3%80%EA%B2%BD%EA%B2%AC%EC%A0%81%EC%84%9C_v2.pdf" } })
  }
  const approval = /\/estimates\/proposals\/([^/]+)\/approval$/.exec(url.pathname)
  if (approval && method === 'GET') return approvals[approval[1]] ? json(approvals[approval[1]]) : json({ code: 'NOT_FOUND', message: '없음' }, 404)
  const hit = routes.find(([re]) => re.test(url.pathname + url.search))
  if (!hit) return new Response(JSON.stringify({ code: 'NOT_MOCKED', message: url.pathname }), { status: 404, headers: { 'Content-Type': 'application/json' } })
  const value = hit[1](method, body)
  return value === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } })
}
const [{ createRoot }, React, { RequestAnalysisLive }, { setApiSession }, { SidebarContext }] = await Promise.all([
  import('react-dom/client'), import('react'), import('../../src/features/zr-request-analysis/RequestAnalysisLive'), import('../../src/shared/api/client'), import('../../src/components/Sidebar'), import('../../src/app/styles')])
setApiSession('local-fixture', 'c-1')
// 실서비스와 같은 왼쪽 메뉴가 보이도록 로그인 후 메뉴 값을 준다. 메뉴를 눌러도 이동하지 않는다
const stay = () => undefined
const sidebar = { workspace: '테스트 회사', role: 'OWNER', onHome: stay, onProjects: stay, onRequests: stay, onSettings: stay, onInvoice: stay, onOpportunities: stay, onAgreements: stay,
  userName: 'User Test', userEmail: 'qa@example.test', favorites: [{ id: P, name: PROJECT }], onOpenFavorite: stay, newRequestCount: 0 }
createRoot(document.getElementById('root')!).render(React.createElement(SidebarContext.Provider, { value: sidebar },
  React.createElement(RequestAnalysisLive, { projectId: P, requestId: R, projectName: PROJECT, onBack: () => undefined, onUseLegacy: () => undefined, canApprove: true })))
