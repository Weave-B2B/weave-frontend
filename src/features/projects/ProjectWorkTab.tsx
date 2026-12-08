import { useEffect, useRef, useState } from 'react'
import { useNav } from '../../shared/navigation'
import { errorMessage } from '../../shared/api/client'
import { today } from '../../shared/lib/format'
import { Modal } from '../../components/Modal'
import { StatusBadge } from '../../components/Badge'
import { getLinkedWork, getWorkDetail, filterWork, workLink, workOverdue, calendarDays, type WorkPage, type WorkItem } from './api/linkedWork'
import type { Project } from '../../shared/types/domain'
import { ProjectTimeline } from './ProjectTimeline'

export function ProjectWorkTab({project, view, live}: {project: Project; view: 'schedule' | 'linked'; live: boolean}) {
  const {go} = useNav()
  const moreAbort = useRef<AbortController|null>(null)
  const [page,setPage]=useState<WorkPage|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[more,setMore]=useState(false),[reload,setReload]=useState(0)
  const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[status,setStatus]=useState(''),[assignee,setAssignee]=useState(''),[type,setType]=useState('')
  const [selected,setSelected]=useState<string|null>(null),[month,setMonth]=useState(today().slice(0,7))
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
    <section className="wv-project-panel"><header><div><h2>{view==='schedule'?'업무 마감 일정':'연동 업무'}</h2><p>읽기 전용 · 업무 상태와 담당자는 Jira에서 변경합니다.</p></div><button className="wv-pd-button" onClick={()=>go('settings-integration')}>범위·연동 설정</button></header>
    {page?.scope.connected&&<p className="wv-project-work-notice">Jira · {page.scope.jira_projects.join(', ')} → {project.name}<br/>실시간 조회 · {new Date(page.fetchedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}에 확인. 동기화 이력과는 다릅니다.</p>}
      {view==='schedule'&&<><label className="wv-project-work-month">조회 월 <input aria-label="조회 월" type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label><div className="wv-project-calendar" role="group" aria-label="업무 마감 달력">{['일','월','화','수','목','금','토'].map(d=><div key={d}>{d}</div>)}{calendarDays(month).map((day,i)=><div role="group" key={day||`empty-${i}`} className={day===today()?'is-today':''}>{day&&<><strong>{Number(day.slice(-2))}</strong>{day===project.start&&<small>프로젝트 시작</small>}{day===project.end&&<small>프로젝트 마감</small>}{items.filter(item=>item.dueDate===day).map(item=><button key={item.issue.key} className={workOverdue(item,today())?'is-overdue':''} onClick={()=>setSelected(item.issue.key)}>{item.issue.key} · {item.issue.title}</button>)}</>}</div>)}</div></>}
    {!live?<p>로그인한 프로젝트에서 연동 업무를 조회할 수 있습니다.</p>:loading?<p role="status">연동 업무를 불러오는 중…</p>:!page&&error?<div role="alert"><p>업무 목록을 불러오지 못했습니다. {error}</p><button className="wv-pd-button" onClick={retry}>다시 시도</button></div>:!page?.scope.connected?<div className="wv-project-work-empty"><h3>연결된 Jira 업무가 없습니다</h3><p>{page?.scope.reason||'Jira를 연결하고 이 프로젝트에 표시할 업무 범위를 선택해 주세요.'}</p><button className="wv-pd-button" onClick={()=>go('settings-integration')}>연동 설정</button></div>:<>
      <div className="wv-project-work-filters"><input aria-label="업무 키 또는 제목 검색" placeholder="업무 키 또는 제목 검색" value={query} onChange={e=>setQuery(e.target.value)}/>{([['외부 상태',status,setStatus,'status'],['담당자',assignee,setAssignee,'assignee'],['유형',type,setType,'issue_type']] as const).map(([label,value,setter,field])=><label key={label}>{label}<select aria-label={label} value={value} onChange={e=>setter(e.target.value)}><option value="">전체</option>{values(field).map(v=><option key={v}>{v}</option>)}</select></label>)}<button className="wv-pd-button" onClick={()=>{setQuery('');setStatus('');setAssignee('');setType('')}}>필터 초기화</button><button className="wv-pd-button" onClick={retry}>새로고침</button></div>
      <p>불러온 업무 {page.items.length}건 중 {items.length}건 표시{page.nextCursor?' · 다음 업무가 더 있습니다.':''} · 상태·담당자·유형 필터는 불러온 업무 기준입니다. 요청 연결 정보는 아직 제공되지 않습니다.</p>

      {!items.length?<div className="wv-project-work-empty"><h3>{page.items.length?'조건에 맞는 업무가 없습니다':'가져온 업무가 없습니다'}</h3><p>검색어나 필터를 바꾸거나 Jira의 프로젝트 연결 범위를 확인해 주세요.</p></div>:<div className="wv-project-table-wrap"><table className="wv-project-work-table"><thead><tr>{['키','제목','유형','외부 상태','담당자','마감일','갱신'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{items.map(item=><tr key={item.issue.key}><td><button className="wv-text" onClick={()=>setSelected(item.issue.key)}>{item.issue.key}</button></td><td><button className="wv-text" onClick={()=>setSelected(item.issue.key)}>{item.issue.title}</button></td><td>{item.issue.issue_type||'미지정'}</td><td><StatusBadge tone={item.issue.status_category==='done'?'success':workOverdue(item,today())?'warn':'neutral'}>{item.issue.status}</StatusBadge></td><td>{item.issue.assignee||'미지정'}</td><td>{item.dueDate||'미정'}</td><td>{item.issue.updated_at?new Date(item.issue.updated_at).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'}):'미확인'}</td></tr>)}</tbody></table></div>}
      {error&&<p role="alert">추가 조회 실패 · {error}</p>}{page.nextCursor&&<button disabled={more} className="wv-pd-button" onClick={()=>void loadMore()}>{more?'불러오는 중…':'업무 더 보기'}</button>}
    </>}
    </section>{selected&&<WorkDetail projectId={project.id} issueKey={selected} site={page?.scope.site_url||null} onClose={()=>setSelected(null)}/>}
  </div>
}
function WorkDetail({projectId,issueKey,site,onClose}:{projectId:string;issueKey:string;site:string|null;onClose:()=>void}) {
  const [item,setItem]=useState<WorkItem|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0)
  useEffect(()=>{const abort=new AbortController();setItem(null);setError('');getWorkDetail(projectId,issueKey,abort.signal).then(v=>{if(!abort.signal.aborted)setItem(v)}).catch(e=>{if(!abort.signal.aborted)setError(errorMessage(e))});return()=>abort.abort()},[projectId,issueKey,retry])
  const href=item?workLink(item,site):null
  return <Modal label="업무 상세" onClose={onClose} className="wv-project-work-dialog"><h2>{issueKey} · 업무 상세</h2>{error?<div role="alert"><p>{error}</p><p>원문 삭제 또는 Jira 조회 권한 변경 여부를 연동 설정에서 확인해 주세요.</p><button onClick={()=>setRetry(n=>n+1)}>다시 불러오기</button></div>:!item?<p role="status">업무 상세를 불러오는 중…</p>:<><h3>{item.issue.title}</h3>{href&&<a href={href} target="_blank" rel="noopener noreferrer">Jira에서 보기</a>}<dl><dt>외부 상태</dt><dd>{item.issue.status}</dd><dt>담당자</dt><dd>{item.issue.assignee||'미지정'}</dd><dt>마감일</dt><dd>{item.dueDate||'미정'}</dd></dl><h3>원문 요약</h3><p className="wv-project-work-body">{item.issue.description||'등록된 설명이 없습니다.'}</p><h3>최근 댓글</h3>{item.issue.recent_comments?.length?<ul>{item.issue.recent_comments.map((comment,i)=><li key={i}>{comment}</li>)}</ul>:<p>조회된 댓글이 없습니다.</p>}<p>내부 요청 연결 정보는 아직 제공되지 않습니다. 이 화면에서는 Jira 업무를 수정하지 않습니다.</p></>}<button onClick={onClose}>닫기</button></Modal>
}
