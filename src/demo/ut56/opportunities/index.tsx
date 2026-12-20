/* 제안 기회 — 목록 → 상세 → 담당자 검토 → 고객 요청 연결 → 복귀.
 * 후보는 고객 요청이나 확정 매출이 아니다. 연결해도 계약·산정·견적·청구는 바뀌지 않고 고객에게 아무것도 보내지 않는다 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, CircleAlert, Info, Search, TriangleAlert, X } from 'lucide-react'
import type { UtRoute, UtScreenProps } from '../contract'
import { UtButton, UtModal, UtSelect, UtState } from '../ui'
import { mockOpportunities } from './mock'
import { ProposalView } from './proposal'
import { DECISIONS, NEEDS_REASON, STATUS_LABEL, STATUS_ORDER, STATUS_TONE, canLink, canPropose, filterOpportunities, isDecided, josa, stamp, type Decision, type Opportunity, type OpportunityRepository, type OpportunityStatus } from './model'

const repository: OpportunityRepository = mockOpportunities
const UI_KEY = 'opportunities.ui'
type Ui = { query: string; status: OpportunityStatus | 'all'; project: string; scroll: number; focus?: string }
const defaultUi: Ui = { query: '', status: 'all', project: 'all', scroll: 0 }

export function UtOpportunities(props: UtScreenProps) {
  const { route, snapshot, dispatch } = props
  const ui = { ...defaultUi, ...(snapshot.local[UI_KEY] as Partial<Ui> | undefined) }
  const setUi = (change: Partial<Ui>) => dispatch({ type: 'setLocal', key: UI_KEY, value: { ...ui, ...change } })
  const rows = repository.list(snapshot)
  const opportunity = route.opportunityId ? rows.find((row) => row.id === route.opportunityId) : undefined
  if (route.opportunityId && !opportunity) return <section className="ut-workspace"><UtState kind="error" title="제안 기회를 찾을 수 없어요"
    description={`${route.opportunityId} 후보가 없거나 볼 수 있는 권한이 없어요.`} action={<UtButton variant="secondary" onClick={() => props.navigate({ screen: 'opportunities' }, { replace: true })}>제안 기회 목록 보기</UtButton>} /></section>
  if (opportunity && route.tab === 'proposal') return <ProposalView key={opportunity.id} {...props} opportunity={opportunity} repository={repository} side={<OpportunitySide opportunity={opportunity} />} />
  return opportunity ? <OpportunityDetail key={opportunity.id} {...props} opportunity={opportunity} ui={ui} setUi={setUi} />
    : <OpportunityList {...props} rows={rows} ui={ui} setUi={setUi} />
}

type ViewProps = UtScreenProps & { ui: Ui; setUi: (change: Partial<Ui>) => void }

function OpportunityList({ snapshot, navigate, dispatch, rows, ui, setUi }: ViewProps & { rows: Opportunity[] }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const visible = filterOpportunities(rows, ui.query, ui.status, ui.project)
  const projectIds = [...new Set(rows.map((row) => row.projectId))]
  const projectName = (id: string) => snapshot.projects.find((p) => p.id === id)?.name || id
  const filtered = ui.query || ui.status !== 'all' || ui.project !== 'all'
  const clearFilters = () => setUi({ query: '', status: 'all', project: 'all' })
  const [registering, setRegistering] = useState(false)
  const registerButton = useRef<HTMLButtonElement>(null)
  const closeRegister = (createdId?: string) => {
    setRegistering(false)
    requestAnimationFrame(() => (createdId ? document.querySelector<HTMLElement>(`[data-focus-key="row:${createdId}"]`) : registerButton.current)?.focus())
  }

  // 상세에서 돌아오면 스크롤과 연 행의 초점을 되살린다
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = ui.scroll
    if (ui.focus?.startsWith('row:')) document.querySelector<HTMLElement>(`[data-focus-key="${ui.focus}"]`)?.focus()
  }, [])
  const open = (id: string) => {
    setUi({ scroll: scrollRef.current?.scrollTop || 0, focus: `row:${id}` })
    navigate({ screen: 'opportunities', opportunityId: id })
  }

  return <section className="ut-workspace" aria-label="제안 기회">
    <div className="ut-scroll" ref={scrollRef}>
      <div className="ut-page uto-page">
        <header className="ut-page-header">
          <div>
            <h1 className="ut-page-title">제안 기회</h1>
            <p className="ut-page-desc">{filtered ? `검색 결과 ${visible.length}개` : `볼 수 있는 후보 ${rows.length}개`} · 후보는 고객 요청이나 확정 매출이 아니에요 · 기준 12. 21. 11:05</p>
          </div>
          <div className="ut-page-actions">
            <button type="button" ref={registerButton} className="ut-button secondary" aria-haspopup="dialog" onClick={() => setRegistering(true)}>PM 직접 등록</button>
          </div>
        </header>
        <div className="uto-toolbar">
          <label className="uto-search">
            <Search size={20} strokeWidth={1.5} aria-hidden />
            <input value={ui.query} placeholder="기회 제목·요청 ID 검색" aria-label="기회 제목·요청 ID 검색" onChange={(e) => setUi({ query: e.target.value })} />
          </label>
          <UtSelect label="검토 상태" size="md" align="left" value={ui.status} onChange={(status) => setUi({ status })}
            options={[{ id: 'all', label: '검토 상태' }, ...STATUS_ORDER.map((id) => ({ id, label: STATUS_LABEL[id] }))]} />
          <UtSelect label="프로젝트" size="md" align="left" value={ui.project} onChange={(project) => setUi({ project })}
            options={[{ id: 'all', label: '프로젝트' }, ...projectIds.map((id) => ({ id, label: projectName(id) }))]} />
          {filtered && <UtButton variant="ghost" size="sm" onClick={clearFilters}>필터 지우기</UtButton>}
        </div>
        <div className="ut-table-wrap"><table className="ut-table uto-table">
          <colgroup><col className="c-title" /><col className="c-project" /><col className="c-evidence" /><col className="c-status" /><col className="c-amount" /><col className="c-owner" /></colgroup>
          <thead><tr><th>기회</th><th>프로젝트</th><th>발견 근거</th><th>검토 상태</th><th>금액</th><th>담당·갱신</th></tr></thead>
          <tbody>{visible.map((row) => <tr key={row.id} className="clickable" onClick={() => open(row.id)}>
            <td><button type="button" className="uto-row-title" data-focus-key={`row:${row.id}`} onClick={(e) => { e.stopPropagation(); open(row.id) }} title={row.title}>
              <span className="ut-cell-title">{row.title}</span></button>
              <span className="ut-cell-sub">{row.id} · {row.origin === 'ai' ? 'AI 후보' : 'PM 등록'}</span></td>
            <td><span className="uto-ellipsis" title={projectName(row.projectId)}>{projectName(row.projectId)}</span></td>
            <td><span className="ut-cell-title uto-ellipsis">{row.evidenceSummary}</span><span className="ut-cell-sub">{row.evidenceNote}</span></td>
            <td><span className={`ut-badge ${STATUS_TONE[row.status]}`}>{STATUS_LABEL[row.status]}</span></td>
            <td>미산정</td>
            <td><span className="ut-cell-title">{row.owner || '담당 미지정'}</span><span className="ut-cell-sub">{stamp(row.updatedAt)}{row.updatedNote ? ` · ${row.updatedNote}` : ''}</span></td>
          </tr>)}
          {!visible.length && <tr><td colSpan={6}><UtState kind="empty" title={filtered ? '조건에 맞는 후보가 없어요' : '아직 찾은 후보가 없어요'} description={filtered ? '검색어나 필터를 바꿔 보세요.' : undefined}
            action={filtered ? <UtButton variant="secondary" size="sm" onClick={clearFilters}>필터 지우기</UtButton> : undefined} /></td></tr>}
          </tbody>
        </table></div>
      </div>
    </div>
    {registering && <RegisterDrawer snapshot={snapshot} dispatch={dispatch} projectId={ui.project !== 'all' ? ui.project : rows[0]?.projectId} onClose={closeRegister} />}
  </section>
}

function RegisterDrawer({ snapshot, dispatch, projectId, onClose }: Pick<UtScreenProps, 'snapshot' | 'dispatch'> & { projectId?: string; onClose: (createdId?: string) => void }) {
  const projects = snapshot.projects.filter((p) => p.mine)
  const [form, setForm] = useState({ title: '', projectId: projectId || projects[0]?.id || '', evidence: '', relatedRequestId: '' })
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const requests = snapshot.requests.filter((r) => r.projectId === form.projectId)
  const close = () => { if (!saving) onClose() }
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('input')?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
      if (event.key !== 'Tab' || !panel.current) return
      const focusable = [...panel.current.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')]
      const first = focusable[0], last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
  const submit = async () => {
    if (saving) return
    setSaving(true); setFailed(false)
    const result = await repository.register({ ...form, relatedRequestId: form.relatedRequestId || undefined }, { snapshot, dispatch })
    setSaving(false)
    if (result.ok) onClose(result.opportunityId)
    else setFailed(result.reason === 'failed')
  }
  const set = (change: Partial<typeof form>) => setForm((current) => ({ ...current, ...change }))
  return <div className="uto-drawer-dim" onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}>
    <div ref={panel} className="uto-drawer" role="dialog" aria-modal="true" aria-labelledby="uto-register-title">
      <header>
        <div><h2 id="uto-register-title">PM 직접 등록</h2><p>직접 발견한 기회 후보를 남겨요. 검토는 담당자가 해요.</p></div>
        <button type="button" className="ut-icon-button" aria-label="닫기" disabled={saving} onClick={close}><X size={20} strokeWidth={1.5} /></button>
      </header>
      <div className="uto-drawer-body">
        {failed && <div className="uto-notice" role="alert"><TriangleAlert size={20} strokeWidth={1.5} aria-hidden />
          <div><strong>후보를 등록하지 못했어요</strong><p>적은 내용은 그대로 있어요. 다시 등록해 주세요.</p></div></div>}
        <label className="uto-field"><span>기회 제목</span>
          <input value={form.title} disabled={saving} onChange={(e) => set({ title: e.target.value })} /><small>목록과 상세에 보이는 이름이에요.</small></label>
        <label className="uto-field"><span>프로젝트</span>
          <select value={form.projectId} disabled={saving} onChange={(e) => set({ projectId: e.target.value, relatedRequestId: '' })}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="uto-field"><span>발견 근거</span>
          <textarea rows={4} value={form.evidence} disabled={saving} onChange={(e) => set({ evidence: e.target.value })} /><small>근거는 기회 상세의 근거 목록에 남아요.</small></label>
        <label className="uto-field"><span>관련 요청 (선택)</span>
          <select value={form.relatedRequestId} disabled={saving} onChange={(e) => set({ relatedRequestId: e.target.value })}>
            <option value="">선택 안 함</option>{requests.map((r) => <option key={r.id} value={r.id}>{r.id} {r.title}</option>)}</select></label>
        <div className="uto-info"><Info size={20} strokeWidth={1.5} aria-hidden /><div><strong>후보로만 등록돼요</strong><p>고객 요청이나 확정 매출이 아니에요. 금액은 근거가 생기면 산정해요.</p></div></div>
      </div>
      <footer>
        <UtButton variant="secondary" disabled={saving} onClick={close}>취소</UtButton>
        <UtButton variant="primary" disabled={!form.title.trim() || !form.evidence.trim() || saving} aria-busy={saving} onClick={() => void submit()}>{saving ? '등록 중' : failed ? '다시 등록' : '등록'}</UtButton>
      </footer>
    </div>
  </div>
}

const STATUS_NOTE: Record<OpportunityStatus, string> = {
  new: '담당자가 아직 검토하지 않았어요.',
  reviewing: '결정은 담당자가 하고, 결정해도 제안·견적은 자동으로 만들어지지 않아요.',
  adopted: '채택해도 제안·견적은 자동으로 만들어지지 않아요.',
  held: '결정은 나중에 다시 바꿀 수 있어요.',
  rejected: '결정은 나중에 다시 바꿀 수 있어요.',
}
const statusLine = (o: Opportunity) => `${!o.owner ? '아직 담당자가 없어요.'
  : `${stamp(o.updatedAt)} ${o.owner}이 ${o.status === 'reviewing' ? '검토를 시작했어요' : o.status === 'new' ? '후보로 올렸어요' : `${STATUS_LABEL[o.status]}했어요`}.`} ${STATUS_NOTE[o.status]}`


function OpportunityDetail({ route, snapshot, navigate, dispatch, back, opportunity, ui, setUi }: ViewProps & { opportunity: Opportunity }) {
  const project = snapshot.projects.find((p) => p.id === opportunity.projectId)
  const [linkOpen, setLinkOpen] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [saving, setSaving] = useState<'review' | 'link' | null>(null)
  const [error, setError] = useState<'review' | 'link' | null>(null)

  // 다른 화면에서 돌아오면 누른 줄에 초점을 둔다
  useEffect(() => {
    if (!ui.focus?.startsWith(`${opportunity.id}:`)) return
    const target = document.querySelector<HTMLElement>(`[data-focus-key="${ui.focus}"]`)
    target?.focus()
    target?.scrollIntoView({ block: 'center' })
  }, [])
  const go = (target: UtRoute, focusKey: string) => { setUi({ focus: `${opportunity.id}:${focusKey}` }); navigate(target) }

  const focusBar = () => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-focus-key="${opportunity.id}:decide"]`)?.focus())
  const saveReview = async (status: Decision, reason: string) => {
    if (saving) return
    setSaving('review'); setError(null)
    const result = await repository.review({ opportunityId: opportunity.id, status, reason }, { snapshot, dispatch })
    setSaving(null)
    if (result.ok) { setReviewOpen(false); focusBar() }
    else if (result.reason === 'failed') setError('review')
  }
  const closeReview = () => { if (!saving) { setReviewOpen(false); setError(null); focusBar() } }

  const linkable = canLink(opportunity)
  const decided = isDecided(opportunity.status)
  const proposal = repository.proposals(snapshot, opportunity.id)[0]
  const proposalButton = !opportunity.linkedRequestId && !linkable && (canPropose(opportunity) || !!proposal)
  const nextStep = opportunity.linkedRequestId ? `${opportunity.linkedRequestId}로 연결했어요 · 원문 검토는 요청 분석에서 시작해요`
    : linkable ? '고객이 요청한 내용만 요청으로 연결해요 · 견적·청구는 바뀌지 않아요'
    : !decided ? '결정은 담당자가 해요 · 결정해도 제안·견적·청구는 바뀌지 않아요'
    : opportunity.status === 'adopted' ? (proposal ? '채택했어요 · 정식 제안 초안이 있어요' : '채택했어요 · 아직 정식 제안이 없어요')
    : `${STATUS_LABEL[opportunity.status]}했어요 · ${proposal ? `정식 제안 초안 v${proposal.version}${josa(proposal.version, '은', '는')} 그대로 있어요` : '결정은 나중에 다시 바꿀 수 있어요'}`

  return <section className="ut-workspace" aria-label={`${opportunity.id} 제안 기회 상세`}>
    <div className="ut-scroll">
      <div className="ut-page uto-page">
        {route.from === 'projects' && <div className="uto-origin">
          <button type="button" className="ut-button ghost sm" onClick={back}><ChevronLeft size={16} strokeWidth={1.5} />프로젝트로 돌아가기</button>
          <span>프로젝트 기회 탭에서 열었어요 · {project?.name}</span>
        </div>}
        <nav className="ut-breadcrumb" aria-label="위치">
          <button type="button" onClick={() => navigate({ screen: 'opportunities' })}>제안 기회</button>
          <ChevronRight size={16} strokeWidth={1.5} aria-hidden /><span aria-current="page">{opportunity.id}</span>
        </nav>
        <header className="ut-page-header">
          <div>
            <h1 className="ut-page-title">{opportunity.title}</h1>
            <p className="ut-page-desc">{opportunity.id} · {opportunity.origin === 'ai' ? 'AI 후보' : 'PM 등록'} · {project?.name} · {opportunity.customer} · {opportunity.owner ? `담당 ${opportunity.owner}` : '담당 미지정'}</p>
          </div>
        </header>
        <div className="uto-columns">
          <div className="uto-main">
            <section className="uto-panel" aria-labelledby="uto-discovery">
              <div className="uto-panel-head"><h2 id="uto-discovery">발견 내용</h2></div>
              <p className="uto-body">{opportunity.discovery}</p>
              <p className="uto-note">{opportunity.analysisNote}</p>
            </section>
            <section className="uto-panel" aria-labelledby="uto-evidence">
              <div className="uto-panel-head"><h2 id="uto-evidence">근거 <span>{opportunity.evidence.length}</span></h2></div>
              <ul className="uto-rows">{opportunity.evidence.map((item, index) => <li key={item.title}>
                <div><strong>{item.title}</strong><p>{item.description}</p><span className="uto-meta"><span className="ut-badge">{item.badge}</span>{item.meta}</span></div>
                <button type="button" className="uto-text-button" data-focus-key={`${opportunity.id}:evidence-${index}`} onClick={() => go(item.target, `evidence-${index}`)}>{item.action}</button>
              </li>)}</ul>
            </section>
            <section className="uto-panel" aria-labelledby="uto-relations">
              <div className="uto-panel-head"><h2 id="uto-relations">관련 요청 · 산정 · 견적</h2><p>기회 상태와 요청·산정·견적 상태는 따로 보여요</p></div>
              <ul className="uto-rows">{opportunity.relations.map((item, index) => <li key={`${item.badge}-${index}`}>
                <div><strong>{item.title}</strong><p>{item.description}</p><span className="uto-meta"><span className="ut-badge">{item.badge}</span></span></div>
                {item.action && <button type="button" className="uto-text-button" data-focus-key={`${opportunity.id}:relation-${index}`} onClick={() => go(item.action!.target, `relation-${index}`)}>{item.action.label}</button>}
              </li>)}</ul>
            </section>
          </div>
          <aside className="uto-side"><OpportunitySide opportunity={opportunity} /></aside>
        </div>
      </div>
    </div>
    <div className="ut-action-bar uto-bar">
      <div className="uto-bar-target"><span>제안 기회</span><strong>{opportunity.id} {opportunity.title}</strong></div>
      <p className="uto-bar-next" role="status">{nextStep}</p>
      <UtButton variant={decided ? 'secondary' : 'primary'} className="uto-bar-button" data-focus-key={`${opportunity.id}:decide`} onClick={() => setReviewOpen(true)}>
        {decided ? '결정 바꾸기' : '검토 결정'}</UtButton>
      {opportunity.linkedRequestId
        ? <UtButton variant="primary" className="uto-bar-button" onClick={() => go({ screen: 'requests', requestId: opportunity.linkedRequestId, from: 'opportunities' }, 'bar')}
          data-focus-key={`${opportunity.id}:bar`}>{opportunity.linkedRequestId} 열기</UtButton>
        : linkable ? <UtButton variant="primary" className="uto-bar-button" onClick={() => setLinkOpen(true)}>고객 요청으로 연결</UtButton>
        : proposalButton && <UtButton variant="primary" className="uto-bar-button" data-focus-key={`${opportunity.id}:proposal`}
          onClick={() => go({ screen: 'opportunities', opportunityId: opportunity.id, tab: 'proposal', from: route.from }, 'proposal')}>{proposal ? '정식 제안 보기' : '정식 제안 만들기'}</UtButton>}
    </div>

    {reviewOpen && <ReviewDialog opportunity={opportunity} proposalVersion={proposal?.version} saving={saving === 'review'} failed={error === 'review'} onClose={closeReview} onSubmit={saveReview} />}

    {linkOpen && <LinkDialog opportunity={opportunity} saving={saving === 'link'} failed={error === 'link'}
      onClose={() => { if (!saving) { setLinkOpen(false); setError(null) } }}
      onSubmit={async (title) => {
        if (saving) return
        setSaving('link'); setError(null)
        const result = await repository.linkRequest({ opportunityId: opportunity.id, title }, { snapshot, dispatch })
        setSaving(null)
        if (result.ok) { setLinkOpen(false); requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-focus-key="${opportunity.id}:bar"]`)?.focus()) }
        else setError('link')
      }} />}
  </section>
}

function OpportunitySide({ opportunity }: { opportunity: Opportunity }) {
  return <>
    <section className="uto-panel" aria-labelledby="uto-review">
      <div className="uto-panel-head">
        <h2 id="uto-review">검토</h2>
      </div>
      <span className={`ut-badge uto-badge-md ${STATUS_TONE[opportunity.status]}`}>{STATUS_LABEL[opportunity.status]}</span>
      <p className="uto-small">{statusLine(opportunity)}</p>
      <div className="uto-checks">
        <strong>담당자가 확인할 내용</strong>
        <ul>{opportunity.checks.map((check) => <li key={check}>{check}</li>)}</ul>
      </div>
    </section>
    <section className="uto-panel" aria-labelledby="uto-history">
      <div className="uto-panel-head"><h2 id="uto-history">상태 이력 <span>{opportunity.history.length}</span></h2></div>
      <ol className="uto-history">{opportunity.history.map((event, index) => <li key={`${event.at}-${index}`}>{stamp(event.at)} · {event.label}</li>)}</ol>
    </section>
  </>
}

function ReviewDialog({ opportunity, proposalVersion, saving, failed, onClose, onSubmit }: { opportunity: Opportunity; proposalVersion?: number; saving: boolean; failed: boolean; onClose: () => void; onSubmit: (status: Decision, reason: string) => void }) {
  const [status, setStatus] = useState<Decision>()
  const [reason, setReason] = useState('')
  const reasonMissing = !!status && NEEDS_REASON.includes(status) && !reason.trim()
  return <UtModal title="검토 결과를 정할까요?" width={560} onClose={onClose}
    footer={<>
      <UtButton variant="secondary" disabled={saving} onClick={onClose}>취소</UtButton>
      <UtButton variant="primary" disabled={!status || reasonMissing || saving} aria-busy={saving} onClick={() => status && onSubmit(status, reason)}>
        {saving ? '저장 중' : failed ? '다시 저장' : '결정 저장'}</UtButton>
    </>}>
    <p className="uto-dialog-sub">결정은 담당자가 해요. AI 분석은 근거일 뿐 결정이 아니에요.</p>
    {failed && <div className="uto-notice" role="alert"><TriangleAlert size={20} strokeWidth={1.5} aria-hidden />
      <div><strong>결정을 저장하지 못했어요</strong><p>고른 결과와 이유는 그대로 있어요. 상태는 바뀌지 않았어요. 다시 저장해 주세요.</p></div></div>}
    <dl className="uto-dl"><dt>기회</dt><dd>{opportunity.id} {opportunity.title} · {STATUS_LABEL[opportunity.status]}</dd></dl>
    {proposalVersion && <div className="uto-info uto-dialog-info"><Info size={20} strokeWidth={1.5} aria-hidden />
      <div><strong>정식 제안 초안 v{proposalVersion}{josa(proposalVersion, '이', '가')} 있어요</strong><p>결정을 바꿔도 초안은 그대로 남아요.</p></div></div>}
    <fieldset className="uto-radios" disabled={saving}>
      <legend>결정</legend>
      {DECISIONS.map((option) => <label key={option.id}>
        <input type="radio" name="uto-decision" value={option.id} checked={status === option.id} onChange={() => setStatus(option.id)} />
        <span><strong>{STATUS_LABEL[option.id]}</strong><small>{option.description}</small></span>
      </label>)}
    </fieldset>
    <label className="uto-field">
      <span>결정 이유</span>
      <textarea rows={4} value={reason} disabled={saving} placeholder="보류·기각은 이유를 꼭 적어요. 채택은 선택이에요." onChange={(e) => setReason(e.target.value)} aria-invalid={reasonMissing || undefined} />
      <small>{reasonMissing ? `${STATUS_LABEL[status!]}은 이유를 적어야 저장할 수 있어요.` : '이유는 상태 이력에 남아요.'}</small>
    </label>
    <div className="uto-unchanged"><strong>바뀌지 않는 것</strong><p>제안 · 견적 · 청구는 그대로예요. 고객에게 아무것도 보내지 않아요. 결정은 나중에 다시 바꿀 수 있어요.</p></div>
  </UtModal>
}

function LinkDialog({ opportunity, saving, failed, onClose, onSubmit }: { opportunity: Opportunity; saving: boolean; failed: boolean; onClose: () => void; onSubmit: (title: string) => void }) {
  const [title, setTitle] = useState(opportunity.suggestedRequestTitle || opportunity.title)
  const [confirmed, setConfirmed] = useState(false)
  const interest = opportunity.customerInterest!
  return <UtModal title="고객 요청으로 연결할까요?" width={560} onClose={onClose}
    footer={<>
      <UtButton variant="secondary" disabled={saving} onClick={onClose}>취소</UtButton>
      <UtButton variant="primary" disabled={!confirmed || !title.trim() || saving} aria-busy={saving} onClick={() => onSubmit(title)}>{saving ? '등록 중' : failed ? '다시 시도' : '등록하고 연결'}</UtButton>
    </>}>
    <p className="uto-dialog-sub">고객이 실제로 요청한 내용만 요청으로 등록해요. AI는 요청을 만들지 않아요.</p>
    <dl className="uto-dl"><dt>기회</dt><dd>{opportunity.id} {opportunity.title} · {STATUS_LABEL[opportunity.status]}</dd></dl>
    <label className="uto-field">
      <span>요청 제목</span>
      <input value={title} onChange={(e) => setTitle(e.target.value)} disabled={saving} />
      <small>고객이 쓴 말에 가깝게 적어요. 요청 번호는 저장하면 정해져요.</small>
    </label>
    <label className="uto-confirm">
      <input type="checkbox" checked={confirmed} disabled={saving} onChange={(e) => setConfirmed(e.target.checked)} />
      <span><strong>고객 요청을 확인했어요</strong><small>출처 · {interest.source} ({stamp(interest.at)})</small></span>
    </label>
    <div className="uto-unchanged"><strong>바뀌지 않는 것</strong><p>계약 · 산정 · 견적 · 청구는 그대로예요. 고객에게 아무것도 보내지 않아요. 등록한 요청은 요청 분석에서 원문 검토부터 시작해요.</p></div>
    {failed && <p className="uto-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />요청을 등록하지 못했어요. 적은 내용은 그대로 있어요. 다시 시도해 주세요.</p>}
  </UtModal>
}
