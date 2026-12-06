import { useCallback, useRef, type ReactNode } from 'react'
import { AlarmClock, ArrowLeft, Bell, Calendar, ChevronLeft, ChevronRight, Copy, Globe, Link2, MoreHorizontal, Plus, Search, Star } from 'lucide-react'
import type { BaselineDocsProject } from './baselineDocsModel'

/** 같은 순간의 연타로 같은 요청이 여러 번 나가지 않게 막는다. 상태(useState)는 다음 렌더에야 바뀌므로 ref로 잠근다 (QA D-4 등) */
export function useOnce() {
  const lock = useRef(false)
  return useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (lock.current) return undefined
    lock.current = true
    try { return await fn() } finally { lock.current = false }
  }, [])
}
export function Header({ project, options, onSwitch, onHome, onAiJobs, onRequests, onOverview }: { project: BaselineDocsProject; options: { id: string; name: string }[]; onSwitch: (id: string) => void; onHome: () => void; onAiJobs: () => void; onRequests: () => void; onOverview?: () => void }) {
  const days = project.start && project.end ? Math.round((Date.parse(project.end) - Date.parse(project.start)) / 86_400_000) : null
  const short = (value: string) => value ? value.slice(5) : '--'
  return <>
    <header className="wv-bd__gnb">
      <div><button type="button" aria-label="뒤로" onClick={() => history.back()}><ChevronLeft size={22} /></button><button type="button" aria-label="앞으로" onClick={() => history.forward()}><ChevronRight size={22} /></button></div>
      <div><button type="button" className="wv-bd__aijob" title="문서 검토 기록" onClick={onAiJobs}><AlarmClock size={16} />AI 작업</button><span className="wv-bd__ai">AI</span><button type="button" className="wv-bd__quick" disabled><Plus size={18} />빠른 생성</button>
        <button type="button" aria-label="알림 예약" disabled><AlarmClock size={20} /></button><button type="button" aria-label="알림" disabled><Bell size={20} /></button><button type="button" aria-label="홈" onClick={onHome}><Search size={20} /></button></div>
    </header>
    <div className="wv-bd__lnb">
      <p><i aria-hidden="true" />{project.client || '고객사 미확인'}<Copy size={16} /></p>
      <div>{options.length > 1 && <select className="wv-bd__switch" aria-label="프로젝트 바꾸기" value={project.id} onChange={(e) => onSwitch(e.target.value)}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>}<Globe size={18} /><span>공유</span><Link2 size={18} /><Star size={18} /><MoreHorizontal size={18} /></div>
    </div>
    <div className="wv-bd__title">
      <div><h1>{project.name}</h1><span className="wv-bd__badge">{project.status === '진행 중' ? '정상' : project.status}</span></div>
      <div className="wv-bd__period"><p><Calendar size={18} />{short(project.start)} - {short(project.end)}<small>예상: {days != null && days > 0 ? `${days}일` : '—'}</small></p><span><i style={{ width: '40%' }} /></span></div>
    </div>
    <nav className="wv-bd__tabs" aria-label="프로젝트 메뉴">
      {/* #42: 프로젝트 상세와 같은 탭 구성. 변경 요청은 프로젝트 상세로 이동 */}
      {['개요', '작업·일정'].map((tab) => tab === '개요'
        ? <button type="button" key={tab} onClick={onOverview}>{tab}</button>
        : <button type="button" key={tab} disabled>{tab}</button>)}
      <button type="button" onClick={onRequests}>변경 요청</button>
      {['제안·합의', '예산·정산'].map((tab) => <button type="button" key={tab} disabled>{tab}</button>)}
      <button type="button" className="is-selected" aria-current="page">문서</button><button type="button" disabled>멤버</button>
    </nav>
  </>
}

export const Pill = ({ tone, children }: { tone: string; children: ReactNode }) => <span className={`wv-bd__pill is-${tone}`}>{children}</span>
export const Back = ({ label, onClick }: { label: string; onClick: () => void }) => <button type="button" className="wv-bd__back" onClick={onClick}><ArrowLeft size={14} />{label}</button>
export const Example = () => <span className="wv-bd__example">예시 데이터</span>
