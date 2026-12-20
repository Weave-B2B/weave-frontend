/* 제안·합의 전체 목록 (PA1) 표시 부분. UT 화면과 실서비스 화면이 같이 쓰고, 데이터는 각자 넘긴다 */
import type { ReactNode } from 'react'
import { Search } from 'lucide-react'
import { UtButton, UtSelect, UtState } from '../../demo/ut56/ui'

export type AgreementTone = 'success' | 'brand' | 'warning' | 'danger' | 'neutral'
export type AgreementRow = {
  id: string; projectId: string; projectName: string
  title: string; sub: string; evidence: string; evidenceNote: string
  status: string; statusLabel: string; tone: AgreementTone
  amount: string; owner: string; updated: string; updatedAt: string
  /** 검색 대상 (문서 제목·요청·기회 ID) */
  keywords: string
}
export type AgreementFilter = { query: string; status: string; project: string }
export const AGREEMENT_COLUMNS = ['문서', '프로젝트', '출처·근거', '상태', '금액', '담당·갱신'] as const

export const filterAgreements = (rows: AgreementRow[], f: AgreementFilter) => {
  const q = f.query.trim().toLowerCase()
  return rows.filter((r) => (f.status === 'all' || r.status === f.status) && (f.project === 'all' || r.projectId === f.project)
    && (!q || `${r.title} ${r.sub} ${r.keywords}`.toLowerCase().includes(q)))
}

export function AgreementsList({ rows, filter, onFilter, statuses, desc, notice, loading, error, onOpen }: {
  rows: AgreementRow[]; filter: AgreementFilter; onFilter: (patch: Partial<AgreementFilter>) => void
  statuses: { id: string; label: string }[]; desc: string; notice?: ReactNode; loading?: boolean; error?: ReactNode
  onOpen: (row: AgreementRow) => void
}) {
  const visible = filterAgreements(rows, filter)
  const filtered = !!filter.query.trim() || filter.status !== 'all' || filter.project !== 'all'
  const projects = [...new Map(rows.map((r) => [r.projectId, r.projectName])).entries()]
  const clear = () => onFilter({ query: '', status: 'all', project: 'all' })
  return <>
    <header className="ut-page-header">
      <div>
        <h1 className="ut-page-title">제안·합의</h1>
        <p className="ut-page-desc">{desc}</p>
      </div>
    </header>
    {notice}
    <div className="uto-toolbar">
      <label className="uto-search">
        <Search size={20} strokeWidth={1.5} aria-hidden />
        <input value={filter.query} placeholder="문서 제목·요청·기회 ID 검색" aria-label="문서 제목·요청·기회 ID 검색" onChange={(e) => onFilter({ query: e.target.value })} />
      </label>
      <UtSelect label="상태" size="md" align="left" value={filter.status} onChange={(status) => onFilter({ status })} options={[{ id: 'all', label: '상태' }, ...statuses]} />
      <UtSelect label="프로젝트" size="md" align="left" value={filter.project} onChange={(project) => onFilter({ project })}
        options={[{ id: 'all', label: '프로젝트' }, ...projects.map(([id, label]) => ({ id, label }))]} />
      {filtered && <UtButton variant="ghost" size="sm" onClick={clear}>필터 지우기</UtButton>}
    </div>
    <div className="ut-table-wrap"><table className="ut-table uto-table uto-agreements">
      <colgroup><col className="c-title" /><col className="c-project" /><col className="c-evidence" /><col className="c-status" /><col className="c-amount" /><col className="c-owner" /></colgroup>
      <thead><tr>{AGREEMENT_COLUMNS.map((c) => <th key={c}>{c}</th>)}</tr></thead>
      <tbody>{visible.map((row) => <tr key={row.id} className="clickable" onClick={() => onOpen(row)}>
        <td><button type="button" className="uto-row-title" onClick={(e) => { e.stopPropagation(); onOpen(row) }} title={row.title}><span className="ut-cell-title">{row.title}</span></button>
          <span className="ut-cell-sub">{row.sub}</span></td>
        <td><span className="uto-ellipsis" title={row.projectName}>{row.projectName}</span></td>
        <td><span className="ut-cell-title uto-ellipsis" title={row.evidence}>{row.evidence}</span><span className="ut-cell-sub">{row.evidenceNote}</span></td>
        <td><span className={`ut-badge ${row.tone}`}>{row.statusLabel}</span></td>
        <td className="uto-amount">{row.amount}</td>
        <td><span className="ut-cell-title">{row.owner}</span><span className="ut-cell-sub">{row.updated}</span></td>
      </tr>)}
      {!visible.length && <tr><td colSpan={AGREEMENT_COLUMNS.length}>{loading ? <UtState kind="loading" title="제안·합의를 모으는 중이에요" />
        : error || <UtState kind="empty" title={filtered ? '조건에 맞는 문서가 없어요' : '아직 만든 견적이 없어요'} description={filtered ? '검색어나 필터를 바꿔 보세요.' : '요청 분석에서 산정을 마친 뒤 견적을 만들면 여기에 모여요.'}
          action={filtered ? <UtButton variant="secondary" size="sm" onClick={clear}>필터 지우기</UtButton> : undefined} />}</td></tr>}
      </tbody>
    </table></div>
  </>
}
