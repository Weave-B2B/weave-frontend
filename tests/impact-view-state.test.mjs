import {after,test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
const {registrationMissing,proposalIsStale,settlementDisplayState}=await server.ssrLoadModule('/src/features/ai-workspace/impactViewState.ts')
after(()=>server.close())
test('registration requires a named recipient and a current validity date, while retaining other inputs',()=>{
 const values={title:'견적',recipient:'',validUntil:'',deliveryImpact:'협의 필요'}
 assert.deepEqual(registrationMissing(values,'2026-11-26'),['수신 (고객사 담당자)','유효 기간'])
 assert.equal(values.deliveryImpact,'협의 필요')
 assert.deepEqual(registrationMissing({...values,recipient:'김수현',validUntil:'2026-11-25'},'2026-11-26'),['유효 기간'])
 assert.deepEqual(registrationMissing({...values,recipient:'김수현',validUntil:'2026-11-26'},'2026-11-26'),[])
})
test('same price with a changed calculation hash still requires document re-review',()=>{
 const proposal={calculationSnapshotHash:'old',proposedAmount:100}
 assert.equal(proposalIsStale(proposal,'new',100,false),true)
 assert.equal(proposalIsStale(proposal,'old',100,false),false)
 assert.equal(proposalIsStale(proposal,'old',100,true),true)
 assert.equal(proposalIsStale(proposal,null,100,false),true)
})
test('settlement does not fabricate a mismatch or zero forecast before a plan exists',()=>{
 assert.equal(settlementDisplayState({rows:[],difference:null,targetAmount:100,contextStale:false}),'empty')
 assert.equal(settlementDisplayState({rows:[{}],difference:null,targetAmount:null,contextStale:false}),'unverified')
})
test('underpayment, overpayment and a changed contract all require amount review',()=>{
 const plan={rows:[{}],targetAmount:100,difference:0,contextStale:false}
 assert.equal(settlementDisplayState(plan),'ready')
 for(const difference of [-1,1])assert.equal(settlementDisplayState({...plan,difference}),'mismatch')
 assert.equal(settlementDisplayState({...plan,contextStale:true}),'mismatch')
})
