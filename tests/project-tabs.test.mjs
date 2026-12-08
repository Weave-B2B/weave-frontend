import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
const work = await server.ssrLoadModule('/src/features/projects/api/linkedWork.ts')
const budget = await server.ssrLoadModule('/src/features/billing/api/projectMargin.ts')
const {budgetIncluded} = await server.ssrLoadModule('/src/features/billing/BudgetBasisSettings.tsx')
const originalFetch = globalThis.fetch
after(async()=>{globalThis.fetch=originalFetch;await server.close()})
const item = (patch={})=>({dueDate:'2026-12-01',issue:{key:'MONO-1',status:'In Review',status_category:'in_progress',assignee:'김민준',issue_type:'Task',title:'리뷰 API',url:'https://example.atlassian.net/browse/MONO-1',...patch}})
test('linked work uses public authenticated reads and encodes opaque pagination cursor',async()=>{
 const calls=[];globalThis.fetch=async(path,init)=>{calls.push({path,init});return new Response(JSON.stringify({items:[],nextCursor:null}),{status:200})}
 const abort=new AbortController();await work.getLinkedWork('p','리뷰','next+/=',abort.signal)
 assert.equal(calls[0].path,'/api/v1/integrations/jira/projects/p/work?query=%EB%A6%AC%EB%B7%B0&cursor=next%2B%2F%3D')
 assert.equal(calls[0].init.method,undefined);assert.equal(calls[0].init.headers.has('X-Internal-Token'),false)
})
test('calendar respects leap years and never derives overdue from completed work',()=>{
 const days=work.calendarDays('2028-02');assert.equal(days.filter(Boolean).length,29)
 assert.equal(work.calendarDays('2026-13').length,0)
 assert.equal(work.workOverdue(item(),'2026-12-08'),true)
 assert.equal(work.workOverdue(item({status_category:'done'}),'2026-12-08'),false)
 assert.equal(work.workOverdue({...item(),dueDate:null},'2026-12-08'),false)
})
test('work filters keep external review status distinct and support unassigned work',()=>{
 const rows=[item(),item({status:'To Do',assignee:null})]
 assert.equal(work.filterWork(rows,'In Review','','').length,1)
 assert.equal(work.filterWork(rows,'','미지정','Task').length,1)
 assert.equal(work.filterWork(rows,'Done','','').length,0)
})
test('Jira link cannot redirect to another origin or an arbitrary path',()=>{
 assert.equal(work.workLink(item(),'https://example.atlassian.net'),item().issue.url)
 assert.equal(work.workLink(item({url:'javascript:alert(1)'}),'https://example.atlassian.net'),null)
 assert.equal(work.workLink(item({url:'https://evil.example/browse/MONO-1'}),'https://example.atlassian.net'),null)
 assert.equal(work.workLink(item({url:'https://example.atlassian.net/other'}),'https://example.atlassian.net'),null)
})
test('project budget GET does not require a request and keeps zero distinct from missing basis',async()=>{
 globalThis.fetch=async(path,init)=>{assert.equal(path,'/api/v1/projects/p/margin-basis');assert.equal(init.method,undefined);return new Response(JSON.stringify({status:'BASIS_REQUIRED',basis:null,beforeRatio:null}),{status:200})}
 const result=await budget.getProjectBudget('p',new AbortController().signal);assert.equal(result.beforeRatio,null)
})
test('customer agreement alone never claims it is included in the budget',()=>{
 assert.equal(budgetIncluded(null,['a']),false)
 assert.equal(budgetIncluded({status:'BASIS_STALE',basis:{includedAgreementIds:['a']}},['a']),false)
 assert.equal(budgetIncluded({status:'READY',basis:{includedAgreementIds:[]}},['a']),false)
 assert.equal(budgetIncluded({status:'READY',basis:{includedAgreementIds:['a']}},['a']),true)
})
