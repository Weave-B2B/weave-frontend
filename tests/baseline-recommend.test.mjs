import {after,test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
const L=await server.ssrLoadModule('/src/features/documents/baselineRecommendLogic.ts')
after(()=>server.close())

const bd=(id,no,o={})=>({documentId:id,documentVersionId:`${id}-v${no}`,title:id,type:'CONTRACT',versionNo:no,role:'BASELINE',processing:'READY',...o})
const row=(mark,id,no,o={})=>({mark,documentId:id,documentVersionId:`${id}-v${no}`,versionNo:no,fromVersionNo:null,title:id,documentCode:null,documentType:'CONTRACT',documentSubtype:null,subtypeLabel:null,subtypeGroup:null,role:'BASELINE',processingStatus:'READY',reason:`${id} 이유`,needsCheck:false,checkReason:null,...o})
const rec=(o={})=>({baseBaselineId:'b1',baseBaselineNo:1,included:[],excluded:[],candidates:[],missing:[],summary:'요약',suggestedEffectiveDate:'2026-12-01',effectiveDateReason:'변경계약 체결일',unchanged:false,aiAvailable:true,...o})
const current=[bd('a',1),bd('b',1),bd('c',1)]

test('marks compare each row with the current baseline',()=>{
 const items=[bd('a',1),bd('b',2),bd('c',1,{role:'REFERENCE'}),bd('d',1)]
 assert.deepEqual(items.map(x=>L.markOf(x,current).label),['사용중','교체 V1→V2','역할 변경','추가'])
 assert.deepEqual(L.excludedOf([bd('a',1)],current).map(x=>x.documentId),['b','c'])
 assert.deepEqual(L.countMarks(items,current),{add:1,replace:1,keep:1,role:1,exclude:0})
})

test('applying a recommendation takes its docs, date and reasons',()=>{
 const r=rec({included:[row('KEEP','a',1),row('REPLACE','b',2,{fromVersionNo:1,needsCheck:true,checkReason:'합의 여부가 불분명해요'}),row('ADD','d',1)],excluded:[row('EXCLUDE','c',1)],candidates:[row('CANDIDATE','e',1,{reason:'표지의 프로젝트 이름이 달라요'})]})
 const {items,effective,ai}=L.applyRecommendation(r,'2026-12-11')
 assert.deepEqual(items.map(x=>x.documentVersionId),['a-v1','b-v2','d-v1'])
 assert.equal(effective,'2026-12-01')
 assert.equal(ai.notes.b.check,'합의 여부가 불분명해요')
 assert.equal(ai.notes.c.reason,'c 이유')
 assert.equal(ai.candidates[0].reason,'표지의 프로젝트 이름이 달라요')
 assert.equal(L.applyRecommendation(rec({suggestedEffectiveDate:null}),'2026-12-11').effective,'2026-12-11')
})

test('rows a person changed are marked as direct edits',()=>{
 const {items,ai}=L.applyRecommendation(rec({included:[row('KEEP','a',1),row('ADD','d',1)]}),'2026-12-11')
 const edited=[bd('a',1,{role:'REFERENCE'}),items[1],bd('e',1)]
 const withManual={...ai,manual:['e']}
 assert.deepEqual(edited.map(x=>L.markOf(x,current,withManual).label),['역할 변경 · 직접 수정','추가','추가·직접'])
 const inputs=L.saveInputs(edited,current,withManual)
 assert.match(inputs[0].selectionReason,/^사람이 직접 수정 · AI 의견: a 이유/)
 assert.equal(inputs[1].selectionReason,'d 이유')
 assert.match(inputs[2].selectionReason,/^사람이 직접 넣음/)
 assert.match(L.changeReasonOf(edited,current,withManual),/요약 \/ .*사람이 일부 수정/)
})

test('an unchanged set does not count as a new baseline',()=>{
 assert.equal(L.sameAsCurrent([bd('c',1),bd('a',1),bd('b',1)],current),true)
 assert.equal(L.sameAsCurrent([bd('a',1),bd('b',1)],current),false)
 assert.equal(L.sameAsCurrent([bd('a',1),bd('b',1),bd('c',1,{role:'REFERENCE'})],current),false)
})

test('candidates are grouped by why they were left out, other projects by cover name',()=>{
 const r=rec({candidates:[
  row('CANDIDATE','h1',1,{title:'HEAPY 계약서',candidateGroup:'OTHER_PROJECT',coverProject:'HEAPY',needsCheck:true,checkReason:'표지의 프로젝트 이름이 달라요'}),
  row('CANDIDATE','t1',1,{title:'TripBranch 기능',candidateGroup:'OTHER_PROJECT',coverProject:'TripBranch 여행 추천 서비스'}),
  row('CANDIDATE','h2',1,{title:'HEAPY 견적',candidateGroup:'OTHER_PROJECT',coverProject:'HEAPY'}),
  row('CANDIDATE','c1',1,{title:'쿠폰 변경요청서',candidateGroup:'NOT_AGREED'}),
  row('CANDIDATE','x1',1,{title:'별첨',candidateGroup:'CHECK',needsCheck:true,checkReason:'표지에서 프로젝트를 확인하지 못했어요'}),
 ]})
 const groups=L.groupCandidates(L.applyRecommendation(r,'2026-12-11').ai.candidates)
 assert.deepEqual(groups.map(g=>[g.key,g.items.length,g.open]),[['CHECK',1,true],['NOT_AGREED',1,false],['OTHER_PROJECT',3,false]])
 assert.deepEqual(groups[2].projects.map(p=>[p.name,p.items.length]),[['HEAPY',2],['TripBranch',1]])
})

test('the info panel shows what AI read on the cover',()=>{
 const {ai}=L.applyRecommendation(rec({included:[row('ADD','d',1,{sameProject:'yes',agreed:'agreed',coverEffectiveDate:'2026-12-08',coverProject:'모아상점'})]}),'2026-12-11')
 assert.deepEqual(L.coverLines(ai.notes.d.seen),[['프로젝트','모아상점 · 이 프로젝트와 같아요'],['합의 여부','서명·승인 표시가 있어요'],['효력일','2026-12-08']])
 assert.deepEqual(L.coverLines(undefined),[])
})

test('a hand-picked document gets AI checks without changing what the person chose',()=>{
 const first=L.applyRecommendation(rec({included:[row('KEEP','a',1)],candidates:[row('CANDIDATE','e',1,{candidateGroup:'OTHER_PROJECT',coverProject:'HEAPY',needsCheck:true,checkReason:'표지의 프로젝트 이름이 달라요'})]}),'2026-12-11')
 const draft={items:[...first.items,bd('x',1),bd('y',1)],ai:{...first.ai,manual:['x','y'],checking:['x','y']}}
 const scoped=rec({included:[row('KEEP','a',1),row('ADD','x',1,{reason:'서명 확인'})],candidates:[row('CANDIDATE','y',1,{reason:'HEAPY 문서',needsCheck:true,checkReason:'표지의 프로젝트 이름이 달라요'})]})
 const out=L.mergeScoped(draft,scoped,['x','y'],'check')
 assert.deepEqual(out.items.map(i=>i.documentId),['a','x','y'])
 assert.equal(out.ai.notes.x.reason,'서명 확인')
 assert.equal(out.ai.notes.y.check,'표지의 프로젝트 이름이 달라요')
 assert.deepEqual(out.ai.checking,[])
 assert.equal(L.markOf(out.items[2],current,out.ai).label,'추가·직접')
})

test('documents added after the recommendation are noticed and can be recommended alone',()=>{
 const first=L.applyRecommendation(rec({included:[row('KEEP','a',1)]}),'2026-12-11')
 const docs=[{documentId:'a',type:'CONTRACT',processing:'READY',latestVersionId:'a-v1'},{documentId:'n',type:'CONTRACT',processing:'READY',latestVersionId:'n-v1'},{documentId:'p',type:'CONTRACT',processing:'PENDING',latestVersionId:'p-v1'},{documentId:'w',type:'IMPACT_WORKBOOK',processing:'READY',latestVersionId:'w-v1'}]
 assert.deepEqual(L.newSinceRecommend(docs,first.items,first.ai),['n'])
 const out=L.mergeScoped({items:first.items,ai:first.ai},rec({included:[row('KEEP','a',1),row('ADD','n',1,{reason:'변경합의서 서명'})]}),['n'],'recommend')
 assert.equal(L.markOf(out.items[1],current,out.ai).label,'추가')
 assert.deepEqual(L.newSinceRecommend(docs,out.items,out.ai),[])
})

test('a memo for a changed row is saved with its reason',()=>{
 const {items,ai}=L.applyRecommendation(rec({included:[row('KEEP','a',1),row('ADD','d',1)]}),'2026-12-11')
 const edited=[bd('a',1,{role:'REFERENCE'}),items[1]]
 const out=L.saveInputs(edited,current,ai,{a:'참고로만 쓰기로 고객과 협의',d:'무시됨 아님'})
 assert.equal(out[0].selectionReason,'사람이 직접 수정 · 메모: 참고로만 쓰기로 고객과 협의 · AI 의견: a 이유')
 assert.equal(out[1].selectionReason,'d 이유 · 메모: 무시됨 아님')
 const noAi=L.saveInputs([bd('n',1)],current,undefined,{n:'직접 판단'})
 assert.equal(noAi[0].selectionReason,'사람이 직접 수정 · 메모: 직접 판단')
})
