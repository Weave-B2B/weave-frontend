/* 프로젝트 상세 · 예산·정산(08-6)과 작업·일정(08-10) 새 디자인 (실서비스).
 * 실제 투입 시간·계획 공수·귀속별 기록과 실행 담당 지정은 서버 기능이 없어(N6 등) '확인 불가'·'준비 중'으로 둔다. 0h로 채우지 않는다.
 * 있는 값만 읽는다: 원가 기준(margin-basis), 정산 계획·청구서(billing), 연동 업무(Jira).
 * 예산·정산 쓰기(예산 기준·정산 일정·입금 기록)는 작은 탭 예산·정산(FinancialLive, 08-6-7~10)에서 기존과 같은 API로 한다.
 * 일정 등록은 기존 작업·일정 화면(legacy=1)에 그대로 있다 */
import { useEffect, useState } from 'react'
import { Filter, Lock, X } from 'lucide-react'
import { ApiError, errorMessage } from '../../shared/api/client'
import { getProjectBudget, type MarginPreview } from '../billing/api/projectMargin'
import { getSettlementPlan, type SettlementPlan } from '../billing/api/settlement'
import { api } from '../../shared/api/client'
import { getLinkedWork, getWorkDetail, workLink, type WorkItem, type WorkPage } from '../projects/api/linkedWork'
import { liveStage, toRecords, type LiveInvoice, type LiveBillingRecord } from '../zr-billing/source'
import { UtButton, UtTabs } from '../../demo/ut56/ui'
import { SettlementPlanLive } from './SettlementPlanDialog'
import { FinancialLive } from './FinancialLive'
import type { ProjectOverviewDetail } from '../projects/api/projects'
import { ProjectWorkTab } from '../projects/ProjectWorkTab'
import { ScheduleItemDialogZr } from './ScheduleItemDialogZr'
import type { Project } from '../../shared/types/domain'
import { Metric, SectionHead, StateBox, Tag } from '../../demo/ut56/projects/ui'
import { money, yearDate } from './model'

type Load<T> = { state: 'loading' } | { state: 'error'; message: string; denied: boolean } | { state: 'ready'; data: T }
const denied = (error: unknown) => error instanceof ApiError && (error.status === 403 || error.status === 401)
function useLoad<T>(run: (signal: AbortSignal) => Promise<T>, deps: unknown[]) {
  const [value, setValue] = useState<Load<T>>({ state: 'loading' })
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setValue({ state: 'loading' })
    run(controller.signal).then((data) => setValue({ state: 'ready', data }))
      .catch((error) => { if (!controller.signal.aborted) setValue({ state: 'error', message: errorMessage(error), denied: denied(error) }) })
    return () => controller.abort()
  }, [...deps, retry]) // eslint-disable-line react-hooks/exhaustive-deps
  return [value, () => setRetry((count) => count + 1)] as const
}
export const legacyHash = (projectId: string, tab: string) => `#/project?${new URLSearchParams({ project: projectId, tab, legacy: '1' })}`
const md = (iso?: string | null) => iso ? `${+iso.slice(5, 7)}. ${+iso.slice(8, 10)}.` : '없음'

/** 기준 범위 실제 투입·계획 공수 — 실제 투입 시간 API(N6)가 없어 확인 불가로 둔다. 예산·정산과 작업·일정이 같은 값을 쓴다 */
function HoursSummary({ start }: { start: string | null }) {
  return <div className="utp-metrics three">
    <Metric label="기준 범위 실제 투입" value="확인 불가" muted desc="실제 투입 시간 기록이 아직 연결되지 않았어요" />
    <Metric label="기준 범위 계획 공수" value="확인 불가" muted desc={start ? `${yearDate(start)}부터 · 계획 공수 기록 없음` : '계획 공수 기록 없음'} />
    <Metric label="계획 대비" value="계산 안 함" muted desc="실제와 계획이 모두 있어야 계산해요" />
  </div>
}

/* 08-6 예산·정산 */
export function BudgetLive({ projectId, start, live, onBilling, onTab, onDocs, onEditBasics, planRequest = 0, canPlan = false, onPlanRows, detail = null, detailError }: { projectId: string; start: string | null; live: boolean; canManage: boolean; detail?: ProjectOverviewDetail | null; detailError?: string; onEditBasics?: () => void; planRequest?: number; canPlan?: boolean; onPlanRows?: (count: number) => void; onBilling: (recordId: string, tab: 'records' | 'pending' | 'unpaid') => void; onTab: (tab: 'overview' | 'requests') => void; onDocs: () => void }) {
  const [margin, retryMargin] = useLoad((signal) => getProjectBudget(projectId, signal), [projectId])
  const [settle, retrySettle] = useLoad(async (signal) => {
    const [plan, invoices] = await Promise.all([getSettlementPlan(projectId, signal), api<LiveInvoice[]>(`/api/v1/billing/projects/${encodeURIComponent(projectId)}/invoices`, { signal })])
    return { plan, invoices, records: toRecords(projectId, plan, invoices) }
  }, [projectId])
  // 페이지 머리 '정산 일정 등록·수정'(08-6-1·3) → 08-6-5 창. 저장하면 위 요약과 아래 기존 예산·정산을 함께 다시 불러온다
  const [planOpen, setPlanOpen] = useState(false)
  const [finKey, setFinKey] = useState(0)
  // 08-6 작은 탭: 공수(08-6-1·3·4) · 예산(08-6-7·8) · 정산(08-6-9·10)
  const [sub, setSub] = useState<'hours' | 'budget' | 'settlement' | 'billing'>('hours')
  useEffect(() => { if (planRequest > 0) setPlanOpen(true) }, [planRequest])
  const planRows = settle.state === 'ready' ? settle.data.plan.rows.length : -1
  useEffect(() => { if (planRows >= 0) onPlanRows?.(planRows) }, [planRows]) // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <div className="utp-subtabs"><UtTabs label="예산·정산 보기" value={sub} tabs={[{ id: 'hours', label: '공수' }, { id: 'budget', label: '예산' }, { id: 'settlement', label: '정산' }, { id: 'billing', label: '청구' }]} onChange={setSub} /></div>
    {sub === 'hours' ? <>
    <section className="ut-section utp-section">
      <SectionHead title="기준 범위 요약" desc="기준 범위 · 작업·일정과 프로젝트 목록 수익·투입과 같은 값이에요" />
      <HoursSummary start={start} />
    </section>
    <section className="ut-section utp-section">
      <SectionHead title="귀속별 계획과 실제" desc="기준 범위 · 추가 합의 · 무상 지원으로 나눠 보는 투입 기록이에요" />
      <div className="ut-table-wrap"><div className="ut-state restricted" role="status"><strong>준비 중이에요</strong>
        <p>귀속별 계획과 실제 투입 기록이 서버에 아직 없어요. 계획·실제·잔여를 0h로 채우지 않아요.</p></div></div>
    </section>
    <section className="ut-section utp-section" aria-label="수익과 원가">
      <SectionHead title="수익과 원가" desc={margin.state === 'ready' ? `원가 기준 ${margin.data.basis ? `${yearDate(margin.data.basis.asOf)} 기준` : '미등록'} · 금액이 확정되기 전에는 계산하지 않고 0으로 두지 않아요` : undefined} />
      {margin.state === 'loading' && <StateBox kind="loading" title="원가 기준을 불러오고 있어요" />}
      {margin.state === 'error' && (margin.denied
        ? <p className="utp-origin utp-notice"><Lock size={16} strokeWidth={1.5} aria-hidden="true" />수익과 원가는 원가 권한이 있는 사람만 볼 수 있어요</p>
        : <div className="ut-table-wrap"><StateBox kind="error" title="원가 기준을 불러오지 못했어요" desc={margin.message} action="다시 불러오기" onAction={retryMargin} /></div>)}
      {margin.state === 'ready' && <MarginMetrics margin={margin.data} />}
    </section>
    <section className="ut-section utp-section">
      <SectionHead title="정산과 청구" count={settle.state === 'ready' ? settle.data.records.length : undefined} desc="정산 회차와 청구서 기록이에요 · 이 화면에서는 발행·입금을 기록하지 않아요" />
      {settle.state === 'loading' && <StateBox kind="loading" title="정산 기록을 불러오고 있어요" />}
      {settle.state === 'error' && (settle.denied
        ? <div className="ut-table-wrap"><StateBox kind="locked" title="정산 기록을 볼 권한이 없어요" desc="청구와 입금 기록은 권한이 있는 사람에게만 보여요." /></div>
        : <div className="ut-table-wrap"><StateBox kind="error" title="정산 기록을 불러오지 못했어요" desc={`다시 불러오기 전에는 청구가 없다고 보지 않아요. ${settle.message}`} action="다시 불러오기" onAction={retrySettle} /></div>)}
      {settle.state === 'ready' && <SettlementBlock plan={settle.data.plan} records={settle.data.records} onBilling={onBilling} />}
    </section>
    </> : sub === 'billing' ? <section className="ut-section utp-section" aria-label="청구 검토">
      <SectionHead title="청구 검토" desc="합의된 금액과 청구 기록을 맞춰 보는 화면이에요" />
      {/* 08-6-13: 청구 검토 API가 아직 없어 가상 금액 없이 준비 중으로 두고, 지금 쓸 수 있는 청구 화면으로 안내한다 */}
      <div className="ut-table-wrap"><div className="ut-state restricted" role="status"><strong>청구 검토는 준비 중이에요</strong>
        <p>청구 검토 서버 기능이 아직 없어요. 이 프로젝트의 청구 기록과 입금 확인은 청구 화면에서 볼 수 있어요.</p>
        <UtButton size="sm" onClick={() => { window.location.hash = `/billing?${new URLSearchParams({ tab: 'records', from: 'project' })}` }}>청구에서 보기</UtButton></div></div>
    </section>
    : !live ? <div className="ut-table-wrap"><StateBox kind="empty" title="로그인한 프로젝트에서 예산과 정산을 볼 수 있어요" /></div>
      : <FinancialLive key={sub} projectId={projectId} project={detail} projectError={detailError} view={sub as 'budget' | 'settlement'} canManage={canPlan} reloadKey={finKey}
        onEditBasics={onEditBasics || (() => onTab('overview'))} onDocs={onDocs} onPlanSaved={retrySettle} />}
    {planOpen && canPlan && settle.state === 'ready' && <SettlementPlanLive projectId={projectId} current={settle.data.plan} invoices={settle.data.invoices} onClose={() => setPlanOpen(false)} onSaved={() => { setPlanOpen(false); retrySettle(); setFinKey((value) => value + 1) }} />}
  </>
}

function MarginMetrics({ margin }: { margin: MarginPreview }) {
  const basis = margin.basis, stale = margin.status === 'BASIS_STALE'
  const ratio = !stale && margin.beforeRatio != null ? `${Math.round(margin.beforeRatio * 1000) / 10}%` : null
  return <div className="utp-metrics three">
    <Metric label="계약 금액" value={basis ? money(basis.contractRevenue, margin.currency)! : '미등록'} muted={!basis} desc={basis ? '원가 기준에 등록한 유효 계약금액 · VAT 별도' : '기존 예산·정산에서 원가 기준을 등록해요'} />
    <Metric label="예상 원가" value={stale ? '재확인 필요' : basis ? money(basis.expectedDirectCost, margin.currency)! : '미등록'} muted={!basis || stale} desc={basis ? `${yearDate(basis.asOf)} 기준` : undefined} />
    <Metric label="예상 마진" value={ratio || '계산 안 함'} muted={!ratio} desc={stale ? '원가 기준이 바뀌어 다시 확인해야 해요' : '협의 중인 변경은 넣지 않아요'} />
  </div>
}

const STAGE: Record<ReturnType<typeof liveStage>, [string, 'warning' | 'success' | 'neutral']> = { pending: ['청구 전', 'neutral'], draft: ['청구서 초안', 'neutral'], unpaid: ['미입금', 'warning'], paid: ['입금 확인', 'success'] }
function SettlementBlock({ plan, records, onBilling: open }: { plan: SettlementPlan; records: LiveBillingRecord[]; onBilling: (id: string, tab: 'records' | 'pending' | 'unpaid') => void }) {
  // 청구 화면에서 그 건이 들어 있는 탭으로 연다 (청구 전·초안 → 청구 전, 미입금 → 미입금, 입금 확인 → 청구 기록)
  const onBilling = (id: string) => { const row = records.find((item) => item.id === id)!; const stage = liveStage(row); open(id, stage === 'unpaid' ? 'unpaid' : stage === 'paid' ? 'records' : 'pending') }
  const amount = (value: number | null | undefined) => money(value ?? null, plan.currency) || '확인 못 함'
  return <>
    <div className="utp-metrics">
      <Metric label="정산 대상 총액" value={amount(plan.targetAmount)} muted={plan.targetAmount == null} desc={plan.contextStale ? '계약·합의가 바뀌어 다시 확인해야 해요' : '최종 합의를 포함한 금액'} />
      <Metric label="청구 완료" value={amount(plan.issuedAmount)} muted={plan.issuedAmount == null} desc="발행된 청구서 기준" />
      <Metric label="입금 대기" value={amount(plan.awaitingReceipt)} muted={plan.awaitingReceipt == null} desc="발행 후 입금 기록 없음" />
      <Metric label="청구 예정" value={amount(plan.plannedBilling)} muted={plan.plannedBilling == null} desc="아직 청구하지 않은 회차" />
    </div>
    <div className="ut-table-wrap" style={{ marginTop: 16 }}>{records.length ? <div className="utp-table-scroll"><table className="ut-table utp-table">
      <thead><tr><th>정산 대상</th><th>상태</th><th>청구 예정·발행</th><th className="num">금액</th></tr></thead>
      <tbody>{records.map((row) => { const [label, tone] = STAGE[liveStage(row)]
        return <tr key={row.id} className="clickable" onClick={() => onBilling(row.id)}>
          <td><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); onBilling(row.id) }}>{row.title}</button><small>{row.basis}</small></td>
          <td className="nowrap"><Tag tone={tone}>{label}</Tag></td>
          <td className="nowrap">{row.invoice?.billingDate ? `${md(row.invoice.billingDate)} 발행` : row.plannedDate ? `${md(row.plannedDate)} 예정` : '미정'}</td>
          <td className="num">{(row.invoice ? money(row.invoice.total, row.currency) : money(row.planAmount, row.currency)) || '확인 못 함'}<small>{row.invoice ? 'VAT 포함' : 'VAT 별도'}</small></td>
        </tr> })}</tbody>
    </table></div> : <StateBox kind="empty" title="정산 회차와 청구서가 없어요" desc="정산 일정은 기존 예산·정산에서 등록해요." />}</div>
  </>
}

/* 08-10 작업·일정 */
const WORK_PAGE = 10
export function WorkLive({ project, start, live, canEditSchedule }: { project: Project; start: string | null; live: boolean; canEditSchedule: boolean }) {
  const projectId = project.id
  const [view, setView] = useState<'recent' | 'all'>('recent')
  const [pages, setPages] = useState<WorkPage[]>([])
  const [state, setState] = useState<{ kind: 'loading' | 'ready' | 'more' } | { kind: 'error'; message: string; denied: boolean }>({ kind: 'loading' })
  const [retry, setRetry] = useState(0)
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<WorkItem | null>(null)
  /** 기존 연동 업무 보기(검색·외부 상태·담당자·유형 필터, 타임라인)를 그대로 쓴다 */
  const [filtering, setFiltering] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    setState({ kind: 'loading' }); setPages([])
    getLinkedWork(projectId, '', null, controller.signal).then((first) => { setPages([first]); setState({ kind: 'ready' }) })
      .catch((error) => { if (!controller.signal.aborted) setState({ kind: 'error', message: errorMessage(error), denied: denied(error) }) })
    return () => controller.abort()
  }, [projectId, retry])
  const items = pages.flatMap((item) => item.items)
  const last = pages[pages.length - 1]
  const scope = pages[0]?.scope
  const sorted = [...items].sort((a, b) => (b.issue.updated_at || '').localeCompare(a.issue.updated_at || ''))
  const more = async () => {
    if (!last?.nextCursor) return
    setState({ kind: 'more' })
    try { const next = await getLinkedWork(projectId, '', last.nextCursor); setPages([...pages, next]); setState({ kind: 'ready' }) }
    catch (error) { setState({ kind: 'error', message: errorMessage(error), denied: denied(error) }) }
  }
  const totalPages = Math.max(1, Math.ceil(sorted.length / WORK_PAGE))
  const shown = view === 'recent' ? sorted.slice(0, 4) : sorted.slice((page - 1) * WORK_PAGE, page * WORK_PAGE)
  const synced = last?.fetchedAt ? `연동 ${md(last.fetchedAt)} ${last.fetchedAt.slice(11, 16)} 조회` : ''
  return <>
    <section className="ut-section utp-section">
      <SectionHead title="이 프로젝트 작업만" desc={`기준 범위${start ? ` · 계약 누적 ${yearDate(start)}부터` : ''}${synced ? ` · ${synced}` : ''}`} />
      <HoursSummary start={start} />
    </section>
    <section className="ut-section utp-section" aria-label="일정">
      <SectionHead title="일정" desc="프로젝트 기간, 연동 업무 마감, 공수 일정이에요 · 일정 등록·수정은 이 프로젝트의 PM만 할 수 있어요" />
      <div className="utp-legacy"><ProjectWorkTab project={project} live={live} canEditSchedule={canEditSchedule} view="schedule" ScheduleDialog={ScheduleItemDialogZr} /></div>
    </section>
    <section className="ut-section utp-section">
      <SectionHead title="실행 항목" desc="합의된 범위 항목을 누가 언제 할지 정하는 곳이에요" />
      <div className="ut-table-wrap"><div className="ut-state restricted" role="status"><strong>준비 중이에요</strong>
        <p>실행 담당 지정과 연동 업무 연결을 저장하는 서버 기능이 아직 없어요. 담당을 정한 것처럼 보이지 않게 비워 두었어요.</p></div></div>
    </section>
    <section className="ut-section utp-section">
      <SectionHead title={view === 'recent' ? '최근 작업 기록' : '작업 기록 전체'} count={state.kind === 'ready' || state.kind === 'more' ? (view === 'recent' ? shown.length : sorted.length) : undefined}
        desc={`연동 업무 기준 · 최근 갱신 순 · 투입 시간과 귀속은 아직 기록되지 않아요${last?.nextCursor ? ' · 더 있음' : ''}`}>
        {sorted.length > 0 && <button type="button" className="utp-link" onClick={() => { setView(view === 'recent' ? 'all' : 'recent'); setPage(1); setFiltering(false) }}>{view === 'recent' ? '전체 기록 보기' : '최근 4건만 보기'}</button>}
      </SectionHead>
      {view === 'all' && <div className="utp-row">
        <UtButton disabled title="귀속 기록이 아직 없어요"><Filter size={16} strokeWidth={1.5} aria-hidden="true" />귀속 · 준비 중</UtButton>
        <UtButton aria-pressed={filtering} onClick={() => setFiltering(!filtering)}>{filtering ? '기록 표로 보기' : '검색·필터·타임라인'}</UtButton>
        <span className="utp-grow" />
      </div>}
      {view === 'all' && filtering ? <div className="utp-legacy"><ProjectWorkTab project={project} live={live} view="linked" /></div> : <>
      <div className="ut-table-wrap">
        {state.kind === 'loading' && <StateBox kind="loading" title="작업 기록을 불러오고 있어요" />}
        {state.kind === 'error' && (state.denied
          ? <StateBox kind="locked" title="작업·일정을 볼 권한이 없어요" desc="이 프로젝트의 구성원만 연동 업무를 볼 수 있어요." />
          : <StateBox kind="error" title="작업 기록을 불러오지 못했어요" desc={`투입은 0h가 아니라 확인할 수 없는 값이에요. ${state.message}`} action="다시 불러오기" onAction={() => setRetry((count) => count + 1)} />)}
        {(state.kind === 'ready' || state.kind === 'more') && scope && !scope.connected
          && <StateBox kind="empty" title="연동된 업무 도구가 없어요" desc={scope.reason || '연동 설정에서 Jira 프로젝트를 연결하면 작업 기록이 보여요.'} />}
        {(state.kind === 'ready' || state.kind === 'more') && scope?.connected && (shown.length
          ? <div className="utp-table-scroll"><table className="ut-table utp-table">
            <thead><tr><th>작업</th><th>최근 갱신</th><th className="num">투입</th><th>담당</th><th>업무 마감일</th><th>관련 요청·결정</th></tr></thead>
            <tbody>{shown.map((item) => <tr key={item.issue.key} className="clickable" onClick={() => setOpen(item)}>
              <td style={{ minWidth: 240 }}><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); setOpen(item) }}>{item.issue.title}</button><small>{item.issue.key} · {item.issue.status}</small></td>
              <td className="nowrap">{md(item.issue.updated_at)}</td>
              <td className="num muted">확인 불가</td>
              <td className="nowrap">{item.issue.assignee || '미지정'}</td>
              <td className="nowrap">{md(item.dueDate)}<small>연동 업무의 마감</small></td>
              <td className="muted">연결 정보 없음</td>
            </tr>)}</tbody></table></div>
          : <StateBox kind="empty" title="연동된 작업 기록이 없어요" desc="연결한 Jira 프로젝트에 업무가 0건이에요." />)}
      </div>
      {view === 'all' && sorted.length > 0 && <div className="utp-row" style={{ marginTop: 12 }}>
        <span className="utp-table-foot">{sorted.length}건 중 {(page - 1) * WORK_PAGE + 1}–{Math.min(page * WORK_PAGE, sorted.length)} · {page}/{totalPages}쪽</span>
        <span className="utp-grow" />
        <UtButton size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</UtButton>
        <UtButton size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>다음</UtButton>
        {last?.nextCursor && <UtButton size="sm" disabled={state.kind === 'more'} onClick={() => void more()}>{state.kind === 'more' ? '불러오는 중' : '더 불러오기'}</UtButton>}
      </div>}
      </>}
    </section>
    {open && <WorkDetail projectId={projectId} item={open} site={scope?.site_url || null} onClose={() => setOpen(null)} />}
  </>
}

/* 08-10-5 작업 기록 상세 */
function WorkDetail({ projectId, item, site, onClose }: { projectId: string; item: WorkItem; site: string | null; onClose: () => void }) {
  const [detail] = useLoad((signal) => getWorkDetail(projectId, item.issue.key, signal), [projectId, item.issue.key])
  const data = detail.state === 'ready' ? detail.data : item
  const link = workLink(data, site)
  useEffect(() => { const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }; document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey) }, [onClose])
  return <div className="uto-drawer-dim" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div className="uto-drawer" role="dialog" aria-modal="true" aria-label="작업 기록 상세">
      <header><div><h2>{data.issue.title}</h2><p>{data.issue.key} · {data.issue.status} · 연동 업무</p></div>
        <button type="button" className="ut-icon-button" aria-label="닫기" onClick={onClose}><X size={20} strokeWidth={1.5} /></button></header>
      <div className="uto-drawer-body utp-drawer-body">
        {detail.state === 'error' && <p role="alert" className="utp-muted">상세를 다시 불러오지 못해 목록 값으로 보여요 · {detail.message}</p>}
        <dl className="utp-dl">
          <dt>담당</dt><dd>{data.issue.assignee || '미지정'}</dd>
          <dt>업무 유형</dt><dd>{data.issue.issue_type || '-'}</dd>
          <dt>시작·마감</dt><dd>{md(data.startDate)} – {md(data.dueDate)}</dd>
          <dt>최근 갱신</dt><dd>{md(data.issue.updated_at)}</dd>
          <dt>투입</dt><dd>확인 불가 · 투입 시간 기록이 아직 없어요</dd>
          <dt>귀속</dt><dd>확인 불가 · 관련 요청·결정 연결이 아직 없어요</dd>
        </dl>
        {data.issue.description && <p className="utp-muted" style={{ whiteSpace: 'pre-wrap' }}>{data.issue.description}</p>}
      </div>
      <footer>{link && <a className="ut-button secondary md" href={link} target="_blank" rel="noreferrer noopener">Jira에서 열기</a>}<UtButton onClick={onClose}>닫기</UtButton></footer>
    </div>
  </div>
}
