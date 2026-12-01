/* Figma "04-요청 수신함-목록" — 공통 틀 (GNB·LNB·헤더·탭; 사이드바는 appSidebar). GNB 액션은 아직 기능이 없어 비활성으로 둔다 */
import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { AiActivityPanel } from './aiActivity'
import {
  AlarmClock, Bell, Calendar, ChevronLeft, ChevronRight, CircleUserRound, Copy, Ellipsis, Link, Plus, Search, Share2, UserPlus, type LucideIcon,
} from 'lucide-react'
import { shortDate } from './core'

/** 상단 GNB — 뒤로 가기·AI 작업 현황만 동작. projectId: AI 작업 현황을 그 프로젝트로 한정 */
export function AppGnb({ onBack, projectId }: { onBack: () => void; projectId?: string }) {
  const [activity, setActivity] = useState(false)
  return <header className="wv-pd-gnb">
    <div className="wv-pd-row">
      <button type="button" className="wv-pd-icon-button" aria-label="뒤로" onClick={onBack}><ChevronLeft size={20} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-icon-button" aria-label="앞으로" disabled><ChevronRight size={20} strokeWidth={1.5} /></button>
    </div>
    <div className="wv-pd-row gap16">
      <button type="button" className="wv-pd-ai-task" aria-haspopup="dialog" onClick={() => setActivity(true)}><AlarmClock size={16} strokeWidth={1.5} />AI 작업</button>
      <button type="button" className="wv-pd-ai" disabled>AI</button>
      <button type="button" className="wv-pd-outline" disabled><Plus size={16} strokeWidth={1.5} />빠른 생성</button>
      <div className="wv-pd-row">
        <button type="button" className="wv-pd-icon-button" aria-label="검색" disabled><Search size={16} strokeWidth={1.5} /></button>
        <button type="button" className="wv-pd-icon-button dot" aria-label="알림" disabled><Bell size={16} strokeWidth={1.5} /></button>
        <button type="button" className="wv-pd-icon-button" aria-label="내 정보" disabled><CircleUserRound size={16} strokeWidth={1.5} /></button>
      </div>
    </div>
    {activity && <AiActivityPanel projectId={projectId} onClose={() => setActivity(false)} />}
  </header>
}

/** plain: 워크스페이스 화면 — 썸네일·복사·공유 도구 없이 경로만 */
export function ProjectLnb({ path, plain = false }: { path: string[]; plain?: boolean }) {
  if (plain) return <div className="wv-pd-lnb"><span className="wv-pd-crumbs">{path.map((label, index) => <span key={`${label}-${index}`}>{index > 0 && <i aria-hidden="true" />}{label}</span>)}</span></div>
  return <div className="wv-pd-lnb">
    <div className="wv-pd-row">
      <span className="wv-pd-crumbs"><span className="wv-pd-thumb" aria-hidden="true" />{path.map((label, index) => <span key={`${label}-${index}`}>{index > 0 && <i aria-hidden="true" />}{label}</span>)}</span>
      <button type="button" className="wv-pd-icon-button" aria-label="링크 복사" disabled><Copy size={14} strokeWidth={1.5} /></button>
    </div>
    <div className="wv-pd-row">
      <span className="wv-pd-avatars" aria-hidden="true">{[0, 1, 2].map((key) => <span key={key}><CircleUserRound size={12} strokeWidth={1.5} /></span>)}</span>
      <button type="button" className="wv-pd-text-button" disabled><Share2 size={16} strokeWidth={1.5} />공유</button>
      <button type="button" className="wv-pd-icon-button" aria-label="링크" disabled><Link size={16} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-icon-button" aria-label="멤버 초대" disabled><UserPlus size={16} strokeWidth={1.5} /></button>
      <button type="button" className="wv-pd-icon-button" aria-label="더보기" disabled><Ellipsis size={16} strokeWidth={1.5} /></button>
    </div>
  </div>
}

const statusBadge: Record<string, string> = { '준비 중': '준비', '진행 중': '진행', '완료': '완료', '취소': '취소' }
export function ProjectHeader({ name, status, start, end, metrics }: { name: string; status: string; start: string; end: string; metrics: { label: string; value: string; icon: LucideIcon }[] }) {
  const days = end ? Math.ceil((new Date(end).getTime() - Date.now()) / 86_400_000) : null
  const progress = start && end ? Math.min(100, Math.max(0, (Date.now() - new Date(start).getTime()) / (new Date(end).getTime() - new Date(start).getTime()) * 100)) : 0
  return <section className="wv-pd-header">
    <div className="wv-pd-project">
      <div className="wv-pd-title"><h1>{name}</h1><span className="wv-pd-badge">{statusBadge[status] || status}</span></div>
      <div className="wv-pd-timeline">
        <div className="wv-pd-date"><span><Calendar size={14} strokeWidth={1.5} />{start ? shortDate(start) : '-'} ~ {end ? shortDate(end) : '-'}</span>{days !== null && <small>{days >= 0 ? `D-${days}` : `D+${-days}`}</small>}</div>
        <i><b style={{ width: `${progress}%` }} /></i>
      </div>
    </div>
    <div className="wv-pd-summary" aria-label="프로젝트 현황">
      {metrics.map(({ label, value, icon: Icon }) => <div key={label}>
        <p><Icon size={12} strokeWidth={2} />{label}</p><strong>{value}</strong>
      </div>)}
      <button type="button" className="wv-pd-summary-more" aria-label="지표 더보기" disabled><Ellipsis size={14} /></button>
    </div>
  </section>
}

export type PrimaryTab = 'overview' | 'tasks' | 'requests' | 'proposal' | 'budget' | 'docs' | 'members'
const primaryTabs: { id: PrimaryTab; label: string; enabled?: boolean }[] = [
  { id: 'overview', label: '개요', enabled: true }, { id: 'tasks', label: '작업·일정' }, { id: 'requests', label: '변경 요청', enabled: true },
  { id: 'proposal', label: '제안·합의' }, { id: 'budget', label: '예산·정산' }, { id: 'docs', label: '문서', enabled: true }, { id: 'members', label: '멤버' },
]
export const primaryTabLabel = (id: PrimaryTab) => primaryTabs.find((tab) => tab.id === id)?.label || ''
/** 주소의 ?tab= 값을 1단 탭으로 읽는다. 모르는 값이면 null (이동하지 않는다) */
export const parsePrimaryTab = (value: string | null): PrimaryTab | null =>
  primaryTabs.some((tab) => tab.id === value) ? value as PrimaryTab : null

/** '작업·일정' 같은 복합 라벨은 가운뎃점 대신 2px 점으로 나눈다 */
const compound = (label: string) => label.split('·').map((part, index) => <Fragment key={part}>{index > 0 && <i aria-hidden="true" />}{part}</Fragment>)

/** 1단 탭 + (변경 요청일 때) 그 아래에 붙는 2단 탭 */
export function ProjectTabs<S extends string>({ tab, onTab, sub, subTabs, onSub }: { tab: PrimaryTab; onTab: (tab: PrimaryTab) => void; sub: S; subTabs: { id: S; label: string }[]; onSub: (sub: S) => void }) {
  const active = useRef<HTMLButtonElement>(null)
  const [offset, setOffset] = useState(0)
  useLayoutEffect(() => { setOffset(active.current?.offsetLeft ?? 0) }, [tab])
  return <>
    <div className="wv-pd-tabs" role="tablist">{primaryTabs.map((item) => <button type="button" role="tab" key={item.id} ref={item.id === tab ? active : undefined}
      aria-selected={item.id === tab} aria-label={item.label} disabled={!item.enabled} className={item.id === tab ? 'active' : ''} onClick={() => onTab(item.id)}>{compound(item.label)}</button>)}</div>
    {tab === 'requests' && <div className="wv-pd-subtabs" role="tablist" style={{ paddingLeft: offset + 8 }}>{subTabs.map((item) => <button type="button" role="tab" key={item.id}
      aria-selected={item.id === sub} className={item.id === sub ? 'active' : ''} onClick={() => onSub(item.id)}>{item.label}</button>)}</div>}
  </>
}
