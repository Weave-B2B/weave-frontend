/* 프로젝트 상세 · 문서·기준선 탭 (새 디자인, 실서비스).
 * 08-7-1 표, 05-D1 문서 버전 기록, 05-D2 기준선 구성 비교(두 기준선의 실제 구성을 화면에서 대조), 05-D4~D6 새 기준선 버전(기존 기준선 API로 저장).
 * 05-D3 문서 버전 비교·나란히 보기와 05-D7 AI 다중 문서 검토는 서버 기능이 없거나 보류라 미지원 상태로 둔다 (AI 호출 없음).
 * 문서 등록·문서함·휴지통·AI 추천 등 나머지 기능은 기존 문서·기준선 화면(onDocs)에 그대로 있다 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight, ExternalLink, Info, X } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import { getCurrentBaseline, listDocuments, type BaselineDetail, type BaselineDocument, type DocumentSummary, type JudgmentRole } from '../documents/api/documents'
import { createConfirmedBaseline, getBaseline, listBaselines, listDocumentVersions, type BaselineSummary, type DocumentVersion } from '../documents/api/baselineDocs'
import { UtButton, UtModal } from '../../demo/ut56/ui'
import { SectionHead, StateBox, Tag } from '../../demo/ut56/projects/ui'
import { yearDate } from './model'

type Load<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: T }
/** 숫자 끝소리에 맞춘 '와/과' (v1과, v2와) */
const batchim = (no: number) => [1, 3, 6, 7, 8, 0].includes(no % 10)
const wa = (no: number) => batchim(no) ? '과' : '와'
const ga = (no: number) => batchim(no) ? '이' : '가'
const reul = (no: number) => batchim(no) ? '을' : '를'
const day = (iso?: string | null) => iso ? yearDate(iso) : '-'
const stamp = (iso?: string | null) => iso ? `${+iso.slice(5, 7)}. ${+iso.slice(8, 10)}. ${iso.slice(11, 16)}` : '-'
const ROLE_USE: Record<JudgmentRole, [string, string]> = { BASELINE: ['범위 판단 근거', '요청 판단·산정에 쓰여요'], REFERENCE: ['참고', '판단 근거로 쓰지 않아요'] }

type Panel = { kind: 'versions'; doc: { documentId: string; documentTitle: string } } | { kind: 'compare'; title: string; from: number; to: number }
  | { kind: 'baseline-compare' } | { kind: 'new-start' } | { kind: 'new-edit'; fromCurrent: boolean } | { kind: 'review' }

export function DocsLive({ projectId, canManage, onDocs }: { projectId: string; canManage: boolean; onDocs: () => void }) {
  const [load, setLoad] = useState<Load<{ baseline: BaselineDetail | null; documents: DocumentSummary[] }>>({ state: 'loading' })
  const [reload, setReload] = useState(0)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let live = true
    setLoad({ state: 'loading' })
    Promise.all([getCurrentBaseline(projectId), listDocuments(projectId)])
      .then(([current, documents]) => { if (live) setLoad({ state: 'ready', data: { baseline: current.currentBaseline, documents } }) })
      .catch((error) => { if (live) setLoad({ state: 'error', message: errorMessage(error) }) })
    return () => { live = false }
  }, [projectId, reload])
  const data = load.state === 'ready' ? load.data : null
  const baseline = data?.baseline || null
  const reviewable = data ? data.documents.filter((doc) => doc.latestVersion) : []
  return <section className="ut-section utp-section">
    <SectionHead title="기준선과 문서" count={baseline ? baseline.documents.length + 1 : undefined} desc="현재 적용 중인 기준과 원본 위치예요 · 판단과 산정은 각 기록 당시 버전을 따로 보관해요">
      <UtButton size="sm" disabled={!reviewable.length} onClick={() => setPanel({ kind: 'review' })}>AI로 함께 검토</UtButton>
      <UtButton size="sm" onClick={onDocs}>문서함</UtButton>
      <UtButton size="sm" variant="primary" onClick={onDocs}>문서 등록</UtButton>
    </SectionHead>
    {notice && <div className="utp-origin utp-origin-block" role="status"><Info size={16} strokeWidth={1.5} aria-hidden="true" /><span><strong>{notice}</strong></span>
      <button type="button" className="utp-link" onClick={() => setNotice('')}>닫기</button></div>}
    <div className="ut-table-wrap"><div className="utp-table-scroll"><table className="ut-table utp-table">
      <thead><tr><th>문서</th><th>버전</th><th>상태</th><th>쓰이는 곳</th></tr></thead>
      {data && baseline && <tbody>
        <tr className="clickable" onClick={() => setPanel({ kind: 'baseline-compare' })}>
          <td><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); setPanel({ kind: 'baseline-compare' }) }}>프로젝트 기준선</button>
            <small>{baseline.changeReason || `문서 ${baseline.documents.length}개 · ${day(baseline.baselineEffectiveDate)} 적용`}</small></td>
          <td className="nowrap">v{baseline.baselineVersionNo}</td><td className="nowrap">현재 적용</td>
          <td className="nowrap"><span className="strong">요청 판단·산정</span><small>AI 분석의 계약 근거</small></td>
        </tr>
        {baseline.documents.map((doc) => <DocRow key={doc.documentVersionId} doc={doc} onOpen={() => setPanel({ kind: 'versions', doc })} />)}
      </tbody>}
    </table></div>
      {load.state === 'loading' && <StateBox kind="loading" title="기준선과 문서를 불러오고 있어요" />}
      {load.state === 'error' && <StateBox kind="error" title="기준선과 문서를 불러오지 못했어요" desc={`다시 불러오기 전에는 문서가 없다고 보지 않아요. ${load.message}`} action="다시 불러오기" onAction={() => setReload((count) => count + 1)} />}
      {data && !baseline && <StateBox kind="empty" title="아직 기준선이 없어요" desc={`문서 ${data.documents.length}개가 문서함에 있어요. 기준선이 없으면 AI 범위 분석을 시작할 수 없어요.`} action={canManage ? '새 기준선 만들기' : undefined} onAction={() => setPanel({ kind: 'new-edit', fromCurrent: false })} />}
    </div>
    {data && baseline && <div className="utp-row" style={{ marginTop: 12 }}>
      <button type="button" className="utp-link" onClick={() => setPanel({ kind: 'baseline-compare' })}>이전 기준선과 비교</button>
      {canManage && <button type="button" className="utp-link" onClick={() => setPanel({ kind: 'new-start' })}>새 기준선 버전</button>}
      <span className="utp-grow" />
      <button type="button" className="utp-link" onClick={onDocs}><ExternalLink size={13} strokeWidth={1.5} aria-hidden="true" /> 기준선 이력·휴지통·AI 추천은 문서·기준선 관리에서</button>
    </div>}
    {panel?.kind === 'versions' && <VersionDrawer projectId={projectId} doc={panel.doc} currentNo={baseline?.baselineVersionNo ?? null} onClose={() => setPanel(null)} onCompare={(from, to) => setPanel({ kind: 'compare', title: panel.doc.documentTitle, from, to })} />}
    {panel?.kind === 'compare' && <CompareDrawer {...panel} onClose={() => setPanel(null)} />}
    {panel?.kind === 'baseline-compare' && baseline && <BaselineCompareDrawer projectId={projectId} current={baseline} onClose={() => setPanel(null)} />}
    {panel?.kind === 'new-start' && baseline && <NewBaselineStart current={baseline} onClose={() => setPanel(null)} onNext={(fromCurrent) => setPanel({ kind: 'new-edit', fromCurrent })} />}
    {panel?.kind === 'new-edit' && data && <NewBaselineDrawer projectId={projectId} current={baseline} fromCurrent={panel.fromCurrent} documents={data.documents}
      onClose={() => setPanel(null)} onSaved={(no) => { setPanel(null); setNotice(`기준선 v${no}${reul(no)} 저장했어요 · 지난 판단·산정은 저장 당시 기준선을 계속 참조해요`); setReload((count) => count + 1) }} />}
    {panel?.kind === 'review' && <ReviewDialog documents={reviewable} onClose={() => setPanel(null)} />}
  </section>
}

function DocRow({ doc, onOpen }: { doc: BaselineDocument; onOpen: () => void }) {
  const [use, useDesc] = ROLE_USE[doc.judgmentRole]
  const newer = doc.latestDocumentVersionNo != null && doc.latestDocumentVersionNo > doc.documentVersionNo
  return <tr className="clickable" onClick={onOpen}>
    <td><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); onOpen() }}>{doc.documentTitle}</button>
      <small>{doc.documentCode}{doc.documentEffectiveDate ? ` · ${day(doc.documentEffectiveDate)} 효력` : ''}{doc.processingStatus === 'FAILED' ? ' · 내용 읽기 실패' : ''}</small></td>
    <td className="nowrap">v{doc.documentVersionNo}{newer && <small>v{doc.latestDocumentVersionNo} 등록됨 · 기준선 밖</small>}</td>
    <td className="nowrap">{doc.roleDisplay === 'UNDER_REVIEW' ? '검토 중' : doc.judgmentRole === 'BASELINE' ? '현재 적용' : '참조'}</td>
    <td className="nowrap"><span className="strong">{use}</span><small>{useDesc}</small></td>
  </tr>
}

/** 오른쪽 Drawer. Esc·바깥 누르기로 닫고, 연 곳으로 초점을 돌려준다 */
function Drawer({ title, desc, onClose, footer, children }: { title: string; desc?: ReactNode; onClose: () => void; footer?: ReactNode; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.() }
  }, [onClose])
  return <div className="uto-drawer-dim" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={panel} className="uto-drawer" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
      <header><div><h2>{title}</h2>{desc && <p>{desc}</p>}</div><button type="button" className="ut-icon-button" aria-label="닫기" onClick={onClose}><X size={20} strokeWidth={1.5} /></button></header>
      <div className="uto-drawer-body utp-drawer-body">{children}</div>
      <footer>{footer || <UtButton onClick={onClose}>닫기</UtButton>}</footer>
    </div>
  </div>
}
const Callout = ({ tone = 'info', title, children }: { tone?: 'info' | 'warning'; title: string; children?: ReactNode }) =>
  <div className={`utp-callout ${tone}`} role={tone === 'warning' ? 'alert' : 'note'}>
    {tone === 'warning' ? <AlertTriangle size={18} strokeWidth={1.5} aria-hidden="true" /> : <Info size={18} strokeWidth={1.5} aria-hidden="true" />}
    <div><strong>{title}</strong>{children && <p>{children}</p>}</div>
  </div>

function useAsync<T>(run: () => Promise<T>, deps: unknown[]) {
  const [value, setValue] = useState<Load<T>>({ state: 'loading' })
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let live = true
    setValue({ state: 'loading' })
    run().then((data) => { if (live) setValue({ state: 'ready', data }) }).catch((error) => { if (live) setValue({ state: 'error', message: errorMessage(error) }) })
    return () => { live = false }
  }, [...deps, retry]) // eslint-disable-line react-hooks/exhaustive-deps
  return [value, () => setRetry((count) => count + 1)] as const
}

/* 05-D1 문서 버전 기록 */
function VersionDrawer({ projectId, doc, currentNo, onClose, onCompare }: { projectId: string; doc: { documentId: string; documentTitle: string }; currentNo: number | null; onClose: () => void; onCompare: (from: number, to: number) => void }) {
  const [versions, retry] = useAsync(() => listDocumentVersions(projectId, doc.documentId).then((rows) => [...rows].sort((a, b) => b.documentVersionNo - a.documentVersionNo)), [projectId, doc.documentId])
  return <Drawer title="문서 버전 기록" desc={`${doc.documentTitle} · 등록한 버전만 보여요 · 새 버전을 등록해도 이전 버전은 남아요`} onClose={onClose}>
    {versions.state === 'loading' && <StateBox kind="loading" title="버전을 불러오고 있어요" />}
    {versions.state === 'error' && <StateBox kind="error" title="버전을 불러오지 못했어요" desc={versions.message} action="다시 불러오기" onAction={retry} />}
    {versions.state === 'ready' && <ul className="utp-version-list">{versions.data.map((version, index) => {
      const previous = versions.data[index + 1]
      return <li key={version.documentVersionId}>
        <div><strong>v{version.documentVersionNo}</strong>{currentNo != null && version.includedBaselineVersionNos.includes(currentNo) && <Tag tone="brand">현재</Tag>}{index === 0 && !(currentNo != null && version.includedBaselineVersionNos.includes(currentNo)) && <Tag>최신 · 기준선 밖</Tag>}{version.documentApprovalStatus === 'DRAFT' && <Tag>초안</Tag>}
          <p>{[stamp(version.createdAt), version.createdByName, version.versionNote, version.includedBaselineVersionNos.length ? `기준선 ${version.includedBaselineVersionNos.map((no) => `v${no}`).join('·')}에 포함` : '기준선에 없음'].filter(Boolean).join(' · ')}</p></div>
        {previous && <button type="button" className="utp-link" onClick={() => onCompare(previous.documentVersionNo, version.documentVersionNo)}>v{previous.documentVersionNo}{wa(previous.documentVersionNo)} 비교</button>}
      </li>
    })}</ul>}
    <Callout title="버전을 되돌리지 않아요">이전 버전 내용을 다시 쓰려면 새 버전으로 등록해요. 판단과 산정은 그때 참조한 버전에 고정돼요.</Callout>
  </Drawer>
}

/* 05-D3·D3b 문서 버전 비교 — 비교 서버 기능이 없어 결과를 만들어 내지 않는다 */
function CompareDrawer({ title, from, to, onClose }: { title: string; from: number; to: number; onClose: () => void }) {
  const [side, setSide] = useState(false)
  return <Drawer title="문서 버전 비교" desc={`${title} · v${from} ↔ v${to}`} onClose={onClose}
    footer={<><UtButton onClick={() => setSide(!side)}>{side ? '요약 보기' : '나란히 보기'}</UtButton><UtButton onClick={onClose}>닫기</UtButton></>}>
    <div className="ut-table-wrap"><div className="ut-state restricted" role="status"><strong>{side ? '나란히 보기는 준비 중이에요' : '버전 비교는 준비 중이에요'}</strong>
      <p>두 버전의 바뀐 곳을 찾는 서버 기능이 아직 없어요. 바뀐 곳을 추측해 보여 주지 않아요. 각 버전 원본은 문서·기준선 관리에서 열어 볼 수 있어요.</p></div></div>
  </Drawer>
}

/* 05-D2 기준선 구성 비교 — 두 기준선에 실제로 들어 있는 문서 버전을 대조한다 */
type Diff = { title: string; kind: '버전 다름' | '같음' | '추가' | '제외' | '확인 불가'; detail: string }
export function diffBaselines(previous: BaselineDetail, current: BaselineDetail): Diff[] {
  const prev = new Map(previous.documents.map((doc) => [doc.documentId, doc])), next = new Map(current.documents.map((doc) => [doc.documentId, doc]))
  const rows: Diff[] = []
  for (const doc of current.documents) {
    const old = prev.get(doc.documentId)
    if (!old) rows.push({ title: doc.documentTitle, kind: '추가', detail: `v${current.baselineVersionNo}에 새로 포함 · v${doc.documentVersionNo}` })
    else if (old.documentVersionNo == null || doc.documentVersionNo == null) rows.push({ title: doc.documentTitle, kind: '확인 불가', detail: '구성 기록에 버전 정보가 없어 비교하지 못했어요' })
    else if (old.documentVersionId !== doc.documentVersionId) rows.push({ title: doc.documentTitle, kind: '버전 다름', detail: `v${old.documentVersionNo} → v${doc.documentVersionNo}` })
    else rows.push({ title: doc.documentTitle, kind: '같음', detail: `두 기준선 모두 v${doc.documentVersionNo}` })
  }
  for (const doc of previous.documents) if (!next.has(doc.documentId)) rows.push({ title: doc.documentTitle, kind: '제외', detail: `v${previous.baselineVersionNo}에만 있었어요 · 문서함에는 그대로 남아 있어요` })
  return rows
}
function BaselineCompareDrawer({ projectId, current, onClose }: { projectId: string; current: BaselineDetail; onClose: () => void }) {
  const [result, retry] = useAsync(async () => {
    const list = await listBaselines(projectId)
    const previous = list.filter((item: BaselineSummary) => item.baselineVersionNo < current.baselineVersionNo).sort((a, b) => b.baselineVersionNo - a.baselineVersionNo)[0]
    return previous ? { previous: await getBaseline(projectId, previous.baselineId) } : { previous: null }
  }, [projectId, current.baselineId])
  const prev = result.state === 'ready' ? result.data.previous : null
  const rows = prev ? diffBaselines(prev, current) : []
  const unknown = rows.filter((row) => row.kind === '확인 불가').length
  return <Drawer title="기준선 구성 비교" desc={prev ? `프로젝트 기준선 v${prev.baselineVersionNo} (${day(prev.createdAt)}) ↔ v${current.baselineVersionNo} (${day(current.createdAt)}) · 비교만 해요, 기준선은 바뀌지 않아요` : '비교만 해요, 기준선은 바뀌지 않아요'} onClose={onClose}>
    {result.state === 'loading' && <StateBox kind="loading" title="이전 기준선을 불러오고 있어요" />}
    {result.state === 'error' && <StateBox kind="error" title="이전 기준선을 불러오지 못했어요" desc={result.message} action="다시 불러오기" onAction={retry} />}
    {result.state === 'ready' && !prev && <StateBox kind="empty" title="비교할 이전 기준선이 없어요" desc={`지금 기준선 v${current.baselineVersionNo}${ga(current.baselineVersionNo)} 첫 기준선이에요.`} />}
    {prev && <ul className="utp-version-list">{rows.map((row) => <li key={`${row.kind}-${row.title}`}><div>
      <strong>{row.title}</strong><Tag tone={row.kind === '버전 다름' ? 'warning' : row.kind === '확인 불가' ? 'danger' : 'neutral'}>{row.kind}</Tag><p>{row.detail}</p></div></li>)}</ul>}
    {unknown > 0 && <Callout tone="warning" title="구성 정보가 일부 없어요">문서 {unknown}개의 버전을 확인하지 못했어요. 확인할 수 없는 문서는 같다고 보지 않아요.</Callout>}
  </Drawer>
}

/* 05-D4 새 기준선 버전 · 시작 방식 */
function NewBaselineStart({ current, onClose, onNext }: { current: BaselineDetail; onClose: () => void; onNext: (fromCurrent: boolean) => void }) {
  const [fromCurrent, setFromCurrent] = useState(true)
  return <UtModal title="새 기준선 버전을 어떻게 시작할까요?" onClose={onClose} width={480}
    footer={<><UtButton onClick={onClose}>취소</UtButton><UtButton variant="primary" onClick={() => onNext(fromCurrent)}>다음</UtButton></>}>
    <fieldset className="utp-choice"><legend className="wv-sr-only">시작 방식</legend>
      <label><input type="radio" checked={fromCurrent} onChange={() => setFromCurrent(true)} /><span><strong>현재 v{current.baselineVersionNo}에서 시작</strong><small>문서 {current.documents.length}개를 그대로 가져와 바꿀 것만 고쳐요</small></span></label>
      <label><input type="radio" checked={!fromCurrent} onChange={() => setFromCurrent(false)} /><span><strong>빈 기준선에서 시작</strong><small>문서함에서 하나씩 불러와요</small></span></label>
    </fieldset>
  </UtModal>
}

/* 05-D5 작성 · D5x 이탈 확인 · D6 저장 문서 불러오기. 저장은 기존 기준선 API(현재 기준선이 그 사이 바뀌면 서버가 거절) */
type DraftDoc = { documentId: string; documentTitle: string; documentVersionId: string; documentVersionNo: number; judgmentRole: JudgmentRole; note: string }
function NewBaselineDrawer({ projectId, current, fromCurrent, documents, onClose, onSaved }: { projectId: string; current: BaselineDetail | null; fromCurrent: boolean; documents: DocumentSummary[]; onClose: () => void; onSaved: (no: number) => void }) {
  const initial: DraftDoc[] = fromCurrent && current ? current.documents.map((doc) => ({ documentId: doc.documentId, documentTitle: doc.documentTitle, documentVersionId: doc.documentVersionId, documentVersionNo: doc.documentVersionNo, judgmentRole: doc.judgmentRole, note: doc.documentCode })) : []
  const [draft, setDraft] = useState(initial)
  const [reason, setReason] = useState('')
  const [picking, setPicking] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')
  const next = (current?.baselineVersionNo || 0) + 1
  const dirty = reason.trim() !== '' || JSON.stringify(draft) !== JSON.stringify(initial)
  const close = () => dirty ? setLeaving(true) : onClose()
  const save = async () => {
    setSaving(true); setFailure('')
    try {
      const created = await createConfirmedBaseline(projectId, draft.map((doc) => ({ documentVersionId: doc.documentVersionId, judgmentRole: doc.judgmentRole })), null, reason.trim(), current?.baselineId ?? null)
      onSaved(created.baselineVersionNo)
    } catch (error) { setFailure(errorMessage(error)) } finally { setSaving(false) }
  }
  const canSave = !!reason.trim() && draft.some((doc) => doc.judgmentRole === 'BASELINE') && !saving
  return <>
    <Drawer title={`새 기준선 v${next} 작성`} desc={`${current && fromCurrent ? `기준선 v${current.baselineVersionNo}에서 시작` : '빈 기준선에서 시작'} · 문서 ${draft.length}개 · 저장하기 전까지 ${current ? `v${current.baselineVersionNo}${ga(current.baselineVersionNo)} 그대로 적용돼요` : '기준선이 없어요'}`} onClose={close}
      footer={<><UtButton onClick={close}>취소</UtButton><UtButton variant="primary" disabled={!canSave} onClick={() => void save()}>{saving ? '저장하고 있어요' : `기준선 v${next} 저장`}</UtButton></>}>
      <ul className="utp-version-list">{draft.map((doc) => <li key={doc.documentId}><div>
        <strong>{doc.documentTitle}</strong><Tag>v{doc.documentVersionNo}</Tag>
        <p>{doc.judgmentRole === 'BASELINE' ? '판단 근거' : '참고'}{doc.note ? ` · ${doc.note}` : ''} · 버전 바꾸기는 저장 문서 불러오기에서</p></div>
        <button type="button" className="utp-link" onClick={() => setDraft(draft.filter((item) => item.documentId !== doc.documentId))}>빼기</button></li>)}</ul>
      {!draft.length && <p className="utp-muted">아직 넣은 문서가 없어요. 판단 근거 문서가 1개 이상 있어야 저장할 수 있어요.</p>}
      <button type="button" className="utp-link" onClick={() => setPicking(true)}>저장 문서 불러오기</button>
      <label className="utp-field"><span>변경 사유 (필수)</span>
        <textarea rows={4} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="예) 결제 실패 안내를 운영 정책서와 맞추려고 기능명세서 새 버전을 넣어요" />
        <small>기준선 기록에 남아요. 고객에게 보내지 않아요.</small></label>
      {failure && <Callout tone="warning" title="저장하지 못했어요">{failure} · 기준선은 바뀌지 않았고 작성한 내용은 그대로 있어요.</Callout>}
      <Callout title="저장해도 지난 기록은 그대로예요">{current ? `이미 저장된 판단과 산정은 v${current.baselineVersionNo}${reul(current.baselineVersionNo)} 계속 참조해요. v${next} 저장 뒤 새로 하는 판단부터 v${next}${reul(next)} 써요.` : `v${next} 저장 뒤부터 AI 범위 분석을 시작할 수 있어요.`}</Callout>
    </Drawer>
    {picking && <PickDocument projectId={projectId} documents={documents} draft={draft} onClose={() => setPicking(false)}
      onPick={(doc) => { setDraft([...draft.filter((item) => item.documentId !== doc.documentId), doc]); setPicking(false) }} />}
    {leaving && <UtModal title="작성 중인 기준선을 버릴까요?" onClose={() => setLeaving(false)} width={420}
      footer={<><UtButton variant="danger" onClick={onClose}>버리기</UtButton><FocusButton onClick={() => setLeaving(false)}>계속 작성</FocusButton></>}>
      <p>저장하지 않은 문서 구성과 변경 사유가 사라져요. 현재 기준선은 바뀌지 않아요.</p></UtModal>}
  </>
}

function PickDocument({ projectId, documents, draft, onClose, onPick }: { projectId: string; documents: DocumentSummary[]; draft: DraftDoc[]; onClose: () => void; onPick: (doc: DraftDoc) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const [versions, setVersions] = useState<Record<string, Load<DocumentVersion[]>>>({})
  const [chosen, setChosen] = useState<{ doc: DocumentSummary; version: DocumentVersion } | null>(null)
  const expand = (doc: DocumentSummary) => {
    setOpen(open === doc.documentId ? null : doc.documentId)
    if (versions[doc.documentId]) return
    setVersions((current) => ({ ...current, [doc.documentId]: { state: 'loading' } }))
    listDocumentVersions(projectId, doc.documentId).then((rows) => setVersions((current) => ({ ...current, [doc.documentId]: { state: 'ready', data: [...rows].sort((a, b) => b.documentVersionNo - a.documentVersionNo) } })))
      .catch((error) => setVersions((current) => ({ ...current, [doc.documentId]: { state: 'error', message: errorMessage(error) } })))
  }
  const inDraft = (doc: DocumentSummary) => draft.find((item) => item.documentId === doc.documentId)
  const same = chosen && inDraft(chosen.doc)?.documentVersionId === chosen.version.documentVersionId
  return <UtModal title="저장 문서 불러오기" onClose={onClose} width={560}
    footer={<><UtButton onClick={onClose}>취소</UtButton><UtButton variant="primary" disabled={!chosen || !!same}
      onClick={() => chosen && onPick({ documentId: chosen.doc.documentId, documentTitle: chosen.doc.documentTitle, documentVersionId: chosen.version.documentVersionId, documentVersionNo: chosen.version.documentVersionNo, judgmentRole: inDraft(chosen.doc)?.judgmentRole || 'BASELINE', note: chosen.doc.documentCode })}>불러오기</UtButton></>}>
    <p className="utp-muted">문서함 {documents.length}개 · 기준선은 불러올 수 없어요 · 저장하기 전까지 적용되지 않아요</p>
    <ul className="utp-pick-list">{documents.map((doc) => {
      const state = versions[doc.documentId], current = inDraft(doc)
      return <li key={doc.documentId}>
        <button type="button" className="utp-pick-head" aria-expanded={open === doc.documentId} onClick={() => expand(doc)}>
          {open === doc.documentId ? <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /> : <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />}
          <strong>{doc.documentTitle}</strong><small>{current ? `작성 중 v${current.documentVersionNo}` : '기준선에 없음'}{doc.latestVersion ? ` · 최신 v${doc.latestVersion.documentVersionNo}` : ''}</small></button>
        {open === doc.documentId && <div className="utp-pick-body">
          {state?.state === 'loading' && <p className="utp-muted">버전을 불러오고 있어요</p>}
          {state?.state === 'error' && <p role="alert">버전을 불러오지 못했어요 · {state.message}</p>}
          {state?.state === 'ready' && state.data.map((version) => <label key={version.documentVersionId}>
            <input type="radio" name="pick-version" checked={chosen?.version.documentVersionId === version.documentVersionId} onChange={() => setChosen({ doc, version })} />
            v{version.documentVersionNo} · {stamp(version.createdAt)}{version.versionNote ? ` · ${version.versionNote}` : ''}{current?.documentVersionId === version.documentVersionId ? ' · 지금 작성 중인 버전' : ''}</label>)}
        </div>}
      </li>
    })}</ul>
    {same && <p className="utp-muted">고른 버전이 이미 들어 있어 바뀐 것이 없어요.</p>}
  </UtModal>
}

/** 창이 열린 뒤 기본 초점을 받는 버튼 (창 자체가 초점을 가져간 다음에 옮긴다) */
function FocusButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => { const frame = requestAnimationFrame(() => ref.current?.focus()); return () => cancelAnimationFrame(frame) }, [])
  return <button ref={ref} type="button" className="ut-button primary md" onClick={onClick}>{children}</button>
}

/* 05-D7 AI 다중 문서 검토 — 실서비스에서는 아직 열지 않는다 (AI 호출 비용·신규 기능 보류). 대상만 보여 주고 시작은 막는다 */
function ReviewDialog({ documents, onClose }: { documents: DocumentSummary[]; onClose: () => void }) {
  const [picked, setPicked] = useState<string[]>(documents.slice(0, 2).map((doc) => doc.documentId))
  const [baseline, setBaseline] = useState(false)
  const [question, setQuestion] = useState('')
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((item) => item !== id) : [...picked, id])
  const scopeError = baseline ? '프로젝트 기준선은 검토 대상이 아니에요. 기준선에 든 문서를 하나씩 골라 주세요.' : picked.length < 2 ? '문서를 2개 이상 골라 주세요.' : ''
  return <UtModal title={`문서 ${picked.length}개를 AI로 함께 검토할까요?`} onClose={onClose} width={560}
    footer={<><UtButton onClick={onClose}>닫기</UtButton><UtButton variant="primary" disabled title="준비 중이에요">검토 시작</UtButton></>}>
    <p className="utp-muted">고른 문서끼리 어긋나는 내용과 빠진 내용을 찾는 기능이에요. 결과는 참고용이고 문서와 기준선은 바뀌지 않아요.</p>
    <fieldset className="utp-pick-body" style={{ padding: '12px 0 0', border: 0, margin: 0 }}><legend className="wv-sr-only">검토할 문서</legend>
      {documents.map((doc) => <label key={doc.documentId}><input type="checkbox" checked={picked.includes(doc.documentId)} onChange={() => toggle(doc.documentId)} />
        <strong>{doc.documentTitle}</strong><Tag>v{doc.latestVersion!.documentVersionNo}</Tag></label>)}
      <label><input type="checkbox" checked={baseline} onChange={() => setBaseline(!baseline)} /><strong>프로젝트 기준선</strong></label>
    </fieldset>
    {scopeError && <p role="alert" className="utp-field-error">{scopeError}</p>}
    <label className="utp-field" style={{ marginTop: 16 }}><span>무엇을 확인할까요? (선택)</span>
      <textarea rows={3} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="예) 결제 실패 안내 횟수가 두 문서에서 같은지 확인해 줘" />
      <small>비워 두면 어긋나는 내용 전체를 찾아요.</small></label>
    <Callout tone="warning" title="이 화면에서는 아직 검토를 시작할 수 없어요">새 화면의 AI 다중 문서 검토(진행·결과)는 준비 중이에요. 실제 AI를 부르지 않았고 사용량도 들지 않았어요.</Callout>
  </UtModal>
}
