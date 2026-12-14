import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const vm = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/workspaceViewModel.ts')

after(async () => {
  await server.close()
})

test('buildImpactDisplaySummary masks cost for non-approver and formats schedule/hours when agent3 completed', () => {
  const summary = vm.buildImpactDisplaySummary({
    view: {
      runId: 'run-1',
      status: 'waiting_final_review',
      stateRevision: 3,
      action: null,
      reason: null,
      agentStates: {
        agent1: { status: 'COMPLETED', currentResultId: 'r1', resultRevision: 1, stale: false },
        agent2: { status: 'COMPLETED', currentResultId: 'r2', resultRevision: 1, stale: false },
        agent3: { status: 'COMPLETED', currentResultId: 'r3', resultRevision: 1, stale: false },
      },
      estimateSummary: {
        pricing: {
          total_hours: 16,
          total_md: 2,
          direct_cost: 1200000,
          supply_amount: 1500000,
          currency: 'KRW',
        },
        plan_detail: {
          plan: { impact_business_days: 3, estimated_end_date: '2026-12-20' },
        },
        estimates: [{ lines: [{ role: 'FE', task: 'UI 개발', md: 2 }] }],
      },
    },
    estimateSummary: null,
    canApprove: false,
    companyRole: 'MEMBER',
    projectRole: 'DEVELOPER',
  })

  assert.equal(summary.totalHoursText, '16h (2 MD)')
  assert.deepEqual(summary.groupLinesSummary, ['프론트엔드: 2 MD'])
  assert.equal(summary.scheduleText, '+3 영업일')
  assert.equal(summary.scheduleSubText, '예상 완료일 2026-12-20')
  assert.equal(summary.canViewCosts, false)
  assert.equal(summary.costText, '권한 없음')
  assert.equal(summary.supplyText, '1,500,000원')
})

test('deriveOverallScopeStatus prioritizes OUT_OF_SCOPE over UNCLEAR and IN_SCOPE', () => {
  assert.equal(vm.deriveOverallScopeStatus([]), '검토 항목 분석 전')
  assert.equal(
    vm.deriveOverallScopeStatus([{ aiLabel: 'IN_SCOPE' }, { aiLabel: 'OUT_OF_SCOPE' }]),
    '범위 밖 가능성 · 담당자 검토 필요',
  )
  assert.equal(
    vm.deriveOverallScopeStatus([{ aiLabel: 'IN_SCOPE' }, { aiLabel: 'APPROVED_CHANGE' }]),
    '기존 계약 범위 내 가능성',
  )
})

test('buildDisplayQuestions hides orchestration questions when run is completed', () => {
  const res = vm.buildDisplayQuestions({
    view: {
      runId: 'run-done',
      status: 'completed',
      questions: [{ question_id: 'q1', text: '질문', status: 'open' }],
    },
    reviewDetail: {
      questions: [{ questionAnswerId: 'qa1', question: '이전 질문', retired: false, questionStatus: 'OPEN' }],
    },
  })

  assert.equal(res.openOrchQuestions.length, 0)
  assert.equal(res.displayQuestions.length, 0)
})

test('empty Agent 3 result only means no additional effort when scope is settled', () => {
  const view = {
    status: 'running',
    agentStates: { agent3: { status: 'COMPLETED', stale: false } },
    estimateSummary: { estimates: [] },
    latestScopeAnalysis: { assessments: [{ label: 'unclear' }] },
  }
  const summary = (state) => vm.buildImpactDisplaySummary({
    view: state,
    estimateSummary: null,
    canApprove: false,
    companyRole: 'MEMBER',
    projectRole: null,
  }).totalHoursText

  assert.equal(summary(view), '추가 확인 필요')
  assert.equal(summary({
    ...view,
    status: 'waiting_final_review',
    latestScopeAnalysis: { assessments: [{ label: 'in_scope' }] },
  }), '추가 공수 없음 (범위 내)')
  assert.equal(summary({ ...view, agentStates: { agent3: { status: 'NOT_STARTED' } } }), '산정 전')
  assert.equal(summary({ ...view, agentStates: { agent3: { status: 'FAILED' } } }), '산정 실패')
})

test('buildImpactDisplaySummary summarizes total MD by role and hides UUID role codes', () => {
  const withRoles = vm.buildImpactDisplaySummary({
    view: null,
    estimateSummary: {
      totalMd: 4.5,
      mdByRole: { PM: 0.5, FE: 1.0, BE: 3.0 },
      lines: [
        { jobRoleCode: 'PM', task: '요구사항 정리', estimatedMd: 0.5 },
        { jobRoleCode: 'FE', task: '화면 요소 설계', estimatedMd: 1.0 },
        { jobRoleCode: 'BE', task: 'API 처리', estimatedMd: 3.0 },
      ],
    },
    canApprove: true,
    companyRole: 'PM',
    projectRole: 'PM',
  })

  assert.deepEqual(withRoles.groupLinesSummary, [
    '기획·PM: 0.5 MD',
    '프론트엔드: 1 MD',
    '백엔드: 3 MD',
  ])

  const onlyUuids = vm.buildImpactDisplaySummary({
    view: null,
    estimateSummary: {
      totalMd: 4.0,
      lines: [
        { jobRoleCode: '55555555-550b-4421-8ca4-000000000001', task: '요구사항 정리', estimatedMd: 1.0 },
        { jobRoleCode: '55555555-550b-4421-8ca4-000000000002', task: 'API 처리', estimatedMd: 3.0 },
      ],
    },
    canApprove: true,
    companyRole: 'PM',
    projectRole: 'PM',
  })

  assert.deepEqual(onlyUuids.groupLinesSummary, ['총 2개 작업 · 상세는 영향·견적에서 확인'])
})

test('buildMergedWorkspaceItems uses server request_item_id and never links one request item to two rows', () => {
  const items = vm.buildMergedWorkspaceItems({
    view: {
      runId: 'run-1', status: 'ready', stateRevision: 1, action: null, reason: null, agentStates: {}, estimateSummary: {},
      items: [
        { item_id: 'CR-1', text: '쿠폰 조건 변경', request_item_id: 'req-2' },
        { item_id: 'CR-2', text: '문장이 조금 다른 항목', request_item_id: null },
      ],
    },
    reviewDetail: {
      reviewVersionId: 'rv-1', reviewStatus: 'DRAFT', itemRevision: 1,
      items: [
        { requestItemId: 'req-1', itemType: 'function', content: '다른 항목', requestSourceId: null, sourceStart: null, sourceEnd: null },
        { requestItemId: 'req-2', itemType: 'function', content: '쿠폰 조건 변경', requestSourceId: null, sourceStart: null, sourceEnd: null },
      ],
    },
    scopeAnalysis: null,
    baseline: null,
    documents: [],
  })

  assert.deepEqual(items.map((item) => item.key), ['CR-1', 'CR-2'])
  assert.deepEqual(items.map((item) => item.requestItemId), ['req-2', null])
})
