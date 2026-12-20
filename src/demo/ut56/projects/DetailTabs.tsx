import { useEffect, useRef, type ReactNode } from 'react'
import { Lock } from 'lucide-react'
import type { UtProjectTab } from '../contract'
import { UtButton } from '../ui'
import { SCOPE_LABEL, type DetailLink, type InfoCard, type WorkScope } from './data'
import { hours, shortDate, sumHours, workRows, yearDate, type ProjectView } from './model'
import { useProjects } from './state'
import { AgreementSection } from './AgreementSection'
import { agreementStatus } from './execution'
import { BaseSummary, Metric, PageHeader, SectionHead, StateBox, Tag } from './ui'

const TAB_LABEL: Record<UtProjectTab, string> = { overview: '개요', requests: '요청', opportunities: '기회', proposal: '제안·합의', budget: '예산·정산', docs: '문서·기준선', work: '작업·일정' }
/** 프로젝트 밖에서 상세로 바로 들어온 경우의 돌아가기 문구 */
const OUTSIDE_BACK = { home: '업무 현황으로 돌아가기', requests: '요청 분석으로 돌아가기', opportunities: '제안 기회로 돌아가기' }
const BACK_LABEL: Record<UtProjectTab, string> = { overview: '개요로 돌아가기', requests: '요청으로 돌아가기', opportunities: '기회로 돌아가기', proposal: '제안·합의로 돌아가기', budget: '예산·정산으로 돌아가기', docs: '문서·기준선으로 돌아가기', work: '작업 기록으로 돌아가기' }

/** 탭 목록 ↔ 항목 상세 이동. 목록으로 돌아올 때 스크롤과 고른 행을 되살린다 */
export function useItemNav() {
  const { route, go, update, memory, scroller } = useProjects()
  const projectId = route.projectId!
  const openItem = (tab: UtProjectTab, itemId: string, crossFrom?: { tab: UtProjectTab; itemId?: string }) => {
    const scrollTop = scroller()?.scrollTop
    update((current) => ({ ...current, detail: { ...current.detail, focusId: crossFrom ? current.detail.focusId : itemId, scrollTop: crossFrom ? current.detail.scrollTop : scrollTop,
      origin: crossFrom?.tab, originItemId: crossFrom?.itemId } }))
    go({ projectId, tab, itemId, from: route.from })
    scroller()?.scrollTo({ top: 0 })
  }
  const closeItem = (tab: UtProjectTab) => {
    const origin = memory.detail.origin && memory.detail.origin !== 'list-revenue' ? memory.detail.origin : undefined
    const originItem = memory.detail.originItemId
    update((current) => ({ ...current, detail: { ...current.detail, origin: undefined, originItemId: undefined } }))
    if (origin) return go({ projectId, tab: origin, itemId: originItem, from: route.from })
    go({ projectId, tab, from: route.from })
    const top = memory.detail.scrollTop
    if (top !== undefined) requestAnimationFrame(() => scroller()?.scrollTo({ top }))
  }
  return { openItem, closeItem }
}

function Cards({ cards }: { cards: InfoCard[] }) {
  return <div className="utp-split even">{cards.map((card) => <article key={card.title} className="utp-card">
    <h3>{card.title}</h3>
    <dl className="utp-dl">{card.rows.map(([label, value]) => <div key={label} style={{ display: 'contents' }}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {card.note && <p className="utp-note">{card.note}</p>}
  </article>)}</div>
}

type PageContent = { title: string; desc: string; section: string; sectionDesc: string; cards: InfoCard[]; links?: DetailLink[]; extra?: { label: string; run: () => void }; after?: ReactNode }

export function ItemPage({ project, tab, itemId }: { project: ProjectView; tab: UtProjectTab; itemId: string }) {
  const { route, go, back, update, openRequest, memory, records, execution } = useProjects()
  const { openItem, closeItem } = useItemNav()
  const work = records.work
  const toWorkList = (scope: WorkScope) => {
    update((current) => ({ ...current, detail: { ...current.detail, workView: 'all', workScope: scope, workPage: 1, focusId: undefined, origin: undefined } }))
    go({ projectId: project.id, tab: 'work', from: route.from })
  }
  const followLink = (link: DetailLink) => {
    if (link.opportunityId) return go({ screen: 'opportunities', opportunityId: link.opportunityId, from: 'projects' })
    if (link.requestId) return openRequest(link.requestId, link.itemId)
    if (link.workScope) return toWorkList(link.workScope)
    if (link.tab && link.itemKey) openItem(link.tab as UtProjectTab, link.itemKey, { tab, itemId })
  }

  let content: PageContent | null = null
  if (tab === 'opportunities') {
    const item = records.opportunities.find((row) => row.id === itemId)
    if (item) content = { title: item.title, desc: `${item.id} · ${item.origin} · ${item.status} · 갱신 ${item.updated}`, section: '후보와 근거', ...item.detail }
  }
  if (tab === 'proposal') {
    const doc = records.agreements.find((row) => row.id === itemId)
    if (doc) content = { title: doc.title, desc: doc.desc.replace(doc.status, agreementStatus(doc, execution)), section: doc.section, sectionDesc: doc.sectionDesc, cards: doc.cards.map((card) => ({ ...card, rows: card.rows.map(([label, value]) => [label, value === doc.status ? agreementStatus(doc, execution) : value] as [string, string]) })), links: doc.links, after: <AgreementSection doc={doc} /> }
  }
  if (tab === 'docs') {
    const doc = records.documents.find((row) => row.id === itemId)
    if (doc) content = { title: doc.pageTitle, desc: doc.desc, section: doc.section, sectionDesc: doc.sectionDesc, cards: doc.cards, links: doc.links }
  }
  if (work.length && tab === 'budget' && itemId === 'base') {
    const base = sumHours(work, 'base'), recent = workRows(work, 'base', 'latest').slice(0, 4).reduce((sum, row) => sum + row.hours, 0)
    content = {
      title: '기준 범위 계획과 실제', desc: '계약 누적 · 실제 투입 12. 3.까지 기록 · 이후 미갱신', section: '계획·실제·잔여 근거', sectionDesc: `조회만 해요 · 잔여는 계획 ${hours(project.plannedHours!)}에서 실제 ${hours(base)}를 뺀 값이에요`,
      cards: [
        { title: '계획', rows: [['계획 공수', hours(project.plannedHours!)], ['근거', `프로젝트 기준선 ${project.baseline}`], ['기간', '계약 누적 · 26. 7. 1.부터'], ['대상', '기준 범위']] },
        { title: '실제와 잔여', rows: [['실제 투입', `${hours(base)} · 12. 3.까지`], ['잔여', `${hours(project.plannedHours! - base)} · 계산값`], ['계획 대비', `${project.ratio}%`], ['무상 지원', `${hours(sumHours(work, 'free'))} · 따로 셈`], ['최근 4건', `${hours(recent)} · 다른 범위`]], note: `${hours(base)}의 작업 기록은 작업·일정의 작업 기록 전체에서 봐요` },
      ],
      extra: { label: '작업 기록 전체 보기', run: () => toWorkList('base') },
    }
  }
  if (tab === 'work') {
    const row = work.find((record) => record.id === itemId)
    if (row) content = {
      title: row.title, desc: `${row.key} · ${row.taskStatus} · 연동 ${records.syncedAt}`, section: '이 작업 기록', sectionDesc: '조회만 해요 · 투입은 작업일의 기록 한 줄로만 세요',
      cards: [
        { title: '기록', rows: [['작업일', shortDate(row.date)], ['투입', hours(row.hours)], ['기록한 사람', row.author], ['귀속', `${SCOPE_LABEL[row.scope]} 업무`], ['관련 요청·결정', row.related]],
          note: row.scope === 'base' ? `${hours(row.hours)}는 작업일 ${shortDate(row.date)} 기준으로 412h에 한 번만 들어가요` : `${hours(row.hours)}는 ${SCOPE_LABEL[row.scope]}로 따로 세고 기준 범위 412h에는 넣지 않아요` },
        { title: '연동 업무', rows: [['업무', `${row.key} · ${row.taskStatus}`], ['업무 마감일', row.due ? `${shortDate(row.due)} · ${row.dueNote}` : row.dueNote], ['연동', `${records.syncedAt} 가져옴`]] },
      ],
      links: row.requestId ? [{ label: `${row.requestId} 요청 열기`, requestId: row.requestId }] : undefined,
    }
  }

  const origin = memory.detail.origin && memory.detail.origin !== 'list-revenue' ? memory.detail.origin : undefined
  const outside = !origin && route.from && route.from in OUTSIDE_BACK ? OUTSIDE_BACK[route.from as keyof typeof OUTSIDE_BACK] : null
  const backLabel = outside || (origin ? BACK_LABEL[origin] : tab === 'work' && memory.detail.workView === 'all' ? '전체 기록으로 돌아가기' : BACK_LABEL[tab])
  const onBack = outside ? back : () => closeItem(tab)
  const crumbs = [{ label: project.name, onClick: () => go({ projectId: project.id, tab: 'overview', from: route.from }) }, { label: TAB_LABEL[tab], onClick: () => closeItem(tab) }]
  const header = (title: string, desc: string, page?: PageContent) => <PageHeader crumbs={crumbs} title={title} desc={desc}
    action={<><button type="button" className="utp-link" onClick={onBack}>{backLabel}</button>
      {page?.links?.map((link) => <UtButton key={link.label} size="sm" onClick={() => followLink(link)}>{link.label}</UtButton>)}
      {page?.extra && <UtButton size="sm" onClick={page.extra.run}>{page.extra.label}</UtButton>}</>} />

  if (!content) return <>
    {header('상세 예시가 없어요', `${TAB_LABEL[tab]} · ${itemId}`)}
    <div className="ut-table-wrap"><StateBox kind="locked" title="이 항목의 상세 예시가 없어요" desc="UT에서는 고정 예시가 있는 항목만 상세를 보여 줘요. 목록으로 돌아가 다른 항목을 골라 주세요." action={backLabel} onAction={onBack} /></div>
  </>
  return <>
    {header(content.title, content.desc, content)}
    <section className="ut-section utp-section" aria-label={content.section}>
      <SectionHead title={content.section} desc={content.sectionDesc} />
      <Cards cards={content.cards} />
    </section>
    {content.after}
  </>
}

function useFocusRow(focusId?: string) {
  const refs = useRef<Record<string, HTMLTableRowElement | null>>({})
  useEffect(() => { if (focusId) refs.current[focusId]?.focus({ preventScroll: true }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (id: string) => (node: HTMLTableRowElement | null) => { refs.current[id] = node }
}

function NoData({ title, what }: { title: string; what: string }) {
  return <section className="ut-section utp-section"><SectionHead title={title} count={0} />
    <div className="ut-table-wrap"><StateBox kind="empty" title={`이 프로젝트에 등록된 ${what}이 없어요`} desc="관련 기록이 생기면 여기에 보여요." /></div></section>
}

export function OpportunitiesTab() {
  const { memory, records: { opportunities } } = useProjects()
  const { openItem } = useItemNav()
  const rowRef = useFocusRow(memory.detail.focusId)
  if (!opportunities.length) return <NoData title="이 프로젝트 기회" what="기회 후보" />
  return <section className="ut-section utp-section">
    <SectionHead title="이 프로젝트 기회" count={opportunities.length} desc="후보는 고객 요청이나 확정 매출이 아니에요 · 금액은 근거가 있을 때만 산정해요 · 갱신 순" />
    <div className="ut-table-wrap"><div className="utp-table-scroll"><table className="ut-table utp-table">
      <thead><tr><th>기회</th><th>검토 상태</th><th>발견 근거</th><th>금액</th><th>담당·갱신</th></tr></thead>
      <tbody>{opportunities.map((item) => <tr key={item.id} ref={rowRef(item.id)} tabIndex={-1} className={`clickable${memory.detail.focusId === item.id ? ' selected' : ''}`} onClick={() => openItem('opportunities', item.id)}>
        <td><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); openItem('opportunities', item.id) }}>{item.title}</button><small>{item.id} · {item.origin}</small></td>
        <td className="nowrap"><Tag tone={item.tone}>{item.status}</Tag></td>
        <td className="nowrap"><span className="strong">근거 {item.evidenceCount}건</span><small>{item.evidenceLead}</small></td>
        <td className="nowrap">미산정</td>
        <td className="nowrap">{item.owner}<small>{item.updated}</small></td>
      </tr>)}</tbody>
    </table></div></div>
  </section>
}

export function AgreementsTab() {
  const { memory, execution, records: { agreements } } = useProjects()
  const { openItem } = useItemNav()
  const rowRef = useFocusRow(memory.detail.focusId)
  if (!agreements.length) return <NoData title="제안·합의 문서" what="제안·합의 문서" />
  return <section className="ut-section utp-section">
    <SectionHead title="제안·합의 문서" count={agreements.length} desc="문서별 현재 버전과 합의 상태예요 · 금액과 VAT는 각 문서 원본에서 확인해요 · 여기서 작성하거나 보내지 않아요" />
    <div className="ut-table-wrap"><div className="utp-table-scroll"><table className="ut-table utp-table">
      <thead><tr><th>문서</th><th>현재 버전</th><th>합의 상태</th><th>관련 요청</th><th>금액</th></tr></thead>
      <tbody>{agreements.map((doc) => <tr key={doc.id} ref={rowRef(doc.id)} tabIndex={-1} className={`clickable${memory.detail.focusId === doc.id ? ' selected' : ''}`} onClick={() => openItem('proposal', doc.id)}>
        <td><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); openItem('proposal', doc.id) }}>{doc.title}</button><small>{doc.sub}</small></td>
        <td className="nowrap">{doc.version}</td>
        <td><span className="strong">{agreementStatus(doc, execution)}</span><small>{doc.statusNote}</small></td>
        <td className="nowrap">{doc.request}</td>
        <td className="nowrap">{doc.amount}</td>
      </tr>)}</tbody>
    </table></div></div>
  </section>
}

export function BudgetTab() {
  const { route, go, update, projects, faults, retry, retrying, access, records: { work, billing } } = useProjects()
  const { openItem } = useItemNav()
  const project = projects.find((item) => item.id === route.projectId)!
  const toWork = (scope: WorkScope) => {
    update((current) => ({ ...current, detail: { ...current.detail, workView: 'all', workScope: scope, workPage: 1, focusId: undefined, origin: undefined } }))
    go({ projectId: project.id, tab: 'work', from: route.from })
  }
  if (faults.includes('work')) return <section className="ut-section utp-section"><SectionHead title="귀속별 계획과 실제" />
    <div className="ut-table-wrap"><StateBox kind="error" title="투입 기록 조회 실패" desc="계획·실제·잔여를 0으로 바꾸지 않아요. 다시 불러와 주세요." action={retrying === 'work' ? '불러오는 중…' : '다시 불러오기'} onAction={() => retry('work')} /></div></section>
  const base = work.length ? sumHours(work, 'base') : project.actualHours
  const plan = project.plannedHours
  const rows: { scope: WorkScope; sub: string; plan: string; actual: string; left: string; basis: string; basisNote: string; open: () => void }[] = [
    { scope: 'base', sub: `프로젝트 기준선 ${project.baseline}${project.ratio !== null ? ` · 계획 대비 ${project.ratio}%` : ''}`, plan: plan === null ? '미확인' : hours(plan), actual: base === null ? '기록 없음' : hours(base),
      left: plan !== null && base !== null && !project.noCompare ? hours(Math.round((plan - base) * 10) / 10) : '계산 안 함', basis: '작업 기록 전체', basisNote: project.actualNote || '', open: () => work.length ? openItem('budget', 'base') : toWork('base') },
  ]
  if (work.length) rows.push(
    { scope: 'extra', sub: '합의 기록 출처 확인 전', plan: '미확인', actual: hours(sumHours(work, 'extra')), left: '계산 안 함', basis: `작업 기록 ${work.filter((row) => row.scope === 'extra').length}건`, basisNote: '계획이 없어 잔여를 계산하지 않아요', open: () => toWork('extra') },
    { scope: 'free', sub: `결정 ${work.filter((row) => row.scope === 'free').length}건 · 계획 없음`, plan: '없음', actual: hours(sumHours(work, 'free')), left: '해당 없음', basis: `작업 기록 ${work.filter((row) => row.scope === 'free').length}건`, basisNote: '기준 범위 412h에 넣지 않아요', open: () => toWork('free') },
  )
  return <>
    <section className="ut-section utp-section">
      <SectionHead title="기준 범위 요약" desc={`기준 범위 · 계약 누적 ${yearDate(project.start)}부터 · 실제 투입은 12. 3.까지 기록 · 작업·일정과 프로젝트 목록 수익·투입과 같은 값이에요`} />
      <BaseSummary project={project} />
    </section>
    <section className="ut-section utp-section">
      <SectionHead title="귀속별 계획과 실제" count={rows.length} desc="계약 누적 · 실제 투입은 12. 3.까지 기록 · 잔여는 계획에서 실제를 뺀 값이에요 · 귀속끼리 더하지 않아요" />
      <div className="ut-table-wrap"><div className="utp-table-scroll"><table className="ut-table utp-table">
        <thead><tr><th>귀속</th><th className="num">계획</th><th className="num">실제 투입</th><th className="num">잔여</th><th>근거</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.scope} className="clickable" onClick={row.open}>
          <td><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); row.open() }}>{SCOPE_LABEL[row.scope]}</button><small>{row.sub}</small></td>
          <td className="num">{row.plan}</td><td className="num">{row.actual}</td><td className="num">{row.left}</td>
          <td><span className="strong">{row.basis}</span><small>{row.basisNote}</small></td>
        </tr>)}</tbody>
      </table></div></div>
    </section>
    <section className="ut-section utp-section" aria-label="수익과 원가">
      <SectionHead title="수익과 원가" desc={access.cost ? '원가 권한으로 보고 있어요 · 금액 원본이 확정되기 전에는 계산하지 않고 0으로 두지 않아요' : undefined} />
      {access.cost ? <div className="utp-metrics three">
        <Metric label="계약 금액" value="미확정" muted desc="계약 원본에서 확인" />
        <Metric label="투입 원가" value="미확정" muted desc="단가표 확인 전" />
        <Metric label="마진" value="계산 안 함" muted desc="금액과 원가가 확정되면 계산해요" />
      </div> : <p className="utp-origin utp-notice"><Lock size={16} strokeWidth={1.5} aria-hidden="true" />수익과 원가는 원가 권한이 있는 사람만 볼 수 있어요</p>}
    </section>
    {billing && <section className="ut-section utp-section">
      <SectionHead title="청구" count={billing.pending + billing.unpaid} desc={`기본 범위 합계 · 청구 기록 ${billing.asOf} 기준 · 금액과 VAT는 원본에서 확인해요`} />
      <div className="ut-table-wrap"><div className="utp-table-scroll"><table className="ut-table utp-table">
        <thead><tr><th>청구 대상</th><th>상태</th><th>범위</th><th>공급가·VAT</th></tr></thead>
        <tbody>{billing.rows.map((row) => <tr key={row.title}>
          <td><span className="strong">{row.title}</span><small>{row.period}</small></td>
          <td><Tag tone={row.status === '입금 완료' ? 'success' : 'warning'}>{row.status}</Tag></td><td>{row.scope}</td><td>청구 원본에서 확인</td>
        </tr>)}</tbody>
      </table></div></div>
      <p className="utp-table-foot">청구 전 {billing.pending}건 · 미입금 {billing.unpaid}건 · 추가 합의 청구는 합의가 기록된 뒤에 생겨요</p>
    </section>}
  </>
}

export function DocumentsTab() {
  const { memory, records: { documents } } = useProjects()
  const { openItem } = useItemNav()
  const rowRef = useFocusRow(memory.detail.focusId)
  if (!documents.length) return <NoData title="기준선과 문서" what="문서" />
  return <section className="ut-section utp-section">
    <SectionHead title="기준선과 문서" count={documents.length} desc="현재 적용 중인 기준과 원본 위치예요 · 판단과 산정은 각 기록 당시 버전을 따로 보관해요 · 여기서 고치지 않아요" />
    <div className="ut-table-wrap"><div className="utp-table-scroll"><table className="ut-table utp-table">
      <thead><tr><th>문서</th><th>버전</th><th>상태</th><th>쓰이는 곳</th></tr></thead>
      <tbody>{documents.map((doc) => <tr key={doc.id} ref={rowRef(doc.id)} tabIndex={-1} className={`clickable${memory.detail.focusId === doc.id ? ' selected' : ''}`} onClick={() => openItem('docs', doc.id)}>
        <td><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); openItem('docs', doc.id) }}>{doc.title}</button><small>{doc.sub}</small></td>
        <td className="nowrap">{doc.version}</td>
        <td className="nowrap">{doc.status}</td>
        <td><span className="strong">{doc.usedFor}</span><small>{doc.usedNote}</small></td>
      </tr>)}</tbody>
    </table></div></div>
  </section>
}
