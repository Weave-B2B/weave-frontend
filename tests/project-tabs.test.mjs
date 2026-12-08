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
test('jira description markdown renders format, tables and safe links without raw html',async()=>{
 const {WorkMarkdown}=await server.ssrLoadModule('/src/features/projects/WorkMarkdown.tsx')
 const {createElement}=await import('react');const {renderToStaticMarkup}=await import('react-dom/server')
 const html=renderToStaticMarkup(createElement(WorkMarkdown,{text:'## 배경\n\n**굵게** `code` ~~취소~~ $0.03 ~ $0.04\\\n다음 줄\n\n- 상위\n  1. 하위\n\n* [x] 완료\n\n| 기간 | 비용 |\n| --- | --- |\n| 어제 | 3\\|4 |\n\n[문서](<https://example.com/a>) [x](javascript:alert(1)) <b>raw</b>\n\n```python\na = 1\n```'}))
 assert.match(html,/<h2>배경<\/h2>/);assert.match(html,/<strong>굵게<\/strong> <code>code<\/code> <del>취소<\/del> \$0.03 ~ \$0.04<br\/>/)
 assert.match(html,/<ul>\s*<li>상위\s*<ol>/);assert.match(html,/type="checkbox"[^>]*checked/)
 assert.match(html,/<div class="wv-project-work-md-table"><table>.*<td>3\|4<\/td>/s)
 assert.match(html,/<a href="https:\/\/example.com\/a" target="_blank" rel="noopener noreferrer">문서<\/a>/)
 assert.doesNotMatch(html,/javascript:|<b>/);assert.match(html,/<pre><code class="language-python">a = 1/)
})
test('work detail header shows d-day only before completion and shares badge tone with list',()=>{
 assert.equal(work.workDday(item({status_category:'in_progress'}),'2026-11-28'),'D-3')
 assert.equal(work.workDday(item(),'2026-12-01'),'D-day')
 assert.equal(work.workDday(item(),'2026-12-03'),null)
 assert.equal(work.workDday(item({status_category:'done'}),'2026-11-28'),null)
 assert.equal(work.workDday({...item(),dueDate:null},'2026-11-28'),null)
 assert.equal(work.workTone(item({status_category:'done'}),'2026-12-08'),'success')
 assert.equal(work.workTone(item(),'2026-12-08'),'warn')
 assert.equal(work.workTone(item(),'2026-11-28'),'ai')
 assert.equal(work.workTone(item({status_category:'todo'}),'2026-11-28'),'neutral')
})
test('work assignee avatar only accepts https urls',()=>{
 assert.equal(work.workAvatar({...item(),assigneeAvatarUrl:'https://avatar.example/a.png'}),'https://avatar.example/a.png')
 assert.equal(work.workAvatar({...item(),assigneeAvatarUrl:'javascript:alert(1)'}),null)
 assert.equal(work.workAvatar({...item(),assigneeAvatarUrl:'http://avatar.example/a.png'}),null)
 assert.equal(work.workAvatar(item()),null)
})
test('schedule items keep one lane per item across the month and count hidden overflow',async()=>{
 const s=await server.ssrLoadModule('/src/features/projects/api/scheduleItems.ts')
 const it=(id,startDate,endDate)=>({scheduleItemId:id,name:id,startDate,endDate})
 const days=work.calendarDays('2026-12') // 2026-12-01 is Tuesday → two leading blanks
 const plan=s.scheduleCalendar([it('A','2026-11-28','2026-12-02'),it('B','2026-12-02','2026-12-06'),it('C','2026-12-03','2026-12-03'),it('D','2026-12-02','2026-12-02'),it('E','2026-12-02','2026-12-02'),it('X','2027-01-01','2027-01-02')],days)
 const at=d=>plan[days.indexOf(d)]
 assert.equal(at('2026-12-01').lanes,3)
 assert.deepEqual(at('2026-12-01').segments.map(v=>[v.item.name,v.lane,v.isStart,v.isEnd,v.showLabel]),[['A',0,false,false,true]])
 assert.deepEqual(at('2026-12-02').segments.map(v=>v.item.name),['A','B','D']);assert.equal(at('2026-12-02').hidden,1)
 assert.deepEqual(at('2026-12-03').segments.map(v=>[v.item.name,v.lane]),[['B',1],['C',0]])
 assert.equal(at('2026-12-04').segments[0].showLabel,false)
 assert.equal(at('2026-12-06').segments[0].showLabel,true) // Sunday restarts the label
 assert.ok(plan.every(d=>d.segments.every(v=>v.item.name!=='X')))
 assert.equal(plan[0].segments.length,0)
})
test('schedule item input requires name and ordered period',async()=>{
 const s=await server.ssrLoadModule('/src/features/projects/api/scheduleItems.ts')
 assert.equal(s.scheduleInputError({name:'  ',startDate:'2026-12-01',endDate:'2026-12-01'}),'일정명을 입력해 주세요.')
 assert.equal(s.scheduleInputError({name:'설계',startDate:'2026-12-02',endDate:'2026-12-01'}),'종료일은 시작일과 같거나 뒤여야 합니다.')
 assert.equal(s.scheduleInputError({name:'설계',startDate:'2026-12-01',endDate:'2026-12-01'}),'')
})
test('work gantt draws start-to-due bars, dots without due date, and pads around today',async()=>{
 const g=await server.ssrLoadModule('/src/features/projects/api/workGantt.ts')
 const w=(key,startDate,dueDate)=>({...item({key}),startDate,dueDate})
 const plan=g.workGantt([w('A-1','2026-12-01','2026-12-05'),w('A-2','2026-12-03',null),w('A-3',null,null),w('A-4','2026-12-10','2026-12-08')],'2026-12-04')
 // 시작일이 마감일보다 늦은 A-4는 마감일 하루짜리 막대. 범위는 11-28(첫 날짜-3) ~ 12-15(마지막 날짜+7)
 assert.equal(plan.from,'2026-11-28');assert.equal(plan.days,18)
 assert.equal(g.ganttDay(plan,plan.days-1),'2026-12-15')
 assert.equal(plan.dayWidth,32);assert.equal(plan.todayOffset,6)
 assert.deepEqual(plan.marks.map(m=>[m.kind,m.offset,m.length]),[['bar',3,5],['dot',5,1],['none',0,0],['bar',10,1]])
 assert.deepEqual(plan.months.map(m=>[m.label,m.offset,m.length]),[['2026.11',0,3],['2026.12',3,plan.days-3]])
})
test('work gantt groups children under epics, rolls up epic period and collapses',async()=>{
 const g=await server.ssrLoadModule('/src/features/projects/api/workGantt.ts')
 const w=(key,parent_key,startDate,dueDate)=>({...item({key,parent_key}),startDate,dueDate})
 const nodes=g.workTree([w('W-2','W-1','2026-12-03','2026-12-06'),w('W-1',null,'2026-12-01',null),w('W-3','W-1','2026-12-02','2026-12-09'),w('W-4','W-9','2026-12-05','2026-12-07'),w('W-5',null,null,'2026-12-10'),w('W-6','W-3','2026-12-08','2026-12-12')])
 assert.deepEqual(nodes.map(n=>[n.key,n.depth,n.childCount,!!n.item]),[['W-1',0,2,true],['W-2',1,0,true],['W-3',1,1,true],['W-6',2,0,true],['W-9',0,1,false],['W-4',1,0,true],['W-5',0,0,true]])
 const epic=nodes[0];assert.deepEqual([epic.startDate,epic.dueDate,epic.rollup],['2026-12-02','2026-12-12',true]) // W-1 has no due → children span incl. grandchild
 assert.equal(nodes.find(n=>n.key==='W-3').rollup,false) // own due date wins
 assert.deepEqual(g.visibleNodes(nodes,new Set(['W-1'])).map(n=>n.key),['W-1','W-9','W-4','W-5'])
 assert.deepEqual(g.visibleNodes(nodes,new Set(['W-3'])).map(n=>n.key),['W-1','W-2','W-3','W-9','W-4','W-5'])
 const loop=g.workTree([w('L-1','L-2',null,null),w('L-2','L-1',null,null)])
 assert.deepEqual(loop.map(n=>n.key).sort(),['L-1','L-2'])
})
