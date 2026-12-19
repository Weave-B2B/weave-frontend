import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const client = await server.ssrLoadModule('/src/shared/api/client.ts')
const workflow = await server.ssrLoadModule('/src/features/ai-workspace/api/workflow.ts')
const documents = await server.ssrLoadModule('/src/features/documents/api/documents.ts')
const originalFetch = globalThis.fetch
const respond = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
after(async () => { globalThis.fetch = originalFetch; await server.close() })

test('local context is sent to API; server errors preserve code and do not retry writes', async () => {
  let calls = 0
  client.setDevelopmentContext({ companyId: 'company', memberId: 'member', role: 'PM' })
  globalThis.fetch = async (path, init) => {
    calls++
    assert.equal(path, '/api/v1/projects')
    assert.equal(init.headers.get('X-Dev-Company-Id'), 'company')
    assert.equal(init.headers.get('X-Dev-Member-Id'), 'member')
    assert.equal(init.credentials, 'include')
    return respond({ code: 'GLOBAL_FORBIDDEN', message: '권한 없음' }, 403)
  }
  await assert.rejects(client.api('/api/v1/projects', client.jsonBody({})), (error) => error.status === 403 && error.code === 'GLOBAL_FORBIDDEN' && error.message === '권한 없음')
  assert.equal(calls, 1)
})

test('PDF upload verifies storage completion before document creation and never leaks API credentials', async () => {
  const calls = []
  globalThis.fetch = async (path, init) => {
    calls.push(path)
    if (path.endsWith('/upload-url')) {
      const payload = JSON.parse(init.body)
      assert.match(payload.sha256, /^[a-f0-9]{64}$/); assert.equal(payload.filePurpose, 'CONTRACT_DOCUMENT')
      return respond({ fileObjectId: 'file', uploadUrl: 'https://storage.test/signed', method: 'PUT', requiredHeaders: { 'Content-Type': 'application/pdf' } })
    }
    if (path === 'https://storage.test/signed') {
      assert.equal(init.credentials, 'omit'); assert.equal(init.method, 'PUT'); assert.equal(new Headers(init.headers).has('X-Dev-Member-Id'), false)
      return new Response(null, { status: 200 })
    }
    if (path.endsWith('/complete')) return respond({ uploadStatus: 'UPLOADED' })
    assert.equal(path, '/api/v1/projects/project/documents')
    assert.equal(JSON.parse(init.body).fileObjectId, 'file')
    return respond({ documentId: 'document' }, 201)
  }
  const fileObjectId = await documents.uploadFile('project', new File(['%PDF-test'], 'contract.pdf', { type: 'application/pdf' }))
  await documents.createDocument('project', { documentTitle: '계약서', documentType: 'CONTRACT', fileObjectId, documentApprovalStatus: 'APPROVED', documentEffectiveDate: null })
  assert.deepEqual(calls, ['/api/v1/projects/project/files/upload-url', 'https://storage.test/signed', '/api/v1/projects/project/files/file/complete', '/api/v1/projects/project/documents'])
})

test('failed storage upload prevents completion and document registration', async () => {
  const calls = []
  globalThis.fetch = async (path) => {
    calls.push(path)
    return path.endsWith('/upload-url') ? respond({ fileObjectId: 'file', uploadUrl: 'https://storage.test/fail', method: 'PUT', requiredHeaders: {} }) : respond({}, 503)
  }
  await assert.rejects(documents.uploadFile('project', new File(['%PDF'], 'contract.pdf', { type: 'application/pdf' })), /503/)
  assert.equal(calls.length, 2)
})

test('item save sends optimistic revision and surfaces conflict', async () => {
  globalThis.fetch = async (_path, init) => {
    const payload = JSON.parse(init.body)
    assert.equal(init.method, 'PUT'); assert.equal(payload.expectedItemRevision, 7)
    return respond({ code: 'CR_ITEMS_OUTDATED', message: '다른 작업에서 변경됨' }, 409)
  }
  await assert.rejects(workflow.saveItems('project', 'request', 'review', { expectedItemRevision: 7, reason: '검토', items: [] }), (error) => error.status === 409 && error.code === 'CR_ITEMS_OUTDATED')
})

test('proxy HTML errors and network failures are actionable errors', async () => {
  globalThis.fetch = async () => new Response('<html>Vite fallback</html>', { status: 200 })
  await assert.rejects(client.api('/api/v1/projects'), (error) => error.code === 'INVALID_RESPONSE')
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
  await assert.rejects(client.api('/api/v1/projects'), (error) => error.code === 'NETWORK_ERROR')
})

test('document options send only changed fields and map backend rule errors', async () => {
  const dialog = await server.ssrLoadModule('/src/features/ai-workspace/DocumentOptionsDialog.tsx')
  assert.deepEqual(dialog.documentChanges({ approved: false, effectiveDate: '2026-11-01' }, 'APPROVED', '2026-11-01'), { documentApprovalStatus: 'APPROVED' })
  assert.deepEqual(dialog.documentChanges({ approved: true, effectiveDate: null }, 'APPROVED', '2026-12-01'), { documentEffectiveDate: '2026-12-01' })
  assert.deepEqual(dialog.documentChanges({ approved: true, effectiveDate: '2026-11-01' }, 'APPROVED', ''), {})
  assert.match(dialog.documentOptionError(new client.ApiError(400, 'PROJECT_DOCUMENT_VERSION_IN_BASELINE', 'x')), /초안으로 되돌릴 수 없습니다/)
  assert.match(dialog.documentOptionError(new client.ApiError(403, 'GLOBAL_FORBIDDEN', 'x')), /PM만/)

  const calls = []
  globalThis.fetch = async (path, init) => { calls.push([path, init.method, init.body]); return respond({}) }
  await workflow.updateDocumentVersion('project', 'doc', 'ver', { documentApprovalStatus: 'APPROVED' })
  await workflow.retryDocumentProcessing('project', 'doc', 'ver')
  assert.deepEqual(calls, [
    ['/api/v1/projects/project/documents/doc/versions/ver', 'PATCH', '{"documentApprovalStatus":"APPROVED"}'],
    ['/api/v1/projects/project/documents/doc/versions/ver/processing/retry', 'POST', '{}'],
  ])
})

test('impact workbook uses its own upload purpose and never requests a baseline or indexing', async () => {
  const calls=[]
  globalThis.fetch=async(path,init)=>{
    calls.push(path)
    if(path.endsWith('/upload-url')) {
      const body=JSON.parse(init.body)
      assert.equal(body.filePurpose,'IMPACT_WORKBOOK')
      assert.equal(body.mimeType,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      return respond({fileObjectId:'excel',uploadUrl:'https://storage.test/workbook',method:'PUT',requiredHeaders:{'Content-Type':body.mimeType}})
    }
    if(path==='https://storage.test/workbook') { assert.equal(init.credentials,'omit'); return new Response(null,{status:200}) }
    if(path.endsWith('/complete')) return respond({uploadStatus:'UPLOADED'})
    const body=JSON.parse(init.body)
    assert.equal(body.documentType,'IMPACT_WORKBOOK'); assert.equal(body.fileObjectId,'excel'); assert.equal(body.baselineApply,undefined)
    return respond({processingStatus:'STORED'})
  }
  const fileObjectId=await documents.uploadFile('project',new File(['xlsx'],'schedule.xlsx'),'IMPACT_WORKBOOK')
  await documents.createDocument('project',{documentTitle:'일정',documentType:'IMPACT_WORKBOOK',fileObjectId,documentApprovalStatus:'APPROVED',documentEffectiveDate:null})
  assert.equal(calls.length,4)
  assert.ok(calls.every(x=>!x.includes('/baselines')&&!x.includes('ingest')))
})

test('workbook type mismatch is rejected before any upload', async()=>{
  globalThis.fetch=async()=>{throw Error('must not call')}
  await assert.rejects(documents.uploadFile('p',new File(['xlsx'],'schedule.xlsx'),'CONTRACT_DOCUMENT'),/PDF/)
  await assert.rejects(documents.uploadFile('p',new File(['pdf'],'contract.pdf',{type:'application/pdf'}),'IMPACT_WORKBOOK'),/XLSX/)
})

test('stored workbook shows embedding exclusion and no contract-baseline guidance',async()=>{
  const document={title:'일정',version:'V1',approved:true,effectiveDate:null,processingStatus:'STORED'}
  const React=await import('react'); const {renderToStaticMarkup}=await import('react-dom/server')
  const {DocumentOptionsDialog}=await server.ssrLoadModule('/src/features/ai-workspace/DocumentOptionsDialog.tsx')
  const markup=renderToStaticMarkup(React.createElement(DocumentOptionsDialog,{document,onClose(){},onSave(){},onRetry(){}}))
  assert.match(markup,/계약 기준선과 임베딩에는 포함되지 않습니다/)
  assert.doesNotMatch(markup,/색인 재시도|승인 완료 문서만 기준선에/)
})

test('impact recalculation and question answers use the Supervisor route and version contract',async()=>{
 const calls=[]
 globalThis.fetch=async(path,init)=>{calls.push({path,body:JSON.parse(init.body)});return respond({status:'ready'})}
 await workflow.recalculateOrchestration('project','request')
 await workflow.answerOrchestration('project','request',{expectedStateRevision:7,operationId:'answer-op',questionId:'q1',answer:'가능합니다',disposition:'provided'})
 assert.match(calls[0].path,/orchestrations\/recalculate$/)
 assert.equal(calls[0].body.autoExecute,true)
 assert.match(calls[1].path,/orchestrations\/answers$/)
 assert.equal(calls[1].body.expectedStateRevision,7)
 assert.equal(calls[1].body.questionId,'q1')
})
test('quote registration persists recipient and validity separately from customer delivery',async()=>{
 const agreement=await server.ssrLoadModule('/src/features/agreements/api/estimateAgreement.ts')
 const calls=[]
 globalThis.fetch=async(path,init)=>{calls.push({path,body:JSON.parse(init.body)});return respond({})}
 await agreement.updateProposalDraft('proposal',{proposalText:'조건',proposedAmount:100,currency:'KRW',calculationSnapshotHash:'a'.repeat(64),expectedContentHash:'b'.repeat(64),registrationDetails:{title:'견적',recipient:'고객 담당자',validUntil:'2026-12-09',deliveryImpact:'협의 필요'}})
 await agreement.requestEstimateReview('proposal',{reviewerMemberId:'reviewer',expectedContentHash:'b'.repeat(64),memo:'확인 요청'})
 assert.equal(calls[0].body.registrationDetails.recipient,'고객 담당자')
 assert.equal(calls[0].body.expectedContentHash,'b'.repeat(64))
 assert.match(calls[1].path,/review-requests$/)
 assert.equal(calls.some(c=>c.path.endsWith('/deliveries')),false)
})
test('settlement plan saves explicit revision and source identity without issuing an invoice',async()=>{
 const settlement=await server.ssrLoadModule('/src/features/billing/api/settlement.ts')
 const calls=[]
 globalThis.fetch=async(path,init)=>{calls.push({path,method:init.method,body:JSON.parse(init.body)});return respond({})}
 await settlement.saveSettlementPlan('project',{expectedRevision:3,expectedContextHash:'context',rows:[{id:'row',installment:'1차',name:'착수금',basis:'계약 30%',amount:100,billingDate:null,invoiceId:null}]})
 assert.equal(calls[0].method,'PUT')
 assert.equal(calls[0].body.expectedRevision,3)
 assert.equal(calls[0].body.expectedContextHash,'context')
 assert.equal(calls.some(c=>c.path.endsWith('/issues')),false)
})

test('conditional NOT_REQUIRED switch API, eligibility helpers, and CTA rendering work end-to-end',async()=>{
 const calls=[]
 globalThis.fetch=async(path,init)=>{calls.push({path,method:init?.method,body:init?.body?JSON.parse(init.body):null});return respond({runId:'r1',status:'running',stateRevision:10,agentStates:{},estimateSummary:{}})}
 await workflow.reanalyzeOrchestration('proj','req')
 await workflow.runConditionalImpactEstimate('proj','req',['CR-1-1'])
 assert.match(calls[0].path,/orchestrations\/reanalyze$/)
 assert.equal(calls[0].body,null)
 assert.match(calls[1].path,/orchestrations\/reanalyze$/)
 assert.deepEqual(calls[1].body,{conditionalItemIds:['CR-1-1']})

 const orchestration={
  runId:'r1',status:'waiting_final_review',action:null,reason:null,stateRevision:9,
  agentStates:{agent3:{status:'COMPLETED',currentResultId:'res-a3',resultRevision:9,stale:false}},
  items:[
   {item_id:'CR-1-1',intent:'confirmation',text:'신규 API 포함 여부 확인'},
   {item_id:'CR-1-2',intent:'confirmation',text:'근거 미검증 확인 항목'},
   {item_id:'CR-1-3',intent:'confirmation',text:'범위 내 확인 항목'},
  ],
  latestScopeAnalysis:{assessments:[
   {item_id:'CR-1-1',label:'out_of_scope',rationale:'제외',evidence:[{doc_id:'d1',doc_version:'v1',section_id:'s1',quote:'제외',verified:true}]},
   {item_id:'CR-1-2',label:'out_of_scope',rationale:'미검증',evidence:[{doc_id:'d1',doc_version:'v1',section_id:'s1',quote:'미검증',verified:false}]},
   {item_id:'CR-1-3',label:'in_scope',rationale:'포함',evidence:[{doc_id:'d1',doc_version:'v1',section_id:'s1',quote:'포함',verified:true}]},
  ]},
  estimateSummary:{resultStatus:'NOT_REQUIRED',estimates:[]},
 }
 assert.deepEqual(workflow.findConditionalOutOfScopeItemIds(orchestration),['CR-1-1'])
 assert.equal(workflow.resolveEffectiveImpactResultStatus(null,orchestration),'NOT_REQUIRED')

 const React=await import('react')
 const {renderToStaticMarkup}=await import('react-dom/server')
 const {ImpactCard}=await server.ssrLoadModule('/src/features/ai-workspace/ImpactCard.tsx')
 const {ConditionalEstimateNotice}=await server.ssrLoadModule('/src/features/ai-workspace/FinalImpactEstimateScreen.tsx')

 const cardShown=renderToStaticMarkup(React.createElement(ImpactCard,{
  status:null,estimate:null,stale:false,running:false,canRun:true,onRun(){},itemNumbers:new Map(),
  orchestration,onConvertConditional(){},
 }))
 assert.match(cardShown,/별도 유상 건으로 공수·비용 산정 실행/)
 assert.match(cardShown,/계약 범위 밖 항목이지만 ‘확인 요청’으로 접수되어 자동 산정하지 않았습니다\. 유상 견적이 필요하면 아래에서 산정을 실행해 주세요\./)

 const cardReadOnly=renderToStaticMarkup(React.createElement(ImpactCard,{
  status:null,estimate:null,stale:false,running:false,canRun:false,onRun(){},itemNumbers:new Map(),
  orchestration,
 }))
 assert.doesNotMatch(cardReadOnly,/별도 유상 건으로 공수·비용 산정 실행/)
 assert.match(cardReadOnly,/계약 범위 밖 항목이지만 ‘확인 요청’으로 접수되어 자동 산정하지 않았습니다\./)
 assert.doesNotMatch(cardReadOnly,/아래에서 산정을 실행해 주세요/)

 const switchedOrchestration={
  ...orchestration,
  agentStates:{agent3:{status:'COMPLETED',currentResultId:'res-a3-2',resultRevision:11,stale:false}},
  estimateSummary:{resultStatus:'IMPACT_DRAFT_READY',estimates:[{item_ids:['CR-1-1'],status:'draft',lines:[]}]},
 }
 assert.equal(workflow.resolveEffectiveImpactResultStatus({resultStatus:'NOT_REQUIRED'},switchedOrchestration),'IMPACT_DRAFT_READY')

 const cardHidden=renderToStaticMarkup(React.createElement(ImpactCard,{
  status:{resultStatus:'NOT_REQUIRED',analysisStatus:'COMPLETED'},estimate:null,stale:false,running:false,canRun:true,onRun(){},itemNumbers:new Map(),
  orchestration:switchedOrchestration,onConvertConditional(){},
 }))
 assert.doesNotMatch(cardHidden,/별도 유상 건으로 공수·비용 산정 실행/)

 const noticeShown=renderToStaticMarkup(React.createElement(ConditionalEstimateNotice,{visible:true,showSwitch:true,disabled:false,onConvert(){}}))
 assert.match(noticeShown,/별도 유상 건으로 공수·비용 산정 실행/)
 assert.match(noticeShown,/계약 범위 밖 항목이지만 ‘확인 요청’으로 접수되어 자동 산정하지 않았습니다\. 유상 견적이 필요하면 아래에서 산정을 실행해 주세요\./)
 const noticeNoEligibility=renderToStaticMarkup(React.createElement(ConditionalEstimateNotice,{visible:true,showSwitch:false,disabled:false,onConvert(){}}))
 assert.doesNotMatch(noticeNoEligibility,/별도 유상 건으로 공수·비용 산정 실행/)
 assert.match(noticeNoEligibility,/추가 개발이나 유상 변경 요청으로 분류된 항목이 없어 영향 산정을 진행하지 않았습니다\./)

 assert.equal(workflow.resolveNotRequiredEstimateReason(orchestration),'conditional_out_of_scope')
 assert.equal(workflow.resolveNotRequiredEstimateReason({
  ...orchestration,
  items:[{item_id:'CR-1-2',intent:'confirmation',text:'근거 미검증 확인 항목'}],
  latestScopeAnalysis:{assessments:[{item_id:'CR-1-2',label:'out_of_scope',rationale:'미검증',evidence:[{doc_id:'d1',doc_version:'v1',section_id:'s1',quote:'미검증',verified:false}]}]},
 }),'unverified_confirmation')
 assert.equal(workflow.resolveNotRequiredEstimateReason({
  ...orchestration,
  items:[{item_id:'CR-1-3',intent:'confirmation',text:'범위 내 확인 항목'}],
  latestScopeAnalysis:{assessments:[{item_id:'CR-1-3',label:'in_scope',rationale:'포함',evidence:[{doc_id:'d1',doc_version:'v1',section_id:'s1',quote:'포함',verified:true}]}]},
 }),'in_scope')
 assert.equal(workflow.resolveNotRequiredEstimateReason({
  ...orchestration,
  items:[{item_id:'CR-1-4',intent:'change_request',text:'기승인 항목'}],
  latestScopeAnalysis:{assessments:[{item_id:'CR-1-4',label:'approved_change',rationale:'기승인'}]},
 }),'approved_change')
 assert.equal(workflow.resolveNotRequiredEstimateReason({
  ...orchestration,
  items:[{item_id:'CR-1-5',intent:'inform',text:'단순 안내'}],
  latestScopeAnalysis:{assessments:[]},
 }),'non_change')

 const inScopeNotice=renderToStaticMarkup(React.createElement(ConditionalEstimateNotice,{visible:true,showSwitch:false,disabled:false,reason:'in_scope',onConvert(){}}))
 assert.match(inScopeNotice,/기존 계약 범위에 포함된 요청으로 추가 공수·비용이 발생하지 않습니다\./)
 const approvedNotice=renderToStaticMarkup(React.createElement(ConditionalEstimateNotice,{visible:true,showSwitch:false,disabled:false,reason:'approved_change',onConvert(){}}))
 assert.match(approvedNotice,/이미 승인된 변경 합의에 포함된 항목으로 추가 산정 대상이 없습니다\./)
 const nonChangeNotice=renderToStaticMarkup(React.createElement(ConditionalEstimateNotice,{visible:true,showSwitch:false,disabled:false,reason:'non_change',onConvert(){}}))
 assert.match(nonChangeNotice,/기능 추가·변경 요청이 아닌 일반 문의로 영향 산정이 필요하지 않습니다\./)
 const unverifiedNotice=renderToStaticMarkup(React.createElement(ConditionalEstimateNotice,{visible:true,showSwitch:false,disabled:false,reason:'unverified_confirmation',onConvert(){}}))
 assert.match(unverifiedNotice,/확인 요청으로 분류되어 자동 산정되지 않았습니다\. 범위 판단과 계약 근거를 먼저 확인해 주세요\./)

 const {ImpactQuestionDraft}=await server.ssrLoadModule('/src/features/ai-workspace/FinalImpactEstimatePanels.tsx')
 const answeredDialog=renderToStaticMarkup(React.createElement(ImpactQuestionDraft,{
  projectId:'project',
  requestId:'request',
  questions:[],
  canEdit:false,
  canAnswer:false,
  onClose(){},
  data:{
   busy:true,
   mutation:null,
   actionError:'',
   actionNotice:'답변을 저장하고 총괄 실행을 이어갑니다.',
   state:{request:{review:{questions:[],itemRevision:1,questionRevision:1}}},
   supervisor:{data:{questions:[{question_id:'q1',text:'다운로드 권한 대상',status:'answered',answer:'PM만 가능',disposition:'provided'}]},loading:false,error:''},
   act:async()=>true,
   applySupervisor(){},
  },
 }))
 assert.match(answeredDialog,/다운로드 권한 대상/)
 assert.match(answeredDialog,/PM만 가능/)
 assert.doesNotMatch(answeredDialog,/저장된 질문이 없습니다\./)
 assert.match(answeredDialog,/<button type="button">닫기<\/button>/)

 const emptyDialog=renderToStaticMarkup(React.createElement(ImpactQuestionDraft,{
  projectId:'project',
  requestId:'request',
  questions:[],
  canEdit:true,
  canAnswer:true,
  onClose(){},
  data:{
   busy:false,
   mutation:null,
   actionError:'',
   actionNotice:'',
   state:{request:{review:{questions:[],itemRevision:1,questionRevision:1}}},
   supervisor:{data:{questions:[]},loading:false,error:''},
   act:async()=>true,
   applySupervisor(){},
  },
 }))
 assert.match(emptyDialog,/저장된 질문이 없습니다\./)

 const {EstimateBasisEvidence,extractAssumptionSummary,parseAssumptionDetail}=await server.ssrLoadModule('/src/features/ai-workspace/EstimateBasisEvidence.tsx')
 assert.equal(extractAssumptionSummary('분석 결과 화면 한 곳에 표시합니다. · 산정 근거: 로그 범위 정리\n[공수 내역] 합계 2h\n- 합의 2h [테스트 공수 기준 r1:v1]'),'분석 결과 화면 한 곳에 표시합니다.')
 const parsed=parseAssumptionDetail('분석 결과 화면 한 곳에 표시합니다. · 산정 근거: 로그 범위와 완료 기준을 정리합니다.\n[공수 내역] AI 초안 · PM 검토 필요 · 합계 2h\n- 표시 범위 합의 2h(1.5~3h) · 검토 1~2회 · 가정: 검토 2회까지 가정합니다.')
 assert.equal(parsed.summary,'분석 결과 화면 한 곳에 표시합니다.')
 assert.equal(parsed.rationale,'로그 범위와 완료 기준을 정리합니다.')
 assert.deepEqual(parsed.breakdown?.badges,['AI 초안','PM 검토 필요'])
 assert.equal(parsed.breakdown?.totalLabel,'합계 2h')
 assert.deepEqual(parsed.breakdown?.items,[{label:'표시 범위 합의 2h(1.5~3h) · 검토 1~2회',note:'검토 2회까지 가정합니다.'}])

 const basisHtml=renderToStaticMarkup(React.createElement(EstimateBasisEvidence,{
  loading:false,
  hoursPerMd:8,
  lines:[{
   estimateLineId:'line-1',
   requestItemId:'item-1',
   jobRoleId:'role-pm',
   jobRoleCode:'PM',
   task:'실행 로그 표시 범위와 인수 기준 정리',
   estimatedMd:0.25,
   internalRateSnapshot:0,
   sellingRateSnapshot:0,
   internalAmount:0,
   sellingAmount:0,
   assumptions:'분석 결과 화면 한 곳에 표시합니다. · 산정 근거: 로그 범위와 완료 기준을 정리합니다.\n[공수 내역] AI 초안 · PM 검토 필요 · 합계 2h\n- 표시 범위 합의 2h(1.5~3h) · 검토 1~2회 · 가정: 검토 2회까지 가정합니다.',
   sharedWorkKey:null,
   estimateStatus:'DRAFT',
   estimateEditReason:null,
   createdAt:'2026-12-17T00:00:00Z',
   createdBy:'user-1',
   confirmedAt:null,
   confirmedBy:null,
   itemIds:['item-1'],
  }],
 }))
 assert.match(basisHtml,/작업별 가정 보기 \(1\)/)
 assert.match(basisHtml,/wv-final-impact__assumption-card/)
 assert.match(basisHtml,/>PM</)
 assert.match(basisHtml,/>2h</)
 assert.match(basisHtml,/>가정<\/span><p>분석 결과 화면 한 곳에 표시합니다\.<\/p>/)
 assert.match(basisHtml,/>근거<\/span><p>로그 범위와 완료 기준을 정리합니다\.<\/p>/)
 assert.match(basisHtml,/>합계 2h</)
 assert.match(basisHtml,/표시 범위 합의 2h\(1\.5~3h\) · 검토 1~2회/)
 assert.match(basisHtml,/가정: 검토 2회까지 가정합니다\./)
 assert.doesNotMatch(basisHtml,/유사 실적 참조/)
 assert.doesNotMatch(basisHtml,/적용 템플릿/)
})
