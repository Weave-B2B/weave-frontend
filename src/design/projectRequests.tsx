/* Figma "요청 / 수신함 · 목록 (Drawer 포함)" — 변경 요청 수신함 카드, 요청 목록 표, 요청 검토 Drawer */
import { useEffect, useMemo, useState } from 'react'
import { Ellipsis, Star, X } from 'lucide-react'
import type { ChangeRequest } from './core'

/** 수신함: 아직 검토를 시작하지 않은 요청(접수 상태). 데모 데이터는 상태가 없어 모두 수신함에 둔다 */
export const isInbox = (request: ChangeRequest) => !request.status || request.status === 'RECEIVED'

type Props = { requests: ChangeRequest[]; loading: boolean; statusLabel: (code?: string) => string; onOpen: (request: ChangeRequest) => void; activeId: string | null }

function Empty({ loading, text }: { loading: boolean; text: string }) {
  return <p className="wv-pd-empty">{loading ? '불러오는 중…' : text}</p>
}

export function RequestInbox({ requests, loading, onOpen, activeId }: Omit<Props, 'statusLabel'>) {
  const [checked, setChecked] = useState<string[]>([])
  const toggle = (id: string) => setChecked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  return <>
    <div className="wv-pd-section"><h2>수신함</h2></div>
    {!requests.length ? <Empty loading={loading} text="수신된 요청이 없습니다." /> : <div className="wv-pd-cards">
      {requests.map((request) => <article key={request.id} className={`wv-pd-card${activeId === request.id ? ' active' : ''}`}>
        <div className="wv-pd-card-top">
          <span className="wv-pd-row gap8">
            <input type="checkbox" className="wv-pd-check" aria-label={`${request.title} 선택`} checked={checked.includes(request.id)} onChange={() => toggle(request.id)} />
            <button type="button" className="wv-pd-icon20" aria-label="즐겨찾기" disabled><Star size={16} strokeWidth={1.5} /></button>
          </span>
          <button type="button" className="wv-pd-icon20" aria-label="요청 메뉴" disabled><Ellipsis size={16} strokeWidth={1.5} /></button>
        </div>
        <div className="wv-pd-card-meta">
          <strong>{request.number || '-'}</strong>
          <span className="wv-pd-row gap4"><span className="wv-pd-assignee"><span aria-hidden="true" />{request.owner}</span><i className="wv-pd-dot" aria-hidden="true" /><span className="sub">{request.channel}</span></span>
        </div>
        <button type="button" className="wv-pd-card-title" onClick={() => onOpen(request)}>{request.title}</button>
        <dl className="wv-pd-card-props">
          <div><dt>요청일</dt><dd>{request.date}</dd></div>
          <div><dt>추출 요청</dt><dd>{request.itemCount ?? request.items.length}건</dd></div>
          <div><dt>검토 필요</dt><dd>{request.reviewCount}건</dd></div>
        </dl>
      </article>)}
    </div>}
  </>
}

export function RequestTable({ requests, loading, statusLabel, onOpen, activeId, onCreate }: Props & { onCreate: () => void }) {
  const [newest, setNewest] = useState(true)
  const [checked, setChecked] = useState<string[]>([])
  // 요청일(서버 생성 시각)이 있으면 그 기준, 데모 데이터는 받은 순서를 최신순으로 본다
  const rows = useMemo(() => {
    const sorted = requests.map((request, index) => ({ request, index }))
      .sort((a, b) => (b.request.createdAt || '').localeCompare(a.request.createdAt || '') || a.index - b.index)
      .map(({ request }) => request)
    return newest ? sorted : sorted.reverse()
  }, [requests, newest])
  const allChecked = rows.length > 0 && checked.length === rows.length
  return <>
    <div className="wv-pd-section">
      <h2>요청 목록</h2>
      <button type="button" className="wv-pd-button" disabled>검색·필터</button>
      <button type="button" className="wv-pd-button" aria-pressed={!newest} onClick={() => setNewest((value) => !value)}>{newest ? '최신순' : '오래된순'}</button>
      <button type="button" className="wv-pd-button primary" onClick={onCreate}>변경 요청 등록</button>
    </div>
    <div className="wv-pd-table" role="table" aria-label="요청 목록">
      <div className="wv-pd-tr head" role="row">
        <input type="checkbox" className="wv-pd-check" aria-label="전체 선택" checked={allChecked} onChange={() => setChecked(allChecked ? [] : rows.map((row) => row.id))} />
        <span role="columnheader" className="title">제목</span><span role="columnheader" className="w120">요청 번호</span><span role="columnheader" className="w200">출처</span>
        <span role="columnheader" className="w120">요청일</span><span role="columnheader" className="grow">진행 상태</span>
      </div>
      {rows.map((request) => <div key={request.id} role="row" tabIndex={0} className={`wv-pd-tr${activeId === request.id ? ' active' : ''}`}
        onClick={() => onOpen(request)} onKeyDown={(event) => { if (event.key === 'Enter') onOpen(request) }}>
        <input type="checkbox" className="wv-pd-check" aria-label={`${request.title} 선택`} checked={checked.includes(request.id)} onClick={(event) => event.stopPropagation()}
          onChange={() => setChecked((current) => current.includes(request.id) ? current.filter((id) => id !== request.id) : [...current, request.id])} />
        <span role="cell" className="title">{request.title}</span>
        <span role="cell" className="w120">{request.number || '-'}</span>
        <span role="cell" className="w200 stack"><span>{request.channel}</span><span>{request.owner}</span></span>
        <span role="cell" className="w120">{request.date}</span>
        <span role="cell" className="grow">{[request.status && statusLabel(request.status), `추출 요청 ${request.itemCount ?? request.items.length}건`, `검토 필요 ${request.reviewCount}건`].filter(Boolean).join(' · ')}</span>
      </div>)}
    </div>
    {!rows.length && <Empty loading={loading} text="등록된 변경 요청이 없습니다." />}
  </>
}

/** 오른쪽에서 열리는 요청 검토 패널. Esc로 닫는다 */
export function RequestDrawer({ request, client, onClose, onAnalyze, onAssistant }: { request: ChangeRequest; client: string; onClose: () => void; onAnalyze: () => void; onAssistant: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return <aside className="wv-pd-drawer" role="dialog" aria-label={`${request.title} 검토`}>
    <div className="wv-pd-row gap8">
      <button type="button" className="wv-pd-button" onClick={onClose}><X size={14} strokeWidth={1.5} />닫기</button>
      <button type="button" className="wv-pd-button" onClick={onAnalyze}>AI 상세 검토</button>
    </div>
    <p>{[request.number, client].filter(Boolean).join(' · ')}</p>
    <strong>{request.title}</strong>
    <p>출처 · {request.channel} / {request.owner}</p>
    <div className="wv-pd-evidence">
      {request.originalText ? <p className="wv-pd-original">{request.originalText}</p>
        : request.items.length ? <ul>{request.items.map((item) => <li key={item.title}><button type="button" onClick={onAssistant}>{item.title}</button><span>{item.scope} · {item.status}</span></li>)}</ul>
          : <p>원문이 없습니다.</p>}
    </div>
    <strong>예상 영향</strong>
    <p>공수·일정은 적용 범위 확인 후 산정</p>
  </aside>
}
