import { useEffect, useState } from 'react'
import { ApiError, errorMessage } from '../../../shared/api/client'
import { getRunDiagnostics, type RunDiagnostics } from '../api/workflow'

export const canReadDiagnostics = (role: string) => ['OWNER', 'ADMIN', 'COMPANY_ADMIN'].includes(role.toUpperCase())

type Props = { projectId: string; requestId: string; runId: string; revision: number; allowed: boolean }

/** No sensitive data in the shared runner, sessionStorage or ordinary status response. */
export function RunDiagnosticsPanel(props: Props) {
  return props.allowed ? <Diagnostics key={`${props.projectId}:${props.requestId}:${props.runId}:${props.revision}`} {...props} /> : null
}

function Diagnostics({ projectId, requestId, runId }: Props) {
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

  return <section className="wv-aitask__card wv-run-diagnostics" aria-label="개발자 진단">
    <button className="wv-aitask__btn is-secondary" type="button" aria-expanded={open}
      onClick={() => { setOpen(!open); setData(null); setError('') }}>
      개발자 진단 {open ? '접기' : '펼치기'} · 관리자 전용
    </button>
    {open && <div className="wv-run-diagnostics__body">
      <p>API 키·인증 토큰·요청 및 응답 원문을 제외한 오류 정보입니다. 최근 실패 기록을 최대 20개 표시합니다.</p>
      <button type="button" className="wv-aitask__btn is-secondary" disabled={loading} onClick={() => setReload(reload + 1)}>진단 새로고침</button>
      {loading && <p role="status">진단 정보를 불러오는 중…</p>}
      {error && <p role="alert">{error}</p>}
      {data && !data.failures.length && <p>저장된 실패 기록이 없습니다. 서버가 종료되기 전에 오류를 기록하지 못한 경우 운영 로그를 확인해 주세요.</p>}
      {data?.failures.map(failure => <RunFailure key={failure.resultId} failure={failure} runId={runId} />)}
    </div>}
  </section>
}


export function RunFailure({ failure, runId }: { failure: RunDiagnostics["failures"][number]; runId: string }) {
  return <article key={failure.resultId} className="wv-run-diagnostics__failure">
        <h3>{failure.stage} · {failure.code}</h3>
        <dl><div><dt>발생 시각</dt><dd>{failure.occurredAt}</dd></div>
          <div><dt>실행 ID</dt><dd>{runId}</dd></div>
          <div><dt>결과 ID / 리비전</dt><dd>{failure.resultId} / {failure.resultRevision}</dd></div></dl>
        {!failure.diagnostic ? <p>이 실패에는 상세 진단이 저장되지 않았습니다. 기능 적용 전 기록은 원본 오류를 복원할 수 없습니다.</p> : <>
          <dl><div><dt>진단 ID</dt><dd>{failure.diagnostic.diagnosticId}</dd></div>
            <div><dt>모델 설정</dt><dd>{failure.diagnostic.provider} / {failure.diagnostic.model}</dd></div>
            <div><dt>예외 / 근본 예외</dt><dd>{failure.diagnostic.exceptionType} / {failure.diagnostic.rootCauseType}</dd></div>
            {failure.diagnostic.httpStatus && <div><dt>외부 API 상태</dt><dd>HTTP {failure.diagnostic.httpStatus}</dd></div>}
          </dl>
          <p>{failure.diagnostic.message}</p>
          <p>예외 연결: {failure.diagnostic.exceptionChain?.join(' → ')}</p>
          {!!failure.diagnostic.validationErrors?.length && <ul>{failure.diagnostic.validationErrors.map((issue, i) =>
            <li key={i}><code>{issue.location?.join('.') || '위치 없음'} : {issue.type}</code></li>)}</ul>}
          <h4>호출 스택 · 코드 위치</h4>
          <pre>{failure.diagnostic.frames?.map(frame => `${frame.file}:${frame.line} in ${frame.function}`).join('\n') || '코드 위치가 기록되지 않았습니다.'}</pre>
        </>}
      </article>
}
