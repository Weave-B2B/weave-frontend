/* Figma 03-프로젝트 홈-목록-개요 > 프로젝트 상세 「개요」 탭 (node 1011:17838).
 * 세 가지 API를 함께 읽어 그린다 — A-06 프로젝트 상세(기본 정보·누적 변경 영향·요청 현황), 변경 요청 목록, 현재 기준선.
 * 다른 파트 집계가 아직 null로 오는 값은 0이 아니라 '-'(집계 준비 중)으로 보여 준다. */
import { useEffect, useState } from 'react'
import { CircleAlert, Clock, Coins, Inbox } from 'lucide-react'
import { getProjectOverview, type ProjectOverviewDetail, type ProjectStatus } from '../api/projects'
import { listChangeRequests, type ChangeRequestListItem } from '../api/changeRequests'
import { getCurrentBaseline, type CurrentBaseline } from '../api/documents'
import { errorMessage } from '../api/client'
import { StatusBadge } from './projectRequests'
import { statusLabel } from './projects'

const statusText: Record<ProjectStatus, string> = { PREPARING: '준비 중', IN_PROGRESS: '진행 중', COMPLETED: '완료', CANCELLED: '취소' }
const date = (value: string | null | undefined) => value ? value.slice(0, 10).replace(/-/g, '.') : '-'
const won = (value: number | null | undefined) => value === null || value === undefined ? '-' : `${value.toLocaleString('ko-KR')}원`
/** 아직 집계되지 않은 값(null)과 실제 0을 구분한다 */
const counted = (value: number | null | undefined, unit = '건') => value === null || value === undefined ? '-' : `${value.toLocaleString('ko-KR')}${unit}`
const signed = (value: number | null | undefined, unit: string) => value === null || value === undefined ? '-' : `${value > 0 ? '+' : ''}${value.toLocaleString('ko-KR')}${unit}`
const days = (start: string | null, end: string | null) => start && end ? Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) : null
const latest = (list: ChangeRequestListItem[]) => [...list].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 5)
const declaredTotal = (list: ChangeRequestListItem[]) => list.reduce((sum, item) => sum + (item.scopeSummary?.totalItems || 0), 0)

type Data = { detail: ProjectOverviewDetail; requests: ChangeRequestListItem[]; baseline: CurrentBaseline['currentBaseline'] }

/** 미리보기(로그인 전 화면 목록)에서만 쓰는 예시 값 — 실제 화면에는 넘기지 않는다.
 * projects.tsx와 서로 불러오므로, 모듈 평가 시점에 toRequest를 부르지 않도록 함수로 미룬다 */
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
    progressStatus: 'IN_REVIEW', needsReanalysis: null, createdAt: '2026-11-26T10:00:00+09:00', reviewVersionId: null,
    scopeSummary: { totalItems: 3, pm: { unclear: 2, unjudged: 0 }, analysisStatus: 'COMPLETED' },
  }],
  baseline: null,
})

export function OverviewTab({ projectId, live }: { projectId: string; live: boolean }) {
  const [data, setData] = useState<Data | null>(live ? null : demo())
  const [loading, setLoading] = useState(live)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!live) { setData(demo()); setLoading(false); return }
    const controller = new AbortController()
    setLoading(true); setError('')
    // 상세는 실패하면 화면을 그릴 수 없다. 요청·기준선은 없어도 개요를 보여 주고 빈 값으로 둔다
    Promise.all([
      getProjectOverview(projectId, controller.signal),
      listChangeRequests(projectId).catch(() => [] as ChangeRequestListItem[]),
      getCurrentBaseline(projectId).then((value) => value.currentBaseline).catch(() => null),
    ]).then(([detail, requests, baseline]) => {
      if (controller.signal.aborted) return
      setData({ detail, requests, baseline }); setLoading(false)
    }).catch((reason) => {
      if (controller.signal.aborted) return
      setData(null); setError(errorMessage(reason)); setLoading(false)
    })
    return () => controller.abort()
  }, [live, projectId, retry])

  if (error) return <div className="wv-ov" role="alert">
    <p className="wv-pd-state">프로젝트 개요를 불러오지 못했습니다. {error}
      <button type="button" className="wv-pd-button" onClick={() => setRetry((value) => value + 1)}>다시 시도</button></p>
  </div>
  if (!data) return <div className="wv-ov"><p className="wv-pd-state">{loading ? '불러오는 중…' : '프로젝트 정보가 없습니다.'}</p></div>

  const { detail, requests, baseline } = data
  const impact = detail.cumulativeImpact
  const status = detail.requestStatus
  const recent = latest(requests)
  const judged = baseline?.documents.filter((doc) => doc.judgmentRole === 'BASELINE').length ?? null
  // 집계 전(null)인 값은 0으로 속이지 않되, '-'가 구분자에 붙어 읽히지 않게 항목을 생략한다
  const parts = (items: [string, number | null | undefined][]) => items.flatMap(([label, value]) => value === null || value === undefined ? [] : [`${label} ${counted(value)}`]).join(' · ')
  const reviewParts = parts([['내부 검토', status?.internalReview], ['고객 협의', status?.customerNegotiation]])
  const schedule = impact?.scheduleImpactDays
  const summary = [
    { label: '확인 필요', value: counted(status?.needsReview), sub: reviewParts || '내부 검토·고객 협의 집계 준비 중', icon: CircleAlert },
    { label: '진행 중 요청', value: counted(status?.openCount), sub: `전체 요청 ${counted(status?.totalCount)}`, icon: Inbox },
    { label: '추가 공수', value: signed(impact?.additionalMd, 'MD'), sub: '확정 요청 누적', icon: Clock },
    { label: '추가 비용', value: signed(impact?.additionalAmount, '원'), sub: schedule === null || schedule === undefined ? '일정 영향 집계 준비 중' : `일정 영향 ${signed(schedule, '일')}`, icon: Coins },
  ]

  return <div className="wv-ov">
    <div className="wv-ov-metrics">{summary.map(({ label, value, sub, icon: Icon }) => <div key={label} className="wv-ov-metric">
      <p><Icon size={14} strokeWidth={1.5} />{label}</p><strong>{value}</strong><small>{sub}</small>
    </div>)}</div>

    <div className="wv-ov-grid">
      <section className="wv-ov-card" aria-labelledby="wv-ov-basic">
        <header><h2 id="wv-ov-basic">프로젝트 정보</h2><StatusBadge tone={detail.projectStatus === 'COMPLETED' ? 'success' : 'neutral'}>{statusText[detail.projectStatus]}</StatusBadge></header>
        <dl className="wv-ov-list">
          <div><dt>고객사</dt><dd>{detail.customerName || '-'}</dd></div>
          <div><dt>회사의 역할</dt><dd>{detail.companyRoleName || '-'}</dd></div>
          <div><dt>담당 PM</dt><dd>{detail.projectManagers.map((item) => item.memberName).filter(Boolean).join(', ') || '미지정'}</dd></div>
          <div><dt>계약 금액</dt><dd>{won(detail.contractAmount)}<small>{detail.projectCurrency}</small></dd></div>
          <div><dt>기간</dt><dd>{date(detail.startDate)} ~ {date(detail.endDate)}{days(detail.startDate, detail.endDate) != null && <small>{days(detail.startDate, detail.endDate)}일</small>}</dd></div>
          <div><dt>등록일</dt><dd>{date(detail.createdAt)}</dd></div>
        </dl>
      </section>

      <section className="wv-ov-card" aria-labelledby="wv-ov-baseline">
        <header><h2 id="wv-ov-baseline">변경 관리 기준</h2></header>
        <dl className="wv-ov-list">
          <div><dt>현재 기준선</dt><dd>{baseline ? `V${baseline.baselineVersionNo}` : '-'}<small>{baseline ? `적용일 ${date(baseline.baselineEffectiveDate)}` : '기준선 없음'}</small></dd></div>
          <div><dt>판단 근거 문서</dt><dd>{counted(judged, '개')}<small>{baseline ? `기준선 문서 ${baseline.documents.length}개 중` : ''}</small></dd></div>
          <div><dt>단가표</dt><dd>{detail.currentRateCard ? `V${detail.currentRateCard.rateCardVersionNo}` : '-'}</dd></div>
          <div><dt>요청 항목</dt><dd>{counted(declaredTotal(requests), '개')}<small>AI가 나눈 항목 합계</small></dd></div>
        </dl>
      </section>

      <section className="wv-ov-card wv-ov-recent" aria-labelledby="wv-ov-recent">
        <header><h2 id="wv-ov-recent">최근 변경 요청</h2><span className="wv-ov-count">{requests.length}건</span></header>
        {!recent.length ? <p className="wv-pd-state">등록된 변경 요청이 없습니다.</p> : <ul className="wv-ov-requests">
          {recent.map((item) => <li key={item.changeRequestId}>
            <strong>{item.aiTitle || item.title}</strong>
            <span>{item.crNumber}</span>
            <StatusBadge tone="neutral">{statusLabel(item.progressStatus)}</StatusBadge>
            <small>{date(item.receivedAt || item.createdAt)}</small>
          </li>)}
        </ul>}
      </section>

      <section className="wv-ov-card" aria-labelledby="wv-ov-billing">
        <header><h2 id="wv-ov-billing">계약·청구</h2></header>
        <dl className="wv-ov-list">
          <div><dt>합의 금액</dt><dd>{won(detail.summary?.agreedAmount)}</dd></div>
          <div><dt>청구 금액</dt><dd>{won(detail.summary?.billedAmount)}</dd></div>
          <div><dt>미청구 금액</dt><dd>{won(detail.summary?.pendingBillingAmount)}</dd></div>
          <div><dt>변경 요청 수</dt><dd>{counted(detail.summary?.changeRequestCount)}</dd></div>
        </dl>
      </section>
    </div>
  </div>
}
