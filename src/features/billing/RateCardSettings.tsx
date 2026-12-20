import { useCallback, useEffect, useState } from 'react'
import { errorMessage } from '../../shared/api/client'
import { getEstimateRateCard, listRateCards, listProjects, type ProjectListItem, type EstimateRateCard, type RateCardSummary } from '../projects/api/projects'
import { RateCardViews, type RateCardListItem, type RateCardRow } from './RateCardViews'
import { Info } from 'lucide-react'
import { UtButton, UtModal } from '../../demo/ut56/ui'
import { CompanyRateImport } from './CompanyRateImport'
import { getCompanyRateCurrent, type CompanyRateCurrent } from './api/companyRateCard'
import { Modal } from '../../components/Modal'
import { today } from '../../shared/lib/format'

const COMPANY_CARD_ID = '__company_standard__'
const gradeLabels = { UNSPECIFIED: '등급 미구분', JUNIOR: '초급', MID: '중급', SENIOR: '고급' } as const
const displayRate = (rate: number | null | undefined, hours: number | null) => rate == null || !hours ? '—' : (Number(rate) / hours).toLocaleString('ko-KR', { maximumFractionDigits: 2 })

export function RateCardSettings({ project: initialProject, canEdit, zr = false }: { project?: { id: string; name: string }; canEdit: boolean; onChooseProject: () => void; zr?: boolean }) {
  const [project, setProject] = useState(initialProject)
  const [projects, setProjects] = useState<ProjectListItem[]>([])
  const [projectError, setProjectError] = useState('')
  const [chooserOpen, setChooserOpen] = useState(false)
  const [companyOpen, setCompanyOpen] = useState(false)
  const [scope, setScope] = useState<'company' | 'project'>('company')
  const [chosenId, setChosenId] = useState('')
  const [companyCurrent, setCompanyCurrent] = useState<CompanyRateCurrent | null>(null)
  const [companyError, setCompanyError] = useState('')
  const [companyLoading, setCompanyLoading] = useState(canEdit)
  const [companyRetry, setCompanyRetry] = useState(0)
  const canEditProject = canEdit || projects.some(item => item.projectId === project?.id && item.myProjectRole === 'PM')
  useEffect(() => {
    let alive = true
    listProjects().then(items => {
      if (!alive) return
      setProjects(items)
      setProject(cur => cur ?? (items[0] ? { id: items[0].projectId, name: items[0].projectName } : undefined))
    }).catch(e => { if (alive) setProjectError(errorMessage(e)) })
    return () => { alive = false }
  }, [])
  useEffect(() => {
    if (!canEdit) return
    let alive = true; setCompanyError(''); setCompanyLoading(true)
    getCompanyRateCurrent().then(value => { if (alive) setCompanyCurrent(value) }).catch(e => { if (alive) setCompanyError(errorMessage(e)) }).finally(() => { if (alive) setCompanyLoading(false) })
    return () => { alive = false }
  }, [canEdit, companyRetry])
  const [list, setList] = useState<RateCardSummary[] | null>(null)
  const [detail, setDetail] = useState<EstimateRateCard | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [retry, setRetry] = useState(0)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draftRows, setDraftRows] = useState<RateCardRow[]>([])
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  const reload = useCallback(() => setRetry(v => v + 1), [])
  useEffect(() => {
    setList(null); setDetail(null); setSelected(null); setError('')
  }, [project?.id])
  useEffect(() => {
    if (!project || !selected || selected === COMPANY_CARD_ID) { if (!project) return }
    const controller = new AbortController(); setLoading(true); setError('')
    const request = selected && selected !== COMPANY_CARD_ID
      ? getEstimateRateCard(project.id, selected, controller.signal).then(value => { if (!controller.signal.aborted) setDetail(value) })
      : listRateCards(project.id, controller.signal).then(value => { if (!controller.signal.aborted) setList(value) })
    request.catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)) }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [project?.id, selected, retry])

  const viewingCompany = selected === COMPANY_CARD_ID && !!companyCurrent
  const companyRows: RateCardRow[] = (companyCurrent?.rows ?? []).map((row, idx) => ({
    id: `${row.roleCode}:${row.grade ?? 'UNSPECIFIED'}:${idx}`,
    role: row.displayName,
    grade: gradeLabels[(row.grade as keyof typeof gradeLabels) ?? 'UNSPECIFIED'] ?? row.grade ?? '등급 미구분',
    cost: displayRate(row.internalRate, companyCurrent?.hoursPerMd ?? null),
    price: displayRate(row.sellingRate, companyCurrent?.hoursPerMd ?? null),
    margin: '—',
    source: '조직 표준',
  }))
  const projectRows: RateCardRow[] = (detail?.roleRates ?? []).map(rate => ({
    id: rate.roleRateId,
    role: rate.jobRoleName,
    grade: gradeLabels[rate.grade ?? 'UNSPECIFIED'],
    cost: displayRate(rate.internalRate, detail?.hoursPerMd ?? null),
    price: displayRate(rate.sellingRate, detail?.hoursPerMd ?? null),
    margin: '—',
    source: '프로젝트',
  }))

  const listItems: RateCardListItem[] = []
  if (companyCurrent) {
    const uniqueRoles = new Set(companyCurrent.rows.map(r => r.roleCode)).size
    listItems.push({
      id: COMPANY_CARD_ID,
      title: '조직 표준 단가',
      status: '적용 중',
      statusTone: 'active',
      description: `조직 기본 · v${companyCurrent.versionNo} · ${companyCurrent.effectiveDate} 적용`,
      summary: `직군 ${uniqueRoles} · 등급 ${companyCurrent.rows.length}`,
    })
  }
  if (project && list) {
    for (const item of list) {
      const isFuture = item.rateEffectiveDate > today()
      listItems.push({
        id: item.rateCardVersionId,
        title: `${project.name} 프로젝트 특약 단가`,
        status: item.isCurrent ? '적용 중' : isFuture ? '적용 예정' : '보관',
        statusTone: item.isCurrent ? 'active' : isFuture ? 'draft' : 'archived',
        description: `프로젝트 ${project.name} · v${item.rateCardVersionNo} · ${item.rateEffectiveDate} 적용 · ${item.rateCurrency}`,
        summary: `직군 ${item.roleCount}개`,
      })
    }
  }

  const noticeBanner = <>{zr && <Info size={16} strokeWidth={1.5} aria-hidden="true" className="wv-rate-card__notice-icon" />}<strong>단가 적용 순서</strong><p>프로젝트 특약 단가를 먼저 적용하고, 특약에 없는 직군·등급은 조직 표준 단가를 사용합니다.</p></>
  const projectToolbar = <div className="wv-rate-card__toolbar">
    <label>조회 프로젝트
      <select value={project?.id ?? ''} onChange={e => { const hit = projects.find(p => p.projectId === e.target.value); if (hit) setProject({ id: hit.projectId, name: hit.projectName }) }}>
        {projects.length === 0 && <option value="">프로젝트 없음</option>}
        {projects.map(p => <option key={p.projectId} value={p.projectId}>{p.projectName}</option>)}
      </select>
    </label>
    {canEdit && !companyLoading && !companyCurrent && !companyError && <span>조직 표준 단가표가 아직 등록되지 않았어요.</span>}
  </div>

  // 10-8-23: 새 디자인에서는 조회 실패를 표 안에만 두어 머리말·'새 단가표'·작은 탭이 그대로 보이게 한다 (코드 원문은 화면에 두지 않음)
  const zrListError = zr && !selected && (companyError || error) ? <div className="wv-table-state is-error" role="alert">
    <strong>단가표를 불러오지 못했어요</strong><span>등록된 단가표가 없다는 뜻은 아니에요. 다시 시도해 주세요.</span>
    <button type="button" className="utp-text-button" onClick={() => { if (companyError) setCompanyRetry(v => v + 1); if (error) reload() }}>다시 시도</button>
  </div> : null
  return <>
    {!zr && companyError && <div className="wv-rate-card__alert" role="alert"><span><strong>조직 표준 단가표를 불러오지 못했어요</strong>등록된 단가표가 없다는 뜻은 아니에요. 다시 시도해 주세요.<small>{companyError}</small></span><button type="button" onClick={() => setCompanyRetry(v => v + 1)}>다시 시도</button></div>}
    {!zr && error && <div className="wv-rate-card__alert" role="alert"><span><strong>프로젝트 단가표를 불러오지 못했어요</strong>등록된 단가표가 없다는 뜻은 아니에요. 다시 시도해 주세요.<small>{error}</small></span><button type="button" onClick={reload}>다시 시도</button></div>}
    {loading && <p role="status">단가표를 불러오는 중이에요…</p>}
    {(!loading || uploadOpen || !selected) && (!error || !!zrListError) && <RateCardViews
      zr={zr}
      listState={zrListError}
      view={editing ? 'edit' : selected ? 'detail' : 'list'}
      title={viewingCompany ? `조직 표준 단가 v${companyCurrent.versionNo}` : `${project?.name ?? '프로젝트'} 특약 단가 v${detail?.rateCardVersionNo ?? ''}`}
      status={viewingCompany ? '적용 중' : list?.find(item => item.rateCardVersionId === selected)?.isCurrent ? '적용 중' : undefined}
      notice={noticeBanner}
      toolbar={projectToolbar}
      footerNote="적용 중인 단가표는 직접 수정하지 않고 새 버전으로 바꿉니다. 이미 만든 산정과 견적서의 금액은 자동으로 바뀌지 않습니다."
      emptyText={!companyLoading && !loading ? '등록된 단가표가 없어요\n오른쪽 위 \'새 단가표\'로 조직 표준이나 프로젝트 특약 단가표를 등록해요.' : undefined}
      details={viewingCompany ? [
        ['적용 범위', '조직 표준 (전사 기본)'],
        ['버전 · 적용일', `v${companyCurrent.versionNo} · ${companyCurrent.effectiveDate}`],
        ['기준 시간', `${companyCurrent.hoursPerMd}시간 / MD`],
        ['통화', companyCurrent.currency],
      ] : detail ? [
        ['적용 범위', project?.name ?? '—'],
        ['버전 · 적용일', `v${detail.rateCardVersionNo} · ${detail.rateEffectiveDate ?? '—'}`],
        ['기준 시간', detail.hoursPerMd ? `${detail.hoursPerMd}시간 / MD` : '—'],
        ['통화', detail.rateCurrency ?? '—'],
      ] : []}
      items={listItems}
      rows={editing ? draftRows : viewingCompany ? companyRows : projectRows}
      date={date} reason={reason} onDateChange={setDate} onReasonChange={setReason}
      onNew={() => { setScope(canEdit ? 'company' : 'project'); setChosenId(project?.id ?? ''); setChooserOpen(true) }}
      onRowChange={(id, field, value) => setDraftRows(current => current.map(row => row.id === id ? { ...row, [field]: value } : row))}
      onDetail={id => { if (id !== COMPANY_CARD_ID) setDetail(null); setSelected(id) }}
      onEdit={!viewingCompany && canEditProject && detail ? () => { setDraftRows(projectRows); setDate(detail.rateEffectiveDate ?? ''); setReason(''); setEditing(true) } : undefined}
      onBack={() => { if (editing) setEditing(false); else { setDetail(null); setSelected(null) } }}
    />}
    {!loading && !error && editing && <p role="status">직접 입력 저장과 초안 저장은 아직 지원되지 않습니다. 입력 내용은 저장되지 않습니다.</p>}
    {uploadOpen && project && canEditProject && <CompanyRateImport zr={zr} projectId={project.id} onRegistered={reload} onClose={() => setUploadOpen(false)} />}
    {companyOpen && <CompanyRateImport zr={zr} onClose={() => setCompanyOpen(false)} onRegistered={() => setCompanyRetry(v => v + 1)} />}
    {chooserOpen && (zr ? <UtModal title="새 단가표 등록" onClose={() => setChooserOpen(false)} width={480}
      footer={<><UtButton onClick={() => setChooserOpen(false)}>취소</UtButton><UtButton variant="primary" disabled={scope === 'company' ? !canEdit : !projects.some(item => item.projectId === chosenId && (canEdit || item.myProjectRole === 'PM'))} onClick={() => { setChooserOpen(false); if (scope === 'company') setCompanyOpen(true); else { const selectedProject = projects.find(item => item.projectId === chosenId); if (selectedProject) { setProject({ id: selectedProject.projectId, name: selectedProject.projectName }); setUploadOpen(true) } } }}>다음</UtButton></>}>
      {/* 10-8-2 등록 종류 고르기. 권한 조건과 다음 단계는 기존 창과 같다 */}
      <div className="utp-modal-stack">
        <div className="utp-radio-group" role="radiogroup" aria-label="등록 종류">
          <label className={`utp-radio-card${scope === 'company' ? ' is-active' : ''}`}><input type="radio" name="rate-scope" checked={scope === 'company'} disabled={!canEdit} onChange={() => setScope('company')} /><span><strong>조직 표준 단가표</strong><small>회사 전체 프로젝트에 기본으로 적용돼요. 관리자만 등록할 수 있어요.</small></span></label>
          <label className={`utp-radio-card${scope === 'project' ? ' is-active' : ''}`}><input type="radio" name="rate-scope" checked={scope === 'project'} onChange={() => setScope('project')} /><span><strong>프로젝트 특약 단가표</strong><small>특정 프로젝트에만 예외로 적용할 직군·등급 단가예요. 관리자와 담당 PM이 등록할 수 있어요.</small></span></label>
        </div>
        {scope === 'project' && <label className="utp-field"><span>대상 프로젝트</span>
          <select className="utp-select-field" value={chosenId} onChange={e => setChosenId(e.target.value)}><option value="">프로젝트 선택</option>{projects.map(item => <option key={item.projectId} value={item.projectId}>{item.projectName}</option>)}</select>
          {projectError && <span className="utp-field-error" role="alert">프로젝트 목록을 불러오지 못했어요. 다시 열어 주세요.</span>}</label>}
      </div>
    </UtModal> : <Modal label="새 단가표" onClose={() => setChooserOpen(false)} className="wv-rate-card-dialog">
      <header><h2>새 단가표 등록</h2><button type="button" aria-label="닫기" onClick={() => setChooserOpen(false)}>×</button></header>
      <div className="wv-rate-scope-list">
        <label className={`wv-rate-scope-option ${scope === 'company' ? 'is-active' : ''}`}>
          <input type="radio" name="rate-scope" checked={scope === 'company'} onChange={() => setScope('company')} />
          <div><strong>조직 표준 단가표</strong><span>회사 전체 프로젝트에 기본으로 적용되는 표준 단가표입니다. (관리자 전용)</span></div>
        </label>
        <label className={`wv-rate-scope-option ${scope === 'project' ? 'is-active' : ''}`}>
          <input type="radio" name="rate-scope" checked={scope === 'project'} onChange={() => setScope('project')} />
          <div><strong>프로젝트 특약 단가표</strong><span>특정 프로젝트에만 예외로 적용할 직군·등급 단가를 등록합니다. (관리자 · PM)</span></div>
        </label>
      </div>
      {scope === 'project' && <div className="wv-rate-scope-select">
        <label htmlFor="wv-rate-project-select">대상 프로젝트</label>
        <select id="wv-rate-project-select" value={chosenId} onChange={e => setChosenId(e.target.value)}>
          <option value="">프로젝트를 선택하세요</option>
          {projects.map(item => <option key={item.projectId} value={item.projectId}>{item.projectName}</option>)}
        </select>
        {projectError && <p role="alert">프로젝트 조회 실패 · {projectError}</p>}
      </div>}
      <footer>
        <button type="button" onClick={() => setChooserOpen(false)}>취소</button>
        <button type="button" className="wv-rate-card-dialog__primary" disabled={scope === 'company' ? !canEdit : !projects.some(item => item.projectId === chosenId && (canEdit || item.myProjectRole === 'PM'))} onClick={() => { setChooserOpen(false); if (scope === 'company') setCompanyOpen(true); else { const selectedProject = projects.find(item => item.projectId === chosenId); if (selectedProject) { setProject({ id: selectedProject.projectId, name: selectedProject.projectName }); setUploadOpen(true) } } }}>다음</button>
      </footer>
    </Modal>)}
  </>
}
