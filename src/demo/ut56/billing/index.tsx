/* 청구 (64) — 청구 기록·청구 전·미입금 목록과 정산 대상 한 건의 상태·이력. 조회만 하고 발행·발송·입금 처리는 하지 않는다 */
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Filter, Info, RotateCcw, X } from 'lucide-react'
import type { UtRoute, UtScreenProps } from '../contract'
import { UtButton, UtTabs } from '../ui'
import { Cards, PageHeader, SectionHead, SortMenu, StateBox, usePopover } from '../projects/ui'
import type { InfoCard } from '../projects/data'
import type { BillingRecord } from './data'
import { billingSource } from './source'
import { BILLING_TABS, billingRows, billingStage, emptyBillingFilter, isBillingTab, md, NO_DECISION, sortLabel, tabCounts, type BillingFilter, type BillingSort, type BillingTab } from './model'

const MEMORY_KEY = 'billing.memory'
type BillingMemory = { filter: BillingFilter; sort: BillingSort; focusId?: string }
const initialMemory: BillingMemory = { filter: emptyBillingFilter, sort: 'latest' }
/** 진행자 시험용: ?utFault=billing(조회 실패),billing-denied(권한 없음) */
const readFaults = () => new URLSearchParams(window.location.search).get('utFault')?.split(',').filter(Boolean) || []

type Load = { state: 'loading' | 'error' } | { state: 'ready'; records: BillingRecord[] }

export function UtBilling(props: UtScreenProps) {
  const { route, snapshot } = props
  const memory = { ...initialMemory, ...(snapshot.local[MEMORY_KEY] as Partial<BillingMemory> | undefined) }
  const remember = (patch: Partial<BillingMemory>) => props.dispatch({ type: 'setLocal', key: MEMORY_KEY, value: { ...memory, ...patch } })
  const record = route.itemId ? billingSource.record(route.itemId) : undefined
  return <section className="ut-workspace">
    <div className="ut-scroll">
      <div className="ut-page">{route.itemId ? <BillingDetail {...props} record={record} /> : <BillingList {...props} memory={memory} remember={remember} />}</div>
    </div>
  </section>
}

function FilterMenu({ filter, projects, decisions, onChange }: { filter: BillingFilter; projects: { id: string; name: string }[]; decisions: string[]; onChange: (filter: BillingFilter) => void }) {
  const { open, setOpen, ref } = usePopover()
  const count = filter.projects.length + filter.decisions.length
  const toggle = (key: keyof BillingFilter, value: string) =>
    onChange({ ...filter, [key]: filter[key].includes(value) ? filter[key].filter((item) => item !== value) : [...filter[key], value] })
  return <div className="utp-popover-wrap" ref={ref}>
    <UtButton aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Filter size={16} strokeWidth={1.5} aria-hidden="true" />필터{count > 0 && <span className="utp-count">{count}</span>}
    </UtButton>
    {open && <div className="utp-popover" role="dialog" aria-label="필터">
      <fieldset><legend>프로젝트</legend>{projects.map((project) =>
        <label key={project.id}><input type="checkbox" checked={filter.projects.includes(project.id)} onChange={() => toggle('projects', project.id)} />{project.name}</label>)}</fieldset>
      <fieldset><legend>결정 연결</legend>{[NO_DECISION, ...decisions].map((value) =>
        <label key={value}><input type="checkbox" checked={filter.decisions.includes(value)} onChange={() => toggle('decisions', value)} />{value === NO_DECISION ? '없음 · 계약 기본 업무' : value}</label>)}</fieldset>
    </div>}
  </div>
}

function BillingList({ route, snapshot, navigate, back, memory, remember }: UtScreenProps & { memory: BillingMemory; remember: (patch: Partial<BillingMemory>) => void }) {
  const tab: BillingTab = isBillingTab(route.tab) ? route.tab : 'records'
  const fromHome = route.from === 'home'
  const faults = readFaults()
  const [failOnce, setFailOnce] = useState(faults.includes('billing'))
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({})
  const projects = snapshot.projects.filter((project) => !fromHome || project.mine)
  const projectIds = projects.map((project) => project.id).join(',')
  useEffect(() => {
    let live = true
    setLoad({ state: 'loading' })
    billingSource.load(projectIds.split(','), failOnce)
      .then((records) => { if (live) setLoad({ state: 'ready', records }) })
      .catch(() => { if (live) setLoad({ state: 'error' }) })
    return () => { live = false }
  }, [projectIds, failOnce])
  useEffect(() => { if (load.state === 'ready' && memory.focusId) rowRefs.current[memory.focusId]?.focus({ preventScroll: true }) }, [load.state]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!billingSource.access(faults.includes('billing-denied')).view) return <>
    <PageHeader title="청구" desc="청구 기록 권한 없음" />
    <div className="ut-table-wrap"><StateBox kind="locked" title="청구를 볼 권한이 없어요" desc="청구와 입금 기록은 권한이 있는 사람에게만 보여요." /></div>
  </>

  const { filter, sort } = memory
  const records = load.state === 'ready' ? load.records : []
  const counts = load.state === 'ready' ? tabCounts(records) : undefined
  const rows = billingRows(records, tab, filter, sort)
  const filtered = filter.projects.length + filter.decisions.length > 0
  const scope = fromHome ? '내 담당' : '볼 수 있는 프로젝트 전체 · 청구일 최근 3개월'
  const desc = load.state === 'error' ? `${scope} · ${billingSource.fetchedAt()} 조회 실패`
    : `${scope} · 청구 기록 ${billingSource.asOf()}까지${filtered ? ` · 필터 적용 결과 ${rows.length}건` : ` · ${billingSource.fetchedAt()} 조회`}`
  const projectOf = (id: string) => snapshot.projects.find((project) => project.id === id)
  const chips = [
    ...filter.projects.map((id) => ({ key: 'projects' as const, value: id, label: `프로젝트: ${projectOf(id)?.name || id}` })),
    ...filter.decisions.map((value) => ({ key: 'decisions' as const, value, label: `결정 연결: ${value}` })),
  ]
  const setFilter = (next: BillingFilter) => remember({ filter: next })
  const resetFilter = () => setFilter(emptyBillingFilter)
  const selectTab = (next: BillingTab) => navigate({ screen: 'billing', tab: next, from: route.from }, { replace: true })
  const open = (id: string) => { remember({ focusId: id }); navigate({ screen: 'billing', itemId: id, tab, from: route.from }) }
  const decisionOnly = filter.decisions.length > 0 && filter.decisions.every((value) => value !== NO_DECISION) && !filter.projects.length

  return <>
    <PageHeader title="청구" desc={desc} />
    <UtTabs label="청구" value={tab} tabs={BILLING_TABS.map((item) => ({ ...item, count: counts?.[item.id] }))} onChange={selectTab} />
    {fromHome && counts && tab !== 'records' && <div className="utp-origin utp-origin-block" role="status">
      <Info size={16} strokeWidth={1.5} aria-hidden="true" />
      <span><strong>업무 현황에서 열었어요</strong><small>오늘의 {tab === 'pending' ? '청구 전' : '미입금'} {counts[tab]}건이에요 · 내 담당 · 청구 기록 {billingSource.asOf()} 기준</small></span>
      <button type="button" className="utp-link" onClick={back}>오늘로 돌아가기</button>
    </div>}
    <section className="utp-section utp-tab-panel" role="tabpanel" aria-label={BILLING_TABS.find((item) => item.id === tab)?.label}>
      <div className="utp-row utp-toolbar">
        <FilterMenu filter={filter} projects={projects} decisions={billingSource.decisions()} onChange={setFilter} />
        <span className="utp-grow" />
        <SortMenu value={sort} options={(['latest', 'oldest'] as BillingSort[]).map((id) => ({ id, label: sortLabel(tab, id) }))} onChange={(next) => remember({ sort: next })} />
      </div>
      {chips.length > 0 && <div className="utp-row">
        {chips.map((chip) => <span key={`${chip.key}-${chip.value}`} className="utp-chip">{chip.label}
          <button type="button" aria-label={`${chip.label} 해제`} onClick={() => setFilter({ ...filter, [chip.key]: filter[chip.key].filter((value) => value !== chip.value) })}><X size={14} strokeWidth={1.5} /></button></span>)}
        <span className="utp-grow" />
        <button type="button" className="utp-text-button" onClick={resetFilter}><RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />필터 초기화</button>
      </div>}
      <div className="ut-table-wrap utp-list-table"><div className="utp-table-scroll">
        <table className="ut-table utp-table">
          <thead><tr>
            <th style={{ width: '17%' }}>정산 대상</th><th>프로젝트</th>
            {tab === 'pending' ? <><SortTh sort={sort}>정산</SortTh><th>청구</th><th>입금</th></> : <><SortTh sort={sort}>청구</SortTh><th>입금</th><th>결정 연결</th></>}
            <th>금액</th>
          </tr></thead>
          {load.state === 'ready' && <tbody>{rows.map((row) => {
            const project = projectOf(row.projectId)
            return <tr key={row.id} ref={(node) => { rowRefs.current[row.id] = node }} tabIndex={-1} className={`clickable${memory.focusId === row.id ? ' selected' : ''}`} onClick={() => open(row.id)}>
              <td><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); open(row.id) }}>{row.title}</button>
                <small>{tab === 'pending' ? row.basis : '청구 번호는 외부 청구 기록에서'}</small></td>
              <td><span className="strong">{project?.name || row.projectId}</span><small>{project?.customer}</small></td>
              {tab === 'pending' ? <>
                <td className="nowrap"><span className="strong">확정</span><small>{md(row.settledAt!)} 정산 기록</small></td>
                <td className="nowrap"><span className="strong">청구 전</span><small>청구 기록 없음</small></td>
                <td className="nowrap"><span className="strong">없음</span><small>청구 전</small></td>
              </> : <>
                <td className="nowrap"><span className="strong">청구됨</span><small>{md(row.billedAt!)} 청구 기록</small></td>
                <td className="nowrap">{billingStage(row) === 'paid' ? <><span className="strong">입금 확인</span><small>{md(row.paidAt!)} 입금 기록</small></> : <><span className="strong">미입금</span><small>입금 기록 없음</small></>}</td>
                <td className="nowrap"><span className="strong">{row.decision || '없음'}</span><small>{row.decision ? '추가 합의' : row.basis}</small></td>
              </>}
              <td className="nowrap"><span className="strong">원본에서 확인</span><small>통화·VAT 미확정</small></td>
            </tr>
          })}</tbody>}
        </table>
        {load.state === 'loading' && <StateBox kind="loading" title="청구 기록을 불러오고 있어요" />}
        {load.state === 'error' && <StateBox kind="error" title="청구 기록을 불러오지 못했어요" desc="다시 불러오기 전에는 청구나 입금이 없다고 보지 않아요." action="다시 불러오기" onAction={() => setFailOnce(false)} />}
        {load.state === 'ready' && !rows.length && (filtered
          ? <StateBox kind="empty" title={decisionOnly ? '이 결정과 연결된 청구 기록이 없어요' : '조건에 맞는 청구 기록이 없어요'} desc={decisionOnly ? '연결이 확인된 청구 기록만 보여요.' : '필터를 바꾸거나 초기화해 보세요.'} action="필터 초기화" onAction={resetFilter} />
          : <StateBox kind="empty" title={EMPTY[tab].title} desc={`${EMPTY[tab].desc} · 청구 기록 ${billingSource.asOf()}까지`} />)}
      </div></div>
      {load.state === 'ready' && rows.length > 0 && <p className="utp-table-foot">{rows.length}건 · {FOOT[tab]}</p>}
    </section>
  </>
}

const EMPTY: Record<BillingTab, { title: string; desc: string }> = {
  records: { title: '청구 기록이 없어요', desc: '외부 청구 시스템에서 가져온 청구가 없다는 뜻이에요' },
  pending: { title: '청구 전 정산 대상이 없어요', desc: '정산이 확정됐는데 청구 기록이 없는 건이 없다는 뜻이에요' },
  unpaid: { title: '미입금 청구가 없어요', desc: '입금 기록이 없는 청구가 없다는 뜻이에요' },
}
const FOOT: Record<BillingTab, string> = {
  records: '볼 수 있는 청구 기록만 세요 · 청구 전은 청구 기록이 아니라 정산 대상이라 청구 전 탭에 따로 있어요',
  pending: '청구 전은 정산이 확정됐지만 청구 기록이 없는 정산 대상이에요 · 원본은 그 프로젝트의 예산·정산에 있어요',
  unpaid: '청구 기록은 있지만 입금 기록이 없는 건이에요 · 입금은 외부 청구 기록을 가져올 때만 바뀌어요',
}

function SortTh({ sort, children }: { sort: BillingSort; children: string }) {
  const Icon = sort === 'latest' ? ChevronDown : ChevronUp
  return <th aria-sort={sort === 'latest' ? 'descending' : 'ascending'}><span className="utp-sort-th">{children}<Icon size={14} strokeWidth={1.5} aria-hidden="true" /></span></th>
}

function BillingDetail({ route, snapshot, navigate, back, record }: UtScreenProps & { record?: BillingRecord }) {
  const stage = record ? billingStage(record) : undefined
  const tab: BillingTab = isBillingTab(route.tab) ? route.tab : stage === 'pending' ? 'pending' : stage === 'unpaid' ? 'unpaid' : 'records'
  const tabLabel = BILLING_TABS.find((item) => item.id === tab)!.label
  const toList = (target: UtRoute) => navigate(target)
  const fromProject = route.from === 'projects' && route.projectId
  const backLabel = fromProject ? '예산·정산으로 돌아가기' : `${tabLabel}으로 돌아가기`
  const onBack = fromProject ? back : () => toList({ screen: 'billing', tab, from: route.from })
  const crumbs = [{ label: '청구', onClick: () => toList({ screen: 'billing' }) }, { label: tabLabel, onClick: fromProject ? undefined : onBack }]

  if (!record) return <>
    <PageHeader crumbs={crumbs} title="정산 대상을 찾을 수 없어요" action={<button type="button" className="utp-link" onClick={onBack}>{backLabel}</button>} />
    <div className="ut-table-wrap"><StateBox kind="empty" title="주소의 정산 대상이 없거나 볼 수 없는 건이에요" desc="목록에서 다시 골라 주세요." action={backLabel} onAction={onBack} /></div>
  </>

  const project = snapshot.projects.find((item) => item.id === record.projectId)
  const amount: [string, string] = ['금액', '원본에서 확인 · 통화·VAT 미확정']
  const decision = record.decision ? `${record.decision} · 추가 합의` : `없음 · ${record.basis}`
  const cards: InfoCard[] = stage === 'pending' ? [
    { title: '정산', rows: [['정산 대상', record.basis], ['정산 상태', `확정 (${md(record.settledAt!)} 정산 기록)`], ['청구', '청구 전 · 청구 기록 없음'], ['입금', '해당 없음'], amount], note: '금액·VAT를 이 화면에서 만들거나 0으로 두지 않아요' },
    { title: '이력', rows: [[md(record.settledAt!), `정산 확정 · ${record.settledBy}`], [billingSource.asOf(), '청구 기록 동기화 · 청구 기록 없음'], ['다음', '외부 청구 시스템에 청구가 기록되면 청구됨으로 바뀌어요']], note: "프로젝트 개요 '청구 전 1건'과 같은 건이에요" },
  ] : [
    { title: '청구', rows: [['정산 대상', record.basis], ['청구', `청구됨 (${md(record.billedAt!)} 청구 기록)`], ['입금', record.paidAt ? `입금 확인 (${md(record.paidAt)} 입금 기록)` : `미입금 · ${billingSource.asOf()}까지 입금 기록 없음`], ['청구 번호', '외부 청구 기록에서 확인'], amount] },
    { title: '이력', rows: [[md(record.billedAt!), '청구 기록 · 외부 청구 시스템'], ...(record.paidAt ? [[md(record.paidAt), '입금 기록 · 외부 청구 시스템'] as [string, string]] : []), ['결정 연결', decision]],
      note: record.decision ? undefined : "추가 합의 금액이 없어 프로젝트 '요청 대응 추가 합의'와 섞이지 않아요" },
  ]
  const status = stage === 'pending' ? '정산 확정 · 청구 전' : stage === 'paid' ? '청구됨 · 입금 확인' : '청구됨 · 미입금'
  return <>
    <PageHeader crumbs={crumbs} title={record.title} desc={`${project?.name || record.projectId} · ${project?.customer || ''} · ${status}`}
      action={<><button type="button" className="utp-link" onClick={onBack}>{backLabel}</button>
        {!fromProject && project && <UtButton size="sm" onClick={() => navigate({ screen: 'projects', projectId: project.id, tab: 'budget', from: 'billing' })}>프로젝트 예산·정산 보기</UtButton>}</>} />
    <section className="ut-section utp-section utp-even-cards" aria-label="상태와 이력">
      <SectionHead title="상태와 이력" desc={stage === 'pending' ? '조회만 해요 · 청구서 발행과 발송은 Zipper에서 하지 않아요' : '조회만 해요 · 청구와 입금은 외부 청구 기록을 가져와 보여요'} />
      <Cards cards={cards} />
    </section>
  </>
}
