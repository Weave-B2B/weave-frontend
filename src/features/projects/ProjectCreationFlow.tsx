import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AppFrame } from '../../layouts/AppLayout'
import { AppGnb } from '../../layouts/ProjectLayout'
import { Modal } from '../../components/Modal'
import { useNav } from '../../shared/navigation'

export type ProjectCreationValues = {
  name: string; client: string; start?: string; end?: string;
  contractType: 'FIXED_PRICE' | 'TIME_AND_MATERIAL'; projectDescription?: string
}
export type ProjectCreationResult = { projectId: string; listRefreshFailed?: boolean } | string | null
const contractLabel = { FIXED_PRICE: '도급 계약', TIME_AND_MATERIAL: '준위임 계약' }
const empty: ProjectCreationValues = { name: '', client: '', start: '', end: '', contractType: 'FIXED_PRICE', projectDescription: '' }

/** Only the creation journey: no changes to project list/detail layout or project lifecycle status. */
export function ProjectCreationFlow({ managers = [], customers = [], onClose, onCreate }: {
  managers?: { id: string; name: string }[]; customers?: string[]; onClose: () => void;
  onCreate: (values: ProjectCreationValues, pmCompanyMemberId?: string) => Promise<ProjectCreationResult>
}) {
  const { go } = useNav()
  const [values, setValues] = useState<ProjectCreationValues>(empty)
  const [manager, setManager] = useState('')
  const [phase, setPhase] = useState<'create' | 'processing' | 'complete'>('create')
  const [created, setCreated] = useState<Exclude<ProjectCreationResult, string> >(null)
  const [error, setError] = useState('')
  const [cancel, setCancel] = useState(false)
  const sending = useRef(false)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { title.current?.focus(); window.scrollTo(0, 0) }, [phase])
  const change = (key: keyof ProjectCreationValues, value: string) => setValues(current => ({ ...current, [key]: value }))
  const leave = () => {
    if (sending.current) return
    if (phase === 'create' && [values.name, values.client, values.start, values.end, values.projectDescription, manager].some(Boolean)) setCancel(true)
    else onClose()
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sending.current || !event.currentTarget.reportValidity()) return
    if (!values.name.trim() || !values.client.trim()) { setError('프로젝트명과 고객사를 입력해 주세요.'); return }
    if (values.start && values.end && values.end < values.start) { setError('종료일은 시작일보다 빠를 수 없습니다.'); return }
    sending.current = true; setError(''); setPhase('processing')
    try {
      const result = await onCreate({ ...values, name: values.name.trim(), client: values.client.trim(), projectDescription: values.projectDescription?.trim() || undefined }, manager || undefined)
      if (typeof result === 'string') { setError(result); setPhase('create'); return }
      setCreated(result); setPhase('complete')
    } catch (reason) { setError(reason instanceof Error ? reason.message : '프로젝트를 만들지 못했습니다.'); setPhase('create') }
    finally { sending.current = false }
  }
  const followUp = <><li>기준선은 관련 문서를 등록한 뒤 담당자가 작성·적용합니다.</li><li>외부 연동·요청 수집은 설정 › 외부 연동에서 연결합니다.</li></>
  // 생성 화면은 프로젝트 홈 안에서 열리므로(주소가 같다) 사이드바 '프로젝트'는 이 화면을 닫아 홈으로 돌아간다
  return <AppFrame sidebar={{ active: '프로젝트', onProjects: leave }}><main className="pc-page">
    <AppGnb onBack={leave} />
    {phase === 'create' ? <div className="pc-content">
      <div className="pc-head"><button type="button" className="pc-back" onClick={leave}>← 프로젝트 목록</button>
        <h1 ref={title} tabIndex={-1}>새 프로젝트</h1></div>
      <p className="pc-intro">프로젝트 기본정보를 입력합니다. 생성 후 문서 등록·기준선 작성·외부 연동은 각각 따로 진행합니다.</p>
      <div className="pc-grid"><form className="pc-card pc-form" onSubmit={submit}>
        <p className="pc-hint">* 표시 항목은 필수입니다.</p>
        <label>프로젝트명 *<input name="name" value={values.name} onChange={event => change('name', event.target.value)} placeholder="프로젝트명 입력" required maxLength={255} /></label>
        <label>고객사 *<input name="client" list="pc-customers" value={values.client} onChange={event => change('client', event.target.value)} placeholder="고객사 선택 또는 입력" required maxLength={255} /><datalist id="pc-customers">{customers.map(name => <option key={name} value={name} />)}</datalist></label>
        <div className="pc-pair"><label>계약·프로젝트 유형<select value={values.contractType} onChange={event => change('contractType', event.target.value)}><option value="FIXED_PRICE">도급 계약</option><option value="TIME_AND_MATERIAL">준위임 계약</option></select></label>
          <label>담당자<select value={manager} onChange={event => setManager(event.target.value)}><option value="">본인 (기본)</option>{managers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
        <div className="pc-pair"><label>시작일<input type="date" name="start" value={values.start} onChange={event => change('start', event.target.value)} /></label><label>종료일<input type="date" name="end" value={values.end} min={values.start || undefined} onChange={event => change('end', event.target.value)} /></label></div>
        <label>프로젝트 설명<textarea name="description" value={values.projectDescription} onChange={event => change('projectDescription', event.target.value)} maxLength={5000} rows={5} placeholder="프로젝트의 목적과 범위를 간단히 적어 주세요." /><small>선택 입력 · 계약 범위는 문서 등록 후 기준선에서 관리합니다.</small></label>
        <section className="pc-note"><strong>관련 문서</strong><p>계약서·명세서 등은 프로젝트를 만든 뒤 개요의 문서 탭에서 등록합니다. 등록만으로 기준선에 포함되지 않습니다.</p></section>
        {error && <p role="alert" className="pc-error">{error}</p>}
        <div className="pc-actions"><button className="pc-secondary" type="button" onClick={leave}>취소</button><button className="pc-primary" type="submit">프로젝트 생성</button></div>
      </form><aside className="pc-card pc-help"><h2>생성 시 처리되는 것</h2><ul><li>프로젝트 기본정보 저장</li><li>접근 권한이 있는 사용자의 프로젝트 목록에 표시</li></ul><h2>자동으로 처리되지 않는 것</h2><ul>{followUp}</ul></aside></div>
    </div> : phase === 'processing' ? <ProjectCreationProcessing name={values.name} /> : <section className="pc-card pc-result" aria-labelledby="pc-complete-title">
      <header><h1 id="pc-complete-title" ref={title} tabIndex={-1}>프로젝트를 만들었습니다</h1><span className="pc-badge complete">생성 완료</span></header>
      <dl><div><dt>프로젝트</dt><dd>{values.name}{created?.projectId && <small className="pc-id">{created.projectId}</small>}</dd></div><div><dt>고객사 · 유형</dt><dd>{values.client} · {contractLabel[values.contractType]}</dd></div><div><dt>담당자</dt><dd>{managers.find(item => item.id === manager)?.name || managers[0]?.name || '생성한 사용자'}</dd></div><div><dt>기간</dt><dd>{values.start || '미지정'} — {values.end || '미지정'}</dd></div></dl>
      <section className="pc-note follow-up"><strong>아직 완료되지 않은 것</strong><ul>{followUp}</ul></section>
      {created?.listRefreshFailed && <p className="pc-error" role="status">프로젝트는 저장됐지만 목록을 갱신하지 못했습니다. 목록으로 돌아가 다시 조회해 주세요.</p>}
      <div className="pc-actions"><button type="button" className="pc-secondary" onClick={() => go('settings-integration')}>외부 연동 설정</button><button type="button" className="pc-primary" onClick={onClose}>프로젝트 목록으로</button></div>
    </section>}
    {cancel && <Modal label="작성을 취소할까요?" onClose={() => setCancel(false)}><h2>작성을 취소할까요?</h2><p>입력한 프로젝트 정보는 저장되지 않습니다. 프로젝트는 만들어지지 않습니다.</p><div className="pc-actions"><button className="pc-secondary" onClick={() => setCancel(false)}>계속 작성</button><button className="pc-primary" onClick={onClose}>작성 취소</button></div></Modal>}
  </main></AppFrame>
}

export function ProjectCreationProcessing({ name }: { name: string }) {
  return <section className="pc-card pc-result" role="status" aria-live="polite" aria-busy="true">
    <header><h1>프로젝트를 만드는 중입니다</h1><span className="pc-badge">처리 중</span></header>
    <p>{name} · 잠시만 기다려 주세요. 진행률은 표시하지 않습니다.</p>
    <div className="pc-process-row"><span>기본정보 저장</span><span className="pc-badge">진행 중</span></div>
    <div className="pc-process-row"><span>프로젝트 목록 반영</span><span className="pc-badge pending">대기</span></div>
    <small>생성이 끝나도 기준선 적용·외부 연동은 자동으로 이루어지지 않습니다.</small>
  </section>
}
