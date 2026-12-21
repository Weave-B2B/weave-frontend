import { useContext, useEffect, useState } from 'react'
import { getProjectOverview, type ProjectOverviewDetail, type ProjectStatus } from './api/projects'
import { listChangeRequests, type ChangeRequestListItem } from '../requests/api/changeRequests'
import { getCurrentBaseline, type CurrentBaseline } from '../documents/api/documents'
import { errorMessage } from '../../shared/api/client'
import { StatusBadge } from '../../components/Badge'
import { statusLabel } from '../requests/statusLabel'
import { ProjectStatusSettings } from './ProjectStatusSettings'
import { ProjectEditSettings } from './ProjectEditSettings'
import { AiActivityContext, AiActivityPanel } from '../ai-workspace/aiActivity'
import { useNav } from '../../shared/navigation'
import { deadlineLabel, projectSchedule } from './projectSchedule'
import { attentionKinds, overviewModel, requestReviewCount, type AttentionKind, type OverviewAiState } from './projectOverviewModel'

import { loadOverviewAiStates } from './projectOverviewAi'
import { kindOf } from '../requests/requestKind'

const statusText: Record<ProjectStatus, string> = { PREPARING: '준비 중', IN_PROGRESS: '진행 중', COMPLETED: '완료', CANCELLED: '취소' }
const date = (value: string | null | undefined) => value ? value.slice(0, 10).replace(/-/g, '.') : '미정'
const runLabels: Record<string, string> = { QUEUED: '대기 중', RUNNING: '진행 중', COMPLETED: '완료', FAILED: '실패', CANCELLED: '취소', WAITING_INPUT: '확인 질문 대기', WAITING_PM_REVIEW: '담당자 확인 필요', HELD: '담당자 확인 필요' }
/** 문의·일정 요청은 판단 확정이 없어 담당자 대기 상태를 요청 상세와 같은 '담당자 확인 필요'로 보인다 */
const runLabel = (item: ChangeRequestListItem) => {
  const status = item.analysisRunStatus || ''
  if (kindOf(item.requestKind) === 'INQUIRY' && (status === 'HELD' || status === 'WAITING_PM_REVIEW')) return '담당자 확인 필요'
  return runLabels[status] || item.analysisRunStatus
}
const count = (n: number | null | undefined, unit = '건') => n == null ? '확인 불가' : `${n}${unit}`
const title = (item: ChangeRequestListItem) => item.aiTitle || item.title
const attentionLabels: Record<AttentionKind, string> = { review: '검토 대기', reanalysis: '문서 변경 후 재검토', ai: 'AI 결과 확인', evidence: '근거 부족', questions: '확인 질문 대기' }
type Data = { detail: ProjectOverviewDetail; requests: ChangeRequestListItem[] | null; baseline: CurrentBaseline['currentBaseline']; baselineError?: string }

const demo = (): Data => ({
  detail: {
    projectId: 'demo', projectName: '모노마켓 커머스 구축', customerName: '모노마켓', companyRoleName: 'SI 업체',
    projectManagers: [{ companyMemberId: 'm1', memberName: '김민준' }], contractAmount: 320_000_000, contractType: 'FIXED_PRICE',
    projectStatus: 'IN_PROGRESS', startDate: '2026-09-01', endDate: '2026-11-27', projectCurrency: 'KRW', createdAt: '2026-09-01T09:00:00+09:00',
    currentBaseline: { baselineId: 'b4', baselineVersionNo: 4, baselineEffectiveDate: '2026-10-24' }, currentRateCard: { rateCardVersionId: 'r1', rateCardVersionNo: 2 },
    cumulativeImpact: { additionalMd: 24, additionalAmount: 3_200_000, scheduleImpactDays: 12 },
    requestStatus: { needsReview: 3, internalReview: 1, customerNegotiation: 2, openCount: 4, totalCount: 5 },
    summary: { changeRequestCount: 5, agreedAmount: null, billedAmount: null, pendingBillingAmount: null },
  },
  requests: [{
    changeRequestId: 'r1', projectId: 'demo', crNumber: 'CR-2026-001', title: '상품 상세 리뷰 기능 추가 요청', priority: 'NORMAL',
    progressStatus: 'IN_REVIEW', analysisRunStatus: 'COMPLETED', needsReanalysis: null, createdAt: '2026-11-26T10:00:00+09:00', reviewVersionId: null,
    scopeSummary: { totalItems: 3, pm: { unclear: 2, unjudged: 0 }, analysisStatus: 'COMPLETED' },
  }],
  baseline: {
    baselineId: 'b4', baselineVersionNo: 4, baselineStatus: 'ACTIVE', baselineEffectiveDate: '2026-10-24', changeReason: null, createdAt: '2026-10-24T09:00:00+09:00',
    documents: [{ documentId: 'd1', documentTitle: '모노마켓 구축 계약서', documentCode: 'CTR-001', documentType: 'CONTRACT', documentVersionId: 'dv1', documentVersionNo: 2, latestDocumentVersionNo: 2, documentApprovalStatus: 'APPROVED', judgmentRole: 'BASELINE', roleDisplay: 'APPLIED', documentEffectiveDate: '2026-10-24', registeredAt: '2026-10-24T09:00:00+09:00', processingStatus: 'READY' }],
  },
})


type Props = {
  projectId: string; live: boolean; onDetail?: (detail: ProjectOverviewDetail) => void
  onRequests: () => void
  onAnalysis: (request: ChangeRequestListItem) => void; onDocs: () => void
  onAttention: (value: { projectId: string; count: number | null }) => void
}
export function OverviewTab({ projectId, live, onDetail, onRequests, onAnalysis, onDocs, onAttention }: Props) {
  const [data, setData] = useState<Data | null>(live ? null : demo())
  const [aiStates, setAiStates] = useState<Record<string, OverviewAiState>>({})
  const [aiLoading, setAiLoading] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [savedMessage, setSavedMessage] = useState('')
  const [filter, setFilter] = useState<AttentionKind | 'all'>('all')
  const [activityOpen, setActivityOpen] = useState(false)
  const { go } = useNav()
  const activity = useContext(AiActivityContext)
  useEffect(() => {
    setFilter('all'); setActivityOpen(false); setSavedMessage('')
    if (!live) { setData(demo()); setError(''); return }
    const abort = new AbortController()
    setData(null); setError('')
    Promise.all([
      getProjectOverview(projectId, abort.signal),
      listChangeRequests(projectId, abort.signal).catch(() => null),
      getCurrentBaseline(projectId).then(value => ({ value: value.currentBaseline, error: '' }))
        .catch(reason => ({ value: null, error: errorMessage(reason) })),
    ]).then(([detail, requests, baseline]) => {
      if (!abort.signal.aborted) { setData({ detail, requests, baseline: baseline.value, baselineError: baseline.error }); onDetail?.(detail) }
    }).catch(reason => { if (!abort.signal.aborted) setError(errorMessage(reason)) })
    return () => abort.abort()
  }, [live, projectId, retry, onDetail])
  useEffect(() => { onAttention({ projectId, count: data?.detail.projectId === projectId && data.requests ? overviewModel(data.requests, aiStates).attention.length : null }) }, [data, projectId, onAttention, aiStates])
  useEffect(() => {
    setAiStates({})
    if (!live || !data?.requests) { setAiLoading(false); return }
    const abort = new AbortController()
    setAiLoading(true)
    loadOverviewAiStates(projectId, data.requests, abort.signal).then(states => {
      if (!abort.signal.aborted) { setAiStates(states); setAiLoading(false) }
    }).catch(() => { if (!abort.signal.aborted) setAiLoading(false) })
    return () => abort.abort()
  }, [live, projectId, data?.requests])
  const reload = () => setRetry(value => value + 1)
  if (error) return <div className="wv-ov" role="alert"><p>프로젝트 개요를 불러오지 못했습니다. {error}</p><button className="wv-pd-button" onClick={reload}>다시 시도</button></div>
  if (!data) return <div className="wv-ov" role="status">프로젝트 개요를 불러오는 중…</div>
  const { detail, baseline, requests } = data
  const model = overviewModel(requests || [], aiStates)
  const categoryCount = (kind: AttentionKind) => {
    const n = model.attention.filter(item => attentionKinds(item, aiStates[item.changeRequestId]).includes(kind)).length
    const field = kind === 'evidence' ? 'evidenceCount' : kind === 'questions' ? 'questionCount' : null
    const unknown = field && (aiLoading || Object.values(aiStates).some(state => state[field] === null))
    return unknown ? (n ? `${n}+` : '—') : n
  }
  const attention = model.attention.filter(item => filter === 'all' || attentionKinds(item, aiStates[item.changeRequestId]).includes(filter))
  const schedule = projectSchedule(detail.startDate, detail.endDate)
  const showRun = (request: ChangeRequestListItem) => {
    if (live) activity.open(projectId, request.changeRequestId, 'runs')
    else onAnalysis(request)
  }
  return <div className="wv-ov wv-overview">
    <div className="wv-overview-top">
      <section className="wv-ov-card wv-overview-attention" aria-labelledby="overview-attention">
        <header><h2 id="overview-attention">지금 처리할 일 · {requests === null ? '확인 불가' : `요청 ${model.attention.length}건`}</h2><button className="wv-pd-button" onClick={onRequests}>검토할 일 전체</button></header>
        <p className="wv-overview-hint">확인이 필요한 변경 요청입니다. 같은 요청에 여러 확인 사항이 있을 수 있으며, 요청 건수는 중복 없이 셉니다.</p>
        {aiLoading && <p role="status">질문·근거 상태를 확인하는 중…</p>}{Object.values(aiStates).some(state => state.failed) && <p role="status">일부 질문·근거 상태를 확인하지 못했습니다. <button className="wv-pd-button" onClick={reload}>다시 시도</button></p>}
        <div className="wv-overview-filters" aria-label="확인할 요청 종류">
          {(['all', 'review', 'evidence', 'reanalysis', 'ai', 'questions'] as const).map(kind => <button key={kind} type="button" aria-pressed={filter === kind} onClick={() => setFilter(kind)}>{kind === 'all' ? '전체' : attentionLabels[kind]} {requests === null ? '—' : kind === 'all' ? model.attention.length : categoryCount(kind)}</button>)}
        </div>
        {requests === null ? <ReadFailure label="변경 요청을 불러오지 못했습니다." onRetry={reload} /> : !attention.length ? <p className="wv-overview-empty">{filter === 'all' ? '현재 확인이 필요한 변경 요청이 없습니다.' : '이 조건에 해당하는 변경 요청이 없습니다.'}</p> : <ul className="wv-overview-actions">{attention.map(item => {
          const kinds = attentionKinds(item, aiStates[item.changeRequestId])
          const kind = kinds[0]
          const n = requestReviewCount(item)
          return <li key={item.changeRequestId}><div>{kinds.map(value => <StatusBadge key={value} tone={value === 'evidence' || value === 'reanalysis' ? 'warn' : 'ai'}>{attentionLabels[value]}</StatusBadge>)}</div><div><strong>{item.crNumber} · {title(item)}</strong>{(aiStates[item.changeRequestId]?.evidenceCount ?? 0) > 0 && <small>근거 부족 항목 {aiStates[item.changeRequestId].evidenceCount}개</small>}{(aiStates[item.changeRequestId]?.questionCount ?? 0) > 0 && <small>확인 질문 {aiStates[item.changeRequestId].questionCount}개 대기</small>}<p>{kind === 'reanalysis' ? '기준선 변경으로 다시 확인이 필요합니다. 기존 판단은 유지됩니다.' : n == null ? '요청 내용과 검토 진행 상태를 확인해 주세요.' : n > 0 ? `미판단·판단 보류 항목 ${n}개를 확인해 주세요.` : '요청 내용과 다음 검토 단계를 확인해 주세요.'}</p></div><button className="wv-pd-button" onClick={() => onAnalysis(item)}>{kind === 'reanalysis' ? 'AI 상세 검토' : '항목별 판단하기'}</button></li>
        })}</ul>}
      </section>
      <section className="wv-ov-card wv-overview-state" aria-labelledby="overview-state">
        <header><h2 id="overview-state">프로젝트 상태</h2><StatusBadge tone={detail.projectStatus === 'COMPLETED' ? 'success' : detail.projectStatus === 'IN_PROGRESS' ? 'ai' : 'neutral'}>{statusText[detail.projectStatus]}</StatusBadge></header>
        <dl>
          <div><dt>확인 필요 요청</dt><dd>{requests === null ? '확인 불가' : `${model.attention.length}건`}<small>담당자 확정 전 확인 신호이며, 확정된 위험을 뜻하지 않습니다.</small></dd></div>
          <div><dt>계약·일정</dt><dd>{detail.contractType === 'TIME_AND_MATERIAL' ? '준위임 계약' : '도급 계약'} · {date(detail.startDate)} – {date(detail.endDate)}<small>{deadlineLabel(schedule.remaining)}</small></dd></div>
          <div><dt>기준선</dt><dd>{detail.currentBaseline ? `V${detail.currentBaseline.baselineVersionNo} 적용 중` : '적용된 기준선 없음'}<small>{detail.currentBaseline ? `적용일 ${date(detail.currentBaseline.baselineEffectiveDate)}` : '문서를 등록한 뒤 기준선을 설정해 주세요.'}</small></dd></div>
          <div><dt>최근 접수</dt><dd>{requests === null ? '확인 불가' : model.latestReceivedAt ? date(model.latestReceivedAt) : '접수 기록 없음'}<small>변경 요청 수신일 기준입니다.</small></dd></div>
        </dl>
        {live && <ProjectEditSettings detail={detail} onSaved={saved => { const updated = { ...detail, ...saved }; setData({ ...data, detail: updated }); onDetail?.(updated); setSavedMessage('프로젝트 기본 정보를 저장했습니다.') }} />}
        {live && <ProjectStatusSettings key={`${projectId}:${detail.projectStatus}`} projectId={projectId} status={detail.projectStatus} onSaved={projectStatus => { const updated = { ...detail, projectStatus }; setData({ ...data, detail: updated }); onDetail?.(updated) }} />}
        {savedMessage && <p role="status">{savedMessage}</p>}
      </section>
    </div>
    <section className="wv-ov-card" aria-labelledby="overview-requests">
      <header><h2 id="overview-requests">변경 요청 · 미해결 {requests === null ? '확인 불가' : `${model.open.length}건`}</h2><div className="wv-overview-links"><button className="wv-pd-button" onClick={onRequests}>프로젝트 요청 목록</button></div></header>
      <p className="wv-overview-hint">요청별 현재 단계와 검토 상태입니다. 상세 판단은 AI Workspace에서 확인합니다.</p>
      {requests === null ? <ReadFailure label="변경 요청을 불러오지 못했습니다." onRetry={reload} /> : !model.open.length ? <p className="wv-overview-empty">미해결 변경 요청이 없습니다.</p> : <div className="wv-overview-table-wrap"><table className="wv-overview-table"><thead><tr><th>요청</th><th>현재 단계</th><th>담당자 검토</th><th>다음 행동</th></tr></thead><tbody>{model.open.map(item => <tr key={item.changeRequestId}><td><small>{item.crNumber}</small><strong>{title(item)}</strong></td><td><StatusBadge tone="neutral">{statusLabel(item.progressStatus)}</StatusBadge></td><td>{count(requestReviewCount(item), '개 확인 필요')}{item.needsReanalysis && <small>문서 변경 후 재검토</small>}</td><td><div className="wv-overview-links"><button className="wv-pd-button" onClick={() => onAnalysis(item)}>AI 상세 검토</button></div></td></tr>)}</tbody></table></div>}
    </section>
    <div className="wv-overview-bottom">
      <section className="wv-ov-card" aria-labelledby="overview-baseline"><header><h2 id="overview-baseline">현재 기준선{baseline ? ` · V${baseline.baselineVersionNo}` : ''}</h2><button className="wv-pd-button" onClick={onDocs}>기준선 보기</button></header><p className="wv-overview-hint">현재 적용 중인 문서 구성입니다. 열람만으로 기준선은 바뀌지 않습니다.</p>
        {data.baselineError ? <ReadFailure label={`기준선을 불러오지 못했습니다. ${data.baselineError}`} onRetry={reload} /> : !baseline ? <p className="wv-overview-empty">적용된 기준선이 없습니다.</p> : <ul className="wv-overview-documents">{baseline.documents.map(doc => <li key={doc.documentVersionId}><div><strong>{doc.documentTitle}</strong><small>V{doc.documentVersionNo} · {doc.judgmentRole === 'REFERENCE' ? '참고용' : '판단 기준'}</small></div><StatusBadge tone="neutral">포함</StatusBadge></li>)}</ul>}
      </section>
      <section className="wv-ov-card" aria-labelledby="overview-ai"><header><h2 id="overview-ai">AI 작업</h2><button className="wv-pd-button" onClick={() => setActivityOpen(true)}>AI 작업 현황</button></header><p className="wv-overview-hint">이 프로젝트의 요청별 최신 실행 상태입니다. 전체 실행 이력은 AI 작업 현황에서 확인합니다.</p>
        {requests === null ? <ReadFailure label="AI 작업 상태를 불러오지 못했습니다." onRetry={reload} /> : !model.aiRuns.length ? <p className="wv-overview-empty">조회된 요청에 AI 실행 상태가 없습니다.</p> : <ul className="wv-overview-documents">{model.aiRuns.slice(0, 5).map(item => <li key={item.changeRequestId}><div><strong>{item.crNumber} · {title(item)}</strong><small>{runLabel(item)}</small></div><button className="wv-pd-button" onClick={() => showRun(item)}>실행 보기</button></li>)}</ul>}
      </section>
      <section className="wv-ov-card" aria-labelledby="overview-work"><header><h2 id="overview-work">관련 업무 · Jira 연동</h2><button className="wv-pd-button" onClick={() => go('settings-integration')}>연동 설정</button></header><p className="wv-overview-hint">외부 업무의 상태·담당자는 Jira에서 관리합니다.</p><p className="wv-overview-empty">개요의 연동 업무 목록은 아직 제공되지 않습니다. 연결 상태는 외부 연동 설정에서 확인해 주세요.</p></section>
      <section className="wv-ov-card" aria-labelledby="overview-decisions"><header><h2 id="overview-decisions">최근 결정·판단</h2><button className="wv-pd-button" onClick={onRequests}>검토할 요청 보기</button></header><p className="wv-overview-hint">담당자가 확정한 판단과 근거를 확인하는 영역입니다.</p><p className="wv-overview-empty">프로젝트 전체 결정 이력은 아직 제공되지 않습니다. 요청별 AI 상세 검토에서 판단과 근거를 확인해 주세요.</p></section>
    </div>
    <p className="wv-overview-policy">공수·비용·마진 등 재무 지표는 이 개요에 표시하지 않습니다.</p>
    {activityOpen && <AiActivityPanel projectId={projectId} onClose={() => setActivityOpen(false)} />}
  </div>
}
function ReadFailure({ label, onRetry }: { label: string; onRetry: () => void }) {
  return <div className="wv-overview-empty" role="alert"><p>{label}</p><button className="wv-pd-button" onClick={onRetry}>다시 시도</button></div>
}
