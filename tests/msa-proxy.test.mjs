import {test} from 'node:test'
import assert from 'node:assert/strict'
import {loadConfigFromFile} from 'vite'
test('MSA routing preserves query strings and routes identity, project, change and billing separately',async()=>{
 for(const name of ['IDENTITY','PROJECT','CHANGE','BILLING'])process.env[`WEAVE_${name}_URL`]=`http://${name.toLowerCase()}.local`
 const loaded=await loadConfigFromFile({command:'serve',mode:'test'},'vite.config.ts')
 const proxy=loaded.config.server.proxy
 const target=path=>Object.entries(proxy).find(([key])=>key.startsWith('^')?new RegExp(key).test(path):path.startsWith(key))?.[1].target
 assert.equal(target('/api/v1/projects?page=0&size=20'),'http://project.local')
 assert.equal(target('/api/v1/projects/abc/access'),'http://project.local')
 assert.equal(target('/api/v1/projects/abc/members?role=VIEWER'),'http://identity.local')
 assert.equal(target('/api/v1/projects/abc/change-requests?page=0'),'http://change.local')
 assert.equal(target('/api/v1/users/me/password'),'http://identity.local')
 assert.equal(target('/api/v1/billing/projects/abc/settlement-plan'),'http://billing.local')
})
