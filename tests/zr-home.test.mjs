import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' })
after(() => server.close())
const { buildLiveTasks } = await server.ssrLoadModule('/src/features/zr-home/homeLive.ts')

const request = (id, values = {}) => ({ changeRequestId: id, projectId: 'p1', crNumber: `CR-${id}`, title: `요청 ${id}`, priority: 'NORMAL', progressStatus: 'IN_REVIEW',
  needsReanalysis: false, createdAt: '2026-12-01T00:00:00Z', reviewVersionId: null, scopeSummary: null, ...values })

test('업무 현황(실서비스): 요청 상태에 따라 할 일과 진행 중으로 나눈다', () => {
  const tasks = buildLiveTasks([
    request('a', { progressStatus: 'RECEIVED' }),
    request('b', { scopeSummary: { totalItems: 3, pm: { unclear: 1, unjudged: 1 }, analysisStatus: 'DONE' } }),
    request('c', { analysisRunStatus: 'RUNNING', progressStatus: 'RECEIVED' }),
    request('d', { needsReanalysis: true }),
    request('e'),
  ], undefined, '')
  assert.deepEqual(tasks.todo.map((task) => [task.id, task.type]).sort(), [['a', '신규 요청'], ['b', '요청 판단'], ['d', '요청 재판단']])
  assert.equal(tasks.todo.find((task) => task.id === 'b').detail, '확인할 항목 2개')
  assert.deepEqual(tasks.doing.map((task) => task.id), ['c'])
})

test('업무 현황(실서비스): 프로젝트 조건과 검토 현황의 재분석 표시를 반영한다', () => {
  const attention = { available: true, needsReviewProjects: 1, assignedReviewRequests: null, reanalysisRequests: 1,
    requests: [{ projectId: 'p1', changeRequestId: 'e', title: '', assignedToMe: true, needsReview: false, needsReanalysis: true }] }
  const list = [request('e'), request('f', { projectId: 'p2', progressStatus: 'RECEIVED' })]
  assert.deepEqual(buildLiveTasks(list, attention, 'p1').todo.map((task) => [task.id, task.type]), [['e', '요청 재판단']])
  assert.deepEqual(buildLiveTasks(list, { ...attention, available: false }, '').todo.map((task) => task.id), ['f'])
})
