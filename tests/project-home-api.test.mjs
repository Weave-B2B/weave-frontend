import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const project = await server.ssrLoadModule('/src/features/projects/api/projects.ts')
const client = await server.ssrLoadModule('/src/shared/api/client.ts')
const edit = await server.ssrLoadModule('/src/features/projects/projectEdit.ts')
const savedFetch = globalThis.fetch
after(async () => { globalThis.fetch = savedFetch; await server.close() })

test('home sends combined filters, server sort and page instead of filtering the visible page', async () => {
  client.setApiSession('test-token', 'company')
  let request
  globalThis.fetch = async (path, init) => { request = { path, init }; return new Response(JSON.stringify({ content: [], totalPages: 0 }), { status: 200 }) }
  await project.getProjectList({ scope: 'MINE', tab: 'FAVORITES', contractType: 'TIME_AND_MATERIAL', sort: 'DEADLINE_ASC', keyword: '검토 프로젝트', page: 2, size: 20 })
  const query = new URL(request.path, 'http://localhost').searchParams
  for (const [key, expected] of Object.entries({ scope: 'MINE', tab: 'FAVORITES', contractType: 'TIME_AND_MATERIAL', sort: 'DEADLINE_ASC', keyword: '검토 프로젝트', page: '2', size: '20' })) assert.equal(query.get(key), expected)
  assert.equal(request.init.headers.get('Authorization'), 'Bearer test-token')
  assert.equal(request.init.headers.get('X-Company-Id'), 'company')
})

test('favorite and view writes are real authenticated requests and accept 204', async () => {
  const calls = []
  globalThis.fetch = async (path, init) => { calls.push({ path, init }); return new Response(null, { status: 204 }) }
  await project.setProjectFavorite('project id', true)
  await project.setProjectFavorite('project id', false)
  await project.recordProjectView('project id')
  assert.deepEqual(calls.map(call => [call.path, call.init.method]), [
    ['/api/v1/projects/project%20id/favorite', 'PUT'],
    ['/api/v1/projects/project%20id/favorite', 'DELETE'],
    ['/api/v1/projects/project%20id/views', 'POST'],
  ])
})

test('favorite save failure reaches the UI so optimistic state can be rolled back', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ code: 'GLOBAL_FORBIDDEN', message: '접근 불가' }), { status: 403 })
  await assert.rejects(project.setProjectFavorite('project', true), error => error.code === 'GLOBAL_FORBIDDEN' && error.status === 403)
})


test('project status changes only status with PATCH and returns persisted status', async () => {
  let sent
  globalThis.fetch = async (path, init) => { sent = { path, init }; return new Response(JSON.stringify({ projectId: 'project id', projectStatus: 'IN_PROGRESS' }), { status: 200 }) }
  const result = await project.updateProjectStatus('project id', 'IN_PROGRESS')
  assert.equal(sent.path, '/api/v1/projects/project%20id')
  assert.equal(sent.init.method, 'PATCH')
  assert.deepEqual(JSON.parse(sent.init.body), { projectStatus: 'IN_PROGRESS' })
  assert.equal(result.projectStatus, 'IN_PROGRESS')
})

test('status permission failure is surfaced instead of updating local state', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ code: 'GLOBAL_FORBIDDEN', message: '접근 권한이 없습니다.' }), { status: 403 })
  await assert.rejects(project.updateProjectStatus('project', 'COMPLETED'), error => error.status === 403 && error.code === 'GLOBAL_FORBIDDEN')
})


test('basic edit sends only specified fields and preserves decimal amount text', async () => {
  let sent
  const values = { projectName: '새 이름', contractAmount: '1234567890123456.78', companyRoleName: '' }
  globalThis.fetch = async (path, init) => { sent = { path, init }; return new Response(JSON.stringify({ projectId: 'p', ...values }), { status: 200 }) }
  await project.updateProject('p', values)
  assert.equal(sent.init.method, 'PATCH')
  assert.deepEqual(JSON.parse(sent.init.body), values)
  assert.equal(sent.path, '/api/v1/projects/p')
})

const detail = { projectId: 'p', projectName: '원래 이름', customerName: '고객', companyRoleName: '수행사', contractAmount: null, contractType: 'FIXED_PRICE', startDate: null, endDate: null, projectCurrency: 'KRW', projectStatus: 'PREPARING' }

test('unchanged edits produce no request and changed fields omit null dates and amount', () => {
  assert.deepEqual(edit.projectEditPatch(detail, edit.projectEditValues(detail)), {})
  assert.deepEqual(edit.projectEditPatch(detail, { ...edit.projectEditValues(detail), projectName: ' 새 이름 ', companyRoleName: '' }), { projectName: '새 이름', companyRoleName: '' })
})

test('edit rejects reversed dates, clearing persisted values and changing currency after start', () => {
  const initial = edit.projectEditValues(detail)
  assert.throws(() => edit.projectEditPatch(detail, { ...initial, startDate: '2026-12-20', endDate: '2026-12-10' }), /종료일/)
  const dated = { ...detail, startDate: '2026-12-01', contractAmount: 100 }
  assert.throws(() => edit.projectEditPatch(dated, { ...edit.projectEditValues(dated), startDate: '' }), /날짜는 삭제/)
  assert.throws(() => edit.projectEditPatch(dated, { ...edit.projectEditValues(dated), contractAmount: '' }), /금액/)
  assert.throws(() => edit.projectEditPatch({ ...detail, projectStatus: 'IN_PROGRESS' }, { ...initial, projectCurrency: 'USD' }), /준비 중/)
})

test('edit preserves exact decimal strings and rejects negative or excessive decimal amounts', () => {
  const initial = edit.projectEditValues(detail)
  assert.deepEqual(edit.projectEditPatch(detail, { ...initial, contractAmount: '1234567890123456.78' }), { contractAmount: '1234567890123456.78' })
  for (const amount of ['-1', '1.234', '12345678901234567', 'NaN']) assert.throws(() => edit.projectEditPatch(detail, { ...initial, contractAmount: amount }), (error) => error.field === 'contractAmount' && /숫자만/.test(error.message))
})
