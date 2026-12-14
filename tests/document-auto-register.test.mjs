import {after,test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
const L=await server.ssrLoadModule('/src/features/documents/autoRegisterLogic.ts')
const {autoNote}=await server.ssrLoadModule('/src/features/documents/baselineDocsSource.ts')
after(()=>server.close())

const doc=(id,title,o={})=>({documentId:id,code:id,title,type:'FUNCTIONAL_SPEC',latestVersionId:`${id}-v`,latestNo:1,approval:'DRAFT',processing:'READY',createdAt:'2026-12-11T00:00:00Z',inBaseline:false,group:'과업·명세',subtype:'기능명세서',versionCount:1,createdByName:null,...o})
const judgment=(o={})=>({fileObjectId:'f',status:'JUDGED',documentSubtype:'FUNCTIONAL_SPEC',documentType:'FUNCTIONAL_SPEC',subtypeGroup:'과업·명세',subtypeLabel:'기능명세서',subtypeConfident:true,documentTitle:'기능명세서',docNumber:null,versionLabel:null,documentEffectiveDate:null,draftOrUnapproved:false,draftEvidence:null,link:'NEW',linkDocumentId:null,linkDocumentTitle:null,linkConfident:true,needsReview:false,scanned:false,reason:'표지에 기능명세서로 적혀 있음',message:null,...o})

test('every uploaded file gets a waiting card even after the first ones have started',async()=>{
 // 처음 PARALLEL개가 먼저 꺼내져도 카드가 빠지면 안 된다 (12-11 로컬 시험에서 3개가 사라졌던 문제)
 const files=Array.from({length:8},(_,i)=>({key:`k${i}`,name:`f${i}.pdf`,workbook:false}))
 const waiting=L.waitingCards(files)
 let started=0
 const run=L.runPool(files,L.PARALLEL,async()=>{started++;await new Promise(r=>setTimeout(r,5))})
 const results=L.startResults([],waiting)
 assert.ok(started>0)
 assert.deepEqual(results.map(r=>r.key),files.map(f=>f.key))
 assert.ok(results.every(r=>r.stage==='waiting'))
 await run
})

test('a new submit keeps earlier results and drops only failed cards',()=>{
 const cur=[{key:'a',name:'a',workbook:false,stage:'done'},{key:'b',name:'b',workbook:false,stage:'failed'},{key:'c',name:'c',workbook:false,stage:'skipped'}]
 const next=L.startResults(cur,L.waitingCards([{key:'d',name:'d',workbook:false}]))
 assert.deepEqual(next.map(r=>r.key),['a','c','d'])
})

test('the pool runs at most PARALLEL files at once and keeps going after a failure',async()=>{
 let running=0,peak=0
 const seen=[]
 await L.runPool([1,2,3,4,5,6,7],L.PARALLEL,async(n)=>{
  running++;peak=Math.max(peak,running)
  await new Promise(r=>setTimeout(r,3))
  running--
  if(n===2) throw new Error('boom')
  seen.push(n)
 })
 assert.equal(L.PARALLEL,3)
 assert.equal(peak,3)
 assert.deepEqual(seen.sort(),[1,3,4,5,6,7])
})

test('confirm-all targets only registered results that still need review',()=>{
 const rs=[{key:'a',stage:'done',review:true},{key:'b',stage:'done',review:false},{key:'c',stage:'failed',review:true},{key:'d',stage:'judging',review:true},{key:'e',stage:'done',review:true}]
 assert.deepEqual(L.needsReview(rs).map(r=>r.key),['a','e'])
})

test('the draft mark is written to the version note and recognised when adding to a baseline',()=>{
 const note=autoNote('QUO-TB-002-v0.2.pdf',judgment({draftOrUnapproved:true,draftEvidence:'초안',versionLabel:'0.2'}))
 assert.ok(note.includes(L.DRAFT_MARK))
 assert.ok(note.includes('표지 버전 0.2'))
 assert.equal(L.isDraftNote(note),true)
 assert.equal(L.isDraftNote(autoNote('CTR.pdf',judgment())),false)
 assert.equal(L.isDraftNote(null),false)
})

test('a failed judgment note asks for a manual check instead of quoting a reason',()=>{
 const note=autoNote('x.pdf',judgment({status:'FAILED',reason:null}))
 assert.ok(note.startsWith('AI 판단 실패'))
 assert.ok(note.includes('올린 파일: x.pdf'))
})

test('after moving a version the card shows the target document title',()=>{
 const docs=[doc('T','TripBranch 기능명세서')]
 const out={key:'k',name:'FSP-KMS.pdf',workbook:false,stage:'done',documentId:'T',title:'K-Manner Speech 통합 기능명세서'}
 assert.equal(L.titleAfterFix(out,'version',docs),'TripBranch 기능명세서')
 assert.equal(L.titleAfterFix(out,'new',docs),'K-Manner Speech 통합 기능명세서')
})

test('move targets list the AI suggestion, then same type, then same group, then the rest',()=>{
 const docs=[
  doc('ME','방금 올린 명세서'),
  doc('OTHER','계약서',{type:'CONTRACT',group:'계약·합의',subtype:'계약서'}),
  doc('SOW','과업지시서',{type:'STATEMENT_OF_WORK',subtype:'과업지시서'}),
  doc('FSP','TripBranch 기능명세서'),
  doc('AI','AI가 본 문서',{type:'CONTRACT',group:'계약·합의',subtype:'계약서'}),
  doc('WB','일정표',{type:'IMPACT_WORKBOOK',group:'금액·견적',subtype:'일정·공수 자료'}),
 ]
 const result={key:'k',name:'x.pdf',workbook:false,stage:'done',documentId:'ME',versionNo:1,judgment:judgment({linkDocumentId:'AI'})}
 const groups=L.moveTargetGroups(docs,result,{group:'과업·명세',label:'기능명세서'})
 assert.deepEqual(groups.map(g=>[g.label,g.docs.map(d=>d.documentId)]),[
  ['AI 추천',['AI']],['같은 종류 (기능명세서)',['FSP']],['같은 분류 (과업·명세)',['SOW']],['다른 문서',['OTHER']],
 ])
})

test('move targets keep the current document only when the version is already attached, and workbooks stay with workbooks',()=>{
 const docs=[doc('ME','지금 문서'),doc('FSP','다른 명세서'),doc('WB','일정표',{type:'IMPACT_WORKBOOK'})]
 const ids=(r)=>L.moveTargetGroups(docs,r,null).flatMap(g=>g.docs.map(d=>d.documentId))
 assert.deepEqual(ids({key:'k',name:'x',workbook:false,stage:'done',documentId:'ME',versionNo:1}),['FSP'])
 assert.deepEqual(ids({key:'k',name:'x',workbook:false,stage:'done',documentId:'ME',versionNo:2}),['ME','FSP'])
 assert.deepEqual(ids({key:'k',name:'x',workbook:true,stage:'done',documentId:'ZZ',versionNo:1}),['WB'])
})

test('pending documents are numbered in upload order, skipping ready, processing and workbook rows',()=>{
 const docs=[
  doc('B','b',{processing:'PENDING',createdAt:'2026-12-11T02:00:00Z'}),
  doc('A','a',{processing:'PENDING',createdAt:'2026-12-11T01:00:00Z'}),
  doc('P','p',{processing:'PROCESSING',createdAt:'2026-12-11T00:30:00Z'}),
  doc('R','r',{processing:'READY'}),
  doc('W','w',{processing:'PENDING',type:'IMPACT_WORKBOOK',createdAt:'2026-12-11T00:00:00Z'}),
 ]
 assert.deepEqual(L.pendingOrder(docs),{A:1,B:2})
 assert.deepEqual(L.pendingOrder([]),{})
})
