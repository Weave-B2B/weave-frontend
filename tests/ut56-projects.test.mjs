import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } })
const data = await server.ssrLoadModule('/src/demo/ut56/projects/data.ts')
const model = await server.ssrLoadModule('/src/demo/ut56/projects/model.ts')
const { projectSource } = await server.ssrLoadModule('/src/demo/ut56/projects/source.ts')
const { createSeed } = await server.ssrLoadModule('/src/demo/ut56/seed.ts')
after(async () => { await server.close() })

test('기준 범위 작업 기록 합계는 412h이고 무상 지원 4h는 따로 센다', () => {
  assert.equal(model.sumHours(data.WORK_RECORDS, 'base'), 412)
  assert.equal(model.sumHours(data.WORK_RECORDS, 'free'), 4)
  assert.equal(data.WORK_RECORDS.filter((row) => row.scope === 'free').length, 2)
  assert.equal(model.sumHours(data.WORK_RECORDS, 'extra'), 0)
  const recent = model.workRows(data.WORK_RECORDS, 'base', 'latest').slice(0, 4)
  assert.equal(recent.reduce((sum, row) => sum + row.hours, 0), 22.5)
  assert.equal(recent[0].key, 'PAY-214')
  assert.ok(data.WORK_RECORDS.every((row) => row.date >= '2026-07-01' && row.hours > 0))
  assert.equal(new Set(data.WORK_RECORDS.map((row) => row.id)).size, data.WORK_RECORDS.length)
  assert.equal(model.monthlyHours(data.WORK_RECORDS, 'base').reduce((sum, month) => sum + month.hours, 0), 412)
})

test('공통 시드의 정기결제 프로젝트 실제·계획 공수와 작업 기록이 일치한다', () => {
  const seed = createSeed()
  const p01 = model.toProjectView(seed.projects.find((project) => project.id === 'P-01'))
  assert.equal(p01.actualHours, model.sumHours(data.WORK_RECORDS, 'base'))
  assert.equal(p01.plannedHours, 480)
  assert.equal(p01.ratio, 86)
  const unknown = model.toProjectView(seed.projects.find((project) => project.actualHours === null))
  assert.equal(unknown.ratio, null)
})

test('남은 기간은 UT 기준 시각(12. 21.)으로 계산한다', () => {
  assert.equal(model.daysLeft('2027-06-30'), 191)
  assert.equal(model.daysLeft('2026-12-21'), 0)
})

test('프로젝트 목록 검색·내 담당·필터·정렬', () => {
  const views = createSeed().projects.map(model.toProjectView)
  const byName = model.filterProjects(views, model.emptyFilter, 'name').map((project) => project.name)
  assert.deepEqual(byName, [...byName].sort((a, b) => a.localeCompare(b, 'ko')))
  assert.ok(model.filterProjects(views, { ...model.emptyFilter, mine: true }, 'name').every((project) => project.mine))
  assert.equal(model.filterProjects(views, { ...model.emptyFilter, query: '정기결제' }, 'name')[0].id, 'P-01')
  assert.equal(model.filterProjects(views, { ...model.emptyFilter, query: '베리온' }, 'name').length, views.filter((project) => project.customer === '베리온 커머스').length)
  assert.equal(model.filterProjects(views, { ...model.emptyFilter, statuses: ['확인 필요'] }, 'name').length, 1)
  assert.equal(model.filterProjects(views, { ...model.emptyFilter, query: '없는 이름' }, 'name').length, 0)
  const deadline = model.filterProjects(views, model.emptyFilter, 'deadline').map((project) => project.end)
  assert.deepEqual(deadline, [...deadline].sort())
})

test('요청 탭은 공통 원본의 프로젝트 요청 8건을 받은 순으로 보여 주고 상태로 거른다', () => {
  const rows = model.projectRequests(createSeed().requests, 'P-01')
  assert.deepEqual(rows.map((request) => request.id), ['CR-043', 'CR-042', 'CR-041', 'CR-039', 'CR-037', 'CR-036', 'CR-034', 'CR-033'])
  assert.deepEqual(model.filterRequests(rows, 'needs-me', '').map((request) => request.id), ['CR-042', 'CR-039', 'CR-036'])
  assert.equal(model.filterRequests(rows, 'all', 'cr-042').length, 1)
  assert.equal(model.filterRequests(rows, 'all', '결제 실패').length, 1)
})

test('쪽 번호는 범위 안으로 맞추고 잘못된 탭은 개요로 연다', () => {
  const rows = model.workRows(data.WORK_RECORDS, 'base', 'latest')
  const last = model.pageOf(rows, 999)
  assert.equal(last.current, last.pages)
  assert.ok(last.rows.length > 0)
  assert.equal(model.pageOf([], 3).current, 1)
  assert.equal(model.parseTab('nope'), 'overview')
  assert.equal(model.parseTab('docs'), 'docs')
})

test('기회·문서 예시는 금액을 만들지 않는다', () => {
  assert.equal(data.OPPORTUNITIES.length, 5)
  assert.deepEqual(data.OPPORTUNITIES.map((item) => item.id), ['OPP-12', 'OPP-11', 'OPP-10', 'OPP-08', 'OPP-07'])
  const text = JSON.stringify([data.OPPORTUNITIES, data.AGREEMENTS, data.DOCUMENTS])
  assert.doesNotMatch(text, /\d[\d,]*\s*원/)
})

test('상세 간 연결은 모두 있는 항목이나 같은 프로젝트의 요청으로 간다', () => {
  const seed = createSeed()
  const records = projectSource.records('P-01')
  const items = { opportunities: records.opportunities, proposal: records.agreements, docs: records.documents, work: records.work }
  const pages = [...records.opportunities.map((item) => item.detail), ...records.agreements, ...records.documents]
  for (const page of pages) for (const link of page.links) {
    if (link.opportunityId) assert.equal(link.opportunityId, records.opportunities.find((item) => item.detail === page)?.id)
    else if (link.requestId) {
      const request = seed.requests.find((item) => item.id === link.requestId)
      assert.equal(request?.projectId, 'P-01', link.label)
      if (link.itemId) assert.ok(request.items.some((item) => item.id === link.itemId), link.label)
    } else assert.ok(items[link.tab].some((item) => item.id === link.itemKey), link.label)
  }
  assert.ok(records.opportunities.every((item) => item.detail.links.length > 0))
  const rates = records.documents.find((doc) => doc.id === 'DOC-RATES')
  assert.match(JSON.stringify(rates.cards), /원가 권한 필요/)
})

test('기록이 없는 프로젝트는 빈 기록을 받고 0을 만들지 않는다', () => {
  const records = projectSource.records('P-02')
  assert.equal(records.detailed, false)
  assert.equal(records.billing, null)
  assert.deepEqual([records.opportunities.length, records.agreements.length, records.documents.length, records.work.length], [0, 0, 0, 0])
})

test('이름 역순과 업무 현황에서 연 조건', () => {
  const projects = createSeed().projects.map(model.toProjectView)
  const asc = model.filterProjects(projects, model.emptyFilter, 'name').map((project) => project.id)
  assert.deepEqual(model.filterProjects(projects, model.emptyFilter, 'name-desc').map((project) => project.id), [...asc].reverse())
  const fromHome = model.filterProjects(projects, model.homeFilter, 'name')
  assert.deepEqual(fromHome.map((project) => project.id), ['P-01'])
})

test('실행 항목은 합의 기록 뒤에만 생기고 담당·연결에 따라 할 일이 바뀐다', async () => {
  const execution = await server.ssrLoadModule('/src/demo/ut56/projects/execution.ts')
  const items = projectSource.records('P-01').executions
  assert.deepEqual(execution.executionItems(items, {}), [])
  assert.equal(execution.executionTodo('P-01', {}), null)
  assert.equal(execution.executionItems(items, { agreed: true })[0].status, '담당 지정 대기')
  assert.equal(execution.executionTodo('P-01', { agreed: true }).type, '담당 지정')
  const assigned = { agreed: true, assignee: 'dev' }
  assert.equal(execution.executionItems(items, assigned)[0].status, '연동 업무 연결 대기')
  assert.equal(execution.executionTodo('P-01', assigned).type, '연동 업무 연결')
  assert.equal(execution.executionTodo('P-01', { ...assigned, task: 'PAY-230' }), null)
  assert.equal(execution.executionTodo('P-02', { agreed: true }), null)
  assert.equal(projectSource.records('P-01').executions[0].scope, 'extra')
})

test('원가 권한은 기본으로 없고 시험할 때만 켠다', () => {
  assert.equal(projectSource.access('P-01').cost, false)
  assert.equal(projectSource.access('P-01', true).cost, true)
})

test('합의 결과가 합의일 때만 실행 항목이 생기고 문서 상태가 바뀐다', async () => {
  const execution = await server.ssrLoadModule('/src/demo/ut56/projects/execution.ts')
  const items = projectSource.records('P-01').executions
  const v2 = projectSource.records('P-01').agreements.find((doc) => doc.id === 'EST-042-v2')
  const record = (result) => ({ agreements: [{ docId: 'EST-042-v2', projectId: 'P-01', result, evidence: 'MAIL-1210', at: '2026-12-21T11:06:00+09:00' }] })
  assert.equal(execution.agreementStatus(v2, {}), '합의 확인 필요')
  assert.equal(execution.agreementStatus(v2, record('합의')), '합의됨')
  assert.equal(execution.executionItems(items, record('합의')).length, 1)
  assert.equal(execution.executionItems(items, record('보류')).length, 0)
  assert.equal(execution.agreementStatus(v2, record('거절')), '합의 안 함')
})

test('견적을 고쳐 v3로 합의해도 실행 항목이 생기고, 대체된 v1은 자기 기록만 본다', async () => {
  const execution = await server.ssrLoadModule('/src/demo/ut56/projects/execution.ts')
  const { agreements, executions } = projectSource.records('P-01')
  const v3 = { agreements: [{ docId: 'EST-042-v3', projectId: 'P-01', result: '합의', evidence: 'mail', at: '2026-12-21T11:06:00+09:00' }] }
  assert.equal(execution.executionItems(executions, v3).length, 1)
  assert.equal(execution.agreementStatus(agreements.find((doc) => doc.id === 'EST-042-v2'), v3), '합의됨 (v3)')
  assert.equal(execution.agreementStatus(agreements.find((doc) => doc.id === 'EST-042-v1'), v3), '대체됨')
})
