import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const client = await server.ssrLoadModule('/src/api/client.ts')
const workflow = await server.ssrLoadModule('/src/api/workflow.ts')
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

test('project creation uses backend fields and does not send unsupported contract amount or company role', async () => {
  globalThis.fetch = async (_path, init) => {
    assert.deepEqual(JSON.parse(init.body), { projectName: '프로젝트', customerName: '고객사', contractType: 'FIXED_PRICE', projectCurrency: 'KRW', startDate: '2026-11-01', endDate: '2026-12-31' })
    return respond({ projectId: 'new-project' }, 201)
  }
  const data = new FormData()
  for (const [key, value] of Object.entries({ name: ' 프로젝트 ', client: '고객사', contractType: 'FIXED_PRICE', currency: 'KRW', startDate: '2026-11-01', endDate: '2026-12-31', amount: '100000' })) data.set(key, value)
  assert.equal((await workflow.createProject(data)).projectId, 'new-project')
})

test('documents load all pages and preserve failed processing and immutable version IDs', async () => {
  const pages = []
  globalThis.fetch = async (path) => {
    const page = Number(new URL(path, 'http://localhost').searchParams.get('page')); pages.push(page)
    return respond({ content: [{ documentId: `doc-${page}`, documentTitle: '계약', documentType: 'CONTRACT', includedInCurrentBaseline: true, latestVersion: { documentVersionId: `version-${page}`, documentVersionNo: page + 1, documentApprovalStatus: 'APPROVED', documentEffectiveDate: null, processingStatus: page ? 'FAILED' : 'READY' } }], totalPages: 2 })
  }
  const values = await workflow.getDocuments('project')
  assert.deepEqual(pages, [0, 1]); assert.equal(values[1].indexing, '실패'); assert.equal(values[0].versionId, 'version-0'); assert.equal(values[0].approved, true)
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
  const data = new FormData(); data.set('title', '계약서'); data.set('type', 'CONTRACT'); data.set('approval', 'APPROVED'); data.set('file', new File(['%PDF-test'], 'contract.pdf', { type: 'application/pdf' }))
  await workflow.uploadDocument('project', data)
  assert.deepEqual(calls, ['/api/v1/projects/project/files/upload-url', 'https://storage.test/signed', '/api/v1/projects/project/files/file/complete', '/api/v1/projects/project/documents'])
})

test('failed storage upload prevents completion and document registration', async () => {
  const calls = []
  globalThis.fetch = async (path) => {
    calls.push(path)
    return path.endsWith('/upload-url') ? respond({ fileObjectId: 'file', uploadUrl: 'https://storage.test/fail', method: 'PUT', requiredHeaders: {} }) : respond({}, 503)
  }
  const data = new FormData(); data.set('file', new File(['%PDF'], 'contract.pdf', { type: 'application/pdf' }))
  await assert.rejects(workflow.uploadDocument('project', data), /503/)
  assert.equal(calls.length, 2)
})

test('baseline sends document version IDs; item save sends optimistic revision and surfaces conflict', async () => {
  globalThis.fetch = async (path, init) => {
    const payload = JSON.parse(init.body)
    if (path.endsWith('/baselines')) {
      assert.deepEqual(payload, { documentVersionIds: ['version-2'], baselineEffectiveDate: '2026-11-03', changeReason: '수정' })
      return respond({ baselineId: 'baseline' })
    }
    assert.equal(init.method, 'PUT'); assert.equal(payload.expectedItemRevision, 7)
    return respond({ code: 'CR_ITEMS_OUTDATED', message: '다른 작업에서 변경됨' }, 409)
  }
  await workflow.createBaseline('project', ['version-2'], '2026-11-03', '수정')
  await assert.rejects(workflow.saveItems('project', 'request', 'review', { expectedItemRevision: 7, reason: '검토', items: [] }), (error) => error.status === 409 && error.code === 'CR_ITEMS_OUTDATED')
})

test('proxy HTML errors and network failures are actionable errors', async () => {
  globalThis.fetch = async () => new Response('<html>Vite fallback</html>', { status: 200 })
  await assert.rejects(client.api('/api/v1/projects'), (error) => error.code === 'INVALID_RESPONSE')
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
  await assert.rejects(client.api('/api/v1/projects'), (error) => error.code === 'NETWORK_ERROR')
})

test('workspace renders connection setup instead of fake authenticated sample data', async () => {
  const React = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: LiveWorkflowApp } = await server.ssrLoadModule('/src/LiveWorkflowApp.tsx')
  const previousStorage = globalThis.sessionStorage
  globalThis.sessionStorage = { getItem: () => 'null' }
  let markup
  try { markup = renderToStaticMarkup(React.createElement(LiveWorkflowApp)) } finally { globalThis.sessionStorage = previousStorage }
  assert.match(markup, /Project Overview/)
  assert.match(markup, /회사 UUID/)
  assert.match(markup, /구성원 UUID/)
  assert.doesNotMatch(markup, /Weave Crypto MSA|김도윤|만나서 반가워요/)
})

test('document options send only changed fields and map backend rule errors', async () => {
  const dialog = await server.ssrLoadModule('/src/DocumentOptionsDialog.tsx')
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
  const data=new FormData(); data.set('title','일정'); data.set('type','IMPACT_WORKBOOK'); data.set('approval','APPROVED'); data.set('file',new File(['xlsx'],'schedule.xlsx'))
  await workflow.uploadDocument('project',data)
  assert.equal(calls.length,4)
  assert.ok(calls.every(x=>!x.includes('/baselines')&&!x.includes('ingest')))
})

test('workbook type mismatch is rejected before any upload', async()=>{
  globalThis.fetch=async()=>{throw Error('must not call')}
  const data=new FormData(); data.set('type','CONTRACT'); data.set('file',new File(['xlsx'],'schedule.xlsx'))
  await assert.rejects(workflow.uploadDocument('p',data),/PDF/)
  data.set('type','IMPACT_WORKBOOK'); data.set('file',new File(['pdf'],'contract.pdf',{type:'application/pdf'}))
  await assert.rejects(workflow.uploadDocument('p',data),/XLSX/)
})

test('stored workbook shows embedding exclusion and no contract-baseline guidance',async()=>{
  globalThis.fetch=async()=>respond({content:[{documentId:'d',documentTitle:'일정',documentType:'IMPACT_WORKBOOK',includedInCurrentBaseline:false,latestVersion:{documentVersionId:'v',documentVersionNo:1,documentApprovalStatus:'APPROVED',processingStatus:'STORED'}}],totalPages:1})
  const [document]=await workflow.getDocuments('p')
  assert.equal(document.type,'일정·공수 자료'); assert.equal(document.indexing,'저장 완료 · 임베딩 제외')
  const React=await import('react'); const {renderToStaticMarkup}=await import('react-dom/server')
  const {DocumentOptionsDialog}=await server.ssrLoadModule('/src/DocumentOptionsDialog.tsx')
  const markup=renderToStaticMarkup(React.createElement(DocumentOptionsDialog,{projectName:'모노마켓',document,onClose(){},onSave(){},onRetry(){}}))
  assert.match(markup,/계약 기준선과 임베딩에는 포함되지 않습니다/)
  assert.doesNotMatch(markup,/색인 재시도|승인 완료 문서만 기준선에/)
})
