import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronsUpDown, Trash2 } from 'lucide-react'
import type { JudgmentRole } from './api/documents'
import type { BaselineSummary } from './api/baselineDocs'
import { errorMessage } from '../../shared/api/client'
import { Modal } from '../../components/Modal'
import { MoreMenu } from '../../components/MoreMenu'
import { aiState, type BaseDoc, type BaselineOption, busy, docLabel, dot, type Draft, judgeable, judgeHint, roleLabel, type Snapshot, type Source, typeName } from './baselineDocsModel'
import { Back, Pill, useOnce } from './baselineDocsParts'

/* 기준선 기본 (현재 / 과거 기준선 열람) */
export function BaselineView({ data, source, viewId, canJudge, onCurrent, onHistory, onCompare, onNewVersion, onRole, onRemove, onPreview, onDetail, onAdopt }: {
  data: Snapshot; source: Source; viewId?: string; canJudge: boolean; onCurrent: () => void; onAdopt: (b: { id: string; no: number }) => Promise<void>; onHistory: () => void; onCompare: () => void; onNewVersion: () => void
  onRole: (doc: BaseDoc, role: JudgmentRole) => void; onRemove: (doc: BaseDoc) => void; onPreview: (doc: BaseDoc) => void; onDetail: (documentId: string) => void
}) {
  const option = viewId ? data.baselines.find((b) => b.id === viewId) : undefined
  const [past, setPast] = useState<BaseDoc[] | null>(null)
  useEffect(() => { if (viewId) source.baselineDocs(viewId).then(setPast).catch(() => setPast([])) }, [viewId, source])
  const [sort, setSort] = useState<'asc' | 'desc' | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const readonly = !!viewId && !option?.current
  const base = readonly ? past : data.baseline?.docs || []
  const no = readonly ? option?.no : data.baseline?.no
  const effective = readonly ? option?.effective : data.baseline?.effective
  const docs = !base ? null : sort ? [...base].sort((a, b) => a.title.localeCompare(b.title, 'ko') * (sort === 'asc' ? 1 : -1)) : base
  // 추출에 실패한 문서는 AI가 읽을 내용이 없어 어느 역할로도 쓰이지 않는다 (#142). 숫자만 줄여 숨기지 않고 상태를 그대로 표시한다.
  const [adoptAsk, setAdoptAsk] = useState(false)
  const [adopting, setAdopting] = useState(false)
  const totalCount = readonly ? (base?.length ?? 0) : (data.baseline?.totalCount ?? base?.length ?? 0)
  const unusable = readonly ? (base || []).filter((x) => x.processing === 'FAILED').length : (data.baseline?.failedCount ?? (base || []).filter((x) => x.processing === 'FAILED').length)
  const searchable = readonly ? (base || []).filter((x) => x.processing === 'READY').length : (data.baseline?.searchableCount ?? (base || []).filter((x) => x.processing === 'READY').length)
  const judged = (base || []).filter((x) => x.role === 'BASELINE' && x.processing !== 'FAILED').length
  const countText = `포함 문서 ${totalCount} · 검색 가능 ${searchable}${unusable ? ` · 추출 실패 ${unusable}` : ''}`
  return <>
    <h2 className="wv-bd__section">기준선 문서</h2>
    <div className="wv-bd__version">
      <div><p><strong>V{no ?? '-'}</strong>{readonly ? <span className="wv-bd__dot is-muted">과거 기준선 · 열람 전용</span> : <span className="wv-bd__dot">현재 적용</span>}</p>
        <small>{dot(effective)}부터 적용{readonly ? '' : ` · ${countText}`}</small></div>
      {readonly ? <>
        <button type="button" onClick={onCurrent}>← 현재 기준선 보기</button>
        <button type="button" className="is-primary" disabled={!canJudge || adopting} title={canJudge ? undefined : judgeHint} onClick={() => setAdoptAsk(true)}>이 기준선 채택</button>
        {adoptAsk && <Modal label="기준선 채택" onClose={() => setAdoptAsk(false)} className="wv-bd-modal is-small">
          <div className="wv-bd-modal__head"><h2>기준선 채택</h2></div>
          <p className="wv-bd-modal__label">V{no} 기준선을 다시 채택할까요?</p>
          <p className="wv-bd__muted">V{no}의 문서 {(base || []).filter((x) => data.docs.some((d) => d.documentId === x.documentId)).length}개가 오늘부터 바로 현재 기준선으로 적용돼요. 기록에는 새 번호로 남고, 지난 기준선과 판단 기록은 그대로예요.</p>
          {(() => { const gone = (base || []).filter((x) => !data.docs.some((d) => d.documentId === x.documentId)); return gone.length > 0 && <p className="wv-bd__warning">{gone.length === (base || []).length ? '이 기준선의 문서가 모두 휴지통에 있어 채택할 수 없어요. 휴지통에서 먼저 복원해 주세요.' : `휴지통에 있는 문서 ${gone.length}개(${gone.map((x) => x.title).join(', ')})는 빼고 채택돼요.`}</p> })()}
          <div className="wv-bd-modal__actions"><button type="button" disabled={adopting} onClick={() => setAdoptAsk(false)}>취소</button>
            <button type="button" className="is-primary" disabled={adopting} onClick={async () => { setAdopting(true); try { await onAdopt({ id: viewId!, no: no! }) } finally { setAdopting(false); setAdoptAsk(false) } }}>{adopting ? '처리 중…' : '채택'}</button></div>
        </Modal>}</> : <>
        <button type="button" onClick={onHistory}>이전 기준선</button>
        <button type="button" onClick={onCompare} disabled={data.baselines.length < 2} title={data.baselines.length < 2 ? '비교할 다른 기준선이 없어요.' : undefined}>기준선 구성 비교</button>
        <button type="button" className="is-primary" onClick={onNewVersion} disabled={!canJudge} title={canJudge ? undefined : judgeHint}>새 기준선 만들기</button></>}
    </div>
    <div className="wv-bd__card">
      <div className="wv-bd__card-head"><h3>문서 목록</h3><span>{base ? countText : '…'}</span></div>
      <table className="wv-bd__table">
        <thead><tr>
          <th><button type="button" className="wv-bd__sort" onClick={() => setSort(sort === 'asc' ? 'desc' : 'asc')} aria-label="문서 이름순 정렬">문서 <ChevronsUpDown size={14} /></button></th>
          <th>문서 유형</th><th>문서 버전</th><th>AI 사용 방식</th><th aria-label="동작" />
        </tr></thead>
        <tbody>{!docs ? <tr><td colSpan={5} className="wv-bd__none">불러오는 중…</td></tr> : docs.length === 0 ? <tr><td colSpan={5} className="wv-bd__none">포함된 문서가 없어요.</td></tr> : docs.map((x) => <tr key={x.documentVersionId}>
          <td className="wv-bd__name">{x.title}{busy(x.processing) && <small>{aiState(x.processing)[0]}</small>}{x.processing === 'FAILED' && <small className="is-danger">추출 실패 · AI 근거로 쓰이지 않아요</small>}</td>
          <td>{docLabel(data.docs, x.documentId, x.type)[1]}</td><td>V{x.versionNo}</td><td><span className={`wv-bd__chip${x.processing === 'FAILED' ? ' is-danger' : ''}`}>{x.processing === 'FAILED' ? '사용 안 됨 · 추출 실패' : roleLabel(x.role)}</span></td>
          <td><MoreMenu open={menu === x.documentVersionId} onToggle={(open) => setMenu(open ? x.documentVersionId : null)} label={`${x.title} 더보기`} items={[
            { label: '미리보기', onClick: () => onPreview(x) }, { label: '문서 상세', onClick: () => onDetail(x.documentId) },
            ...(readonly || !canJudge ? [] : [
              ...(x.processing !== 'FAILED' && (x.role === 'BASELINE' || judgeable(x.type)) ? [{ label: x.role === 'BASELINE' ? '참고용으로 바꾸기' : '판단 근거로 사용', onClick: () => onRole(x, x.role === 'BASELINE' ? 'REFERENCE' : 'BASELINE') }] : []),
              { label: '기준선에서 빼기', danger: true, onClick: () => onRemove(x) }]),
          ]} /></td>
        </tr>)}</tbody>
      </table>
      <p className="wv-bd__summary">판단 근거 {judged} · 참고용 {(base?.length || 0) - judged - unusable} · 검색 가능 {searchable}{unusable ? ` · 사용 안 됨(추출 실패) ${unusable}` : ''}</p>
    </div>
  </>
}

/* 기준선 / 버전 기록 · Overlay */
/* 기준선 / 이전 기준선 — 열람·채택·삭제 */
export function HistoryView({ data, source, canJudge, onBack, onOpen, onRevert, onDelete, onTrash }: { data: Snapshot; source: Source; canJudge: boolean; onBack: () => void; onOpen: (id: string) => void
  onRevert: (b: BaselineOption) => Promise<void>; onDelete: (b: BaselineOption) => Promise<void>; onTrash: () => void }) {
  const list = data.baselines.length ? data.baselines : data.baseline ? [{ id: data.baseline.id, no: data.baseline.no, effective: data.baseline.effective, count: data.baseline.docs.length, current: true }] : []
  const [confirm, setConfirm] = useState<{ kind: 'revert'; b: BaselineOption } | { kind: 'delete' } | null>(null)
  const [busy, setBusy] = useState(false)
  // 채택 전에 휴지통 문서가 섞였는지 미리 알려 준다 (QA E-26·27)
  const [revertGone, setRevertGone] = useState<{ total: number; gone: string[] } | null>(null)
  const revertId = confirm?.kind === 'revert' ? confirm.b.id : null
  useEffect(() => {
    setRevertGone(null); if (!revertId) return
    source.baselineDocs(revertId).then((items) => setRevertGone({ total: items.length, gone: items.filter((x) => !data.docs.some((d) => d.documentId === x.documentId)).map((x) => x.title) })).catch(() => {})
  }, [revertId, source, data.docs])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const pmHint = canJudge ? undefined : '프로젝트 PM만 할 수 있어요.'
  const sel = list.filter((b) => picked.has(b.id))
  const locked = sel.filter((b) => b.current || b.blocked)
  const deleteHint = pmHint || (!sel.length ? '삭제할 기준선을 선택해 주세요.' : undefined)
    || (locked.length ? `삭제할 수 없는 기준선이 있어요. 선택에서 빼 주세요: ${locked.map((b) => `V${b.no}(${b.current ? '현재 적용 중' : b.blocked})`).join(', ')}` : undefined)
  const adoptHint = pmHint || (sel.length !== 1 ? '채택할 기준선을 하나만 선택해 주세요.' : sel[0].current ? '이미 현재 적용 중인 기준선이에요.' : undefined)
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return <>
    <Back label="기준선" onClick={onBack} />
    <div className="wv-bd__archive-head">
      <div><h2>이전 기준선</h2><p>지난 기준선을 열람하거나, 하나를 골라 바로 현재 기준선으로 채택할 수 있어요. 버전 번호가 높다고 더 좋은 기준선은 아니에요.</p></div>
      <div className="wv-bd__head-actions">
        <button type="button" className="is-delete" disabled={!!deleteHint || busy} title={deleteHint} onClick={() => setConfirm({ kind: 'delete' })}>{`삭제${sel.length ? ` (${sel.length})` : ''}`}</button>
        <button type="button" onClick={onTrash}><Trash2 size={14} />기준선 휴지통</button>
        <button type="button" className="is-primary" disabled={!!adoptHint || busy} title={adoptHint} onClick={() => setConfirm({ kind: 'revert', b: sel[0] })}>기준선 채택</button></div>
    </div>
    {!!locked.length && <p className="wv-bd__warning">{deleteHint}</p>}
    <table className="wv-bd__table is-flat is-history">
      <thead><tr><th className="wv-bd__check"><input type="checkbox" aria-label="기준선 모두 선택" disabled={!list.length} checked={list.length > 0 && list.every((b) => picked.has(b.id))}
        onChange={(e) => setPicked(e.target.checked ? new Set(list.map((b) => b.id)) : new Set())} /></th><th>버전</th><th>적용 기간</th><th>포함 문서</th><th>상태</th><th aria-label="동작" /></tr></thead>
      <tbody>{!list.length ? <tr><td colSpan={6} className="wv-bd__none">아직 기준선이 없어요.</td></tr> : list.map((b, i) => <tr key={b.id} className={picked.has(b.id) ? 'is-picked' : undefined}>
        <td className="wv-bd__check"><input type="checkbox" aria-label={`V${b.no} 선택`} checked={picked.has(b.id)} onChange={() => toggle(b.id)} /></td>
        <td className="wv-bd__name">V{b.no}{b.reason?.endsWith('기준선 채택') && (() => { const src = Number(/^V(\d+)/.exec(b.reason!)?.[1]); const gone = !list.some((x) => x.no === src)
          return <small className="wv-bd__sub" title={gone ? '채택한 원래 기준선은 지금 기준선 휴지통에 있거나 지워졌어요.' : undefined}>{b.reason}{gone ? ' (원본은 휴지통)' : ''}</small> })()}</td>
        <td>{dot(b.effective)}{b.current ? ' ~ 현재' : ` ~ ${dot(list[i - 1]?.effective)}`}</td>
        <td>{b.count}개</td>
        <td>{b.current ? <Pill tone="ok">현재 적용</Pill> : <Pill tone="dark">지난 버전</Pill>}{!b.current && b.blocked && <small className="wv-bd__sub" title={b.blocked}>삭제 불가</small>}</td>
        <td className="wv-bd__actions">
          <button type="button" onClick={() => onOpen(b.id)}>{b.current ? '현재 보기' : '열람'}</button>
        </td></tr>)}</tbody>
    </table>
    {confirm && <Modal label={confirm.kind === 'revert' ? '기준선 채택' : '기준선 삭제'} onClose={() => setConfirm(null)} className="wv-bd-modal is-small">
      <div className="wv-bd-modal__head"><h2>{confirm.kind === 'revert' ? '기준선 채택' : '기준선 삭제'}</h2></div>
      <p className="wv-bd-modal__label">{confirm.kind === 'revert' ? `V${confirm.b.no} 기준선을 다시 채택할까요?` : `${sel.map((b) => `V${b.no}`).join(', ')} 기준선을 휴지통으로 옮길까요?`}</p>
      <p className="wv-bd__muted">{confirm.kind === 'revert'
        ? `V${confirm.b.no}의 문서 ${revertGone ? revertGone.total - revertGone.gone.length : confirm.b.count}개가 오늘부터 바로 현재 기준선으로 적용돼요. 기록에는 새 번호로 남고(“V${confirm.b.no} 기준선 채택”), 지난 기준선과 판단 기록은 그대로예요.`
        : '이전 기준선 목록에서 빠져요. 버전 번호는 다시 매기지 않고, 기준선 휴지통에서 복원할 수 있어요.'}</p>
      {confirm.kind === 'revert' && revertGone && revertGone.gone.length > 0 && <p className="wv-bd__warning">{revertGone.gone.length === revertGone.total ? '이 기준선의 문서가 모두 휴지통에 있어 채택할 수 없어요. 휴지통에서 먼저 복원해 주세요.' : `휴지통에 있는 문서 ${revertGone.gone.length}개(${revertGone.gone.join(', ')})는 빼고 채택돼요.`}</p>}
      <div className="wv-bd-modal__actions"><button type="button" disabled={busy} onClick={() => setConfirm(null)}>취소</button>
        <button type="button" className={confirm.kind === 'delete' ? 'is-delete' : 'is-primary'} disabled={busy}
          onClick={async () => {
            setBusy(true)
            try { if (confirm.kind === 'revert') await onRevert(confirm.b); else { for (const b of sel) await onDelete(b); setPicked(new Set()) } } finally { setBusy(false); setConfirm(null) }
          }}>
          {busy ? '처리 중…' : confirm.kind === 'revert' ? '채택' : '휴지통으로 옮기기'}</button></div>
    </Modal>}
  </>
}

/* 기준선 휴지통 — 복원하거나 완전 삭제한다 (문서는 남는다) */
export function BaselineTrashView({ source, canJudge, onBack, onChanged }: { source: Source; canJudge: boolean; onBack: () => void; onChanged: () => void }) {
  const [list, setList] = useState<BaselineSummary[] | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState<'' | 'restore' | 'purge'>('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [purging, setPurging] = useState(false)
  const load = useCallback(() => { source.baselineTrash.list().then((l) => { setList(l); setPicked((p) => new Set([...p].filter((id) => l.some((x) => x.baselineId === id)))) }).catch((e) => setError(errorMessage(e))) }, [source])
  useEffect(() => { load() }, [load])
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 4000); return () => clearTimeout(t) }, [notice])
  const rows = list || []
  const sel = rows.filter((x) => picked.has(x.baselineId))
  const locked = sel.filter((x) => x.deleteBlockedReason)
  const once = useOnce()
  const act = (kind: 'restore' | 'purge') => once(async () => {
    setBusy(kind); setError('')
    const failed: string[] = []
    for (const x of sel) { try { await (kind === 'restore' ? source.baselineTrash.restore(x.baselineId) : source.baselineTrash.purge(x.baselineId)) } catch (e) { failed.push(`V${x.baselineVersionNo}: ${errorMessage(e)}`) } }
    const done = sel.length - failed.length
    if (done) setNotice(kind === 'restore' ? `기준선 ${done}개를 이전 기준선 목록으로 복원했어요.` : `기준선 ${done}개를 완전히 삭제했어요.`)
    if (failed.length) setError(`처리하지 못한 기준선이 있어요. ${failed.join(' / ')}`)
    setBusy(''); setPurging(false); setPicked(new Set()); load(); onChanged()
  })
  const pmHint = canJudge ? undefined : '프로젝트 PM만 복원하거나 완전 삭제할 수 있어요.'
  const noneHint = !sel.length ? '기준선을 선택해 주세요.' : undefined
  const purgeHint = pmHint || noneHint || (locked.length ? `판단·합의에 쓰인 기준선은 완전 삭제할 수 없어요: ${locked.map((x) => `V${x.baselineVersionNo}`).join(', ')}` : undefined)
  return <>
    <Back label="이전 기준선" onClick={onBack} />
    <div className="wv-bd__archive-head">
      <div><h2>기준선 휴지통</h2><p>삭제한 기준선이에요. 복원하면 이전 기준선 목록으로 돌아가요. 완전 삭제해도 문서는 문서함에 남아요.</p></div>
      <div className="wv-bd__head-actions">
        <button type="button" disabled={!!pmHint || !!noneHint || !!busy} title={pmHint || noneHint} onClick={() => void act('restore')}>{busy === 'restore' ? '복원 중…' : `복원${sel.length ? ` (${sel.length})` : ''}`}</button>
        <button type="button" className="is-delete" disabled={!!purgeHint || !!busy} title={purgeHint} onClick={() => setPurging(true)}>{`완전 삭제${sel.length ? ` (${sel.length})` : ''}`}</button>
      </div>
    </div>
    {notice && <p className="wv-bd__toast" role="status">{notice}</p>}
    {error && <p className="wv-bd__field-error">{error}</p>}
    <table className="wv-bd__table is-flat is-trash">
      <thead><tr><th className="wv-bd__check"><input type="checkbox" aria-label="기준선 모두 선택" disabled={!rows.length} checked={rows.length > 0 && rows.every((x) => picked.has(x.baselineId))}
        onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((x) => x.baselineId)) : new Set())} /></th><th>기준선</th><th>적용일</th><th>포함 문서</th><th>삭제한 날</th><th>완전 삭제</th></tr></thead>
      <tbody>{list === null ? <tr><td colSpan={6} className="wv-bd__none">{error ? <>휴지통을 불러오지 못했어요. <button type="button" className="wv-bd__retry" onClick={() => { setError(''); load() }}>다시 불러오기</button></> : '불러오는 중…'}</td></tr> : !rows.length ? <tr><td colSpan={6} className="wv-bd__none">휴지통이 비어 있어요.</td></tr>
        : rows.map((x) => <tr key={x.baselineId} className={picked.has(x.baselineId) ? 'is-picked' : undefined}>
          <td className="wv-bd__check"><input type="checkbox" aria-label={`V${x.baselineVersionNo} 선택`} checked={picked.has(x.baselineId)}
            onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(x.baselineId)) n.delete(x.baselineId); else n.add(x.baselineId); return n })} /></td>
          <td className="wv-bd__name">V{x.baselineVersionNo}</td><td>{dot(x.baselineEffectiveDate)}</td><td>{x.documentCount}개</td><td>{x.deletedAt ? dot(x.deletedAt) : '—'}</td>
          <td>{x.deleteBlockedReason ? <Pill tone="warn">불가 · 판단에 쓰임</Pill> : <Pill tone="ok">가능</Pill>}</td></tr>)}</tbody>
    </table>
    {purging && <Modal label="기준선 완전 삭제" onClose={() => setPurging(false)} className="wv-bd-modal is-small">
      <div className="wv-bd-modal__head"><h2>기준선 완전 삭제</h2></div>
      <p className="wv-bd-modal__label">{sel.map((x) => `V${x.baselineVersionNo}`).join(', ')} 기준선을 완전히 삭제할까요?</p>
      <p className="wv-bd__warning">기준선 기록이 지워지고 되돌릴 수 없어요. 문서는 문서함에 남아요.</p>
      <div className="wv-bd-modal__actions"><button type="button" onClick={() => setPurging(false)} disabled={!!busy}>취소</button>
        <button type="button" className="is-delete" disabled={!!busy} onClick={() => void act('purge')}>{busy ? '삭제 중…' : '완전 삭제'}</button></div>
    </Modal>}
  </>
}

/* 기준선 / 등록 문서 없음 — 기준선에서는 파일을 바로 올리지 않고 문서함에 등록된 문서를 불러온다 */
export function EmptyBaseline({ docCount, onArchive, onLoad }: { docCount: number; onArchive: () => void; onLoad: () => void }) {
  return <div className="wv-bd__empty-baseline">
    <h2>기준선 문서</h2><p>계약 범위 판단에 사용할 문서를 문서함에서 골라 첫 기준선을 만들어 주세요.</p>
    <p className="wv-bd__counts">포함 문서 0<b>·</b>판단 근거 0<b>·</b>참고용 0</p>
    <p className="wv-bd__muted">{docCount ? `문서함에 저장된 문서 ${docCount}개 중에서 고를 수 있어요.` : '아직 문서함에 등록된 문서가 없어요. 문서함에서 먼저 등록해 주세요.'}</p>
    <div className="wv-bd__row">
      <button type="button" className={docCount ? 'is-primary' : undefined} disabled={!docCount} title={docCount ? undefined : '문서함에 등록된 문서가 없어요.'} onClick={onLoad}>저장된 문서 불러오기</button>
      <button type="button" className={docCount ? undefined : 'is-primary'} onClick={onArchive}>문서함으로 가기</button>
    </div>
  </div>
}

/* 새 버전 / 시작 방식 · Modal */

/* 새 버전 / 작성 */
export function DraftView({ draft, setDraft, panelOpen, canJudge, onLoad, onCancel, onSave, conflict, onRestart, onSwap }: {
  draft: Draft; setDraft: (update: (d: Draft | null) => Draft | null) => void; panelOpen: boolean; canJudge: boolean
  onLoad: () => void; onCancel: () => void; onSave: () => Promise<void>; conflict: boolean; onRestart: (keep: boolean) => void; onSwap: (documentId: string) => void
}) {
  const [confirmSave, setConfirmSave] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)   // 취소하면 작성 중인 변경안이 사라지므로 한 번 묻는다 (QA N-3)
  const saveLock = useRef(false)
  const [menu, setMenu] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const update = (fn: (items: BaseDoc[]) => BaseDoc[]) => setDraft((d) => d && { ...d, items: fn(d.items) })
  return <>
    {conflict && <div className="wv-bd__warning wv-bd__conflict" role="alert">
      <p><strong>그 사이 현재 기준선이 바뀌었어요.</strong> 다른 탭이나 다른 사람이 새 기준선을 적용해서 작성 중인 기준선은 저장할 수 없어요. 최신 기준선 위에서 다시 시작해 주세요.</p>
      <div className="wv-bd__row"><button type="button" className="is-primary" onClick={() => onRestart(true)}>지금 넣은 문서로 다시 시작</button>
        <button type="button" onClick={() => onRestart(false)}>최신 기준선 문서로 다시 시작</button></div></div>}
    <div className="wv-bd__draft-head">
      <div><p><strong>새 기준선 V{draft.from + 1}</strong><span className="wv-bd__dot">작성 중 · 저장 전</span></p><small>현재 적용 V{draft.from || '-'} · "새 기준선 저장"을 누르면 적용일부터 현재 기준선으로 바로 적용돼요.</small></div>
      <label className="wv-bd__date">적용일<input type="date" value={draft.effective} onChange={(e) => { const value = e.target.value; setDraft((d) => d && { ...d, effective: value }) }} /></label>
      <button type="button" onClick={() => setConfirmCancel(true)}>취소</button>
      <button type="button" className="is-primary" disabled={saving || conflict || !draft.items.length || !canJudge} title={conflict ? '최신 기준선으로 다시 시작한 뒤 저장할 수 있어요.' : !canJudge ? judgeHint : draft.items.length ? undefined : '포함할 문서를 하나 이상 넣어 주세요.'}
        onClick={() => setConfirmSave(true)}>{saving ? '저장 중…' : '새 기준선 저장'}</button>
    </div>
    {confirmCancel && <Modal label="새 기준선 작성 취소" onClose={() => setConfirmCancel(false)} className="wv-bd-modal is-small">
      <div className="wv-bd-modal__head"><h2>작성 취소</h2></div>
      <p className="wv-bd-modal__label">작성 중인 새 기준선 V{draft.from + 1}을 버릴까요?</p>
      <p className="wv-bd__muted">넣은 문서 {draft.items.length}개와 적용일 설정이 사라져요. 현재 기준선(V{draft.from || '-'})은 바뀌지 않아요.</p>
      <div className="wv-bd-modal__actions"><button type="button" onClick={() => setConfirmCancel(false)}>계속 작성</button>
        <button type="button" className="is-delete" onClick={() => { setConfirmCancel(false); onCancel() }}>작성 내용 버리기</button></div>
    </Modal>}
    {confirmSave && <Modal label="새 기준선 저장" onClose={() => setConfirmSave(false)} className="wv-bd-modal is-small">
      <div className="wv-bd-modal__head"><h2>새 기준선으로 적용</h2></div>
      <p className="wv-bd-modal__label">새 기준선 V{draft.from + 1}을 저장하고 {dot(draft.effective)}부터 현재 기준선으로 적용할까요?</p>
      <p className="wv-bd__muted">포함 문서 {draft.items.length}개. 저장하면 바로 적용되고, 지금 기준선(V{draft.from || '-'})은 이전 기준선으로 남아요.</p>
      <div className="wv-bd-modal__actions"><button type="button" disabled={saving} onClick={() => setConfirmSave(false)}>취소</button>
        <button type="button" className="is-primary" disabled={saving} onClick={async () => {
          if (saveLock.current) return; saveLock.current = true   // 같은 순간의 연타로 기준선이 여러 개 생기지 않게 (QA E-높음1)
          setSaving(true); try { await onSave() } finally { saveLock.current = false; setSaving(false); setConfirmSave(false) } }}>{saving ? '저장 중…' : '저장하고 적용'}</button></div>
    </Modal>}
    <div className="wv-bd__draft-bar"><h3>포함할 문서</h3><span>시작 기준선 <b>V{draft.from || '-'}</b></span>
      <button type="button" onClick={onLoad} disabled={panelOpen}>저장된 문서 불러오기</button></div>
    <table className="wv-bd__table is-flat">
      <thead><tr><th>문서</th><th>문서 유형</th><th>문서 버전</th><th>AI 사용 방식</th><th>상태</th><th aria-label="동작" /></tr></thead>
      <tbody>{!draft.items.length ? <tr><td colSpan={6} className="wv-bd__none">포함할 문서가 없어요. 저장된 문서를 불러와 주세요.</td></tr>
        : draft.items.map((x) => <tr key={x.documentVersionId}>
          <td className="wv-bd__name">{x.title}</td><td>{typeName[x.type] || x.type}</td><td>V{x.versionNo}</td><td>{roleLabel(x.role)}</td><td>{busy(x.processing) || x.processing === 'FAILED' ? aiState(x.processing)[0] : '—'}</td>
          <td><MoreMenu open={menu === x.documentVersionId} onToggle={(open) => setMenu(open ? x.documentVersionId : null)} label={`${x.title} 더보기`} items={[
            ...(x.role === 'BASELINE' || judgeable(x.type) ? [{ label: x.role === 'BASELINE' ? '참고용으로 바꾸기' : '판단 근거로 사용', onClick: () => update((items) => items.map((y) => y.documentVersionId === x.documentVersionId ? { ...y, role: y.role === 'BASELINE' ? 'REFERENCE' as JudgmentRole : 'BASELINE' as JudgmentRole } : y)) }] : []),
            { label: '다른 버전으로 바꾸기', onClick: () => onSwap(x.documentId) },
            { label: '새 기준선에서 빼기', danger: true, onClick: () => update((items) => items.filter((y) => y.documentVersionId !== x.documentVersionId)) },
          ]} /></td></tr>)}</tbody>
    </table>
  </>
}
