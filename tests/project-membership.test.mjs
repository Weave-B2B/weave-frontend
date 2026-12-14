import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
const auth = await server.ssrLoadModule('/src/features/auth/api/auth.ts')
const members = await server.ssrLoadModule('/src/features/projects/api/projectMembers.ts')
const savedFetch = globalThis.fetch
const savedStorage = globalThis.localStorage
const storage = new Map()
globalThis.localStorage = {getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}
after(async()=>{globalThis.fetch=savedFetch;globalThis.localStorage=savedStorage;await server.close()})
const company=(id,role='MEMBER',status='ACTIVE')=>({companyId:id,companyName:'동일한 회사명',companyMemberId:`member-${id}`,memberRole:role,memberStatus:status,projects:[]})
function loginResponse(user,companies){return {accessToken:'synthetic-token',user:{userId:user,name:user,email:`${user}@example.invalid`},companies}}
test('workspace selection survives re-login, stays per-user, and never selects inactive membership',async()=>{
 const companies=[company('a','OWNER'),company('b')]
 globalThis.fetch=async()=>new Response(JSON.stringify(loginResponse('one',companies)))
 await auth.loginWithPassword('one@example.invalid','synthetic-password')
 auth.selectCompany('b')
 assert.equal(auth.resolveActiveCompany(companies,auth.getSavedCompanyId('one')).companyId,'b')
 await auth.loginWithPassword('one@example.invalid','synthetic-password')
 assert.equal(auth.resolveActiveCompany(companies,auth.getSavedCompanyId('one')).companyId,'b')
 globalThis.fetch=async()=>new Response(JSON.stringify(loginResponse('two',companies)))
 await auth.loginWithPassword('two@example.invalid','synthetic-password')
 assert.equal(auth.resolveActiveCompany(companies,auth.getSavedCompanyId('two')).companyId,'a')
 globalThis.fetch=async()=>new Response(JSON.stringify(loginResponse('one',[company('a'),company('b','MEMBER','INACTIVE')])))
 await auth.loginWithPassword('one@example.invalid','synthetic-password')
 assert.equal(auth.resolveActiveCompany([company('a'),company('b','MEMBER','INACTIVE')],auth.getSavedCompanyId('one')).companyId,'a')
})
test('member list/add use the selected company and project endpoint; roles are not company roles',async()=>{
 const calls=[]
 auth.selectCompany('b')
 globalThis.fetch=async(path,init)=>{calls.push({path,init});return new Response(JSON.stringify([]))}
 await members.listProjectMembers('project id')
 await members.addProjectMember('project id','member-id','VIEWER')
 assert.equal(calls[0].path,'/api/v1/projects/project%20id/members')
 assert.equal(calls[0].init.headers.get('X-Company-Id'),'b')
 assert.equal(calls[1].init.method,'POST')
 assert.deepEqual(JSON.parse(calls[1].init.body),{companyMemberId:'member-id',projectRole:'VIEWER'})
})
test('server permission errors remain errors, never a fake successful assignment',async()=>{
 globalThis.fetch=async()=>new Response(JSON.stringify({code:'COMMON_PROJECT_MEMBER_MANAGEMENT_FORBIDDEN',message:'프로젝트 관리자만 추가할 수 있습니다.'}),{status:403})
 await assert.rejects(()=>members.addProjectMember('p','m','PM'),error=>error.status===403)
})
