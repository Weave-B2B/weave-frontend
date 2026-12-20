/* 새 디자인 청구 화면 (실서비스). UT (64) 화면과 같은 탭·필터·정렬·상태 구성을 쓰고, 값은 기존 billing 조회 API에서만 읽는다.
 * 청구서 발행·입금 기록은 하지 않고 프로젝트 예산·정산(기존 기능)으로 보낸다. 전환 스위치 'billing'이 켜졌을 때만 App이 연다 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, ExternalLink, Filter, Info, RotateCcw, X } from 'lucide-react'
import { ZrPage } from '../../layouts/ZrPage'
import { UtButton, UtModal, UtTabs } from '../../demo/ut56/ui'
import { confirmSettlementReceipt, getSettlementPlan } from '../billing/api/settlement'
import { errorMessage } from '../../shared/api/client'
import { Cards, PageHeader, SectionHead, SortMenu, StateBox, usePopover } from '../../demo/ut56/projects/ui'
import { BILLING_TABS, isBillingTab, type BillingSort, type BillingTab } from '../../demo/ut56/billing/model'
import { money } from '../zr-projects/model'
import { liveBillingSource, liveStage, type BillingLoad, type BillingProject, type LiveBillingRecord } from './source'

export type ZrBillingProps = {
  /** 볼 수 있는 프로젝트 (App이 이미 불러온 목록) */
  projects: BillingProject[]
  /** 실서비스 프로젝트 목록을 다 불러왔는지. false면 청구 조회를 시작하지 않는다 (로그인 전 예시 프로젝트로 부르지 않게) */
  ready: boolean
  onHome: () => void
  /** 프로젝트 예산·정산 탭 (청구서 발행·입금 기록 등 기존 기능) */
  onOpenProject: (projectId: string, tab: 'budget') => void
}

const md = (iso: string | null) => iso ? `${+iso.slice(5, 7)}. ${+iso.slice(8, 10)}.` : '-'
const clock = (date: Date) => `${date.getMonth() + 1}. ${date.getDate()}. ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
const inTab = (record: LiveBillingRecord, tab: BillingTab) => {
  const stage = liveStage(record)
  return tab === 'records' ? stage === 'unpaid' || stage === 'paid' : tab === 'pending' ? stage === 'pending' || stage === 'draft' : stage === 'unpaid'
}
const sortDate = (record: LiveBillingRecord, tab: BillingTab) => (tab === 'pending' ? record.plannedDate : record.invoice?.billingDate) || ''
const sortLabel = (tab: BillingTab, sort: BillingSort) => `${tab === 'pending' ? '청구 예정일' : '청구일'} ${sort === 'latest' ? '최신 순' : '오래된 순'}`
const amountOf = (record: LiveBillingRecord) => record.invoice ? money(record.invoice.total, record.currency) : money(record.planAmount, record.currency)

type Query = { tab: BillingTab; item: string | null; from: string | null }
const readQuery = (): Query => {
  const params = new URLSearchParams(window.location.hash.split('?')[1] || '')
  const tab = params.get('tab') || undefined
  return { tab: isBillingTab(tab) ? tab : 'records', item: params.get('item'), from: params.get('from') }
}
const hashOf = (query: Query) => `#/billing?${new URLSearchParams({ tab: query.tab, ...(query.item ? { item: query.item } : {}), ...(query.from ? { from: query.from } : {}) })}`
const MEMORY = 'zr.billing.list'
type Memory = { projects: string[]; sort: BillingSort }
const readMemory = (): Memory => { try { return { projects: [], sort: 'latest', ...JSON.parse(sessionStorage.getItem(MEMORY) || '{}') } } catch { return { projects: [], sort: 'latest' } } }

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: BillingLoad }

export function ZrBilling(props: ZrBillingProps) {
  const [query, setQuery] = useState(readQuery)
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [retry, setRetry] = useState(0)
  const projectIds = props.projects.map((project) => project.id).join(',')
  useEffect(() => { const sync = () => setQuery(readQuery()); window.addEventListener('popstate', sync); return () => window.removeEventListener('popstate', sync) }, [])
  useEffect(() => {
    if (!props.ready) return
    const controller = new AbortController()
    setLoad({ state: 'loading' })
    liveBillingSource.load(projectIds ? projectIds.split(',') : [], controller.signal)
      .then((data) => {
        const ids = projectIds ? projectIds.split(',') : []
        const unreadable = data.failures.filter((item) => !item.denied)
        // 볼 수 있는 프로젝트를 하나도 읽지 못했으면 빈 목록(0건)이 아니라 조회 실패로 보여 준다
        setLoad(ids.length > 0 && unreadable.length > 0 && data.failures.length === ids.length && !data.records.length
          ? { state: 'error', message: unreadable[0].message } : { state: 'ready', data })
      })
      .catch((error) => { if (!controller.signal.aborted) setLoad({ state: 'error', message: String(error?.message || error) }) })
    return () => controller.abort()
  }, [projectIds, retry, props.ready])
  const go = (next: Query, replace = false) => {
    window.history[replace ? 'replaceState' : 'pushState'](window.history.state, '', hashOf(next))
    setQuery(next)
  }
  const record = query.item && load.state === 'ready' ? load.data.records.find((item) => item.id === query.item) : undefined
  return <ZrPage active="청구" onBack={() => window.history.back()}>
        {query.item
          ? <BillingDetail {...props} query={query} load={load} record={record} onList={() => go({ ...query, item: null, from: null })} onReload={() => setRetry((value) => value + 1)} />
          : <BillingList {...props} query={query} load={load} onRetry={() => setRetry((count) => count + 1)} onTab={(tab) => go({ ...query, tab, item: null }, true)} onOpen={(item) => go({ ...query, item })} />}
  </ZrPage>
}

function ProjectFilter({ selected, projects, onChange }: { selected: string[]; projects: BillingProject[]; onChange: (next: string[]) => void }) {
  const { open, setOpen, ref } = usePopover()
  return <div className="utp-popover-wrap" ref={ref}>
    <UtButton aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Filter size={16} strokeWidth={1.5} aria-hidden="true" />필터{selected.length > 0 && <span className="utp-count">{selected.length}</span>}
    </UtButton>
    {open && <div className="utp-popover" role="dialog" aria-label="필터">
      <fieldset><legend>프로젝트</legend>{projects.map((project) =>
        <label key={project.id}><input type="checkbox" checked={selected.includes(project.id)} onChange={() => onChange(selected.includes(project.id) ? selected.filter((id) => id !== project.id) : [...selected, project.id])} />{project.name}</label>)}</fieldset>
    </div>}
  </div>
}

function BillingList({ projects, query, load, onRetry, onTab, onOpen, onHome }: ZrBillingProps & { query: Query; load: Load; onRetry: () => void; onTab: (tab: BillingTab) => void; onOpen: (id: string) => void }) {
  const [memory, setMemory] = useState(readMemory)
  const remember = (patch: Partial<Memory>) => setMemory((current) => { const next = { ...current, ...patch }; sessionStorage.setItem(MEMORY, JSON.stringify(next)); return next })
  const tab = query.tab
  const data = load.state === 'ready' ? load.data : null
  const counts = useMemo(() => data ? Object.fromEntries(BILLING_TABS.map((item) => [item.id, data.records.filter((record) => inTab(record, item.id)).length])) as Record<BillingTab, number> : undefined, [data])
  const rows = (data?.records || []).filter((record) => inTab(record, tab)).filter((record) => !memory.projects.length || memory.projects.includes(record.projectId))
    .sort((a, b) => (memory.sort === 'latest' ? -1 : 1) * sortDate(a, tab).localeCompare(sortDate(b, tab)))
  const projectOf = (id: string) => projects.find((project) => project.id === id)
  const denied = data ? data.failures.filter((item) => item.denied) : []
  const failed = data ? data.failures.filter((item) => !item.denied) : []
  const allDenied = data && projects.length > 0 && denied.length === projects.length
  const filtered = memory.projects.length > 0
  const desc = load.state === 'error' ? '청구 기록 조회 실패'
    : data ? `볼 수 있는 프로젝트 ${projects.length - data.failures.length}개 · ${clock(data.fetchedAt)} 조회${filtered ? ` · 필터 적용 결과 ${rows.length}건` : ''}` : '청구 기록을 불러오고 있어요'
  if (allDenied) return <>
    <PageHeader crumbs={[{ label: '프로젝트', onClick: onHome }, { label: '청구' }]} title="청구" desc="청구 기록 권한 없음" />
    <div className="ut-table-wrap"><StateBox kind="locked" title="청구를 볼 권한이 없어요" desc="청구와 입금 기록은 프로젝트에서 권한이 있는 사람에게만 보여요." /></div>
  </>
  return <>
    <PageHeader crumbs={[{ label: '프로젝트', onClick: onHome }, { label: '청구' }]} title="청구" desc={desc} />
    <UtTabs label="청구" value={tab} tabs={BILLING_TABS.map((item) => ({ ...item, count: counts?.[item.id] }))} onChange={onTab} />
    {query.from === 'home' && counts && tab !== 'records' && <div className="utp-origin utp-origin-block" role="status">
      <Info size={16} strokeWidth={1.5} aria-hidden="true" />
      <span><strong>업무 현황에서 열었어요</strong><small>{tab === 'pending' ? '청구 전' : '미입금'} {counts[tab]}건이에요 · 볼 수 있는 프로젝트 기준</small></span>
      <button type="button" className="utp-link" onClick={() => window.history.back()}>오늘로 돌아가기</button>
    </div>}
    {(denied.length > 0 || failed.length > 0) && <div className="utp-origin utp-origin-block" role="status">
      <Info size={16} strokeWidth={1.5} aria-hidden="true" />
      <span><strong>일부 프로젝트의 청구 기록은 빠져 있어요</strong>
        <small>{[denied.length ? `권한 없음 ${denied.length}개` : '', failed.length ? `조회 실패 ${failed.length}개` : ''].filter(Boolean).join(' · ')} · 빠진 프로젝트의 건수는 0으로 세지 않아요</small></span>
      {failed.length > 0 && <button type="button" className="utp-link" onClick={onRetry}>다시 불러오기</button>}
    </div>}
    <section className="utp-section utp-tab-panel" role="tabpanel" aria-label={BILLING_TABS.find((item) => item.id === tab)?.label}>
      <div className="utp-row utp-toolbar">
        <ProjectFilter selected={memory.projects} projects={projects} onChange={(next) => remember({ projects: next })} />
        <span className="utp-grow" />
        <SortMenu value={memory.sort} options={(['latest', 'oldest'] as BillingSort[]).map((id) => ({ id, label: sortLabel(tab, id) }))} onChange={(sort) => remember({ sort })} />
      </div>
      {filtered && <div className="utp-row">
        {memory.projects.map((id) => <span key={id} className="utp-chip">프로젝트: {projectOf(id)?.name || id}
          <button type="button" aria-label={`프로젝트: ${projectOf(id)?.name || id} 해제`} onClick={() => remember({ projects: memory.projects.filter((value) => value !== id) })}><X size={14} strokeWidth={1.5} /></button></span>)}
        <span className="utp-grow" />
        <button type="button" className="utp-text-button" onClick={() => remember({ projects: [] })}><RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />필터 초기화</button>
      </div>}
      <div className="ut-table-wrap utp-list-table"><div className="utp-table-scroll">
        <table className="ut-table utp-table">
          <thead><tr><th style={{ width: '20%' }}>정산 대상</th><th>프로젝트</th>
            {tab === 'pending' ? <><SortTh sort={memory.sort}>청구 예정</SortTh><th>청구</th></> : <><SortTh sort={memory.sort}>청구</SortTh><th>입금</th></>}
            <th>금액</th></tr></thead>
          {data && <tbody>{rows.map((row) => {
            const project = projectOf(row.projectId), stage = liveStage(row)
            return <tr key={row.id} className="clickable" onClick={() => onOpen(row.id)}>
              <td><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); onOpen(row.id) }}>{row.title}</button><small>{row.basis}</small></td>
              <td><span className="strong">{project?.name || row.projectId}</span><small>{project?.customer}</small></td>
              {tab === 'pending' ? <>
                <td className="nowrap"><span className="strong">{row.plannedDate ? md(row.plannedDate) : '미정'}</span><small>정산 회차</small></td>
                <td className="nowrap"><span className="strong">{stage === 'draft' ? '청구서 초안' : '청구 전'}</span><small>{stage === 'draft' ? '발행 기록 없음 · 고객 청구 아님' : '청구서 없음'}</small></td>
              </> : <>
                <td className="nowrap"><span className="strong">청구됨</span><small>{md(row.invoice?.billingDate || null)} 발행</small></td>
                <td className="nowrap">{stage === 'paid' ? <><span className="strong">입금 확인</span><small>{md(row.receipt!.receivedAt)} 입금 기록</small></> : <><span className="strong">미입금</span><small>{row.invoice?.dueDate ? `${md(row.invoice.dueDate)} 기한` : '입금 기록 없음'}</small></>}</td>
              </>}
              <td className="nowrap"><span className="strong">{amountOf(row) || '확인 못 함'}</span><small>{row.invoice ? 'VAT 포함' : 'VAT 별도 · 회차 금액'}</small></td>
            </tr>
          })}</tbody>}
        </table>
        {load.state === 'loading' && <StateBox kind="loading" title="청구 기록을 불러오고 있어요" />}
        {load.state === 'error' && <StateBox kind="error" title="청구 기록을 불러오지 못했어요" desc={`다시 불러오기 전에는 청구나 입금이 없다고 보지 않아요. ${load.message}`} action="다시 불러오기" onAction={onRetry} />}
        {data && !rows.length && (filtered
          ? <StateBox kind="empty" title="조건에 맞는 청구 기록이 없어요" desc="필터를 바꾸거나 초기화해 보세요." action="필터 초기화" onAction={() => remember({ projects: [] })} />
          : <StateBox kind="empty" title={EMPTY[tab]} desc={projects.length ? '볼 수 있는 프로젝트 기준이에요.' : '볼 수 있는 프로젝트가 없어요.'} />)}
      </div></div>
      {data && rows.length > 0 && <p className="utp-table-foot">{rows.length}건 · {FOOT[tab]}</p>}
    </section>
  </>
}

const EMPTY: Record<BillingTab, string> = { records: '발행된 청구가 없어요', pending: '청구 전 정산 회차가 없어요', unpaid: '미입금 청구가 없어요' }
const FOOT: Record<BillingTab, string> = {
  records: '발행된 청구서만 세요 · 초안은 고객 청구가 아니라 청구 전 탭에 있어요',
  pending: '정산 회차 중 발행된 청구서가 없는 건이에요 · 발행은 프로젝트 예산·정산에서 해요',
  unpaid: '발행됐지만 입금 기록이 없는 청구예요 · 청구를 열어 입금 확인을 기록해요',
}

function SortTh({ sort, children }: { sort: BillingSort; children: ReactNode }) {
  const Icon = sort === 'latest' ? ChevronDown : ChevronUp
  return <th aria-sort={sort === 'latest' ? 'descending' : 'ascending'}><span className="utp-sort-th">{children}<Icon size={14} strokeWidth={1.5} aria-hidden="true" /></span></th>
}

function BillingDetail({ projects, query, load, record, onList, onOpenProject, onReload }: ZrBillingProps & { query: Query; load: Load; record?: LiveBillingRecord; onList: () => void; onReload: () => void }) {
  const [receipt, setReceipt] = useState(false)
  const [notice, setNotice] = useState('')
  const tabLabel = BILLING_TABS.find((item) => item.id === query.tab)!.label
  // 프로젝트 예산·정산에서 열었으면 그쪽으로 돌아간다
  const fromProject = query.from === 'project'
  const back = fromProject ? () => window.history.back() : onList
  const backLabel = fromProject ? '예산·정산으로 돌아가기' : `${tabLabel}으로 돌아가기`
  const crumbs = [{ label: '청구', onClick: onList }, { label: tabLabel, onClick: onList }]
  if (load.state === 'loading') return <StateBox kind="loading" title="청구 기록을 불러오고 있어요" />
  if (!record) return <>
    <PageHeader crumbs={crumbs} title="정산 대상을 찾을 수 없어요" action={<button type="button" className="utp-link" onClick={back}>{backLabel}</button>} />
    <div className="ut-table-wrap"><StateBox kind="empty" title={load.state === 'error' ? '청구 기록을 불러오지 못했어요' : '주소의 정산 대상이 없거나 볼 수 없는 건이에요'} desc="목록에서 다시 골라 주세요." action={backLabel} onAction={back} /></div>
  </>
  const project = projects.find((item) => item.id === record.projectId)
  const stage = liveStage(record), invoice = record.invoice
  const status = { pending: '청구 전', draft: '청구서 초안 · 발행 전', unpaid: '청구됨 · 미입금', paid: '청구됨 · 입금 확인' }[stage]
  return <>
    <PageHeader crumbs={crumbs} title={record.title} desc={`${project?.name || record.projectId} · ${project?.customer || ''} · ${status}`}
      action={<><button type="button" className="utp-link" onClick={back}>{backLabel}</button>
        <UtButton size="sm" onClick={() => onOpenProject(record.projectId, 'budget')}><ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />예산·정산에서 처리</UtButton>
        {stage === 'unpaid' && invoice && <UtButton variant="primary" onClick={() => setReceipt(true)}>입금 확인</UtButton>}</>} />
    {notice && <div className="utp-origin utp-origin-block" role="status"><span><strong>{notice}</strong></span><button type="button" className="utp-link" onClick={() => setNotice('')}>닫기</button></div>}
    <section className="ut-section utp-section utp-even-cards" aria-label="상태와 이력">
      <SectionHead title="상태와 이력" desc="입금 확인은 Ziper에 기록해요 · 청구서 발행과 외부 발송은 하지 않아요" />
      <Cards cards={[
        { title: '정산 회차', rows: [['정산 대상', record.basis], ['회차 금액', money(record.planAmount, record.currency) || '회차 없음'], ['청구 예정', record.plannedDate ? md(record.plannedDate) : '미정']] },
        { title: '청구', rows: invoice ? [['상태', invoice.status === 'ISSUED' ? '발행됨' : '초안 · 고객 청구 아님'], ['발행일', md(invoice.billingDate)], ['입금 기한', md(invoice.dueDate)],
          ['공급가액', money(invoice.subtotal, record.currency) || '-'], ['VAT', money(invoice.tax, record.currency) || '-'], ['합계', money(invoice.total, record.currency) || '-']] : [['상태', '청구서 없음']] },
        { title: '입금', rows: record.receipt ? [['입금일', md(record.receipt.receivedAt)], ['기록한 사람', record.receipt.actor], ['메모', record.receipt.note || '-']] : [['상태', stage === 'unpaid' ? '입금 기록 없음' : '해당 없음']],
          note: '입금은 담당자가 남긴 기록이에요 · 외부 청구 시스템 연동은 아직 없어요' },
      ]} />
    </section>
    {receipt && invoice && <ReceiptModal projectId={record.projectId} invoiceId={invoice.id} onClose={() => setReceipt(false)}
      onSaved={() => { setReceipt(false); setNotice('입금 확인을 기록했어요.'); onReload() }} />}
  </>
}

/** 09-4-4 입금 확인: 기존 예산·정산의 입금 기록과 같은 API. 최신 정산 계획 판(revision)을 읽고 그 판에 기록한다 */
export function ReceiptModal({ projectId, invoiceId, onClose, onSaved }: { projectId: string; invoiceId: string; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && note.trim().length > 0
  const submit = async () => {
    if (!valid || busy) return
    setBusy(true); setError('')
    try {
      const plan = await getSettlementPlan(projectId)
      await confirmSettlementReceipt(projectId, { expectedRevision: plan.revision, invoiceId, receivedAt: date, note: note.trim() })
      onSaved()
    } catch (reason) { setError(errorMessage(reason)) } finally { setBusy(false) }
  }
  return <UtModal title="입금을 확인할까요?" onClose={() => { if (!busy) onClose() }} width={400}
    footer={<><UtButton disabled={busy} onClick={onClose}>취소</UtButton><UtButton variant="primary" disabled={!valid || busy} onClick={() => void submit()}>{busy ? '기록하는 중…' : '입금 확인'}</UtButton></>}>
    <div className="utp-modal-stack">
      <p className="utp-muted">실제 입금일과 확인 내용을 기록해요. 고객 합의나 청구서는 바꾸지 않아요.</p>
      <label className="utp-field"><span>실제 입금일</span><input className="utp-select-field" type="date" value={date} disabled={busy} onChange={(event) => setDate(event.target.value)} /></label>
      <label className="utp-field"><span>확인 내용</span><textarea rows={3} value={note} disabled={busy} placeholder="확인한 내용을 적어 주세요" onChange={(event) => setNote(event.target.value)} /></label>
      {error && <p className="utp-field-error" role="alert">{error}</p>}
    </div>
  </UtModal>
}
