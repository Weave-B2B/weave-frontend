/** Development-only visual fixtures. Never calls an actual API or writes project data. */
import React from 'react'
import {createRoot} from 'react-dom/client'
import {FinalImpactEstimateScreen} from '../../src/features/ai-workspace/FinalImpactEstimateScreen'
import '../../src/shared/styles/design.css'
const cases=['default','hidden','missing-rate','recalculating','failed','no-cost-permission','proposal','missing-required','save-failed','changed','pending','review-modal','budget','no-contract','budget-failed','settlement','amount-mismatch','no-schedule','graded-rates'] as const
const selected=new URLSearchParams(location.search).get('case') || 'default'
const names=['기본','원가 숨김','단가 미등록','재계산 중','산정 실패','원가 권한 없음','견적 초안','필수 입력 누락','저장 실패','산정 변경','내부 확인 대기','확인 요청 모달','예산','계약 금액 미등록','예산 조회 실패','정산','금액 불일치','정산 일정 없음','직군·등급 단가 선택']
if(!import.meta.env.DEV)throw new Error('Visual fixtures are available only in local development')
const hash='a'.repeat(64), request={changeRequestId:'request',projectId:'project',title:'결제 실패 SMS 안내 문구 확대 및 추가 개발 검토 요청',crNumber:'CR-042',progressStatus:'REVIEWING',createdAt:'2026-11-18T09:00:00+09:00',reviewVersionId:'review',sources:[]}
const items=[{requestItemId:'item1',content:'CR-1 결제 실패 기본 문구 유지',itemType:'FUNCTION'},{requestItemId:'item2',content:'CR-2 VIP 고객용 SMS 추가',itemType:'FUNCTION'},{requestItemId:'item3',content:'CR-3 연속 실패 SMS 추가',itemType:'FUNCTION'}]
const gradedRates = selected === 'graded-rates'
const lines=[['VIP 분기 API','BE',1,800000,1200000,'item2',true],['VIP 문구 설정 UI','FE',.5,640000,960000,'item2',true],['연속 실패 집계','BE',.5,800000,1200000,'item3',true],['통합 QA 검증','QA',.25,560000,800000,'item3',true],['PM 일정 조율','PM',.25,720000,1040000,'item3',false]].map(([task,role,md,cost,sell,item,billable],index)=>({estimateLineId:`line-${index}`,requestItemId:item,itemIds:[item],task,jobRoleId:role,roleRateId:gradedRates&&index!==2?(role==='BE'?'BE-JUNIOR':String(role)):undefined,jobRoleCode:role,estimatedMd:md,internalRateSnapshot:cost,sellingRateSnapshot:sell,internalAmount:Number(cost)*Number(md),sellingAmount:billable?Number(sell)*Number(md):0,billable,estimateStatus:'DRAFT',assumptions:'디자인 검증용 합성 공수. 실제 산정에 사용하지 않습니다.',effortRule:{kind:'general_test',id:'qa-rule',version:'qa-v1'}}))
const roleRates = gradedRates ? [
  {roleRateId:'BE-JUNIOR',jobRoleId:'BE',jobRoleName:'BE',grade:'JUNIOR',internal:800000,selling:1200000},
  {roleRateId:'BE-MID',jobRoleId:'BE',jobRoleName:'BE',grade:'MID',internal:950000,selling:1450000},
  {roleRateId:'BE-SENIOR',jobRoleId:'BE',jobRoleName:'BE',grade:'SENIOR',internal:1100000,selling:1650000},
  {roleRateId:'FE',jobRoleId:'FE',jobRoleName:'FE',grade:'UNSPECIFIED',internal:640000,selling:960000},
  {roleRateId:'QA',jobRoleId:'QA',jobRoleName:'QA',internal:560000,selling:800000},
  {roleRateId:'PM',jobRoleId:'PM',jobRoleName:'PM',internal:720000,selling:1040000},
] : ['BE','FE','QA','PM'].filter(role=>selected!=='missing-rate'||role!=='QA').map(role=>({roleRateId:role,jobRoleId:role,jobRoleName:role}))
const proposalMode=['proposal','missing-required','save-failed','changed','pending','review-modal'].includes(selected)
const proposal={proposalVersionId:'proposal',reviewVersionId:'review',versionNo:1,proposalText:'VIP 고객 분류 기준 등 확인 질문의 답변에 따라 범위와 금액이 바뀔 수 있습니다. 승인 후 일정은 별도로 협의합니다.',proposedAmount:2232000,currency:'KRW',contentHash:'b'.repeat(64),calculationSnapshotHash:selected==='changed'?'old':hash,status:'DRAFT',registrationDetails:{title:'CR-042 결제 실패 SMS 안내 문구 확대 변경 견적',recipient:selected==='missing-required'?'':'디자인 검증 고객 담당자',validUntil:selected==='missing-required'?'':'2026-12-09',deliveryImpact:'승인 후 오픈일 기준 +3영업일 (잠정)'}}
const pricing={input_hash:hash,rate_card_id:'card',hours_per_md:'8',total_hours:'20',profit:392000,profit_ratio:'0.176',expenses_state:'CONFIRMED_NONE',vat_included:false,vat_ratio:'0.1',provisional:true,inputs:{project_id:'project',request:{adjustments:{expenses_state:'CONFIRMED_NONE',discount:{ratio:.1},surcharge_ratio:0,vat_mode:'EXCLUSIVE'}}}}
const summary={totalMd:2.5,totalCost:1840000,totalPrice:2480000,currency:'KRW',lines:selected==='failed'?[]:lines,subtotal:2480000,discount:248000,contingency:0,supplyAmount:2232000,vat:223200,grandTotal:2455200,pricing:selected==='failed'?null:pricing,scheduleDays:3,estimationBasis:{rateCards:[{versionId:'card',versionNo:1}],rateCardsComplete:true,baselineVersionNo:1,reviewVersionNo:2,appliedAt:'2026-11-24T14:10:00+09:00'}}
if(selected==='failed')Object.assign(summary,{totalMd:0,totalCost:0,totalPrice:0,subtotal:null,supplyAmount:null,vat:null,grandTotal:null})
const invoice={id:'invoice',projectId:'project',status:'ISSUED',description:'착수금',subtotal:18000000,tax:1800000,total:19800000,billingDate:'2026-04-15',dueDate:'2026-04-30',items:[]}
const planRows=[{id:'p1',installment:'1차',name:'착수금',basis:'계약 금액의 30%',amount:18000000,billingDate:'2026-04-15',invoiceId:'invoice'},{id:'p2',installment:'2차',name:'중도금',basis:'계약 금액의 20%',amount:12000000,billingDate:'2026-08-30',invoiceId:null},{id:'p3',installment:'변경',name:'확정 변경',basis:'고객 합의 확인 변경',amount:4180000,billingDate:'2026-12-18',invoiceId:null},{id:'p4',installment:'3차',name:'잔금',basis:'계약 금액의 50%',amount:selected==='amount-mismatch'?29500000:30000000,billingDate:'2026-12-18',invoiceId:null}]
const plan={revision:1,confirmedChangeAmount:4180000,contextHash:'context',currency:'KRW',targetAmount:64180000,plannedAmount:selected==='amount-mismatch'?63680000:64180000,difference:selected==='amount-mismatch'?-500000:0,contextStale:false,issuedAmount:18000000,awaitingReceipt:0,plannedBilling:selected==='amount-mismatch'?null:46180000,rows:selected==='no-schedule'?[]:planRows,receipts:[{invoiceId:'invoice',receivedAt:'2026-04-16',note:'검증 데이터'}]}
if(selected==='no-schedule')Object.assign(plan,{plannedAmount:null,difference:null,issuedAmount:null,awaitingReceipt:null,plannedBilling:null,receipts:[]})
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}})
let savedProposal=proposal
let approvalRecord = selected==='pending'?{internalApprovalStatus:'PENDING',approvedContentHash:proposal.contentHash}:null
let estimateRevision = 0
window.fetch=async(input,init)=>{
 const path=String(input),method=init?.method||'GET'
 if(!path.startsWith('/api/v1/'))throw new Error('Visual fixture blocks all external calls')
 if(method!=='GET'){
  if(selected==='save-failed')return response({code:'SAVE_FAILED',message:'검증용 저장 실패'},503)
  const payload=JSON.parse(String(init?.body||'{}'))
  if(gradedRates && (path.startsWith('/api/v1/estimates/lines/') || path==='/api/v1/estimates/reviews/review/lines')){
   const adding = method==='POST', index = lines.findIndex(line=>path.endsWith(`/${line.estimateLineId}`))
   const original = adding ? undefined : lines[index]
   const rate = roleRates.find(entry=>entry.roleRateId===payload.roleRateId && entry.jobRoleId===payload.jobRoleId)
   if (((adding || payload.roleRateId) && !rate) || (!adding && !original)) return response({code:'ROLE_RATE_NOT_FOUND'},400)
   const internal = rate && 'internal' in rate ? rate.internal : Number(original?.internalRateSnapshot)
   const selling = rate && 'selling' in rate ? rate.selling : Number(original?.sellingRateSnapshot)
   const billable = payload.billable ?? original?.billable ?? true
   const next = {
    ...original,
    estimateLineId: original?.estimateLineId ?? `line-${lines.length}`,
    requestItemId: payload.requestItemId ?? original?.requestItemId,
    itemIds: original?.itemIds ?? [payload.requestItemId],
    task: payload.task,
    jobRoleCode: payload.jobRoleId,
    jobRoleId: payload.jobRoleId,
    roleRateId: rate?.roleRateId ?? original?.roleRateId,
    estimatedMd: payload.estimatedMd,
    billable,
    estimateStatus: 'DRAFT',
    internalRateSnapshot: internal,
    sellingRateSnapshot: selling,
    internalAmount: payload.estimatedMd * internal,
    sellingAmount: billable ? payload.estimatedMd * selling : 0,
   }
   if(adding)lines.push(next);else lines[index]=next
   const cost=lines.reduce((sum,line)=>sum+line.internalAmount,0), price=lines.reduce((sum,line)=>sum+line.sellingAmount,0)
   const totalMd=lines.reduce((sum,line)=>sum+Number(line.estimatedMd),0), discount=price*.1, supply=price-discount, vat=supply*.1
   Object.assign(summary,{totalMd,totalCost:cost,totalPrice:price,subtotal:price,discount,supplyAmount:supply,vat,grandTotal:supply+vat})
   Object.assign(pricing,{input_hash:String(++estimateRevision).padStart(64,'a'),total_hours:String(totalMd*8),profit:supply-cost,profit_ratio:supply?(supply-cost)/supply:0})
   return response(next)
  }
  if(path.includes('review-requests')){approvalRecord={internalApprovalStatus:'PENDING',approvedContentHash:proposal.contentHash};return response(approvalRecord)}
  if(path.includes('/proposals/')){savedProposal={...proposal,...payload};return response(savedProposal)}
  return response({})
 }
 if(path.includes('settlement-plan'))return selected==='budget-failed'?response({code:'LOAD_FAILED',message:'검증용 조회 실패'},503):response(plan)
 if(path.includes('financial-changes'))return response([])
 if(path.includes('/invoices'))return response([invoice])
 if(path.includes('margin-preview'))return response({status:'PROVISIONAL',currency:'KRW',beforeRatio:.28,afterRatio:.276,deltaPercentagePoints:-.4,basis:{asOf:'2026-11-24',contractRevenue:64180000,expectedDirectCost:46380000,revision:1},agreements:[]})
 if(path.endsWith('/approval'))return approvalRecord?response(approvalRecord):response({code:'NOT_FOUND'},404)
 if(path.includes('/reviewers'))return response([{companyMemberId:'member',memberName:'검토 담당자'}])
 if(path.includes('/agreements/reviews/'))return response(proposalMode?[savedProposal]:[])
 if(path.includes('/review-versions/'))return response({reviewVersionId:'review',reviewStatus:proposalMode?'FROZEN':'DRAFT',reviewVersionNo:2,itemRevision:1,questionRevision:1,items,questions:Array.from({length:4},(_,i)=>({questionAnswerId:`q${i}`,question:`고객 분류 기준 확인 ${i+1}`,questionStatus:'OPEN',answer:null}))})
 if(path.includes('/impact-analysis'))return response({changeRequestId:'request',reviewVersionId:'review',analysisStatus:selected==='failed'?'FAILED':selected==='recalculating'?'RUNNING':'COMPLETED',resultStatus:'IMPACT_DRAFT_READY',retryable:true,errorCode:selected==='missing-rate'?'ROLE_RATE_NOT_FOUND':null})
 if(path.includes('/scope-analysis'))return response({reviewVersionId:'review',latestStatus:'COMPLETED',items:[{requestItemId:'item1',label:'APPROVED_CHANGE',rationale:'변경합의서 CO-DLB-01에 포함',approvedChangeRef:'CO-DLB-01'}]})
 if(path.includes('/orchestrations/'))return response({runId:'run',status:selected==='recalculating'?'running':'ready',stateRevision:1+estimateRevision,agentStates:{agent3:{status:selected==='recalculating'?'RUNNING':'COMPLETED',currentResultId:'result',stale:false}},estimateSummary:{pricing:{input_hash:pricing.input_hash}}})
 if(path.includes('/rate-cards/'))return response({rateCardVersionId:'card',rateCardVersionNo:1,hoursPerMd:8,roleRates})
 if(path.includes('/estimates/reviews/'))return response(summary)
 if(path.endsWith('/change-requests/request'))return response(request)
 if(path.includes('/change-requests?'))return response({items:[request],hasNext:false})
 if(path==='/api/v1/projects/project')return response({projectId:'project',projectName:'디자인 검증 프로젝트',customerName:'검증 고객사',contractAmount:selected==='no-contract'?null:60000000,projectCurrency:'KRW',currentRateCard:{rateCardVersionId:'card',rateCardVersionNo:1},currentBaseline:{baselineVersionNo:1},summary:{agreedAmount:4180000,billedAmount:30000000,pendingBillingAmount:34180000}})
 return response({code:'FIXTURE_NOT_FOUND',message:path},404)
}
const initialView=proposalMode?'proposal':selected.startsWith('budget')||selected==='no-contract'?'budget':['settlement','amount-mismatch','no-schedule'].includes(selected)?'settlement':'estimate'
createRoot(document.getElementById('root')!).render(<><div style={{padding:'8px 20px',background:'#fff6cf',fontFamily:'sans-serif',display:'flex',gap:16,alignItems:'center'}}><strong>디자인 검증 전용 · 합성 데이터 · 실제 저장 없음</strong><label>검증 상태 <select value={selected} onChange={e=>{location.search=`case=${e.target.value}`}}>{cases.map((value,i)=><option key={value} value={value}>{String(i+1).padStart(2,'0')} {names[i]}</option>)}</select></label></div><FinalImpactEstimateScreen projectId="project" requestId="request" memberName="디자인 검토" companyRole="OWNER" projectRole="PM" canApprove={selected!=='no-cost-permission'} initialView={initialView} onHome={()=>{}} onSettings={()=>{}} onBack={()=>{}} onRequestInbox={()=>{}} onRequestWorkspace={()=>{}} onRequestReview={()=>{}} onDocuments={()=>{}} onRequestAnalysis={()=>{}} /></>)
