/* 정식 제안 — 채택한 기회에서 내부 초안을 쓰고, 저장할 때마다 새 버전을 남긴다.
 * 저장해도 고객에게 보내지 않고 기회 상태는 그대로 둔다. 고객 전달·합의는 견적에서 따로 한다 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, CircleCheck, Info, TriangleAlert } from 'lucide-react'
import type { UtScreenProps } from '../contract'
import { UtButton, UtModal } from '../ui'
import { PROPOSAL_FIELDS, STATUS_LABEL, canPropose, changedFields, josa, proposalReady, stamp, type Opportunity, type OpportunityRepository, type ProposalFields, type ProposalVersion } from './model'

const fieldsOf = (version: ProposalVersion): ProposalFields => ({ title: version.title, value: version.value, scope: version.scope })
const changedText = (version: ProposalVersion) => version.changed.map((id) => PROPOSAL_FIELDS.find((field) => field.id === id)?.label).join(', ')

export function ProposalView({ snapshot, navigate, dispatch, opportunity, repository, side }: UtScreenProps & { opportunity: Opportunity; repository: OpportunityRepository; side: ReactNode }) {
  const project = snapshot.projects.find((p) => p.id === opportunity.projectId)
  const versions = repository.proposals(snapshot, opportunity.id)
  const current = versions[0] as ProposalVersion | undefined
  const editable = canPropose(opportunity)
  const start: ProposalFields = current ? fieldsOf(current) : { title: opportunity.title.replace(/ 제안$/, ''), value: '', scope: '' }
  const [draft, setDraft] = useState<ProposalFields | null>(!current && editable ? start : null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [savedVersion, setSavedVersion] = useState<number>()
  const [focusKey, setFocusKey] = useState<string>()

  const detail = () => navigate({ screen: 'opportunities', opportunityId: opportunity.id })
  const focusBar = (key: string) => setFocusKey(key)
  useEffect(() => {
    if (!focusKey) return
    document.querySelector<HTMLElement>(`[data-focus-key="${opportunity.id}:proposal-${focusKey}"]`)?.focus()
    setFocusKey(undefined)
  }, [focusKey])
  const dirty = !!draft && changedFields(start, draft).length > 0
  const close = () => { setDiscarding(false); setFailed(false); if (current) { setDraft(null); focusBar('edit') } else detail() }
  const cancel = () => { if (saving) return; if (dirty) setDiscarding(true); else close() }

  useEffect(() => {
    if (!draft || discarding || saving) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') cancel() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  const save = async () => {
    if (!draft || saving || !proposalReady(draft) || (current && !dirty)) return
    setSaving(true); setFailed(false)
    const result = await repository.saveProposal({ opportunityId: opportunity.id, fields: draft }, { snapshot, dispatch })
    setSaving(false)
    if (result.ok) { setSavedVersion((current?.version || 0) + 1); setDraft(null); focusBar('edit') }
    else if (result.reason === 'failed') setFailed(true)
  }

  const adoptedAt = opportunity.history.find((event) => event.label.startsWith('채택'))?.at
  const related = [...new Set(opportunity.relations.filter((r) => r.badge === '관련 요청').map((r) => r.title.split(' ')[0]))]
  const source = [`기회 ${opportunity.id}${adoptedAt ? ` (채택 ${stamp(adoptedAt)})` : ''}`, ...related.map((id) => `관련 요청 ${id}`), `근거 ${opportunity.evidence.length}건`].join(' · ')
  const target = draft ? draft.title.trim() || '제목 없음' : current ? `${current.title} · 초안 v${current.version}` : opportunity.title

  return <section className="ut-workspace" aria-label={`${opportunity.id} 정식 제안`}>
    <div className="ut-scroll">
      <div className="ut-page uto-page">
        <nav className="ut-breadcrumb" aria-label="위치">
          <button type="button" onClick={() => draft ? cancel() : detail()}>제안 기회 · {opportunity.id}</button>
          <ChevronRight size={16} strokeWidth={1.5} aria-hidden /><span aria-current="page">정식 제안</span>
        </nav>
        <header className="ut-page-header">
          <div>
            <h1 className="ut-page-title">{!current ? '정식 제안 작성' : draft ? '정식 제안 수정' : current.title}</h1>
            <p className="ut-page-desc">{opportunity.id} 채택 기회에서 시작 · {project?.name} · {opportunity.customer} · {opportunity.owner ? `담당 ${opportunity.owner}` : '담당 미지정'}</p>
          </div>
        </header>
        <div className="uto-columns">
          <div className="uto-main">
            <section className="uto-panel" aria-labelledby="uto-proposal">
              <div className="uto-panel-head"><h2 id="uto-proposal">제안 내용</h2></div>
              {draft ? <>
                <p className="uto-small">{opportunity.id} 채택 기회의 발견 내용과 근거 {opportunity.evidence.length}건{related.length ? `, 관련 요청 ${related.join(', ')}` : ''}을 출처로 연결해요. 기회 상태는 그대로 두어요.</p>
                {failed ? <div className="uto-notice uto-wide" role="alert"><TriangleAlert size={20} strokeWidth={1.5} aria-hidden />
                  <div><strong>초안을 저장하지 못했어요</strong><p>적은 내용은 그대로 있어요. 기회 상태와 이전 초안도 바뀌지 않았어요. 다시 저장해 주세요.</p></div></div>
                  : <div className="uto-info uto-wide"><Info size={20} strokeWidth={1.5} aria-hidden />
                    <div><strong>내부 초안이에요</strong><p>저장해도 고객에게 보내지 않아요. 고객 전달과 합의는 견적 단계에서 따로 해요.</p></div></div>}
                <fieldset className="uto-proposal-form" disabled={saving}>
                  {PROPOSAL_FIELDS.map((field) => <label key={field.id} className="uto-field">
                    <span>{field.label}</span>
                    {field.id === 'title'
                      ? <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
                      : <textarea rows={4} value={draft[field.id]} onChange={(e) => setDraft({ ...draft, [field.id]: e.target.value })} />}
                    {current && current[field.id].trim() !== draft[field.id].trim() && <small>v{current.version}에서 바뀜</small>}
                  </label>)}
                </fieldset>
              </> : current ? <>
                {savedVersion === current.version && <div className="uto-saved uto-wide" role="status"><CircleCheck size={20} strokeWidth={1.5} aria-hidden />
                  <div><strong>초안 v{current.version}{josa(current.version, '을', '를')} 저장했어요</strong>
                    <p>{stamp(current.savedAt)} · {current.changed.length ? `바뀐 곳: ${changedText(current)}. v${current.version - 1}${josa(current.version - 1, '은', '는')} 버전 기록에 남아요.` : '고객에게 보내지 않았어요. 수정하면 새 버전으로 남아요.'}</p></div></div>}
                {!editable && <div className="uto-info uto-wide"><Info size={20} strokeWidth={1.5} aria-hidden />
                  <div><strong>기회가 {STATUS_LABEL[opportunity.status]} 상태예요</strong><p>초안은 그대로 남아 있어요. 다시 채택하면 이어서 수정할 수 있어요.</p></div></div>}
                <span className="ut-badge brand uto-badge-md">초안 v{current.version} · 저장됨</span>
                <dl className="uto-proposal">
                  {PROPOSAL_FIELDS.map((field) => <div key={field.id}><dt>{field.label}</dt><dd>{current[field.id]}</dd></div>)}
                  <div><dt>예상 금액</dt><dd>미산정 · 근거가 없어 금액을 적지 않았어요. 금액은 견적에서 산정해요.</dd></div>
                  <div><dt>출처</dt><dd>{source}</dd></div>
                  <div><dt>버전</dt><dd><ol>{versions.map((version) => <li key={version.version}>
                    v{version.version} · {stamp(version.savedAt)} · {version.by} · {version.changed.length ? `${changedText(version)} 수정` : '작성'}</li>)}</ol></dd></div>
                </dl>
              </> : <p className="uto-small">아직 정식 제안이 없어요. 채택한 기회에서만 만들 수 있어요.</p>}
            </section>
          </div>
          <aside className="uto-side">{side}</aside>
        </div>
      </div>
    </div>
    <div className="ut-action-bar uto-bar">
      <div className="uto-bar-target"><span>정식 제안</span><strong>{target}</strong></div>
      {draft ? <>
        <p className="uto-bar-next" role="status">{saving ? '저장 중 · 고객에게 보내지 않아요' : '작성 중 · 저장 전 · 고객에게 보내지 않아요'}</p>
        <UtButton variant="secondary" className="uto-bar-button" disabled={saving} onClick={cancel}>취소</UtButton>
        <UtButton variant="primary" className="uto-bar-button" disabled={saving || !proposalReady(draft) || (!!current && !dirty)} aria-busy={saving} onClick={save}>
          {saving ? '저장 중' : failed ? '다시 저장' : current ? `v${current.version + 1}로 저장` : '초안 저장'}</UtButton>
      </> : <>
        <p className="uto-bar-next" role="status">{current ? `초안 v${current.version} · 저장됨 · 고객에게 보내지 않았어요` : ''}</p>
        <UtButton variant="secondary" className="uto-bar-button" data-focus-key={`${opportunity.id}:proposal-back`} onClick={detail}>기회로 돌아가기</UtButton>
        {current && editable && <UtButton variant="primary" className="uto-bar-button" data-focus-key={`${opportunity.id}:proposal-edit`}
          onClick={() => { setSavedVersion(undefined); setDraft(fieldsOf(current)) }}>수정</UtButton>}
      </>}
    </div>

    {discarding && <DiscardDialog onKeep={() => setDiscarding(false)} onDiscard={close} />}
  </section>
}

function DiscardDialog({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const keep = useRef<HTMLButtonElement>(null)
  useEffect(() => { keep.current?.focus() }, [])
  return <UtModal title="작성 중인 제안을 버릴까요?" onClose={onKeep}
    footer={<>
      <UtButton variant="secondary" onClick={onDiscard}>지우고 닫기</UtButton>
      <button ref={keep} type="button" className="ut-button primary md" onClick={onKeep}>계속 작성</button>
    </>}>
    <p className="uto-dialog-sub">저장하지 않은 내용은 사라져요. 기회와 이미 저장한 초안은 그대로예요.</p>
  </UtModal>
}
