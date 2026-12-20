/* 08-12 새 프로젝트 (실서비스, 새 디자인). 입력 → 만드는 중(08-12-6) → 생성 완료(08-12-4), 필수 비어 있음(08-12-2)·작성 취소 확인(08-12-3)·생성 실패(08-12-5).
 * 검증·생성 순서와 문구 기준은 기존 ProjectCreationFlow와 같고, 생성은 목록 화면이 넘겨준 onCreate(기존 생성 API)를 그대로 쓴다 */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { UtButton, UtModal } from '../../demo/ut56/ui'
import { PageHeader, Tag } from '../../demo/ut56/projects/ui'
import type { ProjectCreationResult, ProjectCreationValues } from '../projects/ProjectCreationFlow'

const contractLabel = { FIXED_PRICE: '도급 계약', TIME_AND_MATERIAL: '준위임 계약' } as const
const empty: ProjectCreationValues = { name: '', client: '', start: '', end: '', contractType: 'FIXED_PRICE', projectDescription: '' }
const FOLLOW_UP = ['기준선은 관련 문서를 등록한 뒤 담당자가 작성·적용해요.', '외부 연동·요청 수집은 설정 › 외부 연동에서 연결해요.']

export function ProjectCreateLive({ managers = [], customers = [], onClose, onCreate }: {
  managers?: { id: string; name: string }[]; customers?: string[]; onClose: () => void
  onCreate: (values: ProjectCreationValues, pmCompanyMemberId?: string) => Promise<ProjectCreationResult>
}) {
  const [values, setValues] = useState<ProjectCreationValues>(empty)
  const [manager, setManager] = useState('')
  const [phase, setPhase] = useState<'create' | 'processing' | 'complete'>('create')
  const [created, setCreated] = useState<Exclude<ProjectCreationResult, string>>(null)
  const [error, setError] = useState('')
  const [missing, setMissing] = useState<{ name: boolean; client: boolean }>({ name: false, client: false })
  const [cancel, setCancel] = useState(false)
  const sending = useRef(false)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (phase !== 'create') title.current?.focus(); window.scrollTo(0, 0) }, [phase])
  const change = (key: keyof ProjectCreationValues, value: string) => { setValues((current) => ({ ...current, [key]: value })); if (key === 'name' || key === 'client') setMissing((current) => ({ ...current, [key]: false })) }
  const leave = () => {
    if (sending.current) return
    if (phase === 'create' && [values.name, values.client, values.start, values.end, values.projectDescription, manager].some(Boolean)) setCancel(true)
    else onClose()
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sending.current) return
    const lack = { name: !values.name.trim(), client: !values.client.trim() }
    if (lack.name || lack.client) { setMissing(lack); setError(''); return }
    if (values.start && values.end && values.end < values.start) { setError('종료일은 시작일보다 빠를 수 없어요.'); return }
    sending.current = true; setError(''); setPhase('processing')
    try {
      const result = await onCreate({ ...values, name: values.name.trim(), client: values.client.trim(), projectDescription: values.projectDescription?.trim() || undefined }, manager || undefined)
      if (typeof result === 'string') { setError(result); setPhase('create'); return }
      setCreated(result); setPhase('complete')
    } catch (reason) { setError(reason instanceof Error ? reason.message : '프로젝트를 만들지 못했어요.'); setPhase('create') } finally { sending.current = false }
  }
  const managerName = managers.find((item) => item.id === manager)?.name || '본인 (생성한 사용자)'

  return <div className="utp-create">
    <PageHeader crumbs={[{ label: '프로젝트', onClick: leave }, { label: '새 프로젝트' }]} title="새 프로젝트" desc="프로젝트 기본정보를 입력합니다. 생성 후 문서 등록·기준선 작성·외부 연동은 각각 따로 진행합니다." />
    {phase === 'create' && <div className="utp-create-grid">
      <form className="utp-create-card utp-create-form" onSubmit={(event) => void submit(event)} noValidate>
        <p className="utp-muted">* 표시 항목은 필수입니다.</p>
        <label className="utp-field"><span>프로젝트명 *</span><input className="utp-select-field" aria-invalid={missing.name} value={values.name} maxLength={255} placeholder="프로젝트명 입력" onChange={(event) => change('name', event.target.value)} />{missing.name && <small className="utp-field-error">프로젝트명을 입력해 주세요.</small>}</label>
        <label className="utp-field"><span>고객사 *</span><input className="utp-select-field" aria-invalid={missing.client} list="utp-create-customers" value={values.client} maxLength={255} placeholder="고객사 선택 또는 입력" onChange={(event) => change('client', event.target.value)} />
          <datalist id="utp-create-customers">{customers.map((name) => <option key={name} value={name} />)}</datalist>{missing.client && <small className="utp-field-error">고객사를 입력해 주세요.</small>}</label>
        <fieldset className="utp-create-radio"><legend>계약·프로젝트 유형</legend>
          {(Object.keys(contractLabel) as (keyof typeof contractLabel)[]).map((id) => <label key={id}><input type="radio" name="contract-type" checked={values.contractType === id} onChange={() => change('contractType', id)} />{contractLabel[id]}</label>)}
        </fieldset>
        <div className="utp-create-three">
          <label className="utp-field"><span>담당자</span><select className="utp-select-field" value={manager} onChange={(event) => setManager(event.target.value)}><option value="">본인 (기본)</option>{managers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="utp-field"><span>시작일</span><input className="utp-select-field" type="date" value={values.start} onChange={(event) => change('start', event.target.value)} /></label>
          <label className="utp-field"><span>종료일</span><input className="utp-select-field" type="date" value={values.end} min={values.start || undefined} onChange={(event) => change('end', event.target.value)} /></label>
        </div>
        <label className="utp-field"><span>프로젝트 설명</span><textarea rows={2} maxLength={5000} value={values.projectDescription} placeholder="프로젝트의 목적과 범위를 간단히 적어 주세요." onChange={(event) => change('projectDescription', event.target.value)} /><small>선택 입력 · 계약 범위는 문서 등록 후 기준선에서 관리합니다.</small></label>
        <div className="utp-create-note"><strong>관련 문서</strong><p>계약서·명세서 등은 프로젝트를 만든 뒤 개요의 문서 탭에서 등록합니다. 등록만으로 기준선에 포함되지 않습니다.</p></div>
        {error && <p className="utp-field-error" role="alert">{error}</p>}
        <div className="utp-create-actions"><UtButton onClick={leave}>취소</UtButton><UtButton variant="primary" type="submit">프로젝트 생성</UtButton></div>
      </form>
      <aside className="utp-create-help"><h2>생성 시 처리되는 것</h2><ul><li>프로젝트 기본정보 저장</li><li>접근 권한이 있는 사용자의 프로젝트 목록에 표시</li></ul>
        <h2>자동으로 처리되지 않는 것</h2><ul>{FOLLOW_UP.map((text) => <li key={text}>{text}</li>)}</ul></aside>
    </div>}
    {phase === 'processing' && <section className="utp-create-card utp-create-result" role="status" aria-live="polite" aria-busy="true">
      <header><h2 ref={title} tabIndex={-1}>프로젝트를 만드는 중이에요</h2><Tag tone="brand">처리 중</Tag></header>
      <p className="utp-muted">{values.name} · 잠시만 기다려 주세요. 진행률은 표시하지 않아요.</p>
      <div className="utp-create-step"><span>기본정보 저장</span><Tag tone="brand">진행 중</Tag></div>
      <div className="utp-create-step"><span>프로젝트 목록 반영</span><Tag tone="neutral">대기</Tag></div>
      <p className="utp-muted">생성이 끝나도 기준선 적용·외부 연동은 자동으로 이루어지지 않아요.</p>
    </section>}
    {phase === 'complete' && <section className="utp-create-card utp-create-result" aria-labelledby="utp-create-done">
      <header><h2 id="utp-create-done" ref={title} tabIndex={-1}>프로젝트를 만들었어요</h2><Tag tone="success">생성 완료</Tag></header>
      <dl className="utp-create-dl"><dt>프로젝트</dt><dd>{values.name}</dd><dt>고객사 · 유형</dt><dd>{values.client} · {contractLabel[values.contractType]}</dd>
        <dt>담당자</dt><dd>{managerName}</dd><dt>기간</dt><dd>{values.start || '미지정'} — {values.end || '미지정'}</dd></dl>
      <div className="utp-create-follow"><strong>아직 완료되지 않은 것</strong><ul>{FOLLOW_UP.map((text) => <li key={text}>{text}</li>)}</ul></div>
      {created?.listRefreshFailed && <p className="utp-field-error" role="status">프로젝트는 저장됐지만 목록을 갱신하지 못했어요. 목록으로 돌아가 다시 조회해 주세요.</p>}
      <div className="utp-create-actions start"><UtButton onClick={() => { window.location.hash = '/settings-integration' }}>외부 연동 설정</UtButton><UtButton variant="primary" onClick={onClose}>프로젝트 목록으로</UtButton></div>
    </section>}
    {cancel && <UtModal title="작성을 취소할까요?" onClose={() => setCancel(false)} width={400}
      footer={<><UtButton onClick={() => setCancel(false)}>계속 작성</UtButton><UtButton variant="primary" onClick={onClose}>작성 취소</UtButton></>}>
      <p className="utp-muted">입력한 프로젝트 정보는 저장되지 않아요. 프로젝트는 만들어지지 않아요.</p>
    </UtModal>}
  </div>
}
