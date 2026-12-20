import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { useNav } from '../../shared/navigation'
import { errorMessage } from '../../shared/api/client'
import { today } from '../../shared/lib/format'
import { Modal } from '../../components/Modal'
import { StatusBadge } from '../../components/Badge'
import { getLinkedWork, getWorkDetail, filterWork, workLink, workOverdue, workTone, workDday, workAvatar, calendarDays, type WorkPage, type WorkItem } from './api/linkedWork'
import type { Project } from '../../shared/types/domain'
import { ProjectTimeline } from './ProjectTimeline'
import { listScheduleItems, scheduleCalendar, type ScheduleItem } from './api/scheduleItems'
import { ScheduleItemDialog, type ScheduleDialogProps } from './ScheduleItemDialog'
import type { ComponentType } from 'react'
import { WorkGantt } from './WorkGantt'

/** ScheduleDialog를 넘기면 공수 일정 창만 그 화면으로 바꾼다(신규 디자인). 동작은 같다 */
export function ProjectWorkTab({project, view, live, canEditSchedule = false, ScheduleDialog = ScheduleItemDialog}: {project: Project; view: 'schedule' | 'linked'; live: boolean; canEditSchedule?: boolean; ScheduleDialog?: ComponentType<ScheduleDialogProps>}) {
  const {go} = useNav()
  const moreAbort = useRef<AbortController|null>(null)
  const [page,setPage]=useState<WorkPage|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[more,setMore]=useState(false),[reload,setReload]=useState(0)
  const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[status,setStatus]=useState(''),[assignee,setAssignee]=useState(''),[type,setType]=useState('')
  const [selected,setSelected]=useState<string|null>(null),[month,setMonth]=useState(today().slice(0,7))
  const [schedules,setSchedules]=useState<ScheduleItem[]>([]),[scheduleError,setScheduleError]=useState(''),[scheduleReload,setScheduleReload]=useState(0)
  const [layout,setLayout]=useState<'list'|'gantt'>('list')
  const [shown,setShown]=useState({jira:true,schedule:true}),[editing,setEditing]=useState<ScheduleItem|'new'|null>(null)
  useEffect(()=>{
    if(view!=='schedule'||!live)return
    const abort=new AbortController();setScheduleError('')
    listScheduleItems(project.id,abort.signal).then(value=>{if(!abort.signal.aborted)setSchedules(value)}).catch(reason=>{if(!abort.signal.aborted)setScheduleError(errorMessage(reason))})
    return()=>abort.abort()
  },[project.id,view,live,scheduleReload])
  useEffect(()=>{const timer=setTimeout(()=>setSearch(query.trim()),300);return()=>clearTimeout(timer)},[query])
  useEffect(()=>{
    const abort=new AbortController();moreAbort.current?.abort();setPage(null);setError('');setLoading(true);setMore(false);setSelected(null);setStatus('');setAssignee('');setType('')
    if(!live){setLoading(false);return}
    getLinkedWork(project.id,search,null,abort.signal).then(value=>{if(!abort.signal.aborted)setPage(value)}).catch(reason=>{if(!abort.signal.aborted)setError(errorMessage(reason))}).finally(()=>{if(!abort.signal.aborted)setLoading(false)})
    return()=>{abort.abort();moreAbort.current?.abort()}
  },[project.id,search,reload,live])
  const items=filterWork(page?.items||[],status,assignee,type), values=(field:'status'|'assignee'|'issue_type')=>[...new Set((page?.items||[]).map(v=>v.issue[field]||'미지정'))]
  const loadMore=async()=>{if(!page?.nextCursor||more)return;const abort=new AbortController();moreAbort.current=abort;setMore(true);setError('');try{const next=await getLinkedWork(project.id,search,page.nextCursor,abort.signal);if(!abort.signal.aborted)setPage(old=>old?{...next,items:[...new Map([...old.items,...next.items].map(item=>[item.issue.key,item])).values()]}:old)}catch(reason){if(!abort.signal.aborted)setError(errorMessage(reason))}finally{if(!abort.signal.aborted)setMore(false)}}
  const retry=()=>setReload(n=>n+1)
  return <div className="wv-project-work">
    {view==='schedule'&&<section className="wv-project-panel"><header><h2>프로젝트 일정</h2><span>{project.start||'시작일 미정'} – {project.end||'마감일 미정'}</span></header><ProjectTimeline start={project.start} end={project.end}/><p>등록된 프로젝트 기간과 연동 업무의 마감일을 표시합니다. AI 예상 일정은 확정 일정에 자동 반영하지 않습니다.</p></section>}
    <section className="wv-project-panel"><header><div><h2>{view==='schedule'?'업무 마감 일정':'업무 진행 현황'}</h2>{view==='linked'&&page?.scope.connected&&<p>{new Date(page.fetchedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} 동기화 · {page.items.length}건</p>}</div><button className="wv-pd-button" onClick={()=>go('settings-integration')}>범위·연동 설정</button></header>
      {view==='schedule'&&<>
      <div className="wv-project-calendar-toolbar"><label className="wv-project-work-month">조회 월 <input aria-label="조회 월" type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
        <div className="wv-project-calendar-filters" role="group" aria-label="달력 표시 항목">
          <label className="wv-check"><input type="checkbox" className="wv-project-calendar-check is-jira" checked={shown.jira} onChange={e=>setShown(v=>({...v,jira:e.target.checked}))}/>Jira 업무</label>
          <label className="wv-check"><input type="checkbox" className="wv-project-calendar-check is-schedule" checked={shown.schedule} onChange={e=>setShown(v=>({...v,schedule:e.target.checked}))}/>공수 일정</label>
          {canEditSchedule&&<button type="button" className="wv-pd-button" onClick={()=>setEditing('new')}>일정 추가</button>}
        </div>
      </div>
      {scheduleError&&<p role="alert">공수 일정을 불러오지 못했습니다. {scheduleError} <button type="button" className="wv-pd-button" onClick={()=>setScheduleReload(n=>n+1)}>다시 시도</button></p>}
      <div className="wv-project-calendar" role="group" aria-label="업무 마감 달력">{['일','월','화','수','목','금','토'].map(d=><div key={d}>{d}</div>)}{(()=>{const days=calendarDays(month),plan=scheduleCalendar(shown.schedule?schedules:[],days);return days.map((day,i)=><div role="group" key={day||`empty-${i}`} className={day===today()?'is-today':''}>{day&&<><strong>{Number(day.slice(-2))}</strong>{day===project.start&&<small>프로젝트 시작</small>}{day===project.end&&<small>프로젝트 마감</small>}
        {Array.from({length:plan[i].lanes},(_,lane)=>{const seg=plan[i].segments.find(v=>v.lane===lane);if(!seg)return <span key={lane} className="wv-project-calendar-lane" aria-hidden="true"/>
          const className=`wv-project-calendar-bar${seg.isStart?' is-start':''}${seg.isEnd?' is-end':''}`,title=`${seg.item.name} · ${seg.item.startDate} ~ ${seg.item.endDate}`,label=<span className={seg.showLabel?'':'wv-project-calendar-bar__hidden'}>{seg.item.name}</span>
          return canEditSchedule?<button type="button" key={lane} className={className} title={title} aria-label={`${title} 수정`} onClick={()=>setEditing(seg.item)}>{label}</button>:<span key={lane} className={className} title={title}>{label}</span>})}
        {plan[i].hidden>0&&<small className="wv-project-calendar-more">공수 일정 +{plan[i].hidden}</small>}
        {shown.jira&&items.filter(item=>item.dueDate===day).map(item=><button key={item.issue.key} className={workOverdue(item,today())?'is-overdue':''} onClick={()=>setSelected(item.issue.key)}>{item.issue.key} · {item.issue.title}</button>)}</>}</div>)})()}</div>
      {editing&&<ScheduleDialog projectId={project.id} item={editing==='new'?null:editing} onClose={()=>setEditing(null)} onSaved={()=>{setEditing(null);setScheduleReload(n=>n+1)}}/>}
    </>}
    {!live?<p>로그인한 프로젝트에서 업무 진행 현황을 조회할 수 있습니다.</p>:loading?<p role="status">업무 진행 현황을 불러오는 중…</p>:!page&&error?<div role="alert"><p>업무 목록을 불러오지 못했습니다. {error}</p><button className="wv-pd-button" onClick={retry}>다시 시도</button></div>:!page?.scope.connected?<div className="wv-project-work-empty"><h3>연결된 Jira 업무가 없습니다</h3><p>{page?.scope.reason||'Jira를 연결하고 이 프로젝트에 표시할 업무 범위를 선택해 주세요.'}</p><button className="wv-pd-button" onClick={()=>go('settings-integration')}>연동 설정</button></div>:<>
      {view==='linked'&&<><div className="wv-project-work-filters"><div className="wv-tabs-small" role="tablist" aria-label="보기 방식">{([['list','목록'],['gantt','타임라인']] as const).map(([value,label])=><button type="button" role="tab" key={value} aria-selected={layout===value} className={layout===value?'active':''} onClick={()=>setLayout(value)}>{label}</button>)}</div><input aria-label="업무 키 또는 제목 검색" placeholder="업무 키 또는 제목 검색" value={query} onChange={e=>setQuery(e.target.value)}/>{([['외부 상태',status,setStatus,'status'],['담당자',assignee,setAssignee,'assignee'],['유형',type,setType,'issue_type']] as const).map(([label,value,setter,field])=><label key={label}>{label}<select aria-label={label} value={value} onChange={e=>setter(e.target.value)}><option value="">전체</option>{values(field).map(v=><option key={v}>{v}</option>)}</select></label>)}<button type="button" className="wv-pd-icon-button" aria-label="필터 초기화" title="필터 초기화" onClick={()=>{setQuery('');setStatus('');setAssignee('');setType('')}}><RotateCcw size={16} strokeWidth={1.5}/></button></div>


      {!items.length?<div className="wv-project-work-empty"><h3>{page.items.length?'조건에 맞는 업무가 없습니다':'가져온 업무가 없습니다'}</h3><p>검색어나 필터를 바꾸거나 Jira의 프로젝트 연결 범위를 확인해 주세요.</p></div>:layout==='gantt'?<WorkGantt items={items} onOpen={setSelected}/>:<div className="wv-project-table-wrap"><table className="wv-project-work-table"><thead><tr>{['키','제목','유형','외부 상태','담당자','마감일','갱신'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{items.map(item=><tr key={item.issue.key}><td><button className="wv-text" onClick={()=>setSelected(item.issue.key)}>{item.issue.key}</button></td><td><button className="wv-text" onClick={()=>setSelected(item.issue.key)}>{item.issue.title}</button></td><td>{item.issue.issue_type||'미지정'}</td><td><StatusBadge tone={workTone(item,today())}>{item.issue.status}</StatusBadge></td><td>{item.issue.assignee||'미지정'}</td><td>{item.dueDate||'미정'}</td><td>{item.issue.updated_at?new Date(item.issue.updated_at).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'}):'미확인'}</td></tr>)}</tbody></table></div>}</>}
      {error&&<p role="alert">추가 조회 실패 · {error}</p>}{page.nextCursor&&<button disabled={more} className="wv-pd-button" onClick={()=>void loadMore()}>{more?'불러오는 중…':'업무 더 보기'}</button>}
    </>}
    </section>{selected&&<WorkDetail projectId={project.id} issueKey={selected} site={page?.scope.site_url||null} onClose={()=>setSelected(null)}/>}
  </div>
}
function WorkDetail({projectId,issueKey,site,onClose}:{projectId:string;issueKey:string;site:string|null;onClose:()=>void}) {
  const [item,setItem]=useState<WorkItem|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0)
  useEffect(()=>{const abort=new AbortController();setItem(null);setError('');getWorkDetail(projectId,issueKey,abort.signal).then(v=>{if(!abort.signal.aborted)setItem(v)}).catch(e=>{if(!abort.signal.aborted)setError(errorMessage(e))});return()=>abort.abort()},[projectId,issueKey,retry])
  const href=item?workLink(item,site):null
  const dday=item?workDday(item,today()):null
  return <Modal label="업무 상세" onClose={onClose} className="wv-project-work-dialog"><header className="wv-project-work-head"><div className="wv-project-work-head__eyebrow"><span className="wv-project-work-head__key">{issueKey}</span><span aria-hidden="true">·</span><span>업무 상세</span></div>{href&&<a className="wv-pd-button wv-project-work-link" href={href} target="_blank" rel="noopener noreferrer">Jira에서 보기<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg></a>}{item&&<><h2 className="wv-project-work-head__title">{item.issue.title}</h2><div className="wv-project-work-meta"><StatusBadge tone={workTone(item,today())}>{item.issue.status}</StatusBadge><span className="wv-project-work-meta__item"><span className="wv-project-work-meta__label">담당자</span><WorkAvatar url={item.issue.assignee?workAvatar(item):null}/>{item.issue.assignee||'미지정'}</span><span className="wv-project-work-meta__divider" aria-hidden="true"/><span className="wv-project-work-meta__item"><span className="wv-project-work-meta__label">마감일</span>{item.dueDate||'미정'}{dday&&<span className="wv-project-work-dday" data-today={dday==='D-day'||undefined}>{dday}</span>}</span></div></>}</header>{error?<div role="alert"><p>{error}</p><p>원문 삭제 또는 Jira 조회 권한 변경 여부를 연동 설정에서 확인해 주세요.</p><button onClick={()=>setRetry(n=>n+1)}>다시 불러오기</button></div>:!item?<p role="status">업무 상세를 불러오는 중…</p>:<>{item.issue.description?<WorkText text={item.issue.description} card/>:<p>등록된 설명이 없습니다.</p>}<h3 className="wv-project-work-section">최근 댓글</h3>{item.issue.recent_comments?.length?<ul>{item.issue.recent_comments.map((comment,i)=><li key={i}><WorkText text={comment}/></li>)}</ul>:<p>조회된 댓글이 없습니다.</p>}</>}<div className="wv-project-work-actions"><button type="button" className="wv-pd-button" onClick={onClose}>닫기</button></div></Modal>
}
// 마크다운 렌더러는 업무 상세를 열 때만 불러온다(메인 번들 크기 유지)
const WorkMarkdown = lazy(() => import('./WorkMarkdown').then(m => ({default: m.WorkMarkdown})))
function WorkText({text,card=false}:{text:string;card?:boolean}) {
  return <Suspense fallback={<div className={card?'wv-project-work-md wv-project-work-md--card':'wv-project-work-md'}><p>{text}</p></div>}><WorkMarkdown text={text} card={card}/></Suspense>
}
/** 담당자 사진. 없거나 불러오지 못하면 공용 회색 아바타를 보여 준다 */
function WorkAvatar({url}:{url:string|null}) {
  const [failed,setFailed]=useState(false)
  useEffect(()=>setFailed(false),[url])
  return url&&!failed?<img className="wv-avatar wv-project-work-avatar" src={url} alt="" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:<span className="wv-avatar" aria-hidden="true"/>
}
