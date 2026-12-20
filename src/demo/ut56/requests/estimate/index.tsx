/* 산정 → 견적 검토 → 견적 초안 → 합의 결과 기록. 버전은 저장할 때마다 새로 생기고 이전 버전은 이력에 남는다.
 * 견적은 고객에게 보내지 않고, 합의 기록은 청구를 만들지 않는다 */
import { useCallback, useState } from 'react'
import { Check } from 'lucide-react'
import type { UtAgreementResult, UtRoute, UtScreenProps } from '../../contract'
import { UtButton, UtModal, UtState } from '../../ui'
import { newEventId } from '../actions'
import { mockEstimates } from './mock'
import { DeliveryDrawer } from './delivery'
import { ApprovalRequestDialog, ApproveDialog, Bar, Header, Notice, Section } from './parts'
import { ScheduleDrawer, VersionDrawer, compareEstimates, compareQuotes, estimateEntries, quoteEntries } from './versions'
import { AGREEMENT_RESULTS, UT_APPROVER, approvalOf, assumptions, clock, docVersion, josa, latest, needsNote, quoteDocId, stamp, totalHours, undecided, type EstimateCase, type DeliveryInput, type EstimateRepository, type EstimateTab, type QuoteFields, type QuoteVersion, type WorkRow } from './model'

const repository: EstimateRepository = mockEstimates
/** 진행자가 켜면 승인 권한자(박도윤 팀장) 화면으로 본다 */
const APPROVER_FLAG = 'facilitator.quoteApprover'

type ViewProps = UtScreenProps & { data: EstimateCase; go: (tab: EstimateTab) => void; open: (target: UtRoute) => void }

export function UtEstimate(props: UtScreenProps & { tab: EstimateTab }) {
  const { route, snapshot, navigate, tab } = props
  const data = route.requestId && route.itemId ? repository.load(snapshot, route.requestId, route.itemId) : null
  if (!data) return <section className="ut-workspace">
    <UtState kind="error" title="산정을 찾을 수 없어요" description={`${route.requestId || ''} ${route.itemId || ''}에 저장된 산정이 없거나 볼 수 있는 권한이 없어요.`}
      action={<UtButton variant="secondary" onClick={() => navigate({ screen: 'requests', requestId: route.requestId, itemId: route.itemId })}>판단 기록으로 돌아가기</UtButton>} />
  </section>
  const view: ViewProps = { ...props, data, go: (next) => navigate({ ...route, tab: next }), open: (target) => navigate(target) }
  return tab === 'estimate' ? <EstimateView {...view} />
    : tab === 'review' ? <ReviewView {...view} />
    : <QuoteView key={`q${latest(data.quotes).version}`} {...view} />
}

/* 공통 조각 */
function Rows({ rows, open }: { rows: { label: string; value: string; link?: { label: string; target: UtRoute } }[]; open: (target: UtRoute) => void }) {
  return <dl className="ute-rows">{rows.map((row) => <div key={row.label}>
    <dt>{row.label}</dt><dd>{row.value}</dd>
    {row.link && <button type="button" className="ute-text-button" onClick={() => open(row.link!.target)}>{row.link.label}</button>}
  </div>)}</dl>
}
function Targets({ data, mode }: { data: EstimateCase; mode: 'estimate' | 'review' }) {
  const estimate = latest(data.estimates)
  return <ul className="ute-targets">{data.targets.map((t) => <li key={t.id} className={t.included ? 'selected' : 'disabled'} aria-disabled={!t.included || undefined}>
    <span className="ute-check" aria-hidden>{t.included && <Check size={14} strokeWidth={2} />}</span>
    <div>
      <strong>{t.id} {t.title}</strong>
      <span className={`ut-badge ${mode === 'review' && t.included ? 'success' : t.tone}`}>{mode === 'review' && t.included ? `포함 · 초안 v${estimate.version}` : t.badge}</span>
      {t.included ? mode === 'review' && <small>조건 확정 · 합계 {totalHours(estimate.work)}h</small>
        : <small>{t.reason} {mode === 'review' ? '견적에 넣지 않아요' : '산정 제외'}</small>}
    </div>
  </li>)}</ul>
}
function WorkTable({ work, edit, onChange }: { work: WorkRow[]; edit?: boolean; onChange?: (id: string, patch: Partial<WorkRow>) => void }) {
  return <div className="ut-table-wrap"><table className="ut-table ute-table">
    <thead><tr><th className="c-work">작업</th><th className="c-role">역할</th><th className="c-hours num">시간</th><th className="c-tag">근거</th></tr></thead>
    <tbody>{work.map((row) => <tr key={row.id}>
      <td><span className="ut-cell-title">{row.title}</span>
        {edit ? <textarea className="ute-input" rows={2} aria-label={`${row.title} 근거`} value={row.note} onChange={(e) => onChange?.(row.id, { note: e.target.value })} />
          : <span className="ut-cell-sub">{row.note}</span>}</td>
      <td>{row.role}</td>
      <td className="num">{edit ? <input className="ute-input ute-hours" inputMode="numeric" aria-label={`${row.title} 시간`} value={row.hours ?? ''}
        onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); onChange?.(row.id, { hours: v ? Number(v) : null }) }} /> : row.hours === null ? '미정' : `${row.hours}h`}</td>
      <td><span className={`ut-badge ${row.assumption ? 'warning' : 'success'}`}>{row.assumption ? '가정' : '조건 확인됨'}</span></td>
    </tr>)}</tbody>
  </table></div>
}
function DiscardDialog({ text, onKeep, onDiscard }: { text: string; onKeep: () => void; onDiscard: () => void }) {
  return <UtModal title="편집을 끝낼까요?" onClose={onKeep} footer={<>
    <UtButton variant="secondary" onClick={onKeep}>계속 편집</UtButton>
    <UtButton variant="danger" onClick={onDiscard}>끝내기</UtButton>
  </>}><p>{text}</p></UtModal>
}

/* 산정 (보기 · 편집) */
function EstimateView({ data, snapshot, dispatch, go, open }: ViewProps) {
  const head = latest(data.estimates)
  const [draft, setDraft] = useState<WorkRow[] | null>(null)
  const [base, setBase] = useState(head.version)
  const estimate = draft ? data.estimates.find((e) => e.version === base) || head : head
  const v = estimate.version
  const next = head.version + 1
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [leaving, setLeaving] = useState<null | (() => void)>(null)
  const edited = (rows: WorkRow[]) => rows.filter((row, i) => row.note !== estimate.work[i].note || row.hours !== estimate.work[i].hours)
  const changed = draft ? edited(draft).length : 0
  const work = draft || estimate.work
  const itemLabel = `${data.itemId} ${data.itemTitle}`
  const startEdit = () => { setBase(head.version); setConflict(false); setDraft(head.work.map((row) => ({ ...row }))) }
  const endEdit = () => { setDraft(null); setFailed(false); setConflict(false) }
  const guard = (then: () => void) => () => { if (draft && changed) setLeaving(() => then); else { endEdit(); then() } }
  const save = async (rows = draft, from = base) => {
    if (!rows || saving) return
    setSaving(true); setFailed(false)
    const result = await repository.saveEstimate({ requestId: data.requestId, itemId: data.itemId, work: rows, baseVersion: from }, { snapshot, dispatch })
    setSaving(false)
    if (result.ok) endEdit()
    else if (result.conflict) { setConflict(true); document.querySelector('.ute-page')?.parentElement?.scrollTo({ top: 0 }) }
    else setFailed(true)
  }
  // 최신 버전 위에 내가 고친 작업만 다시 얹는다. 다른 곳에서 고친 작업은 덮어쓰지 않는다
  const rebase = () => {
    if (!draft) return
    const mine = edited(draft).map((row) => row.id)
    const rows = head.work.map((row) => mine.includes(row.id) ? { ...draft.find((d) => d.id === row.id)! } : { ...row })
    setDraft(rows); setBase(head.version); setConflict(false)
    void save(rows, head.version)
  }
  const [compareOpen, setCompareOpen] = useState(false)
  const back = guard(() => open({ screen: 'requests', requestId: data.requestId, itemId: data.itemId }))
  const keepEditing = useCallback(() => setLeaving(null), [])
  const [versionsOpen, setVersionsOpen] = useState(false)
  const closeVersions = useCallback(() => setVersionsOpen(false), [])
  const closeCompare = useCallback(() => setCompareOpen(false), [])
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const closeSchedule = useCallback(() => setScheduleOpen(false), [])

  return <>
    <section className="ut-workspace" aria-label={`${itemLabel} 산정`}>
      <div className="ut-scroll"><div className="ut-page ute-page">
        {draft && conflict && <Notice tone="warning" role="alert" title="먼저 저장된 버전이 있어요">다른 곳에서 {stamp(head.savedAt)}에 초안 v{head.version}가 먼저 저장됐어요({head.by}). 내가 고친 작업 {changed}건은 그대로 있어요. 최신 v{head.version}와 비교한 뒤 v{head.version}를 바탕으로 다시 저장해요. 덮어쓰지 않아요.</Notice>}
        <Header backLabel={`판단 기록으로 돌아가기 (${data.itemId})`} onBack={back} title={`${itemLabel} · 산정`}
          badge={draft ? `초안 v${v} · 편집 중` : `초안 v${v}`}
          meta={draft ? `초안 v${v}를 고치고 있어요. 저장하면 초안 v${next}가 생기고, 초안 v${v}는 이력에 그대로 남아요.`
            : `초안 v${v} · ${stamp(estimate.savedAt)} 저장 · ${estimate.by} · ${v > 2 ? `초안 v1${Array.from({ length: v - 2 }, (_, i) => ` · v${i + 2}`).join('')}은` : '초안 v1은'} 저장 이력에 남아요. 보기 상태예요.`}
          action={!draft && <UtButton variant="secondary" onClick={startEdit}>편집</UtButton>} />
        {failed && <Notice tone="danger" role="alert" title={`초안 v${next}를 저장하지 못했어요`}>고친 작업 근거와 조건은 그대로 있어요. 연결을 확인한 뒤 다시 저장해요. 초안 v{v}는 바뀌지 않았어요.</Notice>}
        <div className="ute-columns">
          <Section id="ute-targets" title="산정 대상" desc="추가 비용 협의로 확정한 항목만 고를 수 있어요. 고른 항목만 견적 후보로 묶고, 전체를 자동으로 넣지 않아요.">
            <Targets data={data} mode="estimate" />
          </Section>
          <div className="ute-main">
            <Section id="ute-basis" title="판단과 근거" desc="판단 당시 버전이에요. 여기서는 고칠 수 없고, 출처를 열어 확인해요.">
              <div className="ute-panel"><p className="ute-summary">{data.basisSummary}</p><Rows rows={data.basis} open={open} /></div>
            </Section>
            <Section id="ute-conditions" title="적용 조건" desc="정해지지 않은 값은 0으로 계산하지 않아요. 확인해서 정하면 값을 넣고 새 버전으로 저장해요.">
              {draft ? <Notice tone="info" title={`조건은 초안 v${v} 그대로예요`}>{changed ? `이번 편집에서는 작업 ${changed}건을 고쳤어요. 저장하기 전에는 초안 v${v} 값이 그대로예요.` : '아직 고친 내용이 없어요. 고친 내용이 생기면 저장할 수 있어요.'}</Notice>
                : <Notice tone="positive" title="산정 조건이 모두 정해졌어요">집계 기간과 자동 재시도 포함 여부가 정해져 견적 검토로 넘길 수 있어요.</Notice>}
              <dl className="ute-conditions">{data.conditions.map((c) => <div key={c.label}><dt>{c.label}</dt><dd><strong>{c.value}</strong><small>{c.source}</small></dd></div>)}</dl>
            </Section>
            <Section id="ute-work" title="작업시간" desc="작업마다 역할, 시간, 근거를 적어요. 시간이 정해지지 않은 작업은 합계에 넣지 않아요.">
              <WorkTable work={work} edit={!!draft && !saving} onChange={(id, patch) => setDraft((rows) => rows && rows.map((row) => row.id === id ? { ...row, ...patch } : row))} />
              <p className="ute-note">합계 {totalHours(work)}h · 미정 {undecided(work)}건 · 가정 {assumptions(work).length}건은 견적 검토 때 함께 보이고, 확인되면 적용 조건으로 옮겨요.</p>
            </Section>
            <Section id="ute-result" title="산정 결과">
              <div className="ute-panel"><strong className="ute-total">{totalHours(work)}h · 미정 {undecided(work)}건</strong>
                <p className="ute-small">금액은 계산 기준(통화, VAT, 산식)이 정해진 뒤 보여요.</p>
                {!draft && <p className="ute-small">초안 v{v} · {stamp(estimate.savedAt)} 저장 · {estimate.by} · {data.itemId} 판단 v1에 연결됨</p>}</div>
            </Section>
          </div>
        </div>
      </div></div>
      {draft && conflict ? <Bar label="산정 대상" target={itemLabel} next={`먼저 저장된 초안 v${head.version}가 있어요 · 내가 고친 작업 ${changed}건은 그대로예요 · 덮어쓰지 않아요`}>
        <UtButton variant="secondary" disabled={saving} onClick={guard(() => undefined)}>편집 끝내기</UtButton>
        <UtButton variant="secondary" disabled={saving} aria-haspopup="dialog" onClick={() => setCompareOpen(true)}>최신 v{head.version}와 비교</UtButton>
        <UtButton variant="primary" disabled={saving} aria-busy={saving} onClick={rebase}>{saving ? '저장 중' : `v${head.version} 바탕으로 다시 저장`}</UtButton>
      </Bar>
        : draft ? <Bar label="산정 대상" target={itemLabel} next={changed ? `편집 중이에요 · 작업 ${changed}건 수정 · 저장하면 초안 v${next}가 생겨요` : '편집 중이에요 · 아직 고친 내용이 없어요'}>
        <UtButton variant="secondary" disabled={saving} onClick={guard(() => undefined)}>끝내기</UtButton>
        <UtButton variant="primary" disabled={!changed || saving} aria-busy={saving} onClick={() => void save()}>{saving ? '저장 중' : failed ? '다시 저장' : `초안 v${next}로 저장`}</UtButton>
      </Bar>
        : <Bar label="산정 대상" target={itemLabel} next={v > 2 ? `초안 v${v}를 저장했어요 · 넘기면 견적 검토가 초안 v${v}를 참조해요` : `조건이 모두 정해졌어요 · 넘기면 견적 검토가 초안 v${v}를 참조해요`}>
          <UtButton variant="secondary" aria-haspopup="dialog" onClick={() => setVersionsOpen(true)}>버전 기록</UtButton>
          <UtButton variant="secondary" aria-haspopup="dialog" onClick={() => setScheduleOpen(true)}>일정 보기</UtButton>
          <UtButton variant="primary" onClick={() => go('review')}>견적 검토로 넘기기</UtButton>
        </Bar>}
    </section>
    {scheduleOpen && <ScheduleDrawer data={data} version={head} onClose={closeSchedule} />}
    {(versionsOpen || compareOpen) && <VersionDrawer title="산정 버전 기록" prefix="초안 v" onClose={compareOpen ? closeCompare : closeVersions} initial={compareOpen ? [base, head.version] : undefined}
      desc={`${data.itemId} 산정 · 저장한 버전만 보여요 · 새 버전을 저장해도 이전 버전은 남아요`} entries={estimateEntries(data)}
      note={{ title: '버전을 되돌리지 않아요', text: '이전 버전으로 바꾸려면 그 내용으로 새 버전을 저장해요. 견적과 합의는 각자 참조한 버전에 고정돼요.' }}
      compare={(from, to) => compareEstimates(data, from, to)} />}
    {leaving && <DiscardDialog text={`끝내면 고친 작업 ${changed}건이 사라지고 초안 v${v}가 그대로 남아요. 계속 편집하면 고친 내용이 그대로 있어요.`}
      onKeep={keepEditing} onDiscard={() => { const then = leaving; setLeaving(null); endEdit(); then() }} />}
  </>
}

/* 견적 검토 */
function ReviewView({ data, snapshot, dispatch, go, open }: ViewProps) {
  const estimate = latest(data.estimates)
  const quote = latest(data.quotes)
  const v = estimate.version
  const startedAt = v === 2 ? data.review.startedAt : estimate.savedAt
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const itemLabel = `${data.itemId} ${data.itemTitle}`
  const excluded = data.targets.filter((t) => !t.included)
  const save = async () => {
    if (saving) return
    setSaving(true); setFailed(false)
    const result = await repository.saveReview({ requestId: data.requestId, itemId: data.itemId }, { snapshot, dispatch })
    setSaving(false)
    if (!result.ok) setFailed(true)
  }
  return <section className="ut-workspace" aria-label={`${itemLabel} 견적 검토`}>
    <div className="ut-scroll"><div className="ut-page ute-page">
      <Header backLabel={`산정으로 돌아가기 (${data.itemId} 초안 v${v})`} onBack={() => go('estimate')} title={`추가 비용 협의 견적 검토 · ${data.itemId}`} badge="내부 검토 중"
        meta={`${data.requestId} ${data.requestTitle} · ${data.itemId} 산정 초안 v${v} (${stamp(estimate.savedAt)})에서 넘어왔어요 · ${stamp(startedAt)} 검토 시작`} />
      {failed && <Notice tone="danger" role="alert" title="검토 상태를 저장하지 못했어요">검토 범위와 근거는 그대로 있어요. 연결을 확인한 뒤 다시 저장해요.</Notice>}
      <div className="ute-columns">
        <Section id="ute-scope" title="검토 범위" desc="이번 검토에 넣은 항목과 빠진 이유예요. 판단에서 정한 범위를 그대로 써요.">
          <Targets data={data} mode="review" />
        </Section>
        <div className="ute-main">
          <Section id="ute-basis" title={`근거 (산정 초안 v${v}에서 가져옴)`} desc="산정에 저장된 값이에요. 여기서는 고칠 수 없고, 바꾸려면 산정에서 새 버전을 저장해요.">
            <div className="ute-panel"><p className="ute-summary">{data.itemId}만 검토해요. {excluded.map((t) => `${t.id}는 ${t.badge.replace('확정 · ', '')}`).join(', ')}이라 이번 견적에서 빠졌어요.</p>
              <Rows open={open} rows={[
                { label: '판단', value: `${data.itemId} 판단 v1 · 12. 20. 12:46 · 추가 비용 협의 · 김하늘 PM`, link: data.basis[0].link },
                { label: '산정', value: `${data.itemId} 산정 초안 v${v} · ${stamp(estimate.savedAt)} 저장 · 이 검토에 고정`, link: { label: '산정 열기', target: { screen: 'requests', requestId: data.requestId, itemId: data.itemId, tab: 'estimate' } } },
                { label: '적용 조건', value: '집계 기간 결제 주기 1회 · 자동 재시도 포함 안 함 · SMS' },
                { label: '가정', value: '기존 SMS 발송 모듈과 발송 이력 화면을 그대로 써요' },
              ]} /></div>
          </Section>
          <Section id="ute-work" title={`포함 작업 (산정 초안 v${v} 기준)`} desc={`시간은 산정 초안 v${v}에 저장된 값이에요. 고치려면 산정에서 새 버전을 저장해요.`}>
            <WorkTable work={estimate.work} />
            <p className="ute-note">합계 {totalHours(estimate.work)}h · {data.itemId}만 · 가정 {assumptions(estimate.work).length}건({assumptions(estimate.work).map((row) => `${row.title} ${row.hours ?? '미정'}${row.hours === null ? '' : 'h'}`).join(', ')})은 고객 확인 전 전제예요.</p>
          </Section>
          <Section id="ute-amount" title="금액">
            <div className="ute-panel"><strong className="ute-total">대외 금액 · 계산 전</strong>
              <p className="ute-small">통화, VAT, 산식이 정해지지 않아 아직 계산하지 않았어요. 이 계정은 대외 금액만 볼 수 있고, 내부 원가와 마진은 보이지 않아요.</p></div>
            <p className="ute-note">내부 검토 중 · {stamp(startedAt)} 시작{data.review.savedAt ? ` · ${clock(data.review.savedAt)} 저장` : ''} · 김하늘 PM</p>
          </Section>
        </div>
      </div>
    </div></div>
    <Bar label="견적 검토" target={itemLabel} next={data.review.savedAt ? `검토 중으로 저장했어요 · ${clock(data.review.savedAt)} · 고객 전달, 합의, 청구는 생기지 않아요` : '검토 단계에서는 고객 전달, 합의, 청구가 생기지 않아요'}>
      <UtButton variant="secondary" disabled={saving} aria-busy={saving} onClick={save}>{saving ? '저장 중' : failed ? '다시 저장' : '검토 중으로 저장'}</UtButton>
      <UtButton variant="primary" disabled={saving} onClick={() => go('quote')}>견적 초안 v{quote.version} 보기</UtButton>
    </Bar>
  </section>
}

/* 견적 초안 (보기 · 편집 · 합의 결과 기록) */
const QUOTE_FIELDS: { id: keyof QuoteFields; label: string; required?: boolean; rows?: number }[] = [
  { id: 'title', label: '견적 제목', required: true },
  { id: 'scope', label: '범위', required: true, rows: 4 },
  { id: 'conditions', label: '조건', rows: 4 },
  { id: 'exclusions', label: '제외 사항', rows: 3 },
]
const pickFields = (q: QuoteVersion): QuoteFields => ({ title: q.title, scope: q.scope, conditions: q.conditions, exclusions: q.exclusions })

function QuoteView({ data, snapshot, dispatch, go, open }: ViewProps) {
  const quote = latest(data.quotes)
  const q = quote.version
  const record = data.agreement
  const recordVersion = record && docVersion(record.docId)
  const target = data.quotes.find((row) => row.version === data.agreementVersion) || quote
  const itemLabel = `${data.itemId} ${data.itemTitle}`
  const [draft, setDraft] = useState<QuoteFields | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [recording, setRecording] = useState(false)
  const [recordSaving, setRecordSaving] = useState(false)
  const [recordFailed, setRecordFailed] = useState(false)
  const [eventId, setEventId] = useState(newEventId)
  const fields = draft || pickFields(quote)
  const changed = draft ? QUOTE_FIELDS.filter((f) => draft[f.id] !== quote[f.id]) : []
  const missing = QUOTE_FIELDS.some((f) => f.required && !fields[f.id].trim())
  const discard = () => { setDraft(null); setFailed(false); setLeaving(false) }
  const save = async () => {
    if (!draft || saving || missing) return
    setSaving(true); setFailed(false)
    const result = await repository.saveQuote({ requestId: data.requestId, itemId: data.itemId, fields: draft }, { snapshot, dispatch })
    setSaving(false)
    if (!result.ok) setFailed(true)
  }
  const closeRecord = useCallback(() => { if (!recordSaving) { setRecording(false); setRecordFailed(false) } }, [recordSaving])
  const submitRecord = async (result: UtAgreementResult, evidence: string, note: string) => {
    if (recordSaving) return
    setRecordSaving(true); setRecordFailed(false)
    const saved = await repository.recordAgreement({ docId: quoteDocId(data.requestId, target.version), projectId: data.projectId, result, evidence, note: note.trim() || undefined, eventId }, { snapshot, dispatch })
    setRecordSaving(false)
    if (saved.ok) { setRecording(false); setEventId(newEventId()) } else setRecordFailed(true)
  }
  const keepEditing = useCallback(() => setLeaving(false), [])
  const [versionsOpen, setVersionsOpen] = useState(false)
  const closeVersions = useCallback(() => setVersionsOpen(false), [])
  const [estimateCompare, setEstimateCompare] = useState(false)
  const closeEstimateCompare = useCallback(() => setEstimateCompare(false), [])
  const headEstimate = latest(data.estimates)
  const usedEstimate = data.estimates.find((e) => e.version === quote.estimateVersion) || headEstimate
  const stale = headEstimate.version > quote.estimateVersion
  const deliveries = data.deliveries.filter((d) => d.quoteVersion === q)
  const [delivering, setDelivering] = useState(false)
  const [deliverSaving, setDeliverSaving] = useState(false)
  const [deliverFailed, setDeliverFailed] = useState(false)
  const closeDelivery = useCallback(() => { if (!deliverSaving) { setDelivering(false); setDeliverFailed(false) } }, [deliverSaving])
  const submitDelivery = async (input: DeliveryInput) => {
    if (deliverSaving) return
    setDeliverSaving(true); setDeliverFailed(false)
    const saved = await repository.recordDelivery({ requestId: data.requestId, itemId: data.itemId, ...input }, { snapshot, dispatch })
    setDeliverSaving(false)
    if (saved.ok) setDelivering(false); else setDeliverFailed(true)
  }
  const approval = approvalOf(data, q)
  const approverView = snapshot.local[APPROVER_FLAG] === true
  const [approving, setApproving] = useState<'request' | 'approve' | null>(null)
  const [approvalSaving, setApprovalSaving] = useState(false)
  const [approvalFailed, setApprovalFailed] = useState('')
  const closeApproval = useCallback(() => { if (!approvalSaving) { setApproving(null); setApprovalFailed('') } }, [approvalSaving])
  const submitApproval = async (run: () => Promise<{ ok: boolean }>) => {
    if (approvalSaving) return
    setApprovalSaving(true); setApprovalFailed('')
    const saved = await run()
    setApprovalSaving(false)
    if (saved.ok) setApproving(null); else setApprovalFailed('연결을 확인하고 다시 시도해 주세요. 견적은 바뀌지 않았어요.')
  }
  const amount = quote.amount != null ? `${quote.amount.toLocaleString('ko-KR')}원` : null
  const versionsButton = <UtButton variant="secondary" aria-haspopup="dialog" onClick={() => setVersionsOpen(true)}>버전 기록</UtButton>
  const recordedNotice = record && <Notice tone={record.result === '합의' ? 'positive' : 'info'} role="status" title={`${record.result}${record.result === '거절' ? '을' : '를'} 기록했어요 · ${stamp(record.at)} · 김하늘 PM${recordVersion !== q ? ` · 견적 v${recordVersion}` : ''}`}>
    근거: {record.evidence}{record.note ? ` · 메모: ${record.note}` : ''} · 청구는 만들지 않았고 고객에게 보내지 않았어요.</Notice>

  return <>
    <section className="ut-workspace" aria-label={`${itemLabel} 견적 초안`}>
      <div className="ut-scroll"><div className="ut-page ute-page ute-quote">
        {!draft && recordedNotice}
        {!draft && stale && <Notice tone="warning" role="status" title="견적 재검토가 필요해요"
          actions={<>
            <UtButton variant="secondary" size="sm" aria-haspopup="dialog" onClick={() => setEstimateCompare(true)}>산정 v{usedEstimate.version}{josa(usedEstimate.version, '과', '와')} v{headEstimate.version} 비교</UtButton>
            <UtButton variant="secondary" size="sm" onClick={() => go('review')}>새 산정으로 다시 검토</UtButton>
          </>}>
          이 견적 v{q}는 {data.itemId} 산정 초안 v{usedEstimate.version}({stamp(usedEstimate.savedAt)})를 참조해요. 더 새 산정 초안 v{headEstimate.version}({stamp(headEstimate.savedAt)})가 있어 작업 근거가 달라졌어요. 견적 v{q}는 그대로이고, 다시 검토하면 새 견적 검토가 시작돼요.</Notice>}
        {!draft && deliveries[0] && <Notice tone="info" role="status" title={`고객 전달을 기록했어요 · 견적 v${q}`}>
          {deliveries[0].method} · {deliveries[0].to} · {deliveries[0].at}{deliveries[0].note ? ` · 메모: ${deliveries[0].note}` : ''} · Ziper는 보내지 않았고, 합의는 따로 기록해요.</Notice>}
        <Header backLabel="견적 검토로 돌아가기" onBack={() => draft && changed.length ? setLeaving(true) : (discard(), go('review'))} title={`추가 비용 협의 견적 초안 · ${data.itemId}`}
          badge={draft ? `견적 초안 v${q} · 편집 중` : record && recordVersion === q ? `견적 v${q} · ${record.result}` : `견적 초안 v${q}`} badgeTone={!draft && record?.result === '합의' && recordVersion === q ? 'success' : 'brand'}
          meta={draft ? `${data.requestId} · 견적 초안 v${q} (${stamp(quote.savedAt)})를 고치고 있어요 · 저장하면 v${q + 1}이 생기고 v${q}는 이력에 남아요 · 범위 ${data.itemId}만`
            : `견적 초안 v${q} · ${stamp(quote.savedAt)} 저장 · ${quote.by} · 범위 ${data.itemId}만 (${data.targets.filter((t) => !t.included).map((t) => t.id).join(' · ')} 제외) · 보기 상태예요`}
          action={!draft && <div className="ute-header-actions">
            {record?.result === '합의' && <UtButton variant="secondary" onClick={() => open({ screen: 'projects', projectId: data.projectId, tab: 'budget', from: 'requests' })}>예산·정산에서 보기</UtButton>}
            <UtButton variant="secondary" onClick={() => setDraft(pickFields(quote))}>편집</UtButton>
          </div>} />
        {failed && <Notice tone="danger" role="alert" title={`견적 초안 v${q + 1}을 저장하지 못했어요`}>고친 내용은 그대로 있어요. 연결을 확인하고 다시 저장해 주세요. 견적 초안 v{q}는 바뀌지 않았고, 고객에게는 아무것도 전달되지 않았어요.</Notice>}
        <Notice tone="info" title="고객에게는 표시한 내용만 보여요">내부 원가, 마진, 내부 메모, AI 판단, 내부 링크는 고객용 미리보기와 고객 문서에 들어가지 않아요.</Notice>
        <Section id="ute-customer" title="고객에게 보일 내용" desc={draft ? '이 내용만 고객용 미리보기와 고객 문서에 들어가요. 견적 제목과 범위는 꼭 적어요.' : '이 내용만 고객용 미리보기와 고객 문서에 들어가요. 고치려면 편집을 눌러요.'}>
          {draft ? <div className="ute-form">{QUOTE_FIELDS.map((f) => <label key={f.id} className="ute-field">
            <span>{f.label}{f.required && ' (필수)'}</span>
            {f.rows ? <textarea rows={f.rows} value={draft[f.id]} disabled={saving} aria-invalid={(f.required && !draft[f.id].trim()) || undefined} onChange={(e) => setDraft({ ...draft, [f.id]: e.target.value })} />
              : <input value={draft[f.id]} disabled={saving} aria-invalid={(f.required && !draft[f.id].trim()) || undefined} onChange={(e) => setDraft({ ...draft, [f.id]: e.target.value })} />}
            {f.required && !draft[f.id].trim() ? <small className="danger">{f.label}을 적어야 저장할 수 있어요.</small> : f.id === 'conditions' && <small>적용 조건(산정 초안 v{quote.estimateVersion})에서 가져왔어요. 고치면 이 초안에만 반영돼요.</small>}
          </label>)}</div>
            : <div className="ute-panel"><p className="ute-small">견적 초안 v{q} · {stamp(quote.savedAt)} 저장 · {quote.by} · 견적과 산정 버전은 따로 올라가요</p>
              <Rows open={open} rows={QUOTE_FIELDS.map((f) => ({ label: f.label, value: quote[f.id] || '없음' }))} /></div>}
        </Section>
        <Section id="ute-amount" title="금액" desc={amount ? '고객 문서에 들어가는 금액이에요. 고치려면 편집을 눌러요.' : '금액이 비어 있어도 초안은 저장돼요. 금액 확정과 고객 전달 기록은 다음 단계예요.'}>
          <div className="ute-panel"><span className="ute-small">고객 문서에는 대외 금액만 들어가요.</span>
            <Rows open={open} rows={[{ label: '대외 금액', value: amount ? `${amount} · VAT 포함` : '계산 전 · 통화, VAT, 산식이 정해지면 채워져요' }]} /></div>
        </Section>
        <Section id="ute-internal" title="내부에만 보여요" desc="고객용 미리보기와 고객 문서에는 들어가지 않아요.">
          <div className="ute-panel"><p className="ute-summary">{data.itemId} 견적 검토({stamp(data.review.startedAt)})에서 만들었어요. 산정이 새로 저장돼도 이 초안의 시간과 범위는 바뀌지 않아요.</p>
            <Rows open={open} rows={[
              { label: '참조 산정', value: `${data.itemId} 산정 초안 v${quote.estimateVersion} · ${stamp(data.estimates.find((e) => e.version === quote.estimateVersion)?.savedAt || quote.savedAt)} · 이 초안에 고정`, link: { label: '산정 열기', target: { screen: 'requests', requestId: data.requestId, itemId: data.itemId, tab: 'estimate' } } },
              { label: '참조 판단', value: `${data.itemId} 판단 v1 · 12. 20. 12:46 · 추가 비용 협의`, link: data.basis[0].link },
              { label: '고객 전달', value: deliveries.length ? deliveries.map((d) => `${d.method} · ${d.to} · ${d.at}`).join(' / ') : `견적 v${q} 전달 기록 없음` },
            ]} /></div>
        </Section>
      </div></div>
      {draft ? <Bar label="견적 초안" target={itemLabel} next={`편집 중이에요 · ${changed.length ? `${changed.map((f) => f.label).join(', ')} 수정` : '아직 고친 내용이 없어요'} · 저장해도 고객에게 전달되지 않아요`}>
        <UtButton variant="secondary" disabled={saving} onClick={() => changed.length ? setLeaving(true) : discard()}>취소</UtButton>
        <UtButton variant="primary" disabled={!changed.length || missing || saving} aria-busy={saving} onClick={save}>{saving ? '저장 중' : failed ? '다시 저장' : `견적 초안 v${q + 1}로 저장`}</UtButton>
      </Bar>
        : record?.result === '합의' ? <Bar label="견적 초안" target={itemLabel} next={`합의를 기록했어요 · 실행 항목이 생겼어요 · ${data.execution}`}>
          {versionsButton}
          <UtButton variant="secondary" onClick={() => open({ screen: 'projects', projectId: data.projectId, tab: 'work', from: 'requests' })}>실행 항목 보기</UtButton>
        </Bar>
        : !record && !approval ? <Bar label="견적 초안" target={itemLabel} next="고객에게 전달하기 전에 내부 확인이 필요해요">
          {versionsButton}
          <UtButton variant="secondary" disabled>고객 전달 기록</UtButton>
          <UtButton variant="primary" aria-haspopup="dialog" onClick={() => setApproving('request')}>내부 확인 요청</UtButton>
        </Bar>
        : !record && approval && !approval.approvedAt && approverView ? <Bar label="견적 초안" target={itemLabel} next={`${approval.requestedBy}이 내부 확인을 요청했어요 · ${stamp(approval.requestedAt)}`}>
          {versionsButton}
          <UtButton variant="primary" aria-haspopup="dialog" onClick={() => setApproving('approve')}>승인</UtButton>
          <UtButton variant="secondary" disabled>반려 · 준비 중</UtButton>
        </Bar>
        : !record && approval && !approval.approvedAt ? <Bar label="견적 초안" target={itemLabel} next={`${approval.approver}에게 내부 확인을 요청했어요 · ${stamp(approval.requestedAt)} · 승인되면 전달과 응답을 기록해요`}>
          {versionsButton}
          <UtButton variant="secondary" disabled>고객 전달 기록</UtButton>
          <UtButton variant="primary" disabled>고객 응답 기록</UtButton>
        </Bar>
        : <Bar label="견적 초안" target={itemLabel} next={record ? `${record.result}${record.result === '거절' ? '을' : '를'} 기록했어요 · 변경 이력에 남았어요 · 고객 응답이 바뀌면 다시 기록해요`
          : `내부 확인 승인 · ${approval?.approver} · ${approval?.approvedAt ? stamp(approval.approvedAt) : ''} · ${deliveries.length ? `전달 기록 ${deliveries.length}건` : '발송 없음'}`}>
          {versionsButton}
          <UtButton variant="secondary" aria-haspopup="dialog" onClick={() => setDelivering(true)}>고객 전달 기록</UtButton>
          <UtButton variant="primary" aria-haspopup="dialog" onClick={() => setRecording(true)}>{record ? '고객 응답 다시 기록' : '고객 응답 기록'}</UtButton>
        </Bar>}
    </section>
    <aside className="ute-preview" aria-label="고객용 미리보기">
      <h2>고객용 미리보기</h2>
      <p>{draft ? '고객에게 보일 모습이에요 · 읽기 전용 · 입력하면 바로 바뀌어요' : `고객에게 보일 모습이에요 · 읽기 전용 · 견적 초안 v${q}`}</p>
      <dl>
        <dt>견적 (초안)</dt><dd>{fields.title || '제목 없음'}</dd>
        <dt>범위</dt><dd>{fields.scope || '범위 없음'}</dd>
        {fields.conditions && <><dt>조건</dt><dd>{fields.conditions}</dd></>}
        {fields.exclusions && <><dt>제외 사항</dt><dd>{fields.exclusions}</dd></>}
        <dt>금액</dt><dd>{amount || '확정 전'}</dd>
      </dl>
    </aside>
    {leaving && <DiscardDialog text={`끝내면 고친 ${changed.map((f) => f.label).join(', ')}이 사라지고 견적 초안 v${q}가 그대로 남아요. 계속 편집하면 고친 내용이 그대로 있어요.`} onKeep={keepEditing} onDiscard={discard} />}
    {recording && <AgreementDialog data={data} quote={target} saving={recordSaving} failed={recordFailed} onClose={closeRecord} onSubmit={submitRecord} />}
    {versionsOpen && <VersionDrawer title="견적 버전 기록" prefix="v" onClose={closeVersions}
      desc={`${data.itemId} 견적 · 합의는 기록한 버전에 고정돼요`} entries={quoteEntries(data)}
      note={{ title: '합의한 버전은 덮어쓰지 않아요', text: `견적을 다시 고치면 v${q + 1}이 생기고, 합의 기록은 기록한 버전에 그대로 남아요.` }}
      compare={(from, to) => compareQuotes(data, from, to)} />}
    {estimateCompare && <VersionDrawer title="산정 버전 기록" prefix="초안 v" onClose={closeEstimateCompare} initial={[usedEstimate.version, headEstimate.version]}
      desc={`${data.itemId} 산정 · 저장한 버전만 보여요 · 새 버전을 저장해도 이전 버전은 남아요`} entries={estimateEntries(data)}
      note={{ title: '버전을 되돌리지 않아요', text: '이전 버전으로 바꾸려면 그 내용으로 새 버전을 저장해요. 견적과 합의는 각자 참조한 버전에 고정돼요.' }}
      compare={(from, to) => compareEstimates(data, from, to)} />}
    {approving === 'request' && <ApprovalRequestDialog version={q} title={`${data.itemId} ${quote.title}`} savedLabel={stamp(quote.savedAt)} amount={amount ? `${amount} · VAT 포함` : '확정 전'}
      approver={`${UT_APPROVER} · 이 프로젝트에서 승인 권한이 있는 멤버에게 요청돼요`} saving={approvalSaving} failed={approvalFailed} onClose={closeApproval}
      onSubmit={(memo) => submitApproval(() => repository.requestApproval({ requestId: data.requestId, itemId: data.itemId, quoteVersion: q, memo }, { snapshot, dispatch }))} />}
    {approving === 'approve' && approval && <ApproveDialog version={q} title={`${data.itemId} ${quote.title}`} savedLabel={stamp(quote.savedAt)} amount={amount ? `${amount} · VAT 포함` : '확정 전'}
      requested={`${approval.requestedBy} · ${stamp(approval.requestedAt)}`} saving={approvalSaving} failed={approvalFailed} onClose={closeApproval}
      onSubmit={(reason) => submitApproval(() => repository.approveQuote({ requestId: data.requestId, itemId: data.itemId, quoteVersion: q, reason }, { snapshot, dispatch }))} />}
    {delivering && <DeliveryDrawer quoteVersion={q} saving={deliverSaving} failed={deliverFailed} onClose={closeDelivery} onSubmit={submitDelivery} />}
  </>
}

function AgreementDialog({ data, quote, saving, failed, onClose, onSubmit }: { data: EstimateCase; quote: QuoteVersion; saving: boolean; failed: boolean; onClose: () => void; onSubmit: (result: UtAgreementResult, evidence: string, note: string) => void }) {
  const [evidence, setEvidence] = useState<string>()
  const [result, setResult] = useState<UtAgreementResult>()
  const [note, setNote] = useState('')
  const noteMissing = needsNote(result) && !note.trim()
  const picked = data.evidence.find((e) => e.id === evidence)
  return <UtModal title="고객 응답을 기록할까요?" width={560} onClose={onClose}
    footer={<>
      <UtButton variant="secondary" disabled={saving} onClick={onClose}>취소</UtButton>
      <UtButton variant="primary" disabled={!picked || !result || noteMissing || saving} aria-busy={saving}
        onClick={() => picked && result && onSubmit(result, `${picked.label} "${picked.quote}"`, note)}>{saving ? '저장 중' : failed ? '다시 저장' : '기록 저장'}</UtButton>
    </>}>
    <p className="ute-dialog-sub">고객이 답한 내용을 담당자가 기록해요. 고객에게 보내지 않아요.</p>
    {failed && <Notice tone="danger" role="alert" title="합의 결과를 기록하지 못했어요">고른 근거와 결과, 메모는 그대로 있어요. 견적과 프로젝트는 바뀌지 않았어요. 다시 저장해 주세요.</Notice>}
    <dl className="ute-dl"><dt>견적</dt><dd>{data.requestId} · {data.itemId} 견적 초안 v{quote.version} · {quote.title}</dd></dl>
    <fieldset className="ute-radios" disabled={saving}>
      <legend>고객 응답 근거</legend>
      {data.evidence.map((e) => <label key={e.id}>
        <input type="radio" name="ute-evidence" value={e.id} checked={evidence === e.id} onChange={() => setEvidence(e.id)} />
        <span><strong>{e.label}</strong><small>"{e.quote}"</small></span>
      </label>)}
    </fieldset>
    <fieldset className="ute-radios" disabled={saving}>
      <legend>결과</legend>
      {AGREEMENT_RESULTS.map((option) => <label key={option.id}>
        <input type="radio" name="ute-result" value={option.id} checked={result === option.id} onChange={() => setResult(option.id)} />
        <span><strong>{option.id}</strong><small>{option.description || `견적 v${quote.version} 범위로 진행해요. 프로젝트 실행 항목에 ${data.itemId}가 생겨요.`}</small></span>
      </label>)}
    </fieldset>
    <label className="ute-field">
      <span>메모{needsNote(result) ? '' : ' (선택)'}</span>
      <textarea rows={3} value={note} disabled={saving} aria-invalid={noteMissing || undefined} placeholder="보류·거절은 이유를 꼭 적어요." onChange={(e) => setNote(e.target.value)} />
      <small className={noteMissing ? 'danger' : undefined}>{noteMissing ? `${result}는 이유를 적어야 저장할 수 있어요.` : '메모는 변경 이력에 남아요.'}</small>
    </label>
    <div className="ute-unchanged"><strong>바뀌지 않는 것</strong><p>청구는 만들지 않아요. 고객에게 아무것도 보내지 않아요. 금액이 정해지지 않았으면 확정 전으로 남아요.</p></div>
  </UtModal>
}
