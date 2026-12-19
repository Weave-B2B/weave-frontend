import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const progressModule = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/progressDisplay.ts')
const { createProgressDisplayController } = progressModule
const { filterEventsForStage, pairTimelineEvents } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/StageExecutionDetailView.tsx')
const { DynamicExecutionSteps } = await server.ssrLoadModule('/src/features/ai-workspace/ai-task/DynamicExecutionSteps.tsx')
const { getOrchestrationProgress } = await server.ssrLoadModule('/src/features/ai-workspace/api/workflow.ts')

after(async () => {
  await server.close()
})

const makeSteps = (tone = 'running', summary = '기본 요약') => [
  { key: 'accepted', title: '작업 요청 접수', summary: '접수', tone: 'completed', badgeLabel: '완료', badgeVariant: 'success', updatedAt: '12:00' },
  { key: 'assess_scope', title: '관련 문서·계약 근거 검토', summary, tone, badgeLabel: tone === 'completed' ? '완료' : '진행 중', badgeVariant: tone === 'completed' ? 'success' : 'info', updatedAt: '12:00' },
]

test('500ms 최소 노출 시간, 큐 상한(2개), 완료 즉시 전환 및 Supervisor 판단 오버레이', async () => {
  let clock = 1000
  const ctrl = createProgressDisplayController({ now: () => clock, minDisplayMs: 500, maxQueueDepth: 2 })
  try {
    const runningSteps = makeSteps('running')
    ctrl.ingest({
      runId: 'r1',
      status: 'running',
      latestProgressByStage: {
        assess_scope: {
          seq: 1, eventId: 'e1', runId: 'r1', stageId: 'assess_scope', agentId: 'agent2',
          eventType: 'tool_start', iconType: 'search', status: 'running',
          message: "계약 문서에서 '승인'을 검색하고 있어요.", occurredAt: '2026-12-19T00:00:01Z',
        },
      },
    }, runningSteps)

    let out = ctrl.applyToSteps(runningSteps)
    assert.equal(out[1].liveMessage, "계약 문서에서 '승인'을 검색하고 있어요.")
    assert.equal(out[1].liveIconType, 'search')

    // 빠르게 3개 이벤트가 연달아 들어오면(중간 completed 2건 + 최신 running 1건) 큐 상한 2개 적용
    clock = 1100
    for (const ev of [
      { seq: 2, status: 'completed', iconType: 'search', message: '중간 완료 1' },
      { seq: 3, status: 'completed', iconType: 'document', message: '중간 완료 2' },
      { seq: 4, status: 'running', iconType: 'analysis', message: 'Zipper 에이전트가 지금까지의 결과를 바탕으로 다음 작업을 판단중이에요.', stageId: 'supervisor_decision' },
    ]) {
      ctrl.ingest({
        runId: 'r1',
        status: 'running',
        latestProgressByStage: {
          [ev.stageId ?? 'assess_scope']: {
            seq: ev.seq, eventId: `e${ev.seq}`, runId: 'r1', stageId: ev.stageId ?? 'assess_scope',
            agentId: ev.stageId ? 'supervisor' : 'agent2',
            eventType: 'tool_done', iconType: ev.iconType, status: ev.status,
            message: ev.message, occurredAt: '2026-12-19T00:00:02Z',
          },
        },
      }, runningSteps)
    }

    // 500ms 전에는 첫 문구 유지
    out = ctrl.applyToSteps(runningSteps)
    assert.equal(out[1].liveMessage, "계약 문서에서 '승인'을 검색하고 있어요.")

    // 단계 완료 수신 시 큐를 비우고 즉시 최종 요약으로 복귀
    const completedSteps = makeSteps('completed', '항목 1건 범위 판정 · 인용 근거 2건 확인')
    ctrl.ingest({ runId: 'r1', status: 'completed', latestProgressByStage: {} }, completedSteps)
    out = ctrl.applyToSteps(completedSteps)
    assert.equal(out[1].liveMessage, undefined)
    assert.equal(out[1].summary, '항목 1건 범위 판정 · 인용 근거 2건 확인')
  } finally {
    ctrl.dispose()
  }
})

test('상세 로그는 단계·회차별로 분리되고 tool_call_id 기준으로 시작·완료를 한 줄로 묶는다', () => {
  const all = [
    { seq: 1, eventId: 'a1', runId: 'r1', stageId: 'analyze_request', agentId: 'agent1', agentExecutionId: 'ex-1', eventType: 'agent_done', iconType: 'document', status: 'completed', message: '요청 2건 추출', occurredAt: '2026-12-19T01:00:00Z' },
    { seq: 2, eventId: 's1', runId: 'r1', stageId: 'assess_scope', agentId: 'agent2', agentExecutionId: 'ex-2a', toolCallId: 'c1', eventType: 'tool_start', iconType: 'search', status: 'running', message: "계약 문서에서 '엑셀'을 검색하고 있어요.", argsSummary: { query: '엑셀' }, occurredAt: '2026-12-19T01:00:01Z' },
    { seq: 3, eventId: 's2', runId: 'r1', stageId: 'assess_scope', agentId: 'agent2', agentExecutionId: 'ex-2a', toolCallId: 'c1', eventType: 'tool_done', iconType: 'search', status: 'completed', message: '관련 계약 조항 3건을 발견했어요.', resultSummary: { count: 3 }, durationMs: 240, occurredAt: '2026-12-19T01:00:02Z' },
    { seq: 4, eventId: 'sr1', runId: 'r1', stageId: 'assess_scope_retry', agentId: 'agent2', agentExecutionId: 'ex-2b', eventType: 'llm_start', iconType: 'compare', status: 'running', message: '재검토 중', occurredAt: '2026-12-19T01:00:05Z' },
  ]

  const filtered = filterEventsForStage(all, 'assess_scope')
  assert.equal(filtered.events.length, 2)
  const timeline = pairTimelineEvents(filtered.events)
  assert.equal(timeline.length, 1)
  assert.equal(timeline[0].status, 'completed')
  assert.equal(timeline[0].durationMs, 240)
  assert.deepEqual(timeline[0].metaBadges, [
    { label: '검색어', value: '엑셀' },
    { label: '결과', value: '3건' },
  ])
})

test('DynamicExecutionSteps는 실시간 문구, 작업 아이콘, 상세 보기 Chevron을 렌더링한다', () => {
  const html = renderToStaticMarkup(
    React.createElement(DynamicExecutionSteps, {
      steps: [
        {
          key: 'estimate_impact',
          title: '영향·공수·일정 산정',
          summary: '기존 요약',
          tone: 'running',
          badgeLabel: '진행 중',
          badgeVariant: 'info',
          updatedAt: '12:00',
          liveIconType: 'jira',
          liveMessage: "Jira에서 '로그인' 관련 작업을 검색하고 있어요.",
        },
      ],
      onSelectStep: () => {},
    }),
  )
  assert.match(html, /Jira에서 &#x27;로그인&#x27; 관련 작업을 검색하고 있어요\./)
  assert.match(html, /wv-int-brand-logo--jira/)
  assert.match(html, /wv-aitask__step-chevron/)
})

test('getOrchestrationProgress는 afterSeq와 no-store 캐시 옵션으로 /progress를 호출한다', async () => {
  const originalFetch = globalThis.fetch
  let calledUrl = ''
  globalThis.fetch = async (url) => {
    calledUrl = String(url)
    return new Response(JSON.stringify({ runId: 'r1', lastSeq: 5, events: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  try {
    const res = await getOrchestrationProgress('p1', 'cr1', 4)
    assert.match(calledUrl, /\/api\/v1\/projects\/p1\/change-requests\/cr1\/orchestrations\/progress\?afterSeq=4$/)
    assert.equal(res.lastSeq, 5)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('ingestEvents는 /progress 델타 스트림을 활성 단계에 순차 동기화한다', () => {
  let clock = 1000
  const ctrl = createProgressDisplayController({ now: () => clock, minDisplayMs: 500 })
  try {
    const steps = makeSteps('running')
    ctrl.ingestEvents(
      { runId: 'r1', status: 'running' },
      [
        {
          seq: 10, eventId: 'd1', runId: 'r1', stageId: 'assess_scope', agentId: 'agent2',
          eventType: 'tool_start', iconType: 'search', status: 'running',
          message: "기능명세서에서 '로그'를 검색하고 있어요.", occurredAt: '2026-12-19T00:00:01Z',
        },
        {
          seq: 11, eventId: 'd2', runId: 'r1', stageId: 'assess_scope', agentId: 'agent2',
          eventType: 'tool_done', iconType: 'document', status: 'completed',
          message: '기능명세서 조항 1건 원문을 확인했어요.', occurredAt: '2026-12-19T00:00:02Z',
        },
      ],
      steps,
    )
    const out = ctrl.applyToSteps(steps)
    assert.equal(out[1].liveMessage, "기능명세서에서 '로그'를 검색하고 있어요.")
    assert.equal(out[1].liveIconType, 'search')
  } finally {
    ctrl.dispose()
  }
})

test('pairTimelineEvents는 구형 decision_start/done 쌍과 완료 단계의 미종료 running 항목을 완료로 정리한다', () => {
  const legacyEvents = [
    {
      seq: 88, eventId: 'g1', runId: 'r1', stageId: 'clarifier_gate', agentId: 'clarifier',
      agentExecutionId: 'gate-30', eventType: 'gate_decide_recheck', iconType: 'analysis', status: 'running',
      message: '추가 조회한 근거를 반영해 질문·가정 처리 여부를 최종 정리하고 있어요.',
      argsSummary: { parent_stage_id: 'estimate_impact' }, occurredAt: '2026-12-19T02:47:05Z',
    },
    {
      seq: 89, eventId: 'd1', runId: 'r1', stageId: 'supervisor_decision', agentId: 'supervisor',
      agentExecutionId: 'decision-35', eventType: 'decision_start', iconType: 'analysis', status: 'running',
      message: 'Zipper 에이전트가 지금까지의 결과를 바탕으로 다음 작업을 판단중이에요.',
      argsSummary: { parent_stage_id: 'estimate_impact' }, occurredAt: '2026-12-19T02:47:12Z',
    },
    {
      seq: 90, eventId: 'd2', runId: 'r1', stageId: 'supervisor_decision', agentId: 'supervisor',
      agentExecutionId: 'decision-35', eventType: 'decision_done', iconType: 'analysis', status: 'completed',
      message: 'Zipper 에이전트가 다음 실행 단계를 결정했어요.', durationMs: 2021,
      argsSummary: { parent_stage_id: 'estimate_impact' }, occurredAt: '2026-12-19T02:47:14Z',
    },
  ]

  const filtered = filterEventsForStage(legacyEvents, 'estimate_impact')
  const timeline = pairTimelineEvents(filtered.events, { stageClosed: true })
  assert.equal(timeline.length, 2)
  assert.equal(timeline[0].status, 'completed')
  assert.equal(timeline[1].status, 'completed')
  assert.equal(timeline[1].durationMs, 2021)
  assert.equal(timeline[1].message, 'Zipper 에이전트가 다음 실행 단계를 결정했어요.')
})

test('filterEventsForStage는 assess_scope_retry 회차 키별로 해당 실행 로그를 기본 선택한다', () => {
  const retryEvents = [
    { seq: 1, eventId: 'e1', runId: 'r1', stageId: 'assess_scope_retry', agentId: 'agent2', agentExecutionId: 'exec-r2', eventType: 'tool_done', iconType: 'search', status: 'completed', message: '2차 검토', occurredAt: '2026-12-19T01:00:01Z' },
    { seq: 2, eventId: 'e2', runId: 'r1', stageId: 'assess_scope_retry', agentId: 'agent2', agentExecutionId: 'exec-r3', eventType: 'tool_done', iconType: 'search', status: 'completed', message: '3차 검토', occurredAt: '2026-12-19T01:00:02Z' },
  ]
  const second = filterEventsForStage(retryEvents, 'assess_scope_retry_2')
  assert.equal(second.activeExecutionId, 'exec-r2')
  assert.equal(second.events[0].message, '2차 검토')

  const third = filterEventsForStage(retryEvents, 'assess_scope_retry_3')
  assert.equal(third.activeExecutionId, 'exec-r3')
  assert.equal(third.events[0].message, '3차 검토')
})

test('반복 호출은 실행 ID별로 추가되고 완료 로그는 유지되며 상세 보기는 해당 실행만 선택한다', () => {
  const { stepsFromProgressEvents } = progressModule
  const event = (seq, execution, type, status, message) => ({
    seq, eventId: `event-${seq}`, runId: 'r1', stageId: 'estimate_impact', agentId: 'agent3',
    agentExecutionId: execution, eventType: type, status, message, iconType: 'calculator', occurredAt: '2026-12-19T01:00:00Z',
  })
  const events = [event(1, 'first', 'agent_start', 'running', '첫 산정 시작'),
    event(2, 'first', 'agent_done', 'completed', '첫 산정 완료'),
    event(3, 'second', 'agent_start', 'running', '재산정 시작'),
    event(4, 'second', 'tool_start', 'running', '공수 계산 중')]
  const steps = stepsFromProgressEvents(makeSteps('completed'), events, 'r1')
  const runs = steps.filter((step) => step.progressStageId === 'estimate_impact')
  assert.deepEqual(runs.map((step) => step.progressExecutionId), ['first', 'second'])
  assert.equal(runs[0].tone, 'completed')
  assert.equal(runs[0].liveMessage, '첫 산정 완료')
  assert.equal(runs[1].tone, 'running')
  assert.equal(runs[1].liveMessage, '공수 계산 중')
  assert.deepEqual(filterEventsForStage(events, runs[0].progressStageId, runs[0].progressExecutionId).events.map((e) => e.seq), [1, 2])
  assert.deepEqual(filterEventsForStage(events, runs[1].progressStageId, runs[1].progressExecutionId).events.map((e) => e.seq), [3, 4])
})

test('이전에 저장된 일정 조회 로그도 계약 일정 확인으로 구분해 표시한다', () => {
  assert.equal(progressModule.formatProgressMessage('get_schedule 조회·처리 중 오류가 발생했어요.'),
    '계약 일정을 확인하지 못했어요. 프로젝트 일정 정보와 연결 상태를 확인해 주세요.')
  assert.match(progressModule.formatProgressMessage('운영 일정(WBS)과 담당자 가용성을 대조해 예상 개발 일정을 계산하고 있어요.'), /계약 시작일·종료일/)
})
