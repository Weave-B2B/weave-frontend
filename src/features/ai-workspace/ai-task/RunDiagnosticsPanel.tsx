import { useEffect, useState } from 'react'
import { ApiError, errorMessage } from '../../../shared/api/client'
import { getRunDiagnostics, type OrchestrationView, type RunDiagnostics } from '../api/workflow'
import type { OrchestrationErrorDetail, OrchestrationScreenVariant } from './orchestrationTypes'

export const canReadDiagnostics = (role: string) => ['OWNER', 'ADMIN', 'COMPANY_ADMIN'].includes(role.toUpperCase())

type Props = {
  projectId: string
  requestId: string
  runId: string
  revision: number
  allowed: boolean
  view?: OrchestrationView | null
  variant?: OrchestrationScreenVariant
  errorDetail?: OrchestrationErrorDetail | null
  elapsedSec?: number
  hasBaseline?: boolean
}

const STAGE_LABELS: Record<string, string> = {
  agent1: '1단계 · 요청 분석·항목 추출',
  agent2: '2단계 · 계약 근거·범위 판단',
  agent3: '3단계 · 영향·공수·초안 산정',
  supervisor: '총괄 조정(Supervisor)',
}

const AGENT_STATUS_INFO: Record<string, { label: string; tone: 'success' | 'error' | 'warning' | 'info' | 'neutral' }> = {
  COMPLETED: { label: '완료', tone: 'success' },
  FAILED: { label: '실패', tone: 'error' },
  RUNNING: { label: '진행 중', tone: 'info' },
  QUEUED: { label: '대기 중', tone: 'info' },
  IN_PROGRESS: { label: '진행 중', tone: 'info' },
  WAITING: { label: '보류/대기', tone: 'warning' },
  WAITING_INPUT: { label: '질문 대기', tone: 'warning' },
  BLOCKED: { label: '차단됨', tone: 'warning' },
  HELD: { label: '보류됨', tone: 'warning' },
  SKIPPED: { label: '건너뜀', tone: 'neutral' },
  NOT_STARTED: { label: '미시작', tone: 'neutral' },
}

const ACTION_LABELS: Record<string, string> = {
  continue: '다음 단계 자동 이어가기 (continue)',
  review: 'PM 검토 대기 (review)',
  retry: '재시도 가능 (retry)',
  answer: '확인 질문 답변 필요 (answer)',
}

const RESULT_STATUS_LABELS: Record<string, string> = {
  IMPACT_DRAFT_READY: '영향 견적 초안 생성 완료 (IMPACT_DRAFT_READY)',
  NOT_REQUIRED: '추가 공수 산정 불필요 (NOT_REQUIRED)',
  NEEDS_INPUT: '입력·선행 조건 보완 필요 (NEEDS_INPUT)',
}

const ERROR_CODE_HINTS: Record<string, string> = {
  TOOL_EXECUTION_FAILED: 'AI 도구 또는 모델 호출 중 오류가 발생했습니다.',
  PROJECT_BASELINE_NOT_FOUND: '프로젝트에 활성화된 계약 기준선(문서)이 없어 중단되었습니다.',
  RATE_CARD_NOT_FOUND: '적용 가능한 단가표를 찾지 못해 산정이 중단되었습니다.',
  ROLE_RATE_NOT_FOUND: '단가표에 해당 직군 단가가 누락되어 산정이 중단되었습니다.',
  IMPACT_WORKBOOK_CHANGED: '영향 산정 워크북이 변경되어 재산정이 필요합니다.',
  SCHEMA_VALIDATION_FAILED: 'AI 응답 구조 검증에 실패했습니다.',
  MODEL_QUOTA_EXCEEDED: 'AI 모델 사용 한도(크레딧)가 소진되었습니다. 한도를 늘린 뒤 다시 시도해 주세요.',
}

function stageLabel(stage: string) {
  const key = stage.toLowerCase()
  const mapped = STAGE_LABELS[key]
  return mapped ? `${mapped} (${stage})` : stage
}

function formatKstTimestamp(value?: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const formatted = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(date)
  return `${formatted} KST`
}

export function summarizeStopCause(
  view: OrchestrationView,
  variant?: OrchestrationScreenVariant,
  errorDetail?: OrchestrationErrorDetail | null,
  elapsedSec?: number,
  hasBaseline?: boolean,
): {
  tone: 'error' | 'warning' | 'info' | 'success' | 'neutral'
  badge: string
  headline: string
  detail: string
} {
  const openQuestions = (view.questions ?? []).filter((q) => q.status === 'open')
  const planReason = view.estimateSummary?.plan_detail?.unavailable_reason
  const provisionalReasons = view.estimateSummary?.pricing?.provisional_reasons ?? []

  if (view.status === 'error' || variant === 'failed') {
    const code = errorDetail?.code || view.failureCode || 'RUN_FAILED'
    const codeHint = ERROR_CODE_HINTS[code]
    const stageText = errorDetail?.stageTitle ? `${errorDetail.stageTitle} 단계` : 'AI 실행 중'
    return {
      tone: 'error',
      badge: `실행 오류 중단 · ${view.status}`,
      headline: `${stageText}에서 오류가 발생해 멈췄습니다 (${code}${errorDetail?.status ? ` · HTTP ${errorDetail.status}` : ''})`,
      detail: view.reason || errorDetail?.message || codeHint || '예외로 인해 실행이 중단되었습니다. 아래 실패 기록 또는 서버 로그를 확인하세요.',
    }
  }

  if (view.status === 'waiting_input') {
    if (openQuestions.length > 0) {
      return {
        tone: 'warning',
        badge: `확인 질문 대기 · waiting_input`,
        headline: `확인 질문 ${openQuestions.length}건에 대한 답변을 기다리며 일시 정지되었습니다`,
        detail: view.reason || '기술 오류가 아니라 담당자/고객 확인 질문 답변 후 총괄 실행이 재개되는 정상 대기 상태입니다.',
      }
    }
    if (hasBaseline === false) {
      return {
        tone: 'warning',
        badge: `선행 조건 대기 · waiting_input`,
        headline: '활성 계약 기준선(문서)이 없어 실행이 보류되었습니다',
        detail: view.reason || '계약 문서를 등록하고 기준선을 확정한 뒤 다시 실행하면 이어서 진행됩니다.',
      }
    }
    return {
      tone: 'warning',
      badge: `확인 대기 · waiting_input`,
      headline: '추가 입력·조건 확인이 필요해 일시 정지되었습니다',
      detail: view.reason || '항목별 판단·공수 또는 단가표·전제 조건을 확인한 뒤 재개할 수 있습니다.',
    }
  }

  if (view.status === 'waiting') {
    return {
      tone: 'warning',
      badge: '노란색 보류 · waiting',
      headline: '작업이 일시 보류되어 자동 진행이 멈춰 있습니다',
      detail: view.reason || '담당자 확인·보류 결정 또는 누락된 조건 보완이 완료될 때까지 대기합니다.',
    }
  }

  if (variant === 'partial_failure') {
    return {
      tone: 'warning',
      badge: `일부 단계 보류 · ${view.status}`,
      headline: '일부 근거 검증 또는 산정 조건이 보류되어 전체 확정이 멈췄습니다',
      detail: view.reason || planReason || provisionalReasons[0] || '에이전트별 상태와 확인 필요 항목을 확인해 주세요.',
    }
  }

  if (variant === 'delayed') {
    return {
      tone: 'warning',
      badge: `처리 지연 · ${view.status}`,
      headline: `응답을 ${elapsedSec ?? 0}초 이상 기다리고 있습니다`,
      detail: '오류 종료는 아니며 워커 처리 또는 다음 단계 응답을 대기 중입니다. 계속 지연되면 상태 리비전이 멈췄는지 확인하세요.',
    }
  }

  if (view.status === 'waiting_final_review') {
    return {
      tone: 'info',
      badge: 'PM 최종 검토 대기 · waiting_final_review',
      headline: 'AI 산정 및 초안 생성은 끝났고 담당자 최종 검토 결정을 기다리는 중입니다',
      detail: view.reason || '영향·견적 화면 또는 AI Workspace에서 최종 승인·보류·반려를 선택하면 다음 단계로 넘어갑니다.',
    }
  }

  if (view.status === 'running' || view.status === 'ready') {
    return {
      tone: 'info',
      badge: `${view.status === 'running' ? '실행 중' : '이어가기 대기'} · ${view.status}`,
      headline: view.status === 'running' ? '현재 서버에서 단계가 실행 중입니다' : '다음 단계(continue) 실행을 기다리는 상태입니다',
      detail: view.reason || (view.status === 'ready'
        ? 'ready 상태가 오래 유지되면 프론트 폴링(/continue) 또는 워커 큐 지연을 확인해 주세요.'
        : '완료되지 않은 에이전트가 작업을 처리 중입니다.'),
    }
  }

  if (view.status === 'cancelled') {
    return {
      tone: 'neutral',
      badge: '실행 취소 · cancelled',
      headline: '사용자 또는 시스템 요청으로 실행이 중단되었습니다',
      detail: view.reason || '중단 전까지 저장된 단계 결과는 보존되어 있으며 재개할 수 있습니다.',
    }
  }

  if (view.status === 'completed') {
    return {
      tone: 'success',
      badge: '실행 완료 · completed',
      headline: '모든 분석·검토 단계가 정상 완료되었습니다',
      detail: view.reason || '오류나 보류 없이 정상 종료되었습니다.',
    }
  }

  return {
    tone: 'neutral',
    badge: view.status || 'unknown',
    headline: `현재 상태: ${view.status}`,
    detail: view.reason || '추가 사유가 기록되지 않았습니다.',
  }
}

/** No sensitive data in the shared runner, sessionStorage or ordinary status response. */
export function RunDiagnosticsPanel(props: Props) {
  return props.allowed ? <Diagnostics key={`${props.projectId}:${props.requestId}:${props.runId}:${props.revision}`} {...props} /> : null
}

function Diagnostics({ projectId, requestId, runId, view, variant, errorDetail, elapsedSec, hasBaseline }: Props) {
  const [open, setOpen] = useState(false)
  const [reload, setReload] = useState(0)
  const [data, setData] = useState<RunDiagnostics | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setLoading(true); setData(null); setError('')
    void getRunDiagnostics(projectId, requestId, controller.signal).then((value) => {
      if (controller.signal.aborted) return
      if (value.runId !== null && value.runId !== runId) {
        setError('실행이 변경됐습니다. 작업 상세를 다시 열어 주세요.'); return
      }
      setData(value)
    }).catch((reason) => {
      if (!controller.signal.aborted) setError(reason instanceof ApiError && reason.status === 403
        ? '진단 정보를 조회할 관리자 권한이 없습니다.' : errorMessage(reason))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [open, projectId, requestId, runId, reload])

  const summary = view ? summarizeStopCause(view, variant, errorDetail, elapsedSec, hasBaseline) : null
  const openQuestions = (view?.questions ?? []).filter((q) => q.status === 'open')
  const planUnavailableReason = view?.estimateSummary?.plan_detail?.unavailable_reason

  return <section className="wv-aitask__card wv-run-diagnostics" aria-label="개발자 진단">
    <div className="wv-run-diagnostics__header">
      <div className="wv-run-diagnostics__header-left">
        <button className="wv-aitask__btn is-secondary" type="button" aria-expanded={open}
          onClick={() => { setOpen(!open); setData(null); setError('') }}>
          개발자 진단 {open ? '접기' : '펼치기'} · 관리자 전용
        </button>
        {summary && <span className={`wv-run-diagnostics__pill is-${summary.tone}`}>{summary.badge}</span>}
      </div>
      {open && (
        <button type="button" className="wv-aitask__btn is-secondary" disabled={loading} onClick={() => setReload(reload + 1)}>
          {loading ? '조회 중…' : '진단 새로고침'}
        </button>
      )}
    </div>
    {open && <div className="wv-run-diagnostics__body">
      <p className="wv-run-diagnostics__notice">
        API 키·인증 토큰·요청 및 응답 원문을 제외한 오류·정지 상태 진단 정보입니다. 최근 실패 기록을 최대 20개 표시합니다.
      </p>

      {summary && view && (
        <article className={`wv-run-diagnostics__summary is-${summary.tone}`} aria-label="현재 실행 정지 원인">
          <header className="wv-run-diagnostics__summary-head">
            <h3>현재 실행 상태 및 정지 원인</h3>
            <span className={`wv-run-diagnostics__pill is-${summary.tone}`}>{summary.badge}</span>
          </header>
          <div className="wv-run-diagnostics__cause">
            <strong>{summary.headline}</strong>
            <p>{summary.detail}</p>
          </div>
          <dl className="wv-run-diagnostics__meta-grid">
            <div><dt>실행 ID</dt><dd><code>{runId}</code></dd></div>
            <div><dt>상태 · 리비전</dt><dd><code>{view.status}</code> · 리비전 #{view.stateRevision}</dd></div>
            <div><dt>다음 액션</dt><dd>{view.action ? (ACTION_LABELS[view.action] ?? view.action) : '없음 (대기/종료)'}</dd></div>
            <div><dt>실패·차단 코드</dt><dd><code>{view.failureCode || errorDetail?.code || '없음'}</code></dd></div>
            <div><dt>산정 결과 상태</dt><dd>{view.estimateSummary?.resultStatus ? (RESULT_STATUS_LABELS[view.estimateSummary.resultStatus] ?? view.estimateSummary.resultStatus) : '생성 전'}</dd></div>
            <div><dt>기준선 문서</dt><dd>{hasBaseline === false ? '미연결 (계약 기준선 없음)' : hasBaseline === true ? '연결됨' : '확인 정보 없음'}</dd></div>
            {planUnavailableReason && <div className="is-wide"><dt>일정 미계산 사유</dt><dd>{planUnavailableReason}</dd></div>}
          </dl>

          <div className="wv-run-diagnostics__agents">
            <h4>단계별 에이전트 상태</h4>
            <ul>
              {(['agent1', 'agent2', 'agent3'] as const).map((key) => {
                const agent = view.agentStates?.[key]
                const rawStatus = (agent?.status || 'NOT_STARTED').toUpperCase()
                const info = AGENT_STATUS_INFO[rawStatus] ?? { label: rawStatus, tone: 'neutral' as const }
                return (
                  <li key={key}>
                    <div className="wv-run-diagnostics__agent-name">
                      <strong>{STAGE_LABELS[key]}</strong>
                      <code>{key}</code>
                    </div>
                    <div className="wv-run-diagnostics__agent-state">
                      <span className={`wv-run-diagnostics__pill is-${info.tone}`}>{info.label} · {rawStatus}</span>
                      {agent?.stale && <span className="wv-run-diagnostics__pill is-warning">이전 결과(stale)</span>}
                      {agent?.currentResultId && <small>결과 <code>{agent.currentResultId.slice(0, 12)}</code>{agent.resultRevision != null ? ` · v${agent.resultRevision}` : ''}</small>}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>

          {openQuestions.length > 0 && (
            <div className="wv-run-diagnostics__questions">
              <h4>대기 중인 확인 질문 ({openQuestions.length}건)</h4>
              <ul>
                {openQuestions.map((q) => (
                  <li key={q.question_id}>
                    <div className="wv-run-diagnostics__question-meta">
                      <span className="wv-run-diagnostics__pill is-warning">{q.stage ? stageLabel(q.stage) : '총괄 확인'}</span>
                      {q.field && <code>field: {q.field}</code>}
                      <code>id: {q.question_id}</code>
                    </div>
                    <p>{q.text}</p>
                    {q.reason && <small>보류 사유: {q.reason}</small>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </article>
      )}

      {loading && <p className="wv-run-diagnostics__status" role="status">진단 정보를 불러오는 중…</p>}
      {error && <p className="wv-run-diagnostics__alert" role="alert">{error}</p>}
      {data && !data.failures.length && (
        <div className="wv-run-diagnostics__empty">
          <strong>저장된 실패 기록이 없습니다.</strong>
          <p>
            {summary && summary.tone === 'warning'
              ? '현재 멈춤은 시스템 예외 오류가 아니라 위 요약 카드의 보류·확인 대기 사유 때문입니다. 서버가 종료되기 전에 오류를 기록하지 못한 경우에만 운영 로그를 확인해 주세요.'
              : '서버가 종료되기 전에 오류를 기록하지 못한 경우 운영 로그를 확인해 주세요.'}
          </p>
        </div>
      )}
      {data?.failures.map(failure => <RunFailure key={failure.resultId} failure={failure} runId={runId} />)}
    </div>}
  </section>
}


export function RunFailure({ failure, runId }: { failure: RunDiagnostics["failures"][number]; runId: string }) {
  const codeHint = ERROR_CODE_HINTS[failure.code]
  return <article key={failure.resultId} className="wv-run-diagnostics__failure">
        <header className="wv-run-diagnostics__failure-head">
          <div>
            <h3>{stageLabel(failure.stage)} · {failure.code}</h3>
            {codeHint && <p className="wv-run-diagnostics__failure-hint">{codeHint}</p>}
          </div>
          <span className="wv-run-diagnostics__pill is-error">실패 기록</span>
        </header>
        <dl><div><dt>발생 시각</dt><dd title={failure.occurredAt}>{formatKstTimestamp(failure.occurredAt)}</dd></div>
          <div><dt>실행 ID</dt><dd><code>{runId}</code></dd></div>
          <div><dt>결과 ID / 리비전</dt><dd><code>{failure.resultId}</code> / v{failure.resultRevision}</dd></div></dl>
        {!failure.diagnostic ? <p className="wv-run-diagnostics__legacy-note">이 실패에는 상세 진단이 저장되지 않았습니다. 기능 적용 전 기록은 원본 오류를 복원할 수 없습니다.</p> : <>
          <dl><div><dt>진단 ID</dt><dd><code>{failure.diagnostic.diagnosticId}</code></dd></div>
            <div><dt>모델 설정</dt><dd>{failure.diagnostic.provider} / {failure.diagnostic.model}</dd></div>
            <div><dt>예외 / 근본 예외</dt><dd><code>{failure.diagnostic.exceptionType}</code> / <code>{failure.diagnostic.rootCauseType}</code></dd></div>
            {failure.diagnostic.httpStatus && <div><dt>외부 API 상태</dt><dd><span className="wv-run-diagnostics__pill is-error">HTTP {failure.diagnostic.httpStatus}</span></dd></div>}
          </dl>
          <div className="wv-run-diagnostics__error-msg">
            <strong>오류 메시지</strong>
            <p>{failure.diagnostic.message}</p>
          </div>
          <p className="wv-run-diagnostics__chain"><strong>예외 연결:</strong> {failure.diagnostic.exceptionChain?.join(' → ')}</p>
          {!!failure.diagnostic.validationErrors?.length && (
            <ul className="wv-run-diagnostics__validation-list">
              {failure.diagnostic.validationErrors.map((issue, i) => (
                <li key={i}><code>{issue.location?.join('.') || '위치 없음'} : {issue.type}</code></li>
              ))}
            </ul>
          )}
          <h4>호출 스택 · 코드 위치</h4>
          <pre>{failure.diagnostic.frames?.map(frame => `${frame.file}:${frame.line} in ${frame.function}`).join('\n') || '코드 위치가 기록되지 않았습니다.'}</pre>
        </>}
      </article>
}
