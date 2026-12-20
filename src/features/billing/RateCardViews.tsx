import type { ReactNode } from 'react'
import { Modal } from '../../components/Modal'

/** Presentation only. Data, policy and persistence are supplied by the calling flow. */
export type RateCardRow = { id: string; role: string; grade: string; cost: string; price: string; margin: string; source: string; changed?: boolean; error?: string }
export type RateCardListItem = { id: string; title: string; status: string; statusTone?: 'active' | 'draft' | 'archived'; description: string; summary: string }
export type RateCardView = 'list' | 'detail' | 'edit' | 'error'
type Props = {
  view: RateCardView; items: RateCardListItem[]; rows: RateCardRow[]; title: string
  status?: string; details?: [string, string][]; notice?: ReactNode; toolbar?: ReactNode; footerNote?: string; emptyText?: string; error?: string
  date?: string; reason?: string; onDateChange?: (value: string) => void; onReasonChange?: (value: string) => void
  onRowChange?: (id: string, field: 'cost' | 'price', value: string) => void
  onBack: () => void; onNew?: () => void; onDetail?: (id: string) => void; onEdit?: () => void
  onAdd?: () => void; onSaveDraft?: () => void; onApply?: () => void
  /** zr: 10-8-1 표 목록과 밑줄 작은 탭. listState: 표 안에 둘 조회 실패 같은 상태 */
  zr?: boolean; listState?: ReactNode
}

const badgeClass = (tone?: 'active' | 'draft' | 'archived', status?: string) => {
  if (tone === 'draft' || status === '초안' || status === '적용 예정') return 'wv-rate-card__badge is-draft'
  if (tone === 'archived' || status === '보관' || status === '이전 버전') return 'wv-rate-card__badge is-archived'
  return 'wv-rate-card__badge'
}

export function RateCardViews(props: Props) {
  const editing = props.view === 'edit' || props.view === 'error'
  return <div className="wv-rate-card">
    {props.view === 'list' ? <>
      <header className="wv-rate-card__header"><div><h2>단가표 및 내부 산정 템플릿</h2><p>변경 요청의 영향 산정에 쓰는 직군·등급별 단가와 자동 가산 규칙을 관리합니다.</p></div>{props.onNew && <button className="wv-rate-card__primary" type="button" onClick={props.onNew}>새 단가표</button>}</header>
      <div className={`wv-rate-card__tabs${props.zr ? ' is-underline' : ''}`} role="tablist" aria-label="단가·산정"><span role="tab" aria-selected="true">단가표</span><button type="button" role="tab" aria-selected="false" disabled title="산정 템플릿을 저장하는 서버 기능이 아직 없어요">산정 템플릿</button></div>
      {props.notice && <div className="wv-rate-card__notice">{props.notice}</div>}
      {props.toolbar}
      {props.zr ? <div className="wv-rate-card__table"><table>
        <colgroup><col className="c1" /><col className="c2" /><col className="c3" /><col className="c4" /></colgroup>
        <thead><tr><th>단가표</th><th>상태</th><th>직군·등급</th><th>관리</th></tr></thead>
        <tbody>{props.listState ? <tr><td colSpan={4}>{props.listState}</td></tr>
          : props.items.length === 0 ? (props.emptyText ? <tr><td colSpan={4}><div className="wv-table-state" role="status">{props.emptyText.split('\n').map((line, index) => index ? <span key={index}>{line}</span> : <strong key={index}>{line}</strong>)}</div></td></tr> : null)
          : props.items.map(item => <tr key={item.id}><td><strong>{item.title}</strong><small>{item.description}</small></td><td><span className={badgeClass(item.statusTone, item.status)}>{item.status}</span></td><td>{item.summary}</td><td><button type="button" className="utp-text-button" onClick={() => props.onDetail?.(item.id)} disabled={!props.onDetail}>상세</button></td></tr>)}</tbody>
      </table></div> : <>
      <div className="wv-rate-card__list">{props.items.map(item => <div className="wv-rate-card__item" key={item.id}><div><strong>{item.title}</strong> <span className={badgeClass(item.statusTone, item.status)}>{item.status}</span><p>{item.description}</p></div><span>{item.summary}</span><button type="button" onClick={() => props.onDetail?.(item.id)} disabled={!props.onDetail}>상세</button></div>)}</div>
      {props.items.length === 0 && props.emptyText && <div className="wv-empty wv-table-state" role="status">{props.emptyText.split('\n').map((line, index) => index ? <span key={index}>{line}</span> : <strong key={index}>{line}</strong>)}</div>}</>}
      {props.footerNote && <p className="wv-rate-card__footnote">{props.footerNote}</p>}
    </> : <>
      <button type="button" className="wv-rate-card__back" onClick={props.onBack}>‹ {editing ? props.title : '단가표 목록'}</button>
      <header className="wv-rate-card__header"><h2>{editing ? '새 버전 편집' : props.title} {props.status && <span className={badgeClass(undefined, props.status)}>{props.status}</span>}</h2>{!editing && props.onEdit && <button type="button" onClick={props.onEdit}>새 버전 만들기</button>}</header>
      {props.error && <div className="wv-rate-card__notice" role="alert"><strong>저장할 수 없는 항목이 있습니다</strong><p>{props.error}</p></div>}
      {editing ? <div className="wv-rate-card__fields"><label>적용 예정일<input value={props.date ?? ''} onChange={e => props.onDateChange?.(e.target.value)} /></label><label>변경 사유<input value={props.reason ?? ''} onChange={e => props.onReasonChange?.(e.target.value)} /></label></div> : <dl className="wv-rate-card__details">{props.details?.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
      <div className="wv-rate-card__header"><h3>직군·등급별 단가</h3>{editing && <button type="button" onClick={props.onAdd} disabled={!props.onAdd}>＋ 직군·등급 추가</button>}</div>
      <div className="wv-rate-card__scroll"><table><thead><tr><th>직군</th><th>등급</th><th>내부 단가 (시간)</th><th>청구 단가 (시간)</th><th>마진율</th><th>출처</th></tr></thead><tbody>{props.rows.map(row => <tr key={row.id} className={row.error ? 'has-error' : ''}><td>{row.role}</td><td>{row.grade}</td>{(['cost', 'price'] as const).map(field => <td key={field}>{editing ? <input aria-label={`${row.role} ${row.grade} ${field === 'cost' ? '내부' : '청구'} 단가`} aria-invalid={!!row.error} value={row[field]} onChange={e => props.onRowChange?.(row.id, field, e.target.value)} /> : row[field]}</td>)}<td>{row.margin}</td><td><span className="wv-rate-card__source">{row.source}</span>{row.error && <span role="alert"> {row.error}</span>}</td></tr>)}</tbody></table></div>
      {props.notice && <div className="wv-rate-card__notice">{props.notice}</div>}
      {editing && <footer className="wv-rate-card__footer"><button type="button" onClick={props.onBack}>취소</button><div><button type="button" onClick={props.onSaveDraft} disabled={!props.onSaveDraft}>초안 저장</button><button type="button" className="wv-rate-card__primary" onClick={props.onApply} disabled={!props.onApply || !!props.error}>적용 요청</button></div></footer>}
    </>}
  </div>
}

/** The caller supplies all summary and policy text and decides what confirmation does. */
export function RateCardApplyDialog({ title, summary, description, confirmLabel, onClose, onConfirm }: {
  title: string; summary: [string, string][]; description?: string; confirmLabel: string; onClose: () => void; onConfirm?: () => void
}) {
  return <Modal label={title} onClose={onClose} className="wv-rate-card-dialog">
    <header><h2>{title}</h2><button type="button" aria-label="닫기" onClick={onClose}>×</button></header>
    <dl>{summary.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {description && <p>{description}</p>}
    <footer><button type="button" onClick={onClose}>취소</button><button type="button" className="wv-rate-card-dialog__primary" onClick={onConfirm} disabled={!onConfirm}>{confirmLabel}</button></footer>
  </Modal>
}
